/**
 * PADEL FVR Matchmaker engine: deterministic rules only.
 *
 * Everything here is plain code with no AI: ratings, spreads, counts, time,
 * eligibility, priority, freshness and revenue. The AI layer (assistant.ts)
 * may explain or reword these results but never recomputes them.
 *
 * Rules come from docs/padel/01-operations-knowledge.md (owner-confirmed).
 */
import { vancouverDate, vancouverMinutes, vancouverOffsetMinutes } from "./vancouver-time.ts";
import type {
  AvailabilitySlot,
  Booking,
  Invitation,
  MatchDetail,
  MatchOutcome,
  MatchPlayer,
  PlayerKnowledge,
  RosterPlayer,
  Settings,
  Snapshot,
  TimeBlock,
  Weekday,
} from "./types.ts";

/* ------------------------------------------------------------------ */
/* Constants (owner-confirmed unless marked)                           */
/* ------------------------------------------------------------------ */

/** Owner rule: highest minus lowest paying-player rating in a completed group. */
export const MAX_SPREAD = 0.5;
export const RATING_MIN = 1;
export const RATING_MAX = 7;
/** Floating-point guard so 3.0 and 3.5 count as exactly 0.5 apart. */
const EPS = 1e-6;
const round2 = (n: number) => Math.round(n * 100) / 100;

export const DEFAULT_SETTINGS: Settings = {
  monthlyTarget: 60000,
  manualMonthToDate: null,
  invitesPerPlayerPerWeek: null,
  shortlistSize: 8,
  openHour: 7,
  closeHour: 23,
  defaultMatchMinutes: 90,
  activeDays: 30,
  regularVisits: 10,
  coworkLink: false,
};

/* ------------------------------------------------------------------ */
/* Vancouver time                                                      */
/* ------------------------------------------------------------------ */

export function hhmmToMinutes(t: string): number {
  const m = /^(\d{1,2}):(\d{2})$/.exec(t.trim());
  if (!m) return NaN;
  return Number(m[1]) * 60 + Number(m[2]);
}

export function minutesToHhmm(min: number): string {
  return `${String(Math.floor(min / 60)).padStart(2, "0")}:${String(min % 60).padStart(2, "0")}`;
}

/** The UTC instant of a Vancouver wall-clock date + time. */
export function vancouverInstant(date: string, time: string): Date {
  const [y, m, d] = date.split("-").map(Number);
  const mins = hhmmToMinutes(time);
  const naive = Date.UTC(y, m - 1, d, 0, mins);
  const guess = naive - vancouverOffsetMinutes(new Date(naive)) * 60000;
  return new Date(naive - vancouverOffsetMinutes(new Date(guess)) * 60000);
}

