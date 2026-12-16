/**
 * PADEL FVR Match Filler: build the fill plan from a PlaybyPoint snapshot.
 *
 *   node --experimental-strip-types agents/padel/plan.ts --snapshot <file> --state <dir> [--now <ISO>]
 *
 * <dir> is the PRIVATE state folder on the home desktop (never in Git):
 *   knowledge.json  player knowledge (staff, availability, consent, notes), Record<pbpId, PlayerKnowledge>
 *   invites.json    every message the agent sent, Invitation[] (written by record.ts)
 *   settings.json   optional overrides of DEFAULTS below
 *
 * Prints the plan as JSON on stdout. Also updates invites.json: sent invites whose
 * player now appears in the match are marked registered (verified by the snapshot).
 * Sends nothing.
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  analyzeMatch, busyMap, candidatesFor, DEFAULT_SETTINGS, freshnessOf, matchRisk, prioritize,
  recruitmentProgress, shortlist, staffFallback, fmtRating,
} from "./lib/engine.ts";
import { verifyRegistrations } from "./lib/invitations.ts";
import { validateSnapshot } from "./lib/store.ts";
import type { Invitation, PlayerKnowledge, Settings } from "./lib/types.ts";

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

function arg(name: string): string | undefined {
  const i = process.argv.indexOf("--" + name);
  return i > 0 ? process.argv[i + 1] : undefined;
}
function readJson<T>(path: string, fallback: T): T {
  if (!existsSync(path)) return fallback;
  return JSON.parse(readFileSync(path, "utf8")) as T;
}

export function loadState(dir: string) {
  const knowledge = readJson<Record<string, PlayerKnowledge>>(join(dir, "knowledge.json"), {});
  const invites = readJson<Invitation[]>(join(dir, "invites.json"), []);
  const settings: AgentSettings = { ...DEFAULT_SETTINGS, ...AGENT_DEFAULTS, ...readJson<Partial<AgentSettings>>(join(dir, "settings.json"), {}) };
  return { knowledge, invites, settings };
}

export function buildPlan(snapshotText: string, state: ReturnType<typeof loadState>, now: Date) {
  const v = validateSnapshot(JSON.parse(snapshotText));
  if (!v.ok) throw new Error("Snapshot rejected: " + v.error);
  const snap = v.snapshot;
  const { knowledge, settings } = state;
  const { list: invites, verified } = verifyRegistrations(state.invites, snap.matches, now);
  const roster = snap.roster?.players ?? [];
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
      price: m.pricePerPlayer, publicRange: [m.minRating, m.maxRating].map((r) => fmtRating(r)).join("–"),
      playersIn: m.players.map((p) => ({ name: p.name, rating: p.rating, staff: !!knowledge[String(p.pbpId)]?.staff?.value })),
      window: view.window, flags: view.flags, priority: priority.score, risk, progress,
      staff: { recommend: staff.recommend, headsUp: staff.headsUp, note: staff.note, names: staff.staff.map((s) => s.name) },
      /** Who to message now, best first. Empty when this wave is already out. */
      sendNow: shortlist(list, wave).map((c) => ({
        pbpId: c.player.pbpId, name: c.player.name, rating: c.rating.value, availability: c.availability,
        why: c.topReason, cautions: c.cautions, lastVisit: c.player.lastVisit, visits: c.player.visits, invitesLast7: c.invitesLast7,
      })),
      excluded,
    });
  }
  games.sort((a, b) => b.priority - a.priority);
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Vancouver" }).format(now);
  const sentToday = invites.filter((i) => i.sentAt && new Intl.DateTimeFormat("en-CA", { timeZone: "America/Vancouver" }).format(new Date(i.sentAt)) === today).length;
  return {
    plan: {
      builtAt: now.toISOString(),
      snapshot: { retrievedAt: snap.retrievedAt, status: snap.status, freshness: fresh.label, source: snap.source },
      limits: { dailySendCap: settings.dailySendCap, sentToday, leftToday: Math.max(0, settings.dailySendCap - sentToday), invitesPerPlayerPerWeek: settings.invitesPerPlayerPerWeek, quietBefore: settings.quietBefore, quietAfter: settings.quietAfter },
      registeredSinceLastRun: verified,
      games,
    },
    invites,
  };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const snapPath = arg("snapshot"), dir = arg("state");
  if (!snapPath || !dir) {
    console.error("Usage: plan.ts --snapshot <file> --state <private dir> [--now <ISO>]");
    process.exit(2);
  }
  const now = arg("now") ? new Date(arg("now")!) : new Date();
  const state = loadState(dir);
  const { plan, invites } = buildPlan(readFileSync(snapPath, "utf8"), state, now);
  if (plan.registeredSinceLastRun) writeFileSync(join(dir, "invites.json"), JSON.stringify(invites, null, 1));
  console.log(JSON.stringify(plan, null, 1));
}
