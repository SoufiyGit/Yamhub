// PADEL FVR Matchmaker engine: synthetic records only (no real players).
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  analyzeMatch,
  assessmentQueue,
  bestGroups,
  busyMap,
  candidatesFor,
  compatWindow,
  DEFAULT_SETTINGS,
  duplicateBookings,
  effectiveRating,
  freeWindows,
  freshnessOf,
  groupSpreadOk,
  mergeSnapshot,
  minutesUntil,
  prioritize,
  proposeMatches,
  revenueView,
  stageOf,
  shortlist,
  staffFallback,
  suggestOutcome,
  vancouverInstant,
  vancouverToday,
} from "../lib/engine.ts";
import { addDraft, draftInvitation, setStatus, verifyRegistrations } from "../lib/invitations.ts";
import { importSnapshot, emptyStore } from "../lib/store.ts";
import { parseTeaching } from "../lib/teach.ts";
import type { MatchDetail, PlayerKnowledge, RosterPlayer, Snapshot } from "../lib/types.ts";

// Monday 2026-12-14, 8:00 PM Vancouver (UTC-7 since B.C.'s 2026 change) = 03:00 UTC Tuesday.
const NOW = new Date("2026-12-15T03:00:00Z");
const TOMORROW = "2026-12-15";

const P = (pbpId: number, rating: number | null, extra: Partial<RosterPlayer> = {}): RosterPlayer => ({
  pbpId, name: `Test Player${pbpId}`, rating, visits: 12, firstVisit: "2026-01-01", lastVisit: "2026-12-10", lastVisitType: "Game match", member: false, coach: false, ...extra,
});

const match = (id: string, ratings: (number | null)[], extra: Partial<MatchDetail> = {}): MatchDetail => ({
  id, url: `https://example.test/${id}`, date: TOMORROW, start: "19:30", end: "21:00", court: "Padel Court 1", capacity: 4,
  players: ratings.map((r, i) => ({ pbpId: 9000 + i + id.length * 10, name: `Existing ${i}`, rating: r })),
  minRating: 2.5, maxRating: 7, restricted: false, status: "open", pricePerPlayer: 36, taxPerPlayer: 1.8, hours: 1.5, activity: [], createdAt: null, ...extra,
});

const roster: RosterPlayer[] = [P(1, 3.0), P(2, 3.2), P(3, 3.5), P(4, 3.6), P(5, 4.0), P(6, 4.5), P(7, 1.0), P(8, null), P(9, 3.4, { coach: true })];

const ctx = (extra: Partial<Parameters<typeof candidatesFor>[1]> = {}) => ({
  roster, knowledge: {} as Record<string, PlayerKnowledge>, invitations: [], busy: new Map(), settings: DEFAULT_SETTINGS, now: NOW, ...extra,
});

test("Vancouver local time: 7:30 PM tomorrow is 23.5 h after 8 PM today", () => {
  assert.equal(vancouverToday(NOW), "2026-12-14");
  assert.equal(vancouverInstant(TOMORROW, "19:30").toISOString(), "2026-12-16T02:30:00.000Z");
  assert.equal(minutesUntil(TOMORROW, "19:30", NOW), 23 * 60 + 30);
});

test("Date boundary: 11:30 PM Vancouver is still the same local day", () => {
  const late = new Date("2026-12-15T06:30:00Z"); // 11:30 PM Monday in Vancouver
  assert.equal(vancouverToday(late), "2026-12-14");
  assert.equal(stageOf("2026-12-15", "09:00", late), "day-before");
});

test("Stages follow the owner's cycle", () => {
  assert.equal(stageOf(TOMORROW, "19:30", NOW), "day-before");
  const t = new Date("2026-12-15T21:00:00Z"); // 2 PM Tuesday
  assert.equal(stageOf(TOMORROW, "19:30", t), "six-hours");
  assert.equal(stageOf(TOMORROW, "16:30", t), "three-hours");
  assert.equal(stageOf(TOMORROW, "14:45", t), "final-call");
  assert.equal(stageOf(TOMORROW, "13:00", t), "started");
});

test("Compatibility window: min = highest − 0.5, max = lowest + 0.5", () => {
  const w = compatWindow([3.5]);
  assert.deepEqual([w.min, w.max], [3.0, 4.0]);
  const w2 = compatWindow([3.2, 3.5]);
  assert.deepEqual([w2.min, w2.max], [3.0, 3.7]);
  assert.equal(w2.overSpread, false);
});

