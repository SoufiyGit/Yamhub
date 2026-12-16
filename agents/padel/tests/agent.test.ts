// Match Filler plan + send gate. Synthetic records only (no real players).
import { test } from "node:test";
import assert from "node:assert/strict";
import { buildPlan, AGENT_DEFAULTS } from "../plan.ts";
import { gate } from "../record.ts";
import { DEFAULT_SETTINGS } from "../lib/engine.ts";
import type { Invitation, MatchDetail, RosterPlayer } from "../lib/types.ts";

// Monday 2026-12-14, 10:00 AM Vancouver (UTC-7) = 17:00 UTC.
const NOW = new Date("2026-12-14T17:00:00Z");
const P = (pbpId: number, rating: number, extra: Partial<RosterPlayer> = {}): RosterPlayer => ({
  pbpId, name: `Test Player${pbpId}`, rating, visits: 12, firstVisit: "2026-01-01", lastVisit: "2026-12-10", lastVisitType: "Game match", member: false, coach: false, ...extra,
});
const match = (id: string, ratings: number[], start = "19:30"): MatchDetail => ({
  id, url: `https://example.test/${id}`, date: "2026-12-14", start, end: "21:00", court: "Padel Court 1", capacity: 4,
  players: ratings.map((r, i) => ({ pbpId: 900 + i, name: `Existing ${i}`, rating: r })),
  minRating: 2.5, maxRating: 7, restricted: false, status: "open", pricePerPlayer: 36, taxPerPlayer: 1.8, hours: 1.5, activity: [], createdAt: null,
});
const snapshot = (matches: MatchDetail[]) => JSON.stringify({
  schema: 1, source: "synthetic", facility: "test", retrievedAt: NOW.toISOString(), range: { from: "2026-12-14", to: "2026-12-15" },
  status: "complete", errors: [], days: [], matches,
  roster: { retrievedAt: NOW.toISOString(), status: "complete", pagesRead: 1, pagesTotal: 1, lookbackDays: 90, players: [P(1, 3.0), P(2, 3.2), P(3, 3.4), P(4, 4.5), P(5, 3.3), P(6, 3.1)] },
});
const settings = { ...DEFAULT_SETTINGS, ...AGENT_DEFAULTS };
const state = (invites: Invitation[] = []) => ({ knowledge: {}, invites, settings });
const sent = (pbpId: number, matchId: string | null, hoursAgo: number, status: Invitation["status"] = "sent"): Invitation => {
  const t = new Date(NOW.getTime() - hoursAgo * 3600e3).toISOString();
  return { id: `i${pbpId}${matchId}${hoursAgo}`, pbpId, matchId, purpose: "fill", draft: "", status, createdAt: t, sentAt: t, updatedAt: t, registrationVerified: false };
};

test("plan: asks only players within 0.5 of the paying group, most urgent game first", () => {
  const { plan } = buildPlan(snapshot([match("late", [3.2, 3.3], "13:00"), match("full", [3, 3, 3, 3])]), state(), NOW);
  assert.equal(plan.games.length, 1, "full game is skipped");
  const g = plan.games[0];
  assert.equal(g.missing, 2);
  assert.ok(g.sendNow.length > 0 && g.sendNow.length <= 2 * AGENT_DEFAULTS.perSpotLate);
  for (const c of g.sendNow) assert.ok(c.rating! >= 2.8 && c.rating! <= 3.8, `rating ${c.rating} outside the window`);
  assert.ok(!g.sendNow.some((c) => c.pbpId === 4), "4.5 player is never asked into a 3.2 game");
});

