/**
 * Private Matchmaker store.
 *
 * v0 keeps everything in this browser only (localStorage), on the owner's
 * device. Nothing is sent to GitHub, to the artifact's source, or to any
 * server. A Copy backup / Restore pair protects against a cleared browser.
 * Since v0.9 the owner can also share it across devices (share.ts, A9/A10).
 */
import { DEFAULT_SETTINGS, mergeSnapshot } from "./engine.ts";
import { verifyRegistrations } from "./invitations.ts";
import type { PlayerKnowledge, Snapshot, Store } from "./types.ts";

const KEY = "yamhub.padel.matchmaker.v1";

export function emptyStore(): Store {
  return { version: 1, snapshot: null, previousSnapshot: null, players: {}, invitations: [], outcomes: [], settings: { ...DEFAULT_SETTINGS }, log: [] };
}

export function normalizeStore(v: unknown): Store {
  const s = emptyStore();
  if (!v || typeof v !== "object") return s;
  const o = v as Partial<Store>;
  return {
    version: 1,
    snapshot: o.snapshot ?? null,
    previousSnapshot: o.previousSnapshot ?? null,
    players: o.players && typeof o.players === "object" ? o.players : {},
    invitations: Array.isArray(o.invitations) ? o.invitations : [],
    outcomes: Array.isArray(o.outcomes) ? o.outcomes : [],
    settings: { ...DEFAULT_SETTINGS, ...(o.settings ?? {}) },
    log: Array.isArray(o.log) ? o.log.slice(-1500) : [],
  };
}

let memory: Store | null = null;
let persistent = true;
const saveListeners: Array<(s: Store) => void> = [];
/** Called after every save (used by shared storage to schedule an upload). */
export function onSave(fn: (s: Store) => void) {
  saveListeners.push(fn);
}
/** Replace the working copy with one from shared storage, without notifying listeners. */
export function replaceStore(s: Store) {
  memory = s;
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
    persistent = true;
  } catch {
    persistent = false;
  }
}

export function loadStore(): Store {
  if (memory) return memory;
  try {
    const raw = localStorage.getItem(KEY);
    memory = raw ? normalizeStore(JSON.parse(raw)) : emptyStore();
  } catch {
    persistent = false;
    memory = emptyStore();
  }
  return memory;
}

/** Re-read the saved copy (e.g. after another tab changed it); falls back to memory. */
export function reloadStore(): Store {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) memory = normalizeStore(JSON.parse(raw));
  } catch {
    /* keep memory */
  }
  return loadStore();
}

export function isPersistent() {
  return persistent;
}

export function saveStore(s: Store, what?: string) {
  if (what) s.log = [...s.log, { at: new Date().toISOString(), what }].slice(-1500);
  replaceStore(s);
  for (const fn of saveListeners) fn(s);
}

export function clearStore() {
  memory = emptyStore();
  try {
    localStorage.removeItem(KEY);
  } catch {
    /* nothing stored */
  }
}

/* ---------------- Snapshot import ---------------- */

export function validateSnapshot(v: unknown): { ok: true; snapshot: Snapshot } | { ok: false; error: string } {
  if (!v || typeof v !== "object") return { ok: false, error: "That isn't a Matchmaker snapshot." };
  const s = v as Snapshot;
  if (s.schema !== 1) return { ok: false, error: "Unknown snapshot version." };
  if (!s.retrievedAt || Number.isNaN(Date.parse(s.retrievedAt))) return { ok: false, error: "Snapshot has no retrieval time." };
  if (!Array.isArray(s.days) || !Array.isArray(s.matches)) return { ok: false, error: "Snapshot is missing its schedule." };
  if (!["complete", "partial", "failed"].includes(s.status)) return { ok: false, error: "Snapshot has no retrieval status." };
  for (const m of s.matches) {
    if (!m.id || !/^\d{4}-\d{2}-\d{2}$/.test(m.date) || !/^\d{2}:\d{2}$/.test(m.start) || !Array.isArray(m.players)) {
      return { ok: false, error: "A match in the snapshot is incomplete." };
    }
  }
  return { ok: true, snapshot: s };
}

export function importSnapshot(store: Store, text: string): { store: Store; ok: boolean; message: string } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text.trim());
  } catch {
    return { store, ok: false, message: "Couldn't read that. Paste the whole snapshot from the collector." };
  }
  const v = validateSnapshot(parsed);
  if (!v.ok) return { store, ok: false, message: v.error };
  const merged = mergeSnapshot(store.snapshot, v.snapshot);
  if (!merged.accepted) return { store, ok: false, message: merged.notes.join(" ") };
  const next: Store = { ...store, previousSnapshot: store.snapshot, snapshot: merged.snapshot };
  // Keep display names in knowledge current for staff and notes.
  for (const p of merged.snapshot.roster?.players ?? []) {
    const k = next.players[String(p.pbpId)];
    if (k) k.name = p.name;
  }
  const s = v.snapshot;
  const summary = `${s.status === "complete" ? "Imported" : "Imported (partial)"}: ${s.days.length} day(s), ${s.matches.length} Game Match detail(s)${s.roster ? `, ${s.roster.players.length} players` : ""}.`;
  return { store: next, ok: true, message: [summary, ...merged.notes, ...s.errors.slice(0, 3)].join(" ") };
}

/* ---------------- Knowledge edits ---------------- */

/** Import a snapshot and verify invitations against it (one path for paste, Cowork inbox and tests). */
export function importAndVerify(store: Store, text: string, now: Date): { store: Store; ok: boolean; message: string; verified: number } {
  const r = importSnapshot(store, text);
  if (!r.ok) return { ...r, verified: 0 };
  const v = verifyRegistrations(r.store.invitations, r.store.snapshot?.matches ?? [], now);
  const next = { ...r.store, invitations: v.list };
  return { store: next, ok: true, message: r.message + (v.verified ? ` ${v.verified} invitation(s) now verified as registered.` : ""), verified: v.verified };
}

export function knowledgeFor(store: Store, pbpId: number, name?: string): PlayerKnowledge {
  const key = String(pbpId);
  store.players[key] ??= { pbpId, name, notes: [] };
  if (name) store.players[key].name = name;
  return store.players[key];
}

export function fact<T>(value: T, source: "owner" | "player-form" | "playbypoint" | "inferred" = "owner", validUntil: string | null = null, prev?: { createdAt: string }) {
  const now = new Date().toISOString();
  return { value, source, createdAt: prev?.createdAt ?? now, updatedAt: now, verified: source === "owner" || source === "player-form", validUntil };
}

export function backupText(store: Store): string {
  return JSON.stringify({ kind: "yamhub-padel-backup", exportedAt: new Date().toISOString(), store });
}

export function restoreBackup(text: string): Store | null {
  try {
    const v = JSON.parse(text.trim());
    if (v?.kind !== "yamhub-padel-backup") return null;
    return normalizeStore(v.store);
  } catch {
    return null;
  }
}