test("Decimal ratings are supported", () => {
  const w = compatWindow([4.353]);
  assert.equal(w.min, 3.85);
  assert.equal(w.max, 4.85);
});

test("Rating scale is clamped to 1–7", () => {
  assert.deepEqual([compatWindow([1.2]).min, compatWindow([6.8]).max], [1, 7]);
});

test("Existing spread above 0.5 is flagged, never silently widened", () => {
  const v = analyzeMatch(match("over", [3.0, 4.0]), {}, NOW);
  assert.equal(v.window.overSpread, true);
  assert.equal(candidatesFor(v, ctx()).list.length, 0, "nobody is recommended until reviewed");
  assert.ok(v.flags.some((f) => f.includes("management review")));
});

test("Restricted public range is also respected", () => {
  const w = compatWindow([3.5], { min: 3.4, max: 3.8, restricted: true });
  assert.deepEqual([w.min, w.max], [3.4, 3.8]);
});

test("Individually compatible but collectively incompatible candidates are not grouped", () => {
  // Existing 3.5: 3.0 and 4.0 each fit alone, but not together.
  const cands = [{ item: "A", rating: 3.0, score: 10 }, { item: "B", rating: 4.0, score: 10 }];
  assert.equal(bestGroups([3.5], cands, 2).length, 0);
  assert.equal(groupSpreadOk([3.5, 3.0, 4.0]), false);
  const ok = bestGroups([3.5], [...cands, { item: "C", rating: 3.4, score: 5 }], 2);
  assert.ok(ok.length > 0);
  for (const g of ok) assert.ok(groupSpreadOk([3.5, ...g.map((c) => c.rating)]));
});

test("Empty match: coherent groups of four within 0.5, not the whole public range", () => {
  const cands = [2.5, 2.8, 3.0, 3.0, 3.6, 3.9, 4.0, 4.1].map((r, i) => ({ item: i, rating: r, score: 1 }));
  const gs = bestGroups([], cands, 4, 5);
  assert.ok(gs.length >= 1);
  for (const g of gs) assert.ok(groupSpreadOk(g.map((c) => c.rating)), `group spread ok: ${g.map((c) => c.rating)}`);
});

test("One, two and three missing players", () => {
  for (const [ratings, missing] of [[[3.5, 3.5, 3.4], 1], [[3.5, 3.4], 2], [[3.5], 3]] as const) {
    const v = analyzeMatch(match(`m${missing}`, [...ratings]), {}, NOW);
    assert.equal(v.missing, missing);
  }
});

test("Full match has no priority", () => {
  const v = analyzeMatch(match("full", [3.5, 3.5, 3.4, 3.6]), {}, NOW);
  assert.equal(v.missing, 0);
  assert.equal(prioritize(v, 5).score, 0);
});

test("Priority: urgency and missing spots are explained", () => {
  const soon = analyzeMatch(match("soon", [3.5, 3.5, 3.4], { start: "21:30", end: "23:00", date: "2026-12-14" }), {}, NOW);
  const later = analyzeMatch(match("later", [3.5, 3.4]), {}, NOW);
  const ps = prioritize(soon, 3);
  const pl = prioritize(later, 3);
  assert.ok(ps.score > pl.score);
  assert.ok(ps.reasons.some((r) => r.includes("Under 3 hours") || r.includes("Final call") || r.includes("Under 6")));
  assert.ok(ps.reasons.some((r) => r.includes("CAD 36")));
});

test("Unassessed 1.0 and missing ratings are not treated as beginners", () => {
  assert.equal(effectiveRating(1.0).status, "potentially-unassessed");
  assert.equal(effectiveRating(null).status, "missing");
  const k: PlayerKnowledge = { pbpId: 7, notes: [], internalRating: { value: 3.5, source: "owner", createdAt: "", updatedAt: "", verified: true } };
  assert.equal(effectiveRating(1.0, k).status, "owner-confirmed");
  const v = analyzeMatch(match("low", [1.0]), {}, NOW);
  assert.equal(v.window.min, null, "an unassessed 1.0 doesn't anchor the window");
  assert.equal(v.window.unratedPlayers, 1);
});

test("Assessment queue: recently active regulars rated 1.0 first", () => {
  const q = assessmentQueue([P(7, 1.0, { visits: 30 }), P(8, null, { visits: 2 }), P(10, 1.0, { visits: 1, lastVisit: "2026-11-01" })], {}, DEFAULT_SETTINGS, NOW);
  assert.equal(q[0].player.pbpId, 7);
  assert.equal(q.length, 3);
});