test("plan: a wave already out is not sent again; a registered invite is verified", () => {
  const m = match("g1", [3.2, 3.3], "13:00");
  const awaiting = [sent(1, "g1", 1), sent(2, "g1", 1), sent(3, "g1", 1), sent(5, "g1", 1), sent(6, "g1", 1), sent(7, "g1", 1)];
  const { plan } = buildPlan(snapshot([m]), state(awaiting), NOW);
  assert.equal(plan.games[0].sendNow.length, 0, "6 asked for 2 spots: wait for replies");
  m.players.push({ pbpId: 1, name: "Test Player1", rating: 3.0 });
  const r = buildPlan(snapshot([m]), state([sent(1, "g1", 3)]), NOW);
  assert.equal(r.plan.registeredSinceLastRun, 1);
  assert.equal(r.invites[0].status, "registered");
});

test("gate: quiet hours, daily cap, weekly cap, 2-hour gap, same game twice, opt-out", () => {
  const night = new Date("2026-12-15T06:00:00Z"); // 11 PM Vancouver
  assert.match(gate([], settings, false, 1, "g", "fill", night).reason!, /Quiet hours/);
  assert.equal(gate([], settings, false, 1, "g", "fill", NOW).ok, true);
  const many = Array.from({ length: AGENT_DEFAULTS.dailySendCap }, (_, i) => sent(100 + i, "x", 0.5));
  assert.match(gate(many, settings, false, 1, "g", "fill", NOW).reason!, /Daily cap/);
  const week = [sent(1, "a", 30), sent(1, "b", 50), sent(1, "c", 70)];
  assert.match(gate(week, settings, false, 1, "g", "fill", NOW).reason!, /invites this week/);
  assert.match(gate([sent(1, "a", 1)], settings, false, 1, "g", "fill", NOW).reason!, /2 hours/);
  assert.match(gate([sent(1, "g", 5, "declined")], settings, false, 1, "g", "fill", NOW).reason!, /Already invited/);
  assert.match(gate([], settings, true, 1, "g", "fill", NOW).reason!, /opted out/);
});

test("plan: a player already in the game under a second account is not asked", () => {
  const m = match("dup", [3.2, 3.3], "13:00");
  m.players.push({ pbpId: 3001, name: "Test Player2", rating: null }); // same name as roster player 2
  const { plan } = buildPlan(snapshot([m]), state(), NOW);
  const g = plan.games[0];
  assert.ok(!g.sendNow.some((c) => c.pbpId === 2), "same full name, other account: skipped");
  assert.equal(g.excluded["already in this game under another account"], 1);
  // Linked with sameAs in knowledge, even with a different name.
  const m2 = match("dup2", [3.2, 3.3], "13:00");
  m2.players.push({ pbpId: 3002, name: "TP Three", rating: null });
  const knowledge = { "3": { pbpId: 3, sameAs: [3002], notes: [] } };
  const r = buildPlan(snapshot([m2]), { ...state(), knowledge }, NOW);
  assert.ok(!r.plan.games[0].sendNow.some((c) => c.pbpId === 3));
});

test("plan: a staff member's second account is never asked as a paying player", () => {
  const knowledge = { "7001": { pbpId: 7001, name: "Test Player5", staff: { value: true, source: "owner" as const, createdAt: NOW.toISOString(), updatedAt: NOW.toISOString(), verified: true }, notes: [] } };
  const { plan } = buildPlan(snapshot([match("st", [3.2, 3.3], "13:00")]), { ...state(), knowledge }, NOW);
  assert.ok(!plan.games[0].sendNow.some((c) => c.pbpId === 5));
});

test("plan: uses the saved roster when the snapshot has none, and keeps the level out of messages", () => {
  const snap = JSON.parse(snapshot([match("nr", [3.2, 3.3], "13:00")]));
  const players = snap.roster.players;
  delete snap.roster;
  const empty = buildPlan(snap, state(), NOW).plan;
  assert.equal(empty.rosterSize, 0);
  assert.equal(empty.games[0].sendNow.length, 0);
  const { plan } = buildPlan(snap, { ...state(), roster: players }, NOW);
  assert.equal(plan.rosterSource, "saved padel/roster");
  assert.ok(plan.games[0].sendNow.length > 0);
  assert.equal("level" in plan.games[0], false);
});