export function vancouverToday(now: Date): string {
  const { y, m, d } = vancouverDate(now);
  return `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

export function addDays(date: string, n: number): string {
  const [y, m, d] = date.split("-").map(Number);
  const t = new Date(Date.UTC(y, m - 1, d + n));
  return t.toISOString().slice(0, 10);
}

export function daysBetween(a: string, b: string): number {
  const [y1, m1, d1] = a.split("-").map(Number);
  const [y2, m2, d2] = b.split("-").map(Number);
  return Math.round((Date.UTC(y2, m2 - 1, d2) - Date.UTC(y1, m1 - 1, d1)) / 86400000);
}

const WEEKDAYS: Weekday[] = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
export function weekdayOf(date: string): Weekday {
  const [y, m, d] = date.split("-").map(Number);
  return WEEKDAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
}

/** Time blocks used by the availability form. Boundaries are proposals, documented in docs/padel/07. */
export function timeBlockOf(start: string): TimeBlock {
  const m = hhmmToMinutes(start);
  if (m < 11 * 60) return "morning";
  if (m < 14 * 60) return "midday";
  if (m < 17 * 60) return "afternoon";
  if (m < 21 * 60) return "evening";
  return "late";
}

export function minutesUntil(date: string, start: string, now: Date): number {
  return Math.round((vancouverInstant(date, start).getTime() - now.getTime()) / 60000);
}

/* ------------------------------------------------------------------ */
/* Ratings                                                             */
/* ------------------------------------------------------------------ */

export type RatingStatus = "owner-confirmed" | "verified" | "potentially-unassessed" | "missing" | "outdated";

export interface EffectiveRating {
  value: number | null;
  status: RatingStatus;
  label: string;
}

/** Owner-confirmed internal rating beats PlaybyPoint; a 1.0 is treated as possibly unassessed. */
export function effectiveRating(pbpRating: number | null | undefined, k?: PlayerKnowledge, now?: Date): EffectiveRating {
  const internal = k?.internalRating;
  if (internal && Number.isFinite(internal.value)) {
    if (internal.validUntil && now && new Date(internal.validUntil) < now) {
      return { value: internal.value, status: "outdated", label: `${fmtRating(internal.value)} (owner rating, outdated)` };
    }
    return { value: internal.value, status: "owner-confirmed", label: `${fmtRating(internal.value)} (owner-confirmed)` };
  }
  if (pbpRating == null || !Number.isFinite(pbpRating)) return { value: null, status: "missing", label: "No rating" };
  if (Math.abs(pbpRating - 1) < EPS) {
    return { value: pbpRating, status: "potentially-unassessed", label: "1.0 (possibly unassessed)" };
  }
  return { value: pbpRating, status: "verified", label: `${fmtRating(pbpRating)} (PlaybyPoint)` };
}

export function fmtRating(r: number | null | undefined): string {
  if (r == null || !Number.isFinite(r)) return "–";
  const t = round2(r);
  return Number.isInteger(t * 10) ? t.toFixed(1) : t.toFixed(2);
}

/** Ratings that can be used for compatibility: unassessed 1.0 and missing ratings cannot. */
export function usableRating(r: EffectiveRating): number | null {
  return r.status === "owner-confirmed" || r.status === "verified" ? r.value : null;
}

/* ------------------------------------------------------------------ */
/* Compatibility                                                       */
/* ------------------------------------------------------------------ */

export interface CompatWindow {
  /** Ratings a new paying player may have. Null when there is no paying anchor (empty match). */
  min: number | null;
  max: number | null;
  spread: number; // current spread of paying players with usable ratings
  overSpread: boolean; // existing paying players already exceed 0.5 → management review
  unratedPlayers: number; // paying players whose rating can't be used
  anchors: number[]; // the paying ratings used
}

/**
 * Internal Yamhub compatibility window (owner rule):
 *   min = highest existing paying rating − 0.5, max = lowest existing paying rating + 0.5,
 *   clamped to 1–7, and intersected with the match's public PlaybyPoint range when it is Restricted.
 * Staff filling a spot are excluded (owner exception).
 */
export function compatWindow(payingRatings: number[], publicRange?: { min: number | null; max: number | null; restricted: boolean }): CompatWindow {
  const anchors = payingRatings.filter((r) => Number.isFinite(r));
  if (anchors.length === 0) {
    let min: number | null = null;
    let max: number | null = null;
    if (publicRange?.restricted) {
      min = publicRange.min;
      max = publicRange.max;
    }
    return { min, max, spread: 0, overSpread: false, unratedPlayers: 0, anchors };
  }
  const hi = Math.max(...anchors);
  const lo = Math.min(...anchors);
  const spread = round2(hi - lo);
  let min = Math.max(RATING_MIN, round2(hi - MAX_SPREAD));
  let max = Math.min(RATING_MAX, round2(lo + MAX_SPREAD));
  if (publicRange?.restricted) {
    if (publicRange.min != null) min = Math.max(min, publicRange.min);
    if (publicRange.max != null) max = Math.min(max, publicRange.max);
  }
  return { min, max, spread, overSpread: spread > MAX_SPREAD + EPS, unratedPlayers: 0, anchors };
}

export function fitsWindow(r: number, w: { min: number | null; max: number | null }): boolean {
  if (w.min != null && r < w.min - EPS) return false;
  if (w.max != null && r > w.max + EPS) return false;
  return true;
}

/** Whole-group check: every paying rating together within 0.5. */
export function groupSpreadOk(ratings: number[]): boolean {
  if (ratings.length < 2) return true;
  return Math.max(...ratings) - Math.min(...ratings) <= MAX_SPREAD + EPS;
}

export interface Scored<T> {
  item: T;
  rating: number;
  score: number;
}

/**
 * Best complete groups: choose `needed` candidates so that existing paying
 * ratings plus the chosen ones stay within 0.5 *as a whole group*.
 * Works for empty matches too (then the window slides over candidate ratings).
 * Returns up to `limit` groups, best total score first, no two identical.
 */
export function bestGroups<T>(existing: number[], candidates: Scored<T>[], needed: number, limit = 3): Scored<T>[][] {
  if (needed <= 0) return [];
  const pool = candidates.filter((c) => Number.isFinite(c.rating)).sort((a, b) => a.rating - b.rating);
  const groups: Scored<T>[][] = [];
  const seen = new Set<string>();
  // Every valid group's lowest member defines a window [lo, lo + 0.5]; try each anchor.
  const anchorsLo = new Set<number>([...pool.map((c) => c.rating), ...existing]);
  for (const lo of [...anchorsLo].sort((a, b) => a - b)) {
    const hi = lo + MAX_SPREAD;
    if (existing.some((r) => r < lo - EPS || r > hi + EPS)) continue;
    const inWin = pool.filter((c) => c.rating >= lo - EPS && c.rating <= hi + EPS).sort((a, b) => b.score - a.score);
    if (inWin.length < needed) continue;
    const pick = inWin.slice(0, needed);
    const key = pick.map((p) => pool.indexOf(p)).sort((a, b) => a - b).join(",");
    if (seen.has(key)) continue;
    if (!groupSpreadOk([...existing, ...pick.map((p) => p.rating)])) continue;
    seen.add(key);
    groups.push(pick);
  }
  const total = (g: Scored<T>[]) => g.reduce((s, c) => s + c.score, 0);
  return groups.sort((a, b) => total(b) - total(a)).slice(0, limit);
}

/* ------------------------------------------------------------------ */
/* Staff                                                               */
/* ------------------------------------------------------------------ */

/** Staff, also when they play from a second account (same full name or linked with sameAs). */
export function isStaff(pbpId: number, knowledge: Record<string, PlayerKnowledge>, name?: string | null): boolean {
  return knowledge[String(pbpId)]?.staff?.value === true || personIndex(knowledge).staff(pbpId, name);
}

/* ------------------------------------------------------------------ */
/* One person, several PlaybyPoint accounts                            */
/* ------------------------------------------------------------------ */

/** Name for comparing accounts: lower case, no accents or punctuation, single spaces. */
export function normName(name: string | null | undefined): string {
  return String(name ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

/**
 * Who a player is across accounts. Some players have two PlaybyPoint accounts with the
 * same name (or Yus linked them with `sameAs` in padel/knowledge). Two accounts are one
 * person when they share a full name (two words or more) or are linked either way.
 */
export interface PersonIndex {
  ids(pbpId: number): Set<number>;
  sameAny(pbpId: number, name: string | null | undefined, others: { pbpId: number; name?: string | null }[]): boolean;
  staff(pbpId: number, name: string | null | undefined): boolean;
}

export function personIndex(knowledge: Record<string, PlayerKnowledge>): PersonIndex {
  const links = new Map<number, Set<number>>();
  const link = (a: number, b: number) => {
    if (!links.has(a)) links.set(a, new Set([a]));
    links.get(a)!.add(b);
  };
  for (const k of Object.values(knowledge)) {
    for (const o of k.sameAs ?? []) {
      link(k.pbpId, Number(o));
      link(Number(o), k.pbpId);
    }
  }
  const staffIds = new Set(Object.values(knowledge).filter((k) => k.staff?.value).map((k) => k.pbpId));
  const fullName = (n: string | null | undefined) => {
    const x = normName(n);
    return x.split(" ").length >= 2 ? x : "";
  };
  const staffNames = new Set(Object.values(knowledge).filter((k) => k.staff?.value).map((k) => fullName(k.name)).filter(Boolean));
  const ids = (pbpId: number) => links.get(pbpId) ?? new Set([pbpId]);
  return {
    ids,
    sameAny(pbpId, name, others) {
      const mine = ids(pbpId);
      const n = fullName(name);
      return others.some((o) => mine.has(o.pbpId) || ids(o.pbpId).has(pbpId) || (!!n && fullName(o.name) === n));
    },
    staff(pbpId, name) {
      for (const id of ids(pbpId)) if (staffIds.has(id)) return true;
      const n = fullName(name);
      return !!n && staffNames.has(n);
    },
  };
}

/** Paying players' usable ratings, with staff excluded (owner exception). */
export function payingRatings(players: MatchPlayer[], knowledge: Record<string, PlayerKnowledge>, now?: Date) {
  const usable: number[] = [];
  let unrated = 0;
  let staff = 0;
  for (const p of players) {
    if (isStaff(p.pbpId, knowledge, p.name)) {
      staff++;
      continue;
    }
    const r = usableRating(effectiveRating(p.rating, knowledge[String(p.pbpId)], now));
    if (r == null) unrated++;
    else usable.push(r);
  }
  return { usable, unrated, staff };
}

/* ------------------------------------------------------------------ */
/* Match state and operating stage                                     */
/* ------------------------------------------------------------------ */

export type Stage = "day-before" | "morning" | "six-hours" | "three-hours" | "final-call" | "started" | "later";

/** Owner-approved operating cycle (brief §11). */
export function stageOf(date: string, start: string, now: Date): Stage {
  const mins = minutesUntil(date, start, now);
  if (mins <= 0) return "started";
  if (mins <= 60) return "final-call";
  if (mins <= 180) return "three-hours";
  if (mins <= 360) return "six-hours";
  const today = vancouverToday(now);
  if (date === today) return "morning";
  if (date === addDays(today, 1)) return "day-before";
  return "later";
}

export const STAGE_LABEL: Record<Stage, string> = {
  "day-before": "Tomorrow: start early recruiting",
  morning: "Today: morning review",
  "six-hours": "Under 6 hours: prioritize",
  "three-hours": "Under 3 hours: escalate",
  "final-call": "Final call (under 1 hour)",
  started: "Started",
  later: "Later this week",
};

export interface MatchView {
  match: MatchDetail;
  missing: number;
  window: CompatWindow;
  stage: Stage;
  minutesToStart: number;
  recentLeave: boolean;
  staffInMatch: number;
  flags: string[];
}

export function analyzeMatch(m: MatchDetail, knowledge: Record<string, PlayerKnowledge>, now: Date): MatchView {
  const pr = payingRatings(m.players, knowledge, now);
  const window = compatWindow(pr.usable, { min: m.minRating, max: m.maxRating, restricted: m.restricted });
  window.unratedPlayers = pr.unrated;
  const missing = Math.max(0, m.capacity - m.players.length);
  const minutesToStart = minutesUntil(m.date, m.start, now);
  const recentLeave = m.activity.some((a) => a.action === "left" && now.getTime() - new Date(a.time).getTime() < 24 * 3600000);
  const flags: string[] = [];
  if (window.overSpread) flags.push(`Paying players already span ${fmtRating(window.spread)} (over 0.5): management review`);
  if (pr.unrated) flags.push(`${pr.unrated} player${pr.unrated > 1 ? "s" : ""} with unassessed or missing rating`);
  if (recentLeave) flags.push("Someone left in the last 24 hours");
  if (m.status === "cancelled") flags.push("Cancelled in PlaybyPoint");
  return { match: m, missing, window, stage: stageOf(m.date, m.start, now), minutesToStart, recentLeave, staffInMatch: pr.staff, flags };
}

/* ------------------------------------------------------------------ */
/* Priority (weights documented in docs/padel/07-matchmaker-v0.md)     */
/* ------------------------------------------------------------------ */

export const PRIORITY_WEIGHTS = {
  stage: { "final-call": 50, "three-hours": 40, "six-hours": 30, morning: 20, "day-before": 12, later: 4, started: 0 } as Record<Stage, number>,
  perMissing: 6,
  recentLeave: 10,
  noCandidates: 12, // likely needs staff or cancellation decision
  fewCandidates: 6,
  revenuePer10: 1, // +1 per CAD 10 of open fares
  oneMissingBonus: 8, // easiest to complete, and avoids a comped staff spot
};

export interface Priority {
  score: number;
  reasons: string[];
}

export function prioritize(v: MatchView, candidateCount: number): Priority {
  const W = PRIORITY_WEIGHTS;
  if (v.missing === 0 || v.stage === "started") return { score: 0, reasons: [v.missing === 0 ? "Full" : "Already started"] };
  const reasons: string[] = [];
  let s = W.stage[v.stage];
  reasons.push(STAGE_LABEL[v.stage]);
  s += v.missing * W.perMissing;
  reasons.push(`${v.missing} spot${v.missing > 1 ? "s" : ""} open`);
  if (v.missing === 1) {
    s += W.oneMissingBonus;
    reasons.push("One away from full: likely a staff spot otherwise");
  }
  if (v.recentLeave) {
    s += W.recentLeave;
    reasons.push("A player left recently");
  }
  if (candidateCount === 0) {
    s += W.noCandidates;
    reasons.push("No compatible candidates found: may need staff or a decision");
  } else if (candidateCount < v.missing * 2) {
    s += W.fewCandidates;
    reasons.push("Few compatible candidates");
  }
  const open = (v.match.pricePerPlayer ?? 0) * v.missing;
  if (open > 0) {
    s += Math.round(open / 10) * W.revenuePer10;
    reasons.push(`CAD ${open.toFixed(0)} pre-tax still open`);
  }
  return { score: s, reasons };
}

/* ------------------------------------------------------------------ */
/* Candidates                                                          */
/* ------------------------------------------------------------------ */

export type AvailabilityLevel = "confirmed-this-week" | "recurring" | "inferred" | "unknown";

export interface Candidate {
  player: RosterPlayer;
  rating: EffectiveRating;
  availability: AvailabilityLevel;
  score: number;
  reasons: string[];
  cautions: string[];
  canInvite: boolean; // eligibility to receive this communication (vs. to play)
  invitesLast7: number;
  /** "yes" only when consent is recorded; never treated as approved outreach otherwise. */
  consent: "yes" | "unknown";
  /**
   * Public PlaybyPoint eligibility (Prompt 009). Inside the internal 0.5
   * window but outside an Open match's public range means the player can't
   * register on their own: the manager would have to add them.
   */
  publicFit: PublicFit;
  /** The single most useful reason, for compact rows. */
  topReason: string;
}

export type PublicFit = "ok" | "below-public-min" | "above-public-max";

export function publicFitOf(r: number, m: { minRating: number | null; maxRating: number | null }): PublicFit {
  if (m.minRating != null && r < m.minRating - EPS) return "below-public-min";
  if (m.maxRating != null && r > m.maxRating + EPS) return "above-public-max";
  return "ok";
}

/**
 * The default shortlist (Prompt 008): the top `size` candidates who can be
 * invited, by score. The full eligible pool is unchanged and still returned
 * by candidatesFor; this only chooses what the sheet shows first.
 */
export function shortlist(list: Candidate[], size: number): Candidate[] {
  const n = Math.max(1, Math.min(50, Math.round(size || 8)));
  // Players who can't register on their own (outside the public range) stay
  // in the full pool, labelled, but are never offered as straightforward picks.
  return list.filter((c) => c.canInvite && (c.publicFit ?? "ok") === "ok").slice(0, n);
}

/**
 * Whole-group validation for a manual selection (Prompt 009). The selected
 * players plus the paying players already in must all sit within 0.5, and the
 * selection can't exceed the open spots. Individually compatible players can
 * still form an invalid group, so the UI checks this before preparing invites.
 */
export function validateGroup(anchors: number[], selected: number[], missing: number): { ok: boolean; spread: number; reason: string } {
  const all = [...anchors, ...selected].filter((r) => Number.isFinite(r));
  const spread = all.length ? round2(Math.max(...all) - Math.min(...all)) : 0;
  if (!selected.length) return { ok: false, spread, reason: "Pick players to invite" };
  if (selected.length > missing) return { ok: false, spread, reason: `Only ${missing} spot${missing === 1 ? "" : "s"} open` };
  if (!groupSpreadOk(all)) return { ok: false, spread, reason: `Group would be ${fmtRating(Math.min(...all))}–${fmtRating(Math.max(...all))}, over 0.5 apart` };
  return { ok: true, spread, reason: selected.length === 1 ? "Fits the game" : "Whole group fits within 0.5" };
}

export const CANDIDATE_WEIGHTS = {
  ratingCentre: 20, // max points for sitting in the middle of the window
  recency: 25, // max, decays over the active window
  regular: 10,
  availability: { "confirmed-this-week": 30, recurring: 18, inferred: 6, unknown: 0 } as Record<AvailabilityLevel, number>,
  lastMinute: 6,
  gameMatchHabit: 5,
  perRecentInvite: -6,
  atWeeklyHabit: -15, // already booked as many games this week as they usually play
};

/** Hours an unanswered invite blocks a further invite to the same player (another game). */
export const PENDING_REPLY_HOURS = 20;

/** Monday (YYYY-MM-DD) of the Vancouver week that contains `date`. */
export function weekStart(date: string): string {
  const order: Weekday[] = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"];
  return addDays(date, -order.indexOf(weekdayOf(date)));
}

/** Game Matches a player is in during the Mon–Sun week of `date`, from the snapshot. */
export function gamesInWeek(pbpId: number, date: string, matches: MatchDetail[] = []): number {
  const from = weekStart(date);
  const to = addDays(from, 6);
  return matches.filter((m) => m.date >= from && m.date <= to && m.status !== "cancelled" && m.players.some((p) => p.pbpId === pbpId)).length;
}

function slotMatch(slots: AvailabilitySlot[] | undefined, day: Weekday, block: TimeBlock) {
  return !!slots?.some((s) => s.day === day && s.block === block);
}

export interface CandidateContext {
  roster: RosterPlayer[];
  knowledge: Record<string, PlayerKnowledge>;
  invitations: Invitation[];
  /** All bookings of the day with their player ids, for conflict checks. */
  busy: Map<number, { start: number; end: number }[]>;
  settings: Settings;
  now: Date;
  /** All matches in the snapshot, to avoid recruiting one player twice at once. */
  matches?: MatchDetail[];
}

/**
 * Ranked paying candidates for one match. Never includes: players already in
 * the match, staff (they are a separate fallback list), opted-out or paused
 * players, players already invited to this match, or players booked at an
 * overlapping time.
 */
export function candidatesFor(v: MatchView, ctx: CandidateContext): { list: Candidate[]; excluded: Record<string, number> } {
  const m = v.match;
  const inMatch = new Set(m.players.map((p) => p.pbpId));
  const people = personIndex(ctx.knowledge);
  const day = weekdayOf(m.date);
  const block = timeBlockOf(m.start);
  const s0 = hhmmToMinutes(m.start);
  const e0 = hhmmToMinutes(m.end);
  const today = vancouverToday(ctx.now);
  const excluded: Record<string, number> = {};
  const ex = (why: string) => (excluded[why] = (excluded[why] ?? 0) + 1);
  const weekAgo = ctx.now.getTime() - 7 * 86400000;
  const list: Candidate[] = [];
  // Owner rule: never widen silently. An over-spread match goes to management review.
  if (v.window.overSpread) return { list, excluded: { "existing players already over 0.5 apart": 1 } };

  for (const p of ctx.roster) {
    if (inMatch.has(p.pbpId)) continue;
    // Same person already in under another account (same full name, or linked with sameAs).
    if (people.sameAny(p.pbpId, p.name, m.players)) {
      ex("already in this game under another account");
      continue;
    }
    const k = ctx.knowledge[String(p.pbpId)];
    if (k?.staff?.value || people.staff(p.pbpId, p.name)) continue;
    if (p.coach) {
      ex("coach account");
      continue;
    }
    if (k?.consent?.value === "no") {
      ex("opted out");
      continue;
    }
    if (k?.paused?.value) {
      ex("paused");
      continue;
    }
    if (ctx.invitations.some((i) => i.pbpId === p.pbpId && i.matchId === m.id && i.status !== "drafted")) {
      ex("already invited to this match");
      continue;
    }
    // Duplicate recruitment: an open invitation to another match that overlaps
    // this one rules the player out here until it is answered.
    const open = ctx.invitations.filter((i) => i.pbpId === p.pbpId && i.matchId !== m.id && (i.status === "sent" || i.status === "interested"));
    const openMatches = open.map((i) => ctx.matches?.find((x) => x.id === i.matchId)).filter((x): x is MatchDetail => !!x);
    if (openMatches.some((x) => x.date === m.date && hhmmToMinutes(x.start) < e0 && s0 < hhmmToMinutes(x.end))) {
      ex("already invited to another game at this time");
      continue;
    }
    const conflicts =
      [...people.ids(p.pbpId)].some((id) => ctx.busy.get(id)?.some((b) => b.start < e0 && s0 < b.end)) ||
      !!ctx.matches?.some(
        (x) => x.id !== m.id && x.date === m.date && x.status !== "cancelled" && hhmmToMinutes(x.start) < e0 && s0 < hhmmToMinutes(x.end) && people.sameAny(p.pbpId, p.name, x.players),
      );
    if (conflicts) {
      ex("booked at an overlapping time");
      continue;
    }
    const rating = effectiveRating(p.rating, k, ctx.now);
    const r = usableRating(rating);
    if (r == null) {
      ex(rating.status === "missing" ? "no rating" : "rating needs assessment");
      continue;
    }
    if (!fitsWindow(r, v.window)) continue;

    const reasons: string[] = [];
    const cautions: string[] = [];
    let score = 0;

    // Rating fit: closer to the window centre is better.
    if (v.window.min != null && v.window.max != null && v.window.max > v.window.min) {
      const c = (v.window.min + v.window.max) / 2;
      const half = (v.window.max - v.window.min) / 2;
      score += CANDIDATE_WEIGHTS.ratingCentre * (1 - Math.min(1, Math.abs(r - c) / half));
    } else score += CANDIDATE_WEIGHTS.ratingCentre / 2;
    reasons.push(`Rating ${rating.label}`);

    // Recency.
    if (p.lastVisit) {
      const ago = daysBetween(p.lastVisit, today);
      score += CANDIDATE_WEIGHTS.recency * Math.max(0, 1 - ago / Math.max(1, ctx.settings.activeDays * 2));
      reasons.push(ago <= 0 ? "Played today" : `Last played ${ago} day${ago === 1 ? "" : "s"} ago`);
    }
    if (p.visits >= ctx.settings.regularVisits) {
      score += CANDIDATE_WEIGHTS.regular;
      reasons.push(`Regular (${p.visits} visits)`);
    }
    if (p.lastVisitType && /game/i.test(p.lastVisitType)) {
      score += CANDIDATE_WEIGHTS.gameMatchHabit;
      reasons.push("Last visit was an open match");
    }

    // Availability (never assumed).
    let availability: AvailabilityLevel = "unknown";
    const thisWeekValid = k?.thisWeek && (!k.thisWeek.validUntil || new Date(k.thisWeek.validUntil) >= ctx.now);
    if (thisWeekValid && slotMatch(k!.thisWeek!.value, day, block)) availability = "confirmed-this-week";
    else if (slotMatch(k?.recurring?.value, day, block)) availability = "recurring";
    score += CANDIDATE_WEIGHTS.availability[availability];
    if (availability === "confirmed-this-week") reasons.push("Said they're free this slot this week");
    else if (availability === "recurring") reasons.push(`Usually free ${day} ${block}`);
    else cautions.push("Availability unknown: needs confirmation");

    if (k?.lastMinute?.value && v.minutesToStart < 6 * 60) {
      score += CANDIDATE_WEIGHTS.lastMinute;
      reasons.push("Likes last-minute games");
    }

    // Existing bookings this week vs. how often they like to play (owner/player preference).
    const booked = gamesInWeek(p.pbpId, m.date, ctx.matches);
    const habit = k?.gamesPerWeek?.value;
    if (habit && booked >= habit) {
      score += CANDIDATE_WEIGHTS.atWeeklyHabit;
      cautions.push(`Already booked ${booked} game${booked === 1 ? "" : "s"} this week (usually plays ${habit})`);
    } else if (booked) reasons.push(`Booked ${booked} other game${booked === 1 ? "" : "s"} this week`);

    const invitesLast7 = ctx.invitations.filter((i) => i.pbpId === p.pbpId && i.sentAt && new Date(i.sentAt).getTime() > weekAgo).length;
    if (invitesLast7) {
      score += CANDIDATE_WEIGHTS.perRecentInvite * invitesLast7;
      cautions.push(`Invited ${invitesLast7}× in the last 7 days`);
    }
    const cap = ctx.settings.invitesPerPlayerPerWeek;
    let canInvite = true;
    if (cap != null && invitesLast7 >= cap) {
      canInvite = false;
      cautions.push(`At your weekly invite limit (${cap})`);
    }
    // One unanswered invite at a time: don't stack a second message on someone
    // who hasn't replied to the first yet (duplicate / excessive outreach guard).
    const pending = ctx.invitations.find(
      (i) => i.pbpId === p.pbpId && i.matchId !== m.id && i.status === "sent" && i.sentAt && ctx.now.getTime() - new Date(i.sentAt).getTime() < PENDING_REPLY_HOURS * 3600000,
    );
    if (pending) {
      canInvite = false;
      const h = Math.max(1, Math.round((ctx.now.getTime() - new Date(pending.sentAt!).getTime()) / 3600000));
      cautions.push(`Waiting on a reply to another invite (sent ${h} h ago)`);
    }
    if (openMatches.length) cautions.push(`Has ${openMatches.length} open invite${openMatches.length > 1 ? "s" : ""} for another game`);
    const consent = k?.consent?.value === "yes" ? "yes" : "unknown";
    if (consent !== "yes") cautions.push("No recorded invite consent: personal message only");
    // Public range: the internal window is never narrowed to it (owner keeps
    // wide public ranges on purpose), but someone outside it can't self-register.
    const publicFit = m.restricted ? "ok" : publicFitOf(r, m);
    if (publicFit === "below-public-min") cautions.push(`Below the public minimum (${fmtRating(m.minRating)}): can't register alone, you'd need to add them in PlaybyPoint`);
    if (publicFit === "above-public-max") cautions.push(`Above the public maximum (${fmtRating(m.maxRating)}): can't register alone, you'd need to add them in PlaybyPoint`);

    const recent = p.lastVisit ? daysBetween(p.lastVisit, today) : null;
    const topReason =
      availability === "confirmed-this-week"
        ? "Free this slot this week"
        : availability === "recurring"
          ? `Usually free ${day} ${block}`
          : recent != null && recent <= 3
            ? recent <= 0
              ? "Played today"
              : `Played ${recent}d ago`
            : p.visits >= ctx.settings.regularVisits
              ? `Regular · ${p.visits} visits`
              : recent != null
                ? `Played ${recent}d ago`
                : "Rating fits";

    list.push({ player: p, rating, availability, score: round2(score), reasons, cautions, canInvite, invitesLast7, consent, publicFit, topReason });
  }
  list.sort((a, b) => b.score - a.score);
  return { list, excluded };
}

/**
 * Recruitment progress for one match (Prompt 009): realistic paying options,
 * not the size of the theoretical pool.
 */
export interface Recruitment {
  interested: number; // said yes to an invite for this match, not registered yet
  awaiting: number; // invite sent for this match, no answer
  availableUncontacted: number; // known free this slot (this week or usually), not invited yet
  unknownUncontacted: number; // compatible but availability unknown, not invited yet
  realistic: number; // interested + known-available, the figure staff escalation uses
}

export function recruitmentProgress(matchId: string, list: Candidate[], invitations: Invitation[]): Recruitment {
  const forMatch = invitations.filter((i) => i.matchId === matchId);
  const interested = forMatch.filter((i) => i.status === "interested").length;
  const awaiting = forMatch.filter((i) => i.status === "sent").length;
  const contacted = new Set(forMatch.filter((i) => i.status !== "drafted").map((i) => i.pbpId));
  const fresh = list.filter((c) => !contacted.has(c.player.pbpId) && c.canInvite && (c.publicFit ?? "ok") === "ok");
  const availableUncontacted = fresh.filter((c) => c.availability === "confirmed-this-week" || c.availability === "recurring").length;
  const unknownUncontacted = fresh.length - availableUncontacted;
  return { interested, awaiting, availableUncontacted, unknownUncontacted, realistic: interested + availableUncontacted };
}

/**
 * Staff fallback: any level (owner exception). Escalation now follows
 * realistic recruitment progress (interested players plus players known to be
 * free), so a large pool of unknown-availability names no longer hides the
 * need for staff close to start. Never assigns anyone.
 */
export function staffFallback(v: MatchView, roster: RosterPlayer[], knowledge: Record<string, PlayerKnowledge>, payingCandidates: number | Candidate[], invitations: Invitation[] = []) {
  const people = personIndex(knowledge);
  const staff = Object.values(knowledge)
    .filter((k) => k.staff?.value && !people.sameAny(k.pbpId, k.name, v.match.players))
    .map((k) => ({ pbpId: k.pbpId, name: k.name ?? roster.find((r) => r.pbpId === k.pbpId)?.name ?? `Player ${k.pbpId}` }));
  const progress: Recruitment = Array.isArray(payingCandidates)
    ? recruitmentProgress(v.match.id, payingCandidates, invitations)
    : { interested: 0, awaiting: 0, availableUncontacted: 0, unknownUncontacted: payingCandidates, realistic: 0 };
  const late = v.stage === "final-call" || v.stage === "three-hours";
  const recommend = v.missing > 0 && late && progress.realistic < v.missing;
  const headsUp = !recommend && v.missing > 0 && v.stage === "six-hours" && progress.realistic === 0;
  return {
    staff,
    recommend,
    headsUp,
    progress,
    note: recommend
      ? `${progress.realistic === 0 ? "No paying player has said yes or is known to be free" : `Only ${progress.realistic} paying player${progress.realistic === 1 ? " has" : "s have"} said yes or ${progress.realistic === 1 ? "is" : "are"} known to be free`} for ${v.missing} spot${v.missing === 1 ? "" : "s"}, this close to start. A staff member could save the game: check who's working and that the desk stays covered. Staff spots are comped.`
      : headsUp
        ? "No one interested or known to be free yet. Line up a staff option in case paying players don't come through."
        : "Staff are the fallback. Keep recruiting paying players first.",
    // Connecteam isn't connected yet, so who is working is unknown.
    workingKnown: false,
  };
}

