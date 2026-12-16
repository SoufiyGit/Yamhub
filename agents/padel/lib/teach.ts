/**
 * Plain-language teaching, deterministic part.
 *
 * Understands short owner notes such as
 *   "Alex is normally available Wednesday evenings and wants to play twice a week"
 *   "Sam is staff" · "rate Jordan 3.5" · "pause Taylor" · "Chris opted out"
 * Anything it can't parse is kept as a plain note, never guessed.
 * When Claude is available in the page (assistant.ts), it can extract more,
 * but the result is still shown to the owner before it is saved.
 */
import type { AvailabilitySlot, RosterPlayer, TimeBlock, Weekday } from "./types.ts";

const DAYS: Record<string, Weekday> = {
  monday: "mon", mon: "mon", tuesday: "tue", tue: "tue", tues: "tue", wednesday: "wed", wed: "wed",
  thursday: "thu", thu: "thu", thurs: "thu", friday: "fri", fri: "fri", saturday: "sat", sat: "sat", sunday: "sun", sun: "sun",
};
const BLOCKS: Record<string, TimeBlock> = {
  morning: "morning", mornings: "morning", midday: "midday", lunch: "midday", noon: "midday",
  afternoon: "afternoon", afternoons: "afternoon", evening: "evening", evenings: "evening", night: "evening", nights: "evening", late: "late",
};
const NUM: Record<string, number> = { once: 1, one: 1, twice: 2, two: 2, three: 3, four: 4, five: 5 };

export interface Teaching {
  pbpId: number | null;
  matchedName: string | null;
  ambiguous: string[]; // several roster names fit
  rating?: number;
  staff?: boolean;
  recurring?: AvailabilitySlot[];
  thisWeek?: boolean;
  gamesPerWeek?: number;
  lastMinute?: boolean;
  pause?: boolean;
  optOut?: boolean;
  consentYes?: boolean;
  note: string;
}

export function findPlayer(text: string, roster: RosterPlayer[]): { pbpId: number | null; name: string | null; ambiguous: string[] } {
  const t = ` ${text.toLowerCase()} `;
  const full = roster.filter((p) => p.name && t.includes(` ${p.name.toLowerCase()} `));
  if (full.length === 1) return { pbpId: full[0].pbpId, name: full[0].name, ambiguous: [] };
  if (full.length > 1) return { pbpId: null, name: null, ambiguous: full.map((p) => p.name) };
  const words = text.match(/\b[A-Z][a-z]+\b/g) ?? [];
  for (const w of words) {
    const hits = roster.filter((p) => p.name.split(/\s+/)[0]?.toLowerCase() === w.toLowerCase());
    if (hits.length === 1) return { pbpId: hits[0].pbpId, name: hits[0].name, ambiguous: [] };
    if (hits.length > 1) return { pbpId: null, name: null, ambiguous: hits.slice(0, 8).map((p) => p.name) };
  }
  return { pbpId: null, name: null, ambiguous: [] };
}

