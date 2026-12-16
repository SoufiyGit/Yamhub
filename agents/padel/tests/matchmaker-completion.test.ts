// Matchmaker functional completion (Prompt 011): risk, weekly habit, invite guards. Synthetic records only.
import { test } from "node:test";
import assert from "node:assert/strict";
import { analyzeMatch, candidatesFor, DEFAULT_SETTINGS, gamesInWeek, matchRisk, weekStart } from "../lib/engine.ts";
import { addDraft } from "../lib/invitations.ts";
import type { Invitation, MatchDetail, PlayerKnowledge, RosterPlayer } from "../lib/types.ts";

const NOW = new Date("2026-12-15T03:00:00Z"); // Mon 2026-12-14 8 PM Vancouver
const P = (pbpId: number, rating: number, extra: Partial<RosterPlayer> = {}): RosterPlayer => ({
  pbpId, name: `Test Player${pbpId}`, rating, visits: 12, firstVisit: "2026-01-01", lastVisit: "2026-12-10", lastVisitType: "Game match", member: false, coach: false, ...extra,
});
const match = (id: string, date: string, start: string, ids: number[], ratings: number[], extra: Partial<MatchDetail> = {}): MatchDetail => ({
  id, url: null, date, start, end: start.replace(/^(\d\d)/, (h) => String(Number(h) + 1).padStart(2, "0")), court: "Padel Court 1", capacity: 4,
  players: ids.map((pbpId, i) => ({ pbpId, name: `Existing ${pbpId}`, rating: ratings[i] })),
  minRating: 2.5, maxRating: 7, restricted: false, status: "open", pricePerPlayer: 36, taxPerPlayer: 1.8, hours: 1.5, activity: [], createdAt: null, ...extra,
});
const fact = <T>(value: T) => ({ value, source: "owner" as const, createdAt: "", updatedAt: "", verified: true });
const inv = (pbpId: number, matchId: string, status: Invitation["status"], sentAt: string | null): Invitation => ({
  id: `i-${pbpId}-${matchId}`, pbpId, matchId, purpose: "fill", draft: "x", status, createdAt: sentAt ?? "", sentAt, updatedAt: sentAt ?? "", registrationVerified: false,
});

const roster = [P(1, 3.4), P(2, 3.5), P(3, 3.6), P(4, 3.3), P(5, 3.5)];
const ctx = (extra: Record<string, unknown> = {}) => ({ roster, knowledge: {} as Record<string, PlayerKnowledge>, invitations: [] as Invitation[], busy: new Map(), settings: DEFAULT_SETTINGS, now: NOW, matches: [] as MatchDetail[], ...extra });

test("Week helpers: Monday start and games booked that week", () => {
  assert.equal(weekStart("2026-12-17"), "2026-12-14"); // Thursday → Monday
  assert.equal(weekStart("2026-12-14"), "2026-12-14");
  assert.equal(weekStart("2026-12-20"), "2026-12-14"); // Sunday belongs to the same week
  const ms = [match("a", "2026-12-15", "18:00", [1], [3.4]), match("b", "2026-12-19", "10:00", [1], [3.4]), match("c", "2026-12-22", "10:00", [1], [3.4])];
  assert.equal(gamesInWeek(1, "2026-12-17", ms), 2);
});

test("Weekly habit: a player already at their usual games this week is ranked lower and flagged", () => {
  const target = match("t", "2026-12-17", "19:00", [90, 91, 92], [3.5, 3.5, 3.4]);
  const other = [match("o1", "2026-12-15", "10:00", [2], [3.5]), match("o2", "2026-12-16", "10:00", [2], [3.5])];
  const v = analyzeMatch(target, {}, NOW);
  const base = candidatesFor(v, ctx({ matches: [target, ...other] }));
  const withHabit = candidatesFor(v, ctx({ matches: [target, ...other], knowledge: { "2": { pbpId: 2, notes: [], gamesPerWeek: fact(2) } } }));
  const c0 = base.list.find((c) => c.player.pbpId === 2)!;
  const c1 = withHabit.list.find((c) => c.player.pbpId === 2)!;
  assert.ok(c1.score < c0.score, "penalised");
  assert.ok(c1.cautions.some((x) => /usually plays 2/.test(x)));
  assert.ok(c0.reasons.some((x) => /Booked 2 other games/.test(x)));
});

