/**
 * PADEL FVR Matchmaker data model.
 *
 * Two kinds of data, kept apart on purpose:
 *  - Snapshot: what PlaybyPoint showed at one moment (read-only, dated).
 *  - Knowledge: what the owner and players told Yamhub (private, sourced).
 *
 * No real player data lives in this repository. Real snapshots and knowledge
 * exist only in the owner's private store at runtime (see store.ts).
 */

export type BookingKind = "game_match" | "reservation" | "event" | "clinic" | "lesson" | "other";

export type RetrievalStatus = "complete" | "partial" | "failed";

/** One calendar block, read from the PlaybyPoint day view. */
export interface Booking {
  id: string; // PlaybyPoint reservation id (RES...), or a synthetic id when absent
  kind: BookingKind;
  title?: string; // block label, e.g. "Late Night FVRcano"
  date: string; // YYYY-MM-DD, Vancouver local
  start: string; // HH:MM, Vancouver local
  end: string; // HH:MM
  court: string;
  capacity: number | null;
  count: number | null;
  status: string; // PlaybyPoint's own status word (open, booked, full, cancelled...)
  publicGame?: boolean;
  restricted?: boolean;
  totalPreTax?: number | null;
}

export interface MatchPlayer {
  pbpId: number;
  name: string;
  rating: number | null; // NPRP doubles, as PlaybyPoint shows it
  affiliation?: string; // member / non-member as PlaybyPoint shows it
  paid?: boolean;
  /** True when the player's fare was fully discounted (often staff, sometimes a membership). */
  free?: boolean;
}

export interface MatchActivity {
  action: string; // first word only: create, joined, added, left, move, resize, cancel...
  time: string; // ISO
}

/** A Game Match with its detail page read. */
export interface MatchDetail {
  id: string;
  url: string | null;
  date: string;
  start: string;
  end: string;
  court: string;
  capacity: number;
  players: MatchPlayer[];
  minRating: number | null; // public PlaybyPoint range
  maxRating: number | null;
  restricted: boolean;
  status: string;
  pricePerPlayer: number | null; // pre-tax fare for a standard player
  taxPerPlayer: number | null;
  hours: number | null;
  activity: MatchActivity[];
  createdAt: string | null;
}

export interface RosterPlayer {
  pbpId: number;
  name: string;
  rating: number | null; // NPRP
  visits: number;
  firstVisit: string | null; // YYYY-MM-DD
  lastVisit: string | null; // YYYY-MM-DD
  lastVisitType: string | null;
  member: boolean;
  coach: boolean;
}

export interface DayResult {
  date: string;
  status: RetrievalStatus;
  bookings: Booking[];
  error?: string;
}

export interface Snapshot {
  schema: 1;
  source: "playbypoint-browser" | "synthetic";
  facility: string;
  retrievedAt: string; // ISO
  range: { from: string; to: string };
  status: RetrievalStatus;
  errors: string[];
  days: DayResult[];
  matches: MatchDetail[];
  roster?: {
    retrievedAt: string;
    status: RetrievalStatus;
    pagesRead: number;
    pagesTotal: number | null;
    lookbackDays: number;
    players: RosterPlayer[];
  };
  revenue?: { retrievedAt: string; monthToDate: number | null; lastMonth?: number | null; basis: string; status: RetrievalStatus };
}

/* ---------------- Owner / player knowledge (private) ---------------- */

export type FactSource = "owner" | "player-form" | "playbypoint" | "inferred";

export interface Fact<T> {
  value: T;
  source: FactSource;
  createdAt: string;
  updatedAt: string;
  verified: boolean;
  validUntil?: string | null; // e.g. "this week" availability expires
}

export type Weekday = "mon" | "tue" | "wed" | "thu" | "fri" | "sat" | "sun";
export type TimeBlock = "morning" | "midday" | "afternoon" | "evening" | "late";

export interface AvailabilitySlot {
  day: Weekday;
  block: TimeBlock;
}

export interface PlayerKnowledge {
  pbpId: number;
  name?: string;
  internalRating?: Fact<number>;
  staff?: Fact<boolean>;
  recurring?: Fact<AvailabilitySlot[]>;
  thisWeek?: Fact<AvailabilitySlot[]>;
  gamesPerWeek?: Fact<number>;
  lastMinute?: Fact<boolean>;
  channel?: Fact<"whatsapp" | "sms" | "email" | "playbypoint" | "other">;
  /** Consent to receive matchmaking invitations. Unknown is not consent for cold outreach. */
  consent?: Fact<"yes" | "no">;
  paused?: Fact<boolean>;
  /** Other PlaybyPoint accounts of the same person (pbpIds). They are treated as one player. */
  sameAs?: number[];
  notes: Fact<string>[];
}

export type InvitePurpose = "fill" | "event" | "confirm" | "propose" | "last-minute" | "follow-up";
export type InviteStatus = "drafted" | "sent" | "interested" | "registered" | "declined" | "no-response" | "opted-out";

export interface Invitation {
  id: string;
  pbpId: number;
  matchId: string | null;
  purpose: InvitePurpose;
  draft: string;
  status: InviteStatus;
  createdAt: string;
  sentAt: string | null;
  updatedAt: string;
  /** Registration seen in a later PlaybyPoint snapshot (verified), not just "said yes". */
  registrationVerified: boolean;
}

export type OutcomeKind = "filled-by-invitee" | "filled-organically" | "filled-by-staff" | "cancelled" | "played-short";

export interface MatchOutcome {
  matchId: string;
  date: string;
  start: string;
  kind: OutcomeKind;
  recruitedSpots: number; // paying spots filled by Yamhub-assisted invitations (verified)
  staffSpots: number;
  pricePerPlayer: number | null;
  recordedAt: string;
  note?: string;
}

export interface Settings {
  monthlyTarget: number; // CAD, owner KPI
  manualMonthToDate: { value: number; enteredAt: string; basis: string } | null;
  /** Owner-adjustable invitation frequency guidance; null = no cap, history still shown. */
  invitesPerPlayerPerWeek: number | null;
  /** How many candidates the match sheet shows before "Show all" (Prompt 008). */
  shortlistSize: number;
  openHour: number; // used only for quiet-period proposals; owner-adjustable
  closeHour: number;
  defaultMatchMinutes: number;
  activeDays: number; // "active" = played within N days (owner-approved: 30)
  regularVisits: number; // "regular" = at least N lifetime visits (owner-approved: 10)
  /** Owner opt-in (Prompt 011): publish a Matchmaker work packet for the owner's Claude (Cowork) in the agent channel. */
  coworkLink: boolean;
}

export interface Store {
  version: 1;
  snapshot: Snapshot | null;
  previousSnapshot: Snapshot | null;
  players: Record<string, PlayerKnowledge>;
  invitations: Invitation[];
  outcomes: MatchOutcome[];
  settings: Settings;
  log: { at: string; what: string }[];
}
