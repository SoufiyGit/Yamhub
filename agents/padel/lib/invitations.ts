/**
 * Invitation drafts and tracking. Deterministic templates, written to sound
 * like the club texting a player it knows. Nothing here sends anything:
 * a draft only becomes "sent" when the owner marks it so.
 */
import { fmtRating, vancouverToday, addDays } from "./engine.ts";
import type { Invitation, InvitePurpose, InviteStatus, MatchDetail } from "./types.ts";

export function firstName(full: string): string {
  return (full.trim().split(/\s+/)[0] ?? "").replace(/^./, (c) => c.toUpperCase());
}

export function friendlyTime(hhmm: string): string {
  const [h, m] = hhmm.split(":").map(Number);
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}${m ? `:${String(m).padStart(2, "0")}` : ""} ${h < 12 ? "AM" : "PM"}`;
}

export function friendlyDay(date: string, now: Date): string {
  const today = vancouverToday(now);
  if (date === today) return "today";
  if (date === addDays(today, 1)) return "tomorrow";
  const [y, m, d] = date.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en-CA", { weekday: "long", timeZone: "UTC" });
}

/** "a 3.5 game" from the paying players' ratings, or the window. */
export function levelPhrase(anchors: number[], window: { min: number | null; max: number | null }): string {
  if (anchors.length) {
    const avg = anchors.reduce((a, b) => a + b, 0) / anchors.length;
    return `${fmtRating(Math.round(avg * 2) / 2)} level`;
  }
  if (window.min != null && window.max != null) return `${fmtRating(window.min)}–${fmtRating(window.max)} level`;
  return "open";
}

export interface DraftInput {
  purpose: InvitePurpose;
  name: string;
  match?: Pick<MatchDetail, "date" | "start" | "url"> & { missing: number; level: string };
  eventName?: string;
  now: Date;
}

/**
 * Short, plain drafts. Never claims a relationship, availability or urgency
 * that the data doesn't show; spot counts come from the latest snapshot and
 * the owner is reminded to re-check before sending.
 */
export function draftInvitation(i: DraftInput): string {
  const n = firstName(i.name) || "there";
  const link = i.match?.url ? `\n${i.match.url}` : "";
  const when = i.match ? `${friendlyDay(i.match.date, i.now)} at ${friendlyTime(i.match.start)}` : "";
  const missing = i.match?.missing ?? 1;
  const spots = missing === 1 ? "one player" : `${missing} players`;
  switch (i.purpose) {
    case "fill":
      return `Hey ${n}, we've got a ${i.match?.level} game ${when} and we're missing ${spots}. Would you be interested?${link}`;
    case "last-minute":
      return `Hey ${n}, a spot just opened in the ${i.match?.level} game ${when}. Want it? No worries if not.${link}`;
    case "confirm":
      return `Hey ${n}, are you free ${when || "this week"}? We're putting together a ${i.match?.level ?? "game"} and thought of you.`;
    case "propose":
      return `Hey ${n}, we're thinking of setting up a ${i.match?.level ?? ""} game ${when}. Would that time work for you?`.replace("  ", " ");
    case "event":
      return `Hey ${n}, ${i.eventName ?? "our next event"} still has a few spots${when ? ` (${when})` : ""}. Thought you might like it.${link}`;
    case "follow-up":
      return `Hey ${n}, just checking on the game ${when}: still keen? The spot is open until someone grabs it.${link}`;
  }
}

let counter = 0;
const newId = () => `inv-${Date.now().toString(36)}-${(counter++).toString(36)}`;

export function addDraft(list: Invitation[], d: { pbpId: number; matchId: string | null; purpose: InvitePurpose; draft: string }, now: Date): { list: Invitation[]; duplicate: Invitation | null } {
  // One invitation per player per game, whatever its status: someone who declined
  // or opted out is not asked again for that game. A follow-up to an unanswered
  // invite is the only exception.
  const dup = d.matchId
    ? list.find((i) => i.pbpId === d.pbpId && i.matchId === d.matchId && !(d.purpose === "follow-up" && (i.status === "sent" || i.status === "no-response")))
    : undefined;
  if (dup) return { list, duplicate: dup };
  const iso = now.toISOString();
  return {
    list: [...list, { id: newId(), ...d, status: "drafted", createdAt: iso, sentAt: null, updatedAt: iso, registrationVerified: false }],
    duplicate: null,
  };
}

export function setStatus(list: Invitation[], id: string, status: InviteStatus, now: Date): Invitation[] {
  const iso = now.toISOString();
  return list.map((i) =>
    i.id !== id
      ? i
      : {
          ...i,
          status,
          sentAt: status === "drafted" ? null : (i.sentAt ?? iso),
          updatedAt: iso,
          // "interested" is not "registered": only a snapshot can verify registration.
          registrationVerified: status === "registered" ? i.registrationVerified : false,
        },
  );
}

/** Mark invitations whose player now appears in the match in PlaybyPoint (verified registration). */
export function verifyRegistrations(list: Invitation[], matches: MatchDetail[], now: Date): { list: Invitation[]; verified: number } {
  let verified = 0;
  const iso = now.toISOString();
  const out = list.map((i) => {
    if (!i.matchId || i.registrationVerified) return i;
    const m = matches.find((x) => x.id === i.matchId);
    if (!m || !m.players.some((p) => p.pbpId === i.pbpId)) return i;
    if (i.status === "drafted") return i; // never sent: can't be credited
    verified++;
    return { ...i, status: "registered" as InviteStatus, registrationVerified: true, updatedAt: iso };
  });
  return { list: out, verified };
}

export function invitesInLastDays(list: Invitation[], pbpId: number, days: number, now: Date): number {
  const from = now.getTime() - days * 86400000;
  return list.filter((i) => i.pbpId === pbpId && i.sentAt && new Date(i.sentAt).getTime() >= from).length;
}