/* ------------------------------------------------------------------ */
/* Risk of not filling (Prompt 011, requirement 13)                     */
/* ------------------------------------------------------------------ */

export type RiskLevel = "high" | "medium" | "low" | "none";
export interface MatchRisk {
  level: RiskLevel;
  reasons: string[];
}

/**
 * How likely a short game is to stay short, from facts only: time left, open
 * spots, realistic recruitment progress (said yes + known free) and the size
 * of the eligible pool. Deterministic and explained; no prediction model.
 */
export function matchRisk(v: MatchView, list: Candidate[], invitations: Invitation[]): MatchRisk {
  if (v.missing === 0 || v.stage === "started" || v.match.status === "cancelled") return { level: "none", reasons: [] };
  const prog = recruitmentProgress(v.match.id, list, invitations);
  const pool = list.filter((c) => c.canInvite && (c.publicFit ?? "ok") === "ok").length + prog.interested + prog.awaiting;
  const close = v.stage === "final-call" || v.stage === "three-hours" || v.stage === "six-hours";
  const soonish = v.stage === "morning" || v.stage === "day-before";
  const reasons: string[] = [];
  const short = `${v.missing} spot${v.missing === 1 ? "" : "s"} open`;
  if (v.window.overSpread) return { level: "high", reasons: ["Paying players already over 0.5 apart: needs your decision"] };
  if (pool < v.missing) {
    reasons.push(pool === 0 ? "No eligible paying players left to ask" : `Only ${pool} eligible paying player${pool === 1 ? "" : "s"} for ${short}`);
    return { level: "high", reasons };
  }
  if (close && prog.realistic < v.missing) {
    reasons.push(`${short}, ${STAGE_LABEL[v.stage].toLowerCase()}`, prog.realistic ? `Only ${prog.realistic} said yes or known free` : "Nobody has said yes or is known to be free");
    return { level: "high", reasons };
  }
  if (soonish && prog.realistic < v.missing && (v.missing >= 2 || pool < v.missing * 3)) {
    reasons.push(`${short} ${v.stage === "morning" ? "today" : "tomorrow"}`, pool < v.missing * 3 ? `Small pool (${pool} eligible)` : "Nobody known to be free yet");
    return { level: "medium", reasons };
  }
  if (v.recentLeave) return { level: "medium", reasons: [short, "A player left in the last 24 hours"] };
  if (v.stage === "later" && v.missing >= 3 && prog.realistic === 0) return { level: "medium", reasons: [`${short} later this week`, "Nobody known to be free yet"] };
  return { level: "low", reasons: [short, prog.realistic ? `${prog.realistic} said yes or known free` : `${pool} eligible to ask`] };
}

