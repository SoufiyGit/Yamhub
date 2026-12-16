/**
 * PADEL FVR Match Filler: build the fill plan from a PlaybyPoint snapshot (command line).
 *
 *   node --experimental-strip-types agents/padel/plan.ts --snapshot <file> --state <dir> [--now <ISO>]
 *
 * <dir> is a private state folder (never in Git): knowledge.json, invites.json, settings.json.
 * The same logic runs in Chrome from tools/yamhub-planner.js, with state kept in the Yamhub app.
 * Prints the plan as JSON. Marks sent invites registered when the snapshot shows the player in the game.
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { buildPlan, withDefaults, type AgentSettings, type AgentState } from "./core.ts";
import type { Invitation, PlayerKnowledge } from "./lib/types.ts";

export { AGENT_DEFAULTS, buildPlan } from "./core.ts";

function readJson<T>(path: string, fallback: T): T {
  if (!existsSync(path)) return fallback;
  return JSON.parse(readFileSync(path, "utf8")) as T;
}

export function loadState(dir: string): AgentState {
  return {
    knowledge: readJson<Record<string, PlayerKnowledge>>(join(dir, "knowledge.json"), {}),
    invites: readJson<Invitation[]>(join(dir, "invites.json"), []),
    settings: withDefaults(readJson<Partial<AgentSettings>>(join(dir, "settings.json"), {})),
  };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const arg = (n: string) => { const i = process.argv.indexOf("--" + n); return i > 0 ? process.argv[i + 1] : undefined; };
  const snapPath = arg("snapshot"), dir = arg("state");
  if (!snapPath || !dir) {
    console.error("Usage: plan.ts --snapshot <file> --state <private dir> [--now <ISO>]");
    process.exit(2);
  }
  const now = arg("now") ? new Date(arg("now")!) : new Date();
  const { plan, invites } = buildPlan(readFileSync(snapPath, "utf8"), loadState(dir), now);
  if (plan.registeredSinceLastRun) writeFileSync(join(dir, "invites.json"), JSON.stringify(invites, null, 1));
  console.log(JSON.stringify(plan, null, 1));
}