test("Candidates fit the window, exclude coaches, unassessed and unrated players", () => {
  const v = analyzeMatch(match("c", [3.5]), {}, NOW);
  const { list, excluded } = candidatesFor(v, ctx());
  const ids = list.map((c) => c.player.pbpId).sort();
  assert.deepEqual(ids, [1, 2, 3, 4, 5]);
  assert.equal(excluded["coach account"], 1);
  assert.equal(excluded["rating needs assessment"], 1);
  assert.equal(excluded["no rating"], 1);
  assert.ok(list.every((c) => c.reasons.length && c.cautions.some((x) => x.includes("Availability unknown"))));
});

test("Opted-out and paused players are never recommended", () => {
  const knowledge: Record<string, PlayerKnowledge> = {
    "3": { pbpId: 3, notes: [], consent: { value: "no", source: "owner", createdAt: "", updatedAt: "", verified: true } },
    "4": { pbpId: 4, notes: [], paused: { value: true, source: "owner", createdAt: "", updatedAt: "", verified: true } },
  };
  const v = analyzeMatch(match("o", [3.5]), knowledge, NOW);
  const ids = candidatesFor(v, ctx({ knowledge })).list.map((c) => c.player.pbpId);
  assert.ok(!ids.includes(3) && !ids.includes(4));
});

test("Scheduling conflicts exclude a player", () => {
  const m = match("conf", [3.5]);
  const other = match("other", [3.2], { court: "Padel Court 2", start: "19:00", end: "20:30" });
  other.players = [{ pbpId: 2, name: "Test Player2", rating: 3.2 }];
  const snap = { matches: [m, other] } as Snapshot;
  const v = analyzeMatch(m, {}, NOW);
  const res = candidatesFor(v, ctx({ busy: busyMap(snap, TOMORROW) }));
  assert.ok(!res.list.some((c) => c.player.pbpId === 2));
  assert.equal(res.excluded["booked at an overlapping time"], 1);
});

test("Confirmed availability outranks unknown availability", () => {
  const knowledge: Record<string, PlayerKnowledge> = {
    "1": { pbpId: 1, notes: [], recurring: { value: [{ day: "tue", block: "evening" }], source: "player-form", createdAt: "", updatedAt: "", verified: true } },
  };
  const v = analyzeMatch(match("av", [3.4]), knowledge, NOW);
  const { list } = candidatesFor(v, ctx({ knowledge }));
  const c1 = list.find((c) => c.player.pbpId === 1)!;
  assert.equal(c1.availability, "recurring");
  assert.ok(list.filter((c) => c.availability === "unknown").every((c) => c.score < c1.score + 20));
});

test("Staff fill any level and are excluded from the paying spread", () => {
  const knowledge: Record<string, PlayerKnowledge> = { "9000": { pbpId: 9000, name: "Staff A", notes: [], staff: { value: true, source: "owner", createdAt: "", updatedAt: "", verified: true } } };
  const m = match("s", [6.0, 3.5]); // player ids 9010 (6.0 staff? no) — set ids explicitly
  m.players = [{ pbpId: 9000, name: "Staff A", rating: 6.0 }, { pbpId: 9001, name: "Payer", rating: 3.5 }];
  const v = analyzeMatch(m, knowledge, NOW);
  assert.equal(v.window.overSpread, false, "staff 6.0 doesn't break the 0.5 rule");
  assert.deepEqual([v.window.min, v.window.max], [3.0, 4.0]);
  assert.equal(v.staffInMatch, 1);
  const k2: Record<string, PlayerKnowledge> = { "77": { pbpId: 77, name: "Staff B", notes: [], staff: { value: true, source: "owner", createdAt: "", updatedAt: "", verified: true } } };
  const late = analyzeMatch(match("late", [3.5, 3.5, 3.4], { date: "2026-12-14", start: "21:30", end: "23:00" }), k2, NOW);
  const fb = staffFallback(late, roster, k2, 0);
  assert.equal(fb.recommend, true);
  assert.equal(fb.staff[0].name, "Staff B");
  assert.equal(staffFallback(analyzeMatch(match("early", [3.5]), k2, NOW), roster, k2, 0).recommend, false, "not recommended a day early");
});