/* ------------------------------------------------------------------ */
/* Snapshot helpers: merge, freshness, busy map                        */
/* ------------------------------------------------------------------ */

export type Freshness = "fresh" | "recent" | "stale" | "none";

export function freshnessOf(retrievedAt: string | null | undefined, now: Date): { level: Freshness; ageMinutes: number | null; label: string } {
  if (!retrievedAt) return { level: "none", ageMinutes: null, label: "No data yet" };
  const age = Math.round((now.getTime() - new Date(retrievedAt).getTime()) / 60000);
  const label = age < 1 ? "just now" : age < 60 ? `${age} min ago` : age < 48 * 60 ? `${Math.round(age / 60)} h ago` : `${Math.round(age / 1440)} days ago`;
  if (age <= 30) return { level: "fresh", ageMinutes: age, label };
  if (age <= 6 * 60) return { level: "recent", ageMinutes: age, label };
  return { level: "stale", ageMinutes: age, label };
}

/**
 * Merge a new snapshot into the current one. A failed day never replaces a
 * good day; a failed roster never replaces a good roster. A wholly failed
 * snapshot is rejected (the old one stays).
 */
export function mergeSnapshot(prev: Snapshot | null, next: Snapshot): { snapshot: Snapshot; accepted: boolean; notes: string[] } {
  const notes: string[] = [];
  const goodDays = next.days.filter((d) => d.status !== "failed");
  if (next.status === "failed" || (goodDays.length === 0 && !next.roster?.players.length)) {
    notes.push("Refresh failed: kept the previous data.");
    return { snapshot: prev ?? next, accepted: false, notes };
  }
  if (!prev) return { snapshot: next, accepted: true, notes };
  const days = new Map(prev.days.map((d) => [d.date, d]));
  const matches = new Map(prev.matches.map((m) => [m.id, m]));
  for (const d of next.days) {
    if (d.status === "failed") {
      notes.push(`${d.date}: failed, kept older data`);
      continue;
    }
    days.set(d.date, d);
    // Replace that day's match details with the new ones.
    for (const [id, m] of matches) if (m.date === d.date) matches.delete(id);
  }
  for (const m of next.matches) matches.set(m.id, m);
  const roster = next.roster && next.roster.status !== "failed" && next.roster.players.length ? next.roster : prev.roster;
  if (next.roster && roster !== next.roster) notes.push("Player list refresh failed: kept the older list.");
  const revenue = next.revenue && next.revenue.status !== "failed" ? next.revenue : prev.revenue;
  return {
    snapshot: {
      ...next,
      days: [...days.values()].sort((a, b) => a.date.localeCompare(b.date)),
      matches: [...matches.values()],
      roster,
      revenue,
      range: { from: [prev.range.from, next.range.from].sort()[0], to: [prev.range.to, next.range.to].sort()[1] },
    },
    accepted: true,
    notes,
  };
}

