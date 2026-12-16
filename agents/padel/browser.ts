/**
 * The Match Filler planner inside the PlaybyPoint tab (bundled to tools/yamhub-planner.js).
 * Inject pbp-collector.js first, then this file. Every function returns a short result
 * (page tools only pass back about 1 KB); big results are kept on window and shown with yamhubShow().
 *
 *   yamhubState({ knowledge, invites, settings, roster })   load state read from the Yamhub app (invites: last 8 days;
 *                                                  roster: padel/roster doc or its players, used when the snapshot has none)
 *   yamhubPlan()                                    plan from window.__yamhubSnapshot → window.__yamhubPlan
 *   yamhubGate(pbpId, matchId, purpose?)            {ok, reason}: may this message go out now?
 *   yamhubSent(pbpId, matchId, purpose, message)    log a sent message → the invite record to save in the app
 */
import { buildPlan, gate, sentRecord, withDefaults, type AgentState } from "./core.ts";
import type { InvitePurpose } from "./lib/types.ts";

type W = typeof globalThis & Record<string, any>;
const w = globalThis as W;
let state: AgentState = { knowledge: {}, invites: [], settings: withDefaults() };

type RosterIn = AgentState["roster"] | { players?: AgentState["roster"] } | null;
w.yamhubState = (s: Partial<{ knowledge: AgentState["knowledge"]; invites: AgentState["invites"]; settings: Partial<AgentState["settings"]>; roster: RosterIn }> = {}) => {
  const r = s.roster;
  const roster = Array.isArray(r) ? r : r && Array.isArray(r.players) ? r.players : undefined;
  state = { knowledge: s.knowledge ?? {}, invites: s.invites ?? [], settings: withDefaults(s.settings ?? {}), roster };
  return `State loaded: ${Object.keys(state.knowledge).length} players known, ${state.invites.length} recent invites, ${roster ? roster.length : 0} saved roster players.`;
};

w.yamhubPlan = (now?: string) => {
  if (!w.__yamhubSnapshot) return "No snapshot: run yamhubCollect first.";
  const { plan, invites } = buildPlan(w.__yamhubSnapshot, state, now ? new Date(now) : new Date());
  state.invites = invites;
  w.__yamhubPlan = plan;
  const registered = invites.filter((i) => i.status === "registered" && i.registrationVerified);
  w.__yamhubRegistered = registered.map((i) => ({ id: i.id, status: i.status, registrationVerified: true, updatedAt: i.updatedAt }));
  const toSend = plan.games.reduce((n, g) => n + g.sendNow.length, 0);
  if (!plan.rosterSize) return `No player list: run yamhubCollect with roster: true, or pass padel/roster to yamhubState({ roster }). ${plan.games.length} short games, nobody to message.`;
  return `${plan.games.length} short games, ${toSend} players to message now, ${plan.limits.leftToday} sends left today, ${plan.registeredSinceLastRun} invited players registered since last run. Read it with yamhubShow(window.__yamhubPlan).`;
};

w.yamhubGate = (pbpId: number, matchId: string | null, purpose: InvitePurpose = "fill") => {
  const consentNo = state.knowledge[String(pbpId)]?.consent?.value === "no";
  return gate(state.invites, state.settings, consentNo, Number(pbpId), matchId, purpose, new Date());
};

w.yamhubSent = (pbpId: number, matchId: string | null, purpose: InvitePurpose, message: string) => {
  const rec = sentRecord(state.invites, { pbpId: Number(pbpId), matchId, purpose, message }, new Date());
  state.invites.push(rec);
  return rec;
};
