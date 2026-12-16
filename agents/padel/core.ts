/**
 * PADEL FVR Match Filler core: plan, send gate and send record. No file or network
 * access, so the same code runs from the command line (plan.ts, record.ts) and inside
 * the PlaybyPoint tab in Chrome (browser.ts, bundled to tools/yamhub-planner.js).
 */
import {
  analyzeMatch, busyMap, candidatesFor, DEFAULT_SETTINGS, freshnessOf, matchRisk, prioritize,
  recruitmentProgress, shortlist, staffFallback, fmtRating, isStaff,
} from "./lib/engine.ts";
import { addDraft, levelPhrase, setStatus, verifyRegistrations } from "./lib/invitations.ts";
import { validateSnapshot } from "./lib/store.ts";
import type { Invitation, InvitePurpose, PlayerKnowledge, RosterPlayer, Settings } from "./lib/types.ts";

export const SITE = "https://vancouver.padelfvr.ca";

export const AGENT_DEFAULTS = {
  /** Most WhatsApp messages the agent sends in one day (all games together). */
  dailySendCap: 40,
  /** Most invites one player gets in 7 days. */
  invitesPerPlayerPerWeek: 3,
  /** No sending outside these Vancouver hours. */
  quietBefore: "09:00",
  quietAfter: "21:30",
  /** How many players to ask per open spot in one wave. */
  perSpotEarly: 2, // day before / morning
  perSpotLate: 3, // six hours or closer
};
export type AgentSettings = Settings & typeof AGENT_DEFAULTS;

export function withDefaults(s: Partial<AgentSettings> = {}): AgentSettings {
  return { ...DEFAULT_SETTINGS, ...AGENT_DEFAULTS, ...s };
}