/** Player id → booked intervals that day (from match details we have). */
export function busyMap(snap: Snapshot, date: string) {
  const map = new Map<number, { start: number; end: number }[]>();
  for (const m of snap.matches) {
    if (m.date !== date) continue;
    for (const p of m.players) {
      const arr = map.get(p.pbpId) ?? [];
      arr.push({ start: hhmmToMinutes(m.start), end: hhmmToMinutes(m.end) });
      map.set(p.pbpId, arr);
    }
  }
  return map;
}

/** Duplicate Game Matches (same court, date and start) seen in one snapshot. */
export function duplicateBookings(bookings: Booking[]): string[] {
  const ids = new Set<string>();
  const slots = new Set<string>();
  const dups: string[] = [];
  for (const b of bookings) {
    const key = `${b.date}|${b.court}|${b.start}`;
    if (ids.has(b.id) || slots.has(key)) dups.push(b.id);
    ids.add(b.id);
    slots.add(key);
  }
  return dups;
}

/* ------------------------------------------------------------------ */
/* Revenue                                                             */
/* ------------------------------------------------------------------ */

export interface RevenueView {
  target: number;
  monthToDate: number | null;
  basis: string | null;
  asOf: string | null;
  pct: number | null;
  remaining: number | null;
  daysLeft: number; // including today
  dailyPace: number | null;
  matchmaking: {
    recruitedSpots: number;
    recruitedRevenue: number; // pre-tax, confirmed outcomes only
    staffPreservedMatches: number;
    staffSpots: number;
    staffSpotsValue: number; // comped value (lost revenue) — not counted as revenue
    cancelled: number;
    potentialOpen: number; // pre-tax value of open spots in current data, NOT revenue
  };
}