test("Invitations: drafts are not sends; duplicates blocked; registration verified only by data", () => {
  const draft = draftInvitation({ purpose: "fill", name: "alex smith", match: { date: TOMORROW, start: "19:00", url: "https://example.test/x", missing: 1, level: "3.5 level" }, now: NOW });
  assert.match(draft, /^Hey Alex, we've got a 3.5 level game tomorrow at 7 PM and we're missing one player\. Would you be interested\?/);
  let { list } = addDraft([], { pbpId: 1, matchId: "m1", purpose: "fill", draft }, NOW);
  assert.equal(list[0].status, "drafted");
  assert.equal(list[0].sentAt, null);
  const again = addDraft(list, { pbpId: 1, matchId: "m1", purpose: "fill", draft }, NOW);
  assert.ok(again.duplicate);
  list = setStatus(list, list[0].id, "interested", NOW);
  assert.equal(list[0].registrationVerified, false, "interested is not registered");
  const m = match("m1", [3.5]);
  m.players.push({ pbpId: 1, name: "Test Player1", rating: 3.0 });
  const res = verifyRegistrations(list, [m], NOW);
  assert.equal(res.verified, 1);
  assert.equal(res.list[0].status, "registered");
});

test("A match that filled after the snapshot: outcome reflects the newer data", () => {
  const m = match("f", [3.5, 3.5, 3.4, 3.6]);
  assert.equal(suggestOutcome(m, {}, []).kind, "filled-organically");
});

test("Failed and partial refreshes never wipe valid data", () => {
  const good: Snapshot = { schema: 1, source: "synthetic", facility: "t", retrievedAt: "2026-12-14T20:00:00Z", range: { from: TOMORROW, to: TOMORROW }, status: "complete", errors: [], days: [{ date: TOMORROW, status: "complete", bookings: [] }], matches: [match("g", [3.5])] };
  const failed: Snapshot = { ...good, retrievedAt: "2026-12-14T21:00:00Z", status: "failed", days: [], matches: [] };
  const r1 = mergeSnapshot(good, failed);
  assert.equal(r1.accepted, false);
  assert.equal(r1.snapshot.matches.length, 1);
  const partial: Snapshot = { ...good, retrievedAt: "2026-12-14T21:00:00Z", status: "partial", days: [{ date: TOMORROW, status: "failed", bookings: [], error: "did not render" }, { date: "2026-12-16", status: "complete", bookings: [] }], matches: [] };
  const r2 = mergeSnapshot(good, partial);
  assert.equal(r2.accepted, true);
  assert.equal(r2.snapshot.matches.length, 1, "tomorrow's match kept because its refresh failed");
  assert.ok(r2.notes.some((n) => n.includes("failed")));
  const store = importSnapshot(emptyStore(), "not json");
  assert.equal(store.ok, false);
});

test("Stale data is labelled", () => {
  assert.equal(freshnessOf("2026-12-15T02:50:00Z", NOW).level, "fresh");
  assert.equal(freshnessOf("2026-12-14T23:00:00Z", NOW).level, "recent");
  assert.equal(freshnessOf("2026-12-13T03:00:00Z", NOW).level, "stale");
  assert.equal(freshnessOf(null, NOW).level, "none");
});

test("Duplicate bookings are detected", () => {
  const b = { id: "R1", kind: "game_match" as const, date: TOMORROW, start: "19:00", end: "20:30", court: "Padel Court 1", capacity: 4, count: 2, status: "open" };
  assert.deepEqual(duplicateBookings([b, { ...b }]), ["R1"]);
});

test("Variable pricing and revenue: actual vs potential, tax separate, no double counting", () => {
  const store = {
    settings: { ...DEFAULT_SETTINGS, manualMonthToDate: { value: 30000, enteredAt: "2026-12-14T20:00:00Z", basis: "Data Hub, cash basis, pre-tax" } },
    snapshot: null,
    outcomes: [
      { matchId: "a", date: "2026-12-10", start: "19:00", kind: "filled-by-invitee" as const, recruitedSpots: 2, staffSpots: 0, pricePerPlayer: 36, recordedAt: "" },
      { matchId: "b", date: "2026-12-11", start: "09:00", kind: "filled-by-staff" as const, recruitedSpots: 1, staffSpots: 1, pricePerPlayer: 30, recordedAt: "" },
      { matchId: "c", date: "2026-11-30", start: "09:00", kind: "filled-by-invitee" as const, recruitedSpots: 4, staffSpots: 0, pricePerPlayer: 36, recordedAt: "" },
    ],
  };
  const open = [analyzeMatch(match("o1", [3.5, 3.5], { pricePerPlayer: 30 }), {}, NOW)];
  const r = revenueView(store, open, NOW);
  assert.equal(r.monthToDate, 30000);
  assert.equal(r.pct, 50);
  assert.equal(r.remaining, 30000);
  assert.equal(r.daysLeft, 18); // Dec 14..31
  assert.equal(r.dailyPace, 1666.67);
  assert.equal(r.matchmaking.recruitedSpots, 3, "November outcome not counted");
  assert.equal(r.matchmaking.recruitedRevenue, 102);
  assert.equal(r.matchmaking.staffSpotsValue, 30);
  assert.equal(r.matchmaking.staffPreservedMatches, 1);
  assert.equal(r.matchmaking.potentialOpen, 60, "potential uses each match's own price");
});