export function parseTeaching(text: string, roster: RosterPlayer[]): Teaching {
  const lower = text.toLowerCase();
  const who = findPlayer(text, roster);
  const out: Teaching = { pbpId: who.pbpId, matchedName: who.name, ambiguous: who.ambiguous, note: text.trim() };

  const rate = /(?:rate|rating|rated|is a|plays at|level)\D{0,12}([1-7](?:\.\d{1,3})?)/.exec(lower);
  if (rate) out.rating = Number(rate[1]);
  if (/\b(is|works as|on) (?:our )?staff\b|\bstaff member\b/.test(lower)) out.staff = true;
  if (/\bnot staff\b|\bno longer staff\b/.test(lower)) out.staff = false;
  if (/\bpause\b|\bpaused\b|\bon a break\b|\baway\b/.test(lower)) out.pause = true;
  if (/\bopt(?:ed|s)? out\b|\bdon'?t (?:message|invite|contact)\b|\bstop (?:messaging|inviting)\b/.test(lower)) out.optOut = true;
  if (/\bhappy to (?:get|receive) invites\b|\bok(?:ay)? to invite\b|\bconsent(?:ed)?\b/.test(lower)) out.consentYes = true;
  if (/\blast[- ]minute\b/.test(lower)) out.lastMinute = !/\bno last[- ]minute\b|\bnot? (?:into|for) last[- ]minute\b/.test(lower);

  const freq = /\b(once|twice|one|two|three|four|five|\d)\s*(?:times?|games?)?\s*(?:a|per)\s*week\b/.exec(lower);
  if (freq) out.gamesPerWeek = NUM[freq[1]] ?? Number(freq[1]);

  const slots: AvailabilitySlot[] = [];
  const dayRe = /\b(monday|tuesday|wednesday|thursday|friday|saturday|sunday|mon|tues?|wed|thurs?|fri|sat|sun)s?\b(?:\s+(?:and\s+)?)?(morning|mornings|midday|lunch|noon|afternoon|afternoons|evening|evenings|night|nights|late)?/g;
  const pending: Weekday[] = [];
  let m: RegExpExecArray | null;
  while ((m = dayRe.exec(lower))) {
    const d = DAYS[m[1]];
    if (!d) continue;
    if (m[2]) {
      for (const p of [...pending, d]) slots.push({ day: p, block: BLOCKS[m[2]] });
      pending.length = 0;
    } else pending.push(d);
  }
  if (pending.length) {
    const blk = /(morning|midday|lunch|afternoon|evening|night|late)/.exec(lower);
    for (const p of pending) slots.push({ day: p, block: blk ? BLOCKS[blk[1]] : "evening" });
  }
  if (/\bweekday evenings?\b/.test(lower)) for (const d of ["mon", "tue", "wed", "thu", "fri"] as Weekday[]) slots.push({ day: d, block: "evening" });
  if (slots.length) {
    out.recurring = dedupe(slots);
    out.thisWeek = /\bthis week\b/.test(lower);
  }
  return out;
}

function dedupe(s: AvailabilitySlot[]) {
  const k = new Set<string>();
  return s.filter((x) => (k.has(x.day + x.block) ? false : (k.add(x.day + x.block), true)));
}

/* ---------------- Google Form responses (CSV from the private sheet) ---------------- */

export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"' && text[i + 1] === '"') (cell += '"'), i++;
      else if (c === '"') q = false;
      else cell += c;
    } else if (c === '"') q = true;
    else if (c === "," || c === "\t") (row.push(cell), (cell = ""));
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(cell);
      if (row.some((x) => x.trim())) rows.push(row);
      row = [];
      cell = "";
    } else cell += c;
  }
  row.push(cell);
  if (row.some((x) => x.trim())) rows.push(row);
  return rows;
}

export interface FormResponse {
  name: string;
  pbpId: number | null;
  submittedAt: string | null;
  selfRating: number | null;
  recurring: AvailabilitySlot[];
  gamesPerWeek: number | null;
  lastMinute: boolean | null;
  channel: "whatsapp" | "sms" | "email" | "playbypoint" | null;
  consent: boolean;
  note: string;
}

const COLS: [RegExp, TimeBlock][] = [[/morning/i, "morning"], [/midday/i, "midday"], [/afternoon/i, "afternoon"], [/evening/i, "evening"], [/late/i, "late"]];

export function parseFormResponses(text: string, roster: RosterPlayer[]): FormResponse[] {
  const rows = parseCsv(text);
  if (rows.length < 2) return [];
  const h = rows[0].map((x) => x.trim());
  const col = (re: RegExp) => h.findIndex((x) => re.test(x));
  const iName = col(/your name/i), iTime = col(/timestamp/i), iRate = col(/rating/i), iGames = col(/games a week/i), iLast = col(/last-minute/i), iCh = col(/reach you/i), iCons = col(/^invitations/i), iNote = col(/anything else/i);
  const dayCols = h.map((x, i) => [x, i] as const).filter(([x]) => /usually like to play\?\s*\[/i.test(x)).map(([x, i]) => {
    const d = /\[(\w+)\]/.exec(x)?.[1]?.toLowerCase() ?? "";
    return { i, day: DAYS[d] };
  });
  return rows.slice(1).map((r) => {
    const name = (r[iName] ?? "").trim();
    const who = findPlayer(name, roster);
    const slots: AvailabilitySlot[] = [];
    for (const dc of dayCols) for (const [re, b] of COLS) if (dc.day && re.test(r[dc.i] ?? "")) slots.push({ day: dc.day, block: b });
    const g = (r[iGames] ?? "").trim();
    const l = (r[iLast] ?? "").trim().toLowerCase();
    const ch = (r[iCh] ?? "").toLowerCase();
    return {
      name,
      pbpId: who.pbpId,
      submittedAt: iTime >= 0 ? r[iTime] ?? null : null,
      selfRating: Number.isFinite(Number(r[iRate])) && r[iRate] ? Number(r[iRate]) : null,
      recurring: slots,
      gamesPerWeek: g ? parseInt(g, 10) || null : null,
      lastMinute: l === "yes" ? true : l === "no" ? false : null,
      channel: ch.includes("whatsapp") ? "whatsapp" : ch.includes("text") ? "sms" : ch.includes("email") ? "email" : ch.includes("playbypoint") ? "playbypoint" : null,
      consent: iCons >= 0 && /yes/i.test(r[iCons] ?? ""),
      note: iNote >= 0 ? (r[iNote] ?? "").trim() : "",
    };
  });
}
