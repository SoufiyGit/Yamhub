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
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { addDraft, setStatus } from "./lib/invitations.ts";
import { loadState } from "./plan.ts";
import type { Invitation, InvitePurpose, InviteStatus } from "./lib/types.ts";

const vanDay = (d: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Vancouver" }).format(d);
const vanHHMM = (d: Date) => new Intl.DateTimeFormat("en-GB", { timeZone: "America/Vancouver", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(d);

export function gate(invites: Invitation[], s: ReturnType<typeof loadState>["settings"], knowledgeConsentNo: boolean, pbpId: number, matchId: string | null, purpose: InvitePurpose, now: Date): { ok: boolean; reason?: string } {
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
  const { list } = addDraft(state.invites, { pbpId, matchId, purpose, draft: message }, now);
  const added = list[list.length - 1];
  const logged = list.length > state.invites.length ? setStatus(list, added.id, "sent", now) : state.invites;
  if (!existsSync(dir)) out({ ok: false, reason: "state folder missing" }, 2);
  writeFileSync(file, JSON.stringify(logged, null, 1));
  out({ ok: true, id: added.id, warning: g.ok ? undefined : "Logged, but the gate would have refused: " + g.reason });
}