test("Revenue unavailable is shown as unknown, not zero", () => {
  const r = revenueView({ settings: DEFAULT_SETTINGS, snapshot: null, outcomes: [] }, [], NOW);
  assert.equal(r.monthToDate, null);
  assert.equal(r.dailyPace, null);
});

test("Quiet-period proposals: speculative vs demand-backed", () => {
  const knowledge: Record<string, PlayerKnowledge> = {};
  for (const id of [1, 2, 3, 4, 11]) knowledge[id] = { pbpId: id, notes: [], recurring: { value: [{ day: "tue", block: "morning" }], source: "player-form", createdAt: "", updatedAt: "", verified: true } };
  const snap: Snapshot = {
    schema: 1, source: "synthetic", facility: "t", retrievedAt: NOW.toISOString(), range: { from: TOMORROW, to: TOMORROW }, status: "complete", errors: [],
    days: [{ date: TOMORROW, status: "complete", bookings: [{ id: "x", kind: "reservation", date: TOMORROW, start: "07:00", end: "23:00", court: "Padel Court 2", capacity: 4, count: 4, status: "booked" }, { id: "y", kind: "reservation", date: TOMORROW, start: "11:00", end: "23:00", court: "Padel Court 1", capacity: 4, count: 4, status: "booked" }] }],
    matches: [], roster: { retrievedAt: NOW.toISOString(), status: "complete", pagesRead: 1, pagesTotal: 1, lookbackDays: 90, players: [...roster, P(11, 3.3)] },
  };
  const wins = freeWindows(snap.days[0].bookings, ["Padel Court 1", "Padel Court 2"], TOMORROW, DEFAULT_SETTINGS, 90);
  assert.deepEqual(wins, [{ court: "Padel Court 1", start: 420, end: 660 }]);
  const props = proposeMatches(snap, knowledge, DEFAULT_SETTINGS, [TOMORROW], NOW);
  assert.ok(props.length >= 1);
  const db = props.find((p) => p.kind === "demand-backed");
  assert.ok(db, "four players free Tuesday mornings within 0.5");
  assert.ok(groupSpreadOk(db!.players.map((p) => p.rating)));
  assert.ok(props.every((p) => p.kind === "demand-backed" ? p.players.length === 4 : p.players.length === 0));
});

test("Plain-language teaching extracts facts and keeps the note", () => {
  const r = [P(1, 3.0, { name: "Alex Morgan" }), P(2, 3.0, { name: "Sam Lee" })];
  const t = parseTeaching("Alex is normally available on Wednesday evenings, prefers competitive games and wants to play twice a week", r);
  assert.equal(t.pbpId, 1);
  assert.deepEqual(t.recurring, [{ day: "wed", block: "evening" }]);
  assert.equal(t.gamesPerWeek, 2);
  assert.ok(t.note.includes("competitive"));
  assert.equal(parseTeaching("Sam is staff", r).staff, true);
  assert.equal(parseTeaching("rate Sam 3.5", r).rating, 3.5);
  assert.equal(parseTeaching("Chris opted out", r).pbpId, null);
});

test("Google Form responses become player-form facts", async () => {
  const { parseFormResponses } = await import("../lib/teach.ts");
  const csv = 'Timestamp,Your name,Email you use in PlaybyPoint,Your current padel rating (NPRP),When do you usually like to play? [Monday],When do you usually like to play? [Wednesday],How many games a week would you like?,Interested in last-minute games (same day)?,Best way to reach you,Invitations\n2026-12-20 10:00,Alex Morgan,a@example.test,3.5,"Evening (5–9), Late (after 9)",Morning (before 11),2,Yes,WhatsApp,"Yes, PADEL FVR can send me personal invitations"\n';
  const r = parseFormResponses(csv, [P(1, 3.0, { name: "Alex Morgan" })]);
  assert.equal(r.length, 1);
  assert.equal(r[0].pbpId, 1);
  assert.deepEqual(r[0].recurring, [{ day: "mon", block: "evening" }, { day: "mon", block: "late" }, { day: "wed", block: "morning" }]);
  assert.equal(r[0].gamesPerWeek, 2);
  assert.equal(r[0].consent, true);
  assert.equal(r[0].channel, "whatsapp");
});