export function daysInMonth(date: string): number {
  const [y, m] = date.split("-").map(Number);
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

export function revenueView(store: { settings: Settings; outcomes: MatchOutcome[]; snapshot: Snapshot | null }, openViews: MatchView[], now: Date): RevenueView {
  const today = vancouverToday(now);
  const month = today.slice(0, 7);
  const dim = daysInMonth(today);
  const dayNum = Number(today.slice(8, 10));
  const daysLeft = dim - dayNum + 1;
  let mtd: number | null = null;
  let basis: string | null = null;
  let asOf: string | null = null;
  const snapRev = store.snapshot?.revenue;
  const manual = store.settings.manualMonthToDate;
  const cands = [
    snapRev && snapRev.monthToDate != null && snapRev.retrievedAt.slice(0, 7) === month ? { v: snapRev.monthToDate, b: snapRev.basis, at: snapRev.retrievedAt } : null,
    manual && manual.enteredAt.slice(0, 7) === month ? { v: manual.value, b: manual.basis, at: manual.enteredAt } : null,
  ].filter(Boolean) as { v: number; b: string; at: string }[];
  if (cands.length) {
    const latest = cands.sort((a, b) => b.at.localeCompare(a.at))[0];
    mtd = latest.v;
    basis = latest.b;
    asOf = latest.at;
  }
  const target = store.settings.monthlyTarget;
  const remaining = mtd == null ? null : Math.max(0, round2(target - mtd));
  const monthOutcomes = store.outcomes.filter((o) => o.date.slice(0, 7) === month);
  let recruitedSpots = 0,
    recruitedRevenue = 0,
    staffPreservedMatches = 0,
    staffSpots = 0,
    staffSpotsValue = 0,
    cancelled = 0;
  for (const o of monthOutcomes) {
    // Each recruited spot is counted once, in one category only.
    recruitedSpots += o.recruitedSpots;
    recruitedRevenue += o.recruitedSpots * (o.pricePerPlayer ?? 0);
    staffSpots += o.staffSpots;
    staffSpotsValue += o.staffSpots * (o.pricePerPlayer ?? 0);
    if (o.kind === "filled-by-staff") staffPreservedMatches++;
    if (o.kind === "cancelled") cancelled++;
  }
  const potentialOpen = openViews.reduce((s, v) => s + (v.stage === "started" ? 0 : v.missing * (v.match.pricePerPlayer ?? 0)), 0);
  return {
    target,
    monthToDate: mtd,
    basis,
    asOf,
    pct: mtd == null ? null : round2((mtd / target) * 100),
    remaining,
    daysLeft,
    dailyPace: remaining == null ? null : round2(remaining / daysLeft),
    matchmaking: {
      recruitedSpots,
      recruitedRevenue: round2(recruitedRevenue),
      staffPreservedMatches,
      staffSpots,
      staffSpotsValue: round2(staffSpotsValue),
      cancelled,
      potentialOpen: round2(potentialOpen),
    },
  };
}

/** Infer an outcome from what the latest snapshot shows (owner confirms before it is recorded). */
export function suggestOutcome(m: MatchDetail, knowledge: Record<string, PlayerKnowledge>, invitations: Invitation[]): Omit<MatchOutcome, "recordedAt"> {
  const staffSpots = m.players.filter((p) => isStaff(p.pbpId, knowledge, p.name)).length;
  const invited = new Set(invitations.filter((i) => i.matchId === m.id && i.status !== "drafted").map((i) => i.pbpId));
  const recruitedSpots = m.players.filter((p) => invited.has(p.pbpId) && !isStaff(p.pbpId, knowledge, p.name)).length;
  let kind: MatchOutcome["kind"];
  if (m.status === "cancelled") kind = "cancelled";
  else if (m.players.length < m.capacity) kind = "played-short";
  else if (staffSpots > 0) kind = "filled-by-staff";
  else if (recruitedSpots > 0) kind = "filled-by-invitee";
  else kind = "filled-organically";
  return { matchId: m.id, date: m.date, start: m.start, kind, recruitedSpots, staffSpots, pricePerPlayer: m.pricePerPlayer };
}

/* ------------------------------------------------------------------ */
/* Assessment queue                                                    */
/* ------------------------------------------------------------------ */

export function assessmentQueue(roster: RosterPlayer[], knowledge: Record<string, PlayerKnowledge>, settings: Settings, now: Date) {
  const today = vancouverToday(now);
  return roster
    .filter((p) => {
      const r = effectiveRating(p.rating, knowledge[String(p.pbpId)], now);
      return r.status === "potentially-unassessed" || r.status === "missing" || r.status === "outdated";
    })
    .filter((p) => p.lastVisit && daysBetween(p.lastVisit, today) <= settings.activeDays * 3)
    .map((p) => {
      const ago = p.lastVisit ? daysBetween(p.lastVisit, today) : 999;
      const regular = p.visits >= settings.regularVisits;
      const active = ago <= settings.activeDays;
      return { player: p, regular, active, ago, priority: (regular ? 2 : 0) + (active ? 1 : 0) };
    })
    .sort((a, b) => b.priority - a.priority || b.player.visits - a.player.visits);
}

/* ------------------------------------------------------------------ */
/* Proposals: quiet periods and Sunday planning                        */
/* ------------------------------------------------------------------ */

export interface Proposal {
  id: string;
  date: string;
  start: string;
  end: string;
  court: string;
  kind: "demand-backed" | "speculative";
  band: { min: number; max: number } | null;
  players: { pbpId: number; name: string; rating: number }[];
  reasons: string[];
}

/** Free court windows of at least `minutes` inside opening hours, from the day's bookings. */
export function freeWindows(bookings: Booking[], courts: string[], date: string, settings: Settings, minutes: number, now?: Date) {
  const out: { court: string; start: number; end: number }[] = [];
  const nowMin = now && vancouverToday(now) === date ? vancouverMinutes(now) + 60 : 0;
  for (const court of courts) {
    const bs = bookings
      .filter((b) => b.court === court && b.status !== "cancelled")
      .map((b) => [hhmmToMinutes(b.start), hhmmToMinutes(b.end)] as [number, number])
      .sort((a, b) => a[0] - b[0]);
    let cursor = Math.max(settings.openHour * 60, Math.ceil(nowMin / 30) * 30);
    const close = settings.closeHour * 60;
    for (const [s, e] of [...bs, [close, close] as [number, number]]) {
      if (s - cursor >= minutes) out.push({ court, start: cursor, end: s });
      cursor = Math.max(cursor, e);
    }
  }
  return out;
}

/** Most common 0.5-wide band among active players (for speculative matches). */
export function popularBand(roster: RosterPlayer[], knowledge: Record<string, PlayerKnowledge>, settings: Settings, now: Date) {
  const today = vancouverToday(now);
  const counts = new Map<number, number>();
  for (const p of roster) {
    if (!p.lastVisit || daysBetween(p.lastVisit, today) > settings.activeDays) continue;
    const r = usableRating(effectiveRating(p.rating, knowledge[String(p.pbpId)], now));
    if (r == null) continue;
    const lo = Math.floor(r * 2) / 2;
    counts.set(lo, (counts.get(lo) ?? 0) + 1);
  }
  const best = [...counts.entries()].sort((a, b) => b[1] - a[1])[0];
  return best ? { min: best[0], max: best[0] + 0.5, players: best[1] } : null;
}

export function proposeMatches(snap: Snapshot, knowledge: Record<string, PlayerKnowledge>, settings: Settings, dates: string[], now: Date): Proposal[] {
  const roster = snap.roster?.players ?? [];
  const courts = [...new Set(snap.days.flatMap((d) => d.bookings.map((b) => b.court)))].filter((c) => /padel/i.test(c)).sort();
  const proposals: Proposal[] = [];
  const band = popularBand(roster, knowledge, settings, now);
  for (const date of dates) {
    const day = snap.days.find((d) => d.date === date);
    if (!day || day.status === "failed") continue;
    const wins = freeWindows(day.bookings, courts.length ? courts : ["Padel Court 1"], date, settings, settings.defaultMatchMinutes, now);
    // Cluster: one proposal per time window (first free court), to keep the list short.
    const used = new Set<string>();
    for (const w of wins) {
      for (let s = w.start; s + settings.defaultMatchMinutes <= w.end; s += settings.defaultMatchMinutes) {
        const start = minutesToHhmm(s);
        if (used.has(start)) continue;
        const end = minutesToHhmm(s + settings.defaultMatchMinutes);
        const wd = weekdayOf(date);
        const blk = timeBlockOf(start);
        // Demand-backed: players who said they're free then, grouped within 0.5.
        const avail = roster
          .filter((p) => {
            const k = knowledge[String(p.pbpId)];
            if (p.coach || !k || k.staff?.value || k.consent?.value === "no" || k.paused?.value) return false;
            return slotMatch(k.thisWeek?.value, wd, blk) || slotMatch(k.recurring?.value, wd, blk);
          })
          .map((p) => ({ item: p, rating: usableRating(effectiveRating(p.rating, knowledge[String(p.pbpId)], now)) ?? NaN, score: p.visits }))
          .filter((c) => Number.isFinite(c.rating));
        const groups = bestGroups([], avail, 4, 1);
        if (groups.length) {
          const g = groups[0];
          used.add(start);
          const rs = g.map((c) => c.rating);
          proposals.push({
            id: `p-${date}-${start}-${w.court}`,
            date,
            start,
            end,
            court: w.court,
            kind: "demand-backed",
            band: { min: Math.min(...rs), max: Math.max(...rs) },
            players: g.map((c) => ({ pbpId: c.item.pbpId, name: c.item.name, rating: c.rating })),
            reasons: ["Four players told you they're usually free then", `Ratings within ${fmtRating(Math.max(...rs) - Math.min(...rs))}`],
          });
        } else if (blk === "evening" || blk === "late" || blk === "afternoon" || blk === "morning") {
          used.add(start);
          proposals.push({
            id: `p-${date}-${start}-${w.court}`,
            date,
            start,
            end,
            court: w.court,
            kind: "speculative",
            band: band ? { min: band.min, max: band.max } : null,
            players: [],
            reasons: [
              "Court is free: a strategic open match could create demand",
              band ? `Most active players sit at ${fmtRating(band.min)}–${fmtRating(band.max)} (${band.players} players)` : "No rating data yet",
              "No confirmed players: speculative",
            ],
          });
        }
      }
    }
  }
  return proposals;
}