test("Invite guard: an unanswered invite from the last 20 h blocks a second invite for another game", () => {
  const target = match("t", "2026-12-15", "19:00", [90, 91, 92], [3.5, 3.5, 3.4]);
  const elsewhere = match("e", "2026-12-16", "19:00", [93], [3.5]);
  const v = analyzeMatch(target, {}, NOW);
  const sent2hAgo = new Date(NOW.getTime() - 2 * 3600000).toISOString();
  const r = candidatesFor(v, ctx({ matches: [target, elsewhere], invitations: [inv(3, "e", "sent", sent2hAgo)] }));
  const c = r.list.find((x) => x.player.pbpId === 3)!;
  assert.equal(c.canInvite, false);
  assert.ok(c.cautions.some((x) => /Waiting on a reply/.test(x)));
  // After 20 h without a reply the guard lifts (the weekly cap still applies separately).
  const old = new Date(NOW.getTime() - 26 * 3600000).toISOString();
  const r2 = candidatesFor(v, ctx({ matches: [target, elsewhere], invitations: [inv(3, "e", "sent", old)] }));
  assert.equal(r2.list.find((x) => x.player.pbpId === 3)!.canInvite, true);
});

test("Duplicate guard: a declined player is never re-drafted for the same game; follow-ups to unanswered invites are allowed", () => {
  const list = [inv(4, "m1", "declined", NOW.toISOString()), inv(5, "m1", "sent", NOW.toISOString())];
  assert.ok(addDraft(list, { pbpId: 4, matchId: "m1", purpose: "fill", draft: "x" }, NOW).duplicate, "declined blocks");
  assert.ok(addDraft(list, { pbpId: 5, matchId: "m1", purpose: "fill", draft: "x" }, NOW).duplicate, "sent blocks a second fill");
  assert.equal(addDraft(list, { pbpId: 5, matchId: "m1", purpose: "follow-up", draft: "x" }, NOW).duplicate, null);
  assert.ok(addDraft(list, { pbpId: 4, matchId: "m1", purpose: "follow-up", draft: "x" }, NOW).duplicate, "no follow-up after a decline");
});

test("Risk: no eligible players → high; close to start with nobody free → high; tomorrow with a pool → medium or low", () => {
  const empty = analyzeMatch(match("x", "2026-12-15", "19:00", [90, 91, 92], [5.5, 5.5, 5.5]), {}, NOW);
  assert.equal(matchRisk(empty, candidatesFor(empty, ctx()).list, []).level, "high");

  const at = new Date("2026-12-16T00:30:00Z"); // Tue 5:30 PM, game at 7 PM (final call / 3 h)
  const soon = analyzeMatch(match("s", "2026-12-15", "19:00", [90, 91, 92], [3.5, 3.5, 3.4]), {}, at);
  const listSoon = candidatesFor(soon, ctx({ now: at })).list;
  const r = matchRisk(soon, listSoon, []);
  assert.equal(r.level, "high");
  assert.ok(r.reasons.some((x) => /Nobody has said yes/.test(x)));
  // One player said yes → realistic covers the single spot → no longer high.
  assert.notEqual(matchRisk(soon, listSoon, [inv(1, "s", "interested", at.toISOString())]).level, "high");

  const tmrw = analyzeMatch(match("t", "2026-12-15", "19:00", [90, 91], [3.5, 3.5]), {}, NOW);
  const lr = matchRisk(tmrw, candidatesFor(tmrw, ctx()).list, []);
  assert.equal(lr.level, "medium"); // 2 spots tomorrow, nobody known free yet

  const full = analyzeMatch(match("f", "2026-12-15", "19:00", [90, 91, 92, 93], [3.5, 3.5, 3.4, 3.5]), {}, NOW);
  assert.equal(matchRisk(full, [], []).level, "none");
});