/* ---------------- Prompt 008: edge cases and shortlist ---------------- */
const staffK = (id: number): PlayerKnowledge => ({ pbpId: id, name: `Staff ${id}`, notes: [], staff: { value: true, source: "owner", createdAt: "", updatedAt: "", verified: true } });
const withIds = (m: MatchDetail, ids: number[]) => ({ ...m, players: m.players.map((p, i) => ({ ...p, pbpId: ids[i] })) });

test("P8: several staff in a match are all left out of the 0.5 window", () => {
  const m = withIds(match("ms", [4.5, 2.0, 3.2]), [501, 502, 503]);
  const v = analyzeMatch(m, { "501": staffK(501), "502": staffK(502) }, NOW);
  assert.equal(v.window.overSpread, false);
  assert.equal(v.window.min, 2.7);
  assert.equal(v.window.max, 3.7);
  assert.equal(v.staffInMatch, 2);
});

test("P8: a match with only staff accepts any level, and suggested groups stay within 0.5", () => {
  const m = withIds(match("os", [5.0]), [601]);
  const v = analyzeMatch(m, { "601": staffK(601) }, NOW);
  assert.equal(v.window.min, null);
  const { list } = candidatesFor(v, ctx());
  const groups = bestGroups(v.window.anchors, list.map((c) => ({ item: c, rating: c.rating.value!, score: c.score })), 3, 3);
  assert.ok(groups.length > 0);
  for (const g of groups) {
    const rs = g.map((x) => x.rating);
    assert.ok(Math.max(...rs) - Math.min(...rs) <= 0.5 + 1e-9);
  }
});

test("P8: a free (member-plan) player is not treated as staff", () => {
  const m = match("fr", [4.5, 3.0]);
  m.players[0] = { ...m.players[0], free: true } as MatchDetail["players"][number];
  assert.equal(analyzeMatch(m, {}, NOW).window.overSpread, true);
});

test("P8: no duplicate recruitment across overlapping matches", () => {
  const a = match("A", [3.4], { start: "19:30", end: "21:00" });
  const b = match("B", [3.4], { start: "20:00", end: "21:30" });
  const c = match("C", [3.4], { start: "21:30", end: "23:00" });
  const inv = [{ id: "i1", pbpId: 3, name: "Test Player3", matchId: "A", purpose: "fill", status: "sent", draft: "", createdAt: NOW.toISOString(), sentAt: NOW.toISOString(), statusAt: NOW.toISOString() }] as unknown as Parameters<typeof candidatesFor>[1]["invitations"];
  const cx = ctx({ invitations: inv, matches: [a, b, c] });
  assert.ok(!candidatesFor(analyzeMatch(b, {}, NOW), cx).list.some((x) => x.player.pbpId === 3));
  const later = candidatesFor(analyzeMatch(c, {}, NOW), cx).list.find((x) => x.player.pbpId === 3);
  assert.ok(later, "free again after the first game ends");
  assert.ok(later!.cautions.some((x) => /open invite/.test(x)));
});

test("P8: the shortlist trims the view, never the pool, and skips players at their limit", () => {
  const big = Array.from({ length: 30 }, (_, i) => P(100 + i, 3.2 + (i % 6) * 0.1));
  const v = analyzeMatch(match("sl", [3.5]), {}, NOW);
  const { list } = candidatesFor(v, ctx({ roster: big }));
  assert.equal(list.length, 30);
  assert.equal(shortlist(list, 8).length, 8);
  assert.equal(shortlist(list, 8)[0], list[0]);
  const capped = list.map((x, i) => (i === 0 ? { ...x, canInvite: false } : x));
  assert.notEqual(shortlist(capped, 8)[0], capped[0]);
  assert.equal(DEFAULT_SETTINGS.shortlistSize, 8);
});

test("P8: no recorded consent is never treated as approved outreach", () => {
  const v = analyzeMatch(match("cn", [3.5]), {}, NOW);
  const c = candidatesFor(v, ctx()).list[0];
  assert.equal(c.consent, "unknown");
  assert.ok(c.cautions.some((x) => /consent/.test(x)));
});