const vanDay = (d: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Vancouver" }).format(d);
const vanHHMM = (d: Date) => new Intl.DateTimeFormat("en-GB", { timeZone: "America/Vancouver", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(d);

export interface AgentState {
  knowledge: Record<string, PlayerKnowledge>;
  invites: Invitation[];
  settings: AgentSettings;
  /** Saved player list (app doc padel/roster), used when the snapshot was read with roster: false. */
  roster?: RosterPlayer[];
}

export function buildPlan(snapshotIn: string | unknown, state: AgentState, now: Date) {
  const v = validateSnapshot(typeof snapshotIn === "string" ? JSON.parse(snapshotIn) : snapshotIn);
  if (!v.ok) throw new Error("Snapshot rejected: " + v.error);
  const snap = v.snapshot;
  const { knowledge, settings } = state;
  const { list: invites, verified } = verifyRegistrations(state.invites, snap.matches, now);
  const roster = snap.roster?.players?.length ? snap.roster.players : (state.roster ?? []);
  const fresh = freshnessOf(snap.retrievedAt, now);
  const games = [];
  for (const m of snap.matches) {
    const view = analyzeMatch(m, knowledge, now);
    if (view.missing === 0 || view.stage === "started" || m.status === "cancelled") continue;
    const ctx = { roster, knowledge, invitations: invites, busy: busyMap(snap, m.date), settings, now, matches: snap.matches };
    const { list, excluded } = candidatesFor(view, ctx);
    const risk = matchRisk(view, list, invites);
    const priority = prioritize(view, list.filter((c) => c.canInvite).length);
    const staff = staffFallback(view, roster, knowledge, list, invites);
    const progress = recruitmentProgress(m.id, list, invites);
    const late = ["six-hours", "three-hours", "final-call"].includes(view.stage);
    const wave = Math.max(0, view.missing * (late ? settings.perSpotLate : settings.perSpotEarly) - progress.awaiting - progress.interested);
    games.push({
      matchId: m.id, url: m.url, date: m.date, start: m.start, end: m.end, court: m.court,
      capacity: m.capacity, missing: view.missing, stage: view.stage, minutesToStart: view.minutesToStart,
      price: m.pricePerPlayer || null, publicRange: [m.minRating, m.maxRating].map((r) => fmtRating(r)).join("–"),
      playersIn: m.players.map((p) => ({ name: p.name, rating: p.rating, staff: isStaff(p.pbpId, knowledge, p.name) })),
      window: view.window, flags: view.flags, priority: priority.score, risk, progress,
      staff: { recommend: staff.recommend, headsUp: staff.headsUp, note: staff.note, names: staff.staff.map((s) => s.name) },
      /** Who to message now, best first. Empty when this wave is already out. */
      sendNow: shortlist(list, wave).map((c) => ({
        pbpId: c.player.pbpId, name: c.player.name, rating: c.rating.value, availability: c.availability,
        why: c.topReason, cautions: c.cautions, lastVisit: c.player.lastVisit, visits: c.player.visits, invitesLast7: c.invitesLast7,
      })),
      /** Link players use to join (the club website, as Yus shares it). */
      joinLink: /^RES/.test(m.id) ? `${SITE}/game_matches/${m.id}` : null,
      /** Level of the game, for choosing players only. Never put it in a personal invite (Yus doesn't). */
      levelForPicking: levelPhrase(m.players.map((p) => p.rating).filter((r): r is number => r != null), view.window),
      excluded,
    });
  }
  games.sort((a, b) => b.priority - a.priority);
  const today = vanDay(now);
  const sentToday = invites.filter((i) => i.sentAt && vanDay(new Date(i.sentAt)) === today).length;
  return {
    plan: {
      builtAt: now.toISOString(),
      rosterSize: roster.length,
      rosterSource: snap.roster?.players?.length ? "snapshot" : state.roster?.length ? "saved padel/roster" : "none",
      snapshot: { retrievedAt: snap.retrievedAt, status: snap.status, freshness: fresh.label, source: snap.source },
      limits: { dailySendCap: settings.dailySendCap, sentToday, leftToday: Math.max(0, settings.dailySendCap - sentToday), invitesPerPlayerPerWeek: settings.invitesPerPlayerPerWeek, quietBefore: settings.quietBefore, quietAfter: settings.quietAfter },
      registeredSinceLastRun: verified,
      games,
    },
    invites,
  };
}

export function gate(invites: Invitation[], s: AgentSettings, knowledgeConsentNo: boolean, pbpId: number, matchId: string | null, purpose: InvitePurpose, now: Date): { ok: boolean; reason?: string } {
  const t = vanHHMM(now);
  if (t < s.quietBefore || t > s.quietAfter) return { ok: false, reason: `Quiet hours (${t} Vancouver; sending allowed ${s.quietBefore}–${s.quietAfter})` };
  if (knowledgeConsentNo) return { ok: false, reason: "Player opted out of invites" };
  if (invites.some((i) => i.pbpId === pbpId && i.status === "opted-out")) return { ok: false, reason: "Player opted out of invites" };
  const today = vanDay(now);
  const sentToday = invites.filter((i) => i.sentAt && vanDay(new Date(i.sentAt)) === today).length;
  if (sentToday >= s.dailySendCap) return { ok: false, reason: `Daily cap reached (${s.dailySendCap} messages today)` };
  const week = invites.filter((i) => i.pbpId === pbpId && i.sentAt && now.getTime() - new Date(i.sentAt).getTime() < 7 * 864e5).length;
  if (s.invitesPerPlayerPerWeek != null && week >= s.invitesPerPlayerPerWeek) return { ok: false, reason: `Player already got ${week} invites this week (limit ${s.invitesPerPlayerPerWeek})` };
  const recent = invites.find((i) => i.pbpId === pbpId && i.sentAt && now.getTime() - new Date(i.sentAt).getTime() < 2 * 3600e3);
  if (recent) return { ok: false, reason: "Player was messaged less than 2 hours ago" };
  const { duplicate } = addDraft(invites, { pbpId, matchId, purpose, draft: "" }, now);
  if (duplicate) return { ok: false, reason: `Already invited to this game (${duplicate.status})` };
  return { ok: true };
}

/** The log entry for a message that went out. */
export function sentRecord(invites: Invitation[], d: { pbpId: number; matchId: string | null; purpose: InvitePurpose; message: string }, now: Date): Invitation {
  const { list } = addDraft(invites.filter((i) => !(i.pbpId === d.pbpId && i.matchId === d.matchId && i.status === "drafted")), { pbpId: d.pbpId, matchId: d.matchId, purpose: d.purpose, draft: d.message }, now);
  const added = list[list.length - 1];
  return setStatus([added], added.id, "sent", now)[0];
}
