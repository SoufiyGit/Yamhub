/**
 * PADEL FVR Match Filler: the send gate and the send log.
 *
 *   check  --state <dir> --pbp <id> --match <id|none> [--purpose fill|event] [--now ISO]
 *          Exit 0 and prints {ok:true} if this message may go out now; exit 3 with the reason if not.
 *          Run it right before every send.
 *   sent   --state <dir> --pbp <id> --match <id|none> --purpose fill|event --message <text> [--name <name>]
 *          Logs a message that went out (run it right after sending).
 *   status --state <dir> --id <inviteId> --status interested|declined|no-response|opted-out
 *          Records what Yus told you a player said.
 *
 * The state folder is private (home desktop only, never in Git).
 */
import { existsSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { setStatus } from "./lib/invitations.ts";
import { gate, sentRecord } from "./core.ts";
import { loadState } from "./plan.ts";
import type { InvitePurpose, InviteStatus } from "./lib/types.ts";

export { gate } from "./core.ts";

if (import.meta.url === `file://${process.argv[1]}`) {
  const cmd = process.argv[2];
  const arg = (n: string) => { const i = process.argv.indexOf("--" + n); return i > 0 ? process.argv[i + 1] : undefined; };
  const dir = arg("state");
  if (!dir || !["check", "sent", "status"].includes(cmd)) {
    console.error("Usage: record.ts check|sent|status --state <dir> ...");
    process.exit(2);
  }
  const now = arg("now") ? new Date(arg("now")!) : new Date();
  const state = loadState(dir);
  const file = join(dir, "invites.json");
  const out = (o: unknown, code = 0) => { console.log(JSON.stringify(o)); process.exit(code); };
  if (cmd === "status") {
    const id = arg("id"), st = arg("status") as InviteStatus;
    if (!id || !["interested", "declined", "no-response", "opted-out"].includes(st)) out({ ok: false, reason: "need --id and a valid --status" }, 2);
    if (!state.invites.some((i) => i.id === id)) out({ ok: false, reason: "no invite with that id" }, 3);
    writeFileSync(file, JSON.stringify(setStatus(state.invites, id!, st, now), null, 1));
    out({ ok: true });
  }
  const pbpId = Number(arg("pbp"));
  const m = arg("match");
  const matchId = !m || m === "none" ? null : m;
  const purpose = (arg("purpose") ?? "fill") as InvitePurpose;
  if (!Number.isFinite(pbpId)) out({ ok: false, reason: "need --pbp <PlaybyPoint player id>" }, 2);
  const consentNo = state.knowledge[String(pbpId)]?.consent?.value === "no";
  const g = gate(state.invites, state.settings, consentNo, pbpId, matchId, purpose, now);
  if (cmd === "check") out(g, g.ok ? 0 : 3);
  // sent: log it even if the gate would now refuse (the message already went out), but say so.
  const message = arg("message") ?? "";
  const added = sentRecord(state.invites, { pbpId, matchId, purpose, message }, now);
  if (!existsSync(dir)) out({ ok: false, reason: "state folder missing" }, 2);
  writeFileSync(file, JSON.stringify([...state.invites, added], null, 1));
  out({ ok: true, id: added.id, warning: g.ok ? undefined : "Logged, but the gate would have refused: " + g.reason });
}
