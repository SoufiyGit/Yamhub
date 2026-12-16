# Matchmaking and player intelligence design (proposal, not built)

Everything here is **[PROPOSED]** unless tagged otherwise. Nothing is built or populated in Milestone 2 discovery.

## 1. Player pool facts (aggregate)
**[OBSERVED 2026-12-15]** These counts come from all 133 pages of the All Users report (3,986 rows). Counts were tallied in the browser; no names were kept.

- **Accounts:** 3,986 total. 96 Members, 3,890 Non-Members.
  - 2,748 (69%) have **no recorded visit**: registered but never played.
  - 1,238 have at least one visit.
- **Last visit:**

  | Window | Players |
  |---|---|
  | Within 30 days | **344** |
  | Within 60 days | **473** |
  | Within 90 days | **558** |
  | Within 180 days | 780 |
  | Within 365 days | 1,134 |
  | Over 365 days | 104 |

- **Lifetime visits:**

  | Visits | Players |
  |---|---|
  | 0 | 2,748 |
  | 1 | 401 |
  | 2–4 | 344 |
  | 5–9 | 177 |
  | 10–24 | 126 |
  | 25–49 | 80 |
  | 50+ | 110 |

- **Platform's own KPIs:** 186 "monthly actives" and 33 "daily actives". PlaybyPoint's definitions are unknown and differ from "visited in 30 days".
- **NPRP across all accounts:**

  | NPRP | Accounts |
  |---|---|
  | 1.0 | 2,449 |
  | 1.5 | 65 |
  | 2.0 | 128 |
  | 2.5 | 187 |
  | 3.0 | 275 |
  | 3.5 | 242 |
  | 4.0 | 195 |
  | 4.5 | 117 |
  | 5.0 | 72 |
  | 5.5 | 21 |
  | 6.0 | 9 |
  | 6.5 | 1 |
  | None | 225 |

  **[INFERRED]** 1.0 is mostly the default for unassessed accounts, not a true rating.
- **Ratings of players active in the last 30 days (344):**

  | NPRP | Players |
  |---|---|
  | 1.0 (likely unrated) | 94 |
  | 1.5 | 4 |
  | 2.0 | 21 |
  | 2.5 | 42 |
  | 3.0 | 54 |
  | 3.5 | 51 |
  | 4.0 | 48 |
  | 4.5 | 13 |
  | 5.0 | 10 |
  | 5.5 | 3 |
  | 6.0 | 1 |
  | None | 3 |

- **Last activity type of the 30-day actives:** Reservation 152, **Game Match 103**, Event 51, Clinic 20, Lesson 12, Academy 6.
- **Regularity of the 30-day actives:** 175 have 10+ lifetime visits, 94 have 3–9, and 75 have 1–2.
- **[INFERRED]** The realistic matchmaking pool is the ~250 recently active players with a real rating (above 1.0). It is densest between 2.5 and 4.0, about 195 players.
  - The upper bands (4.5+) are thin, with 27 players in 30 days. Those matches will be the hardest to fill.
  - About 94 recent players show 1.0, so ratings need verifying before they are used.

## 2. Activity classes (provisional thresholds, owner to confirm)
| Class | Proposed definition |
|---|---|
| Registered | Has an account |
| Active (30d / 60d / 90d) | Last recorded visit within 30, 60 or 90 days. **Primary definition: 30 days.** |
| Regular | Active in 30 days and 10+ lifetime visits (or 4+ visits in the last 30 days once visit history is available) |
| Occasional | Active in 90 days, fewer than 10 visits |
| Inactive | No visit in 90+ days |
| Never played | 0 visits |
| Open-match player | Most of their recent visits are Game Matches (needs per-visit history: Player Visits Report) |
| Reservation player | Most of their recent visits are Reservations |

## 3. Player knowledge model (future store, not in Git)
Each record keeps **who said it, when, and until when**:

- **Player:**
  - Internal ID, PlaybyPoint user ID, display name, NPRP.
  - Rating verification: PlaybyPoint value, owner-adjusted value, date.
  - Membership status.
- **Facts**, one row per statement:
  - Kind: availability-recurring, availability-week, frequency-wish, format-preference, partner-preference, note.
  - Value (structured).
  - **Source:** `owner` | `player` | `playbypoint` | `inference`.
  - Confidence, created and valid-until dates, superseded-by.
  - Example: owner says "Alex normally plays on Wednesday evenings and would like to play twice a week". That becomes availability-recurring {Wed, 18:00–22:00} plus frequency-wish {2/week}, with source owner and a review date in 60 days.
- **Consent:**
  - Per channel (WhatsApp, email, SMS, push) and per purpose: invitations, weekly availability request, frequency cap.
  - Concierge-booking authorization is **off by default** and separate.
  - Opt-out time.
- **Participation (from PlaybyPoint):**
  - Visits with date, type, start time and partners (if available).
  - Derived weekday/time histograms. Derived values are labelled `inference` and never treated as availability.
- **Invitations:** match, channel, sent-at, response, registered?, cost.
- **Match proposals:** players, court and time, status (draft, owner-approved, invited, filled, dropped), outcome.

**Rules:**
- Historical behaviour, inferred preference, recurring availability, availability this week, permission to invite and permission to auto-register are **six separate fields**.
- Only the last two allow outreach or booking, and only within their scope.

## 4. Matchmaker
**Hard constraints** (from owner rules):
- Four players.
- Highest rating minus lowest rating is at most 0.5. Never widened automatically.
- No known schedule conflict.
- PlaybyPoint match restrictions respected.
- No opted-out players.
- No automatic registration without explicit authorization.

Unknown availability stays "unknown"; it is never shown as available.

**Reactive (fill an existing Game Match):**
1. Detect Game Matches with 1, 2 or 3 open spots, starting within the next 48 hours.
2. Work out the feasible rating window from the current players. For example, if players are 3.2 and 3.5, a new player must be within [3.0, 3.7]: min(max−0.5) to max(min+0.5).
3. Rank candidates, with weights to be tuned with the owner:
   - Explicit availability.
   - Recurring availability.
   - Past play at that weekday and time.
   - Desired frequency not yet met this week.
   - Recency.
   - Invitation fatigue (penalty).
4. Draft invitations that include the match's registration link, for the owner to approve.
5. Watch the activity log for joins and leaves.

**Proactive (Sunday plan, plus top-ups during the week):**
- Inputs: opted-in players' availability and frequency wishes, plus free court hours (calendar).
- Group players into compatible fours: same 0.5 window, overlapping slot.
- Propose matches for the owner to approve. The owner or staff creates the Game Match (or a future authorized automation does).
- Share the link, then monitor.

**Guards:**
- No duplicate invitations.
- Per-player frequency cap.
- No invitations to full or cancelled matches.
- No double booking.
- Staff are suggested only as a last resort (see `01-operations-knowledge.md`).

## 5. Availability and interest form
**Recommendation:** a recurring **profile** that players update when things change, plus an optional one-tap "this week" check-in. Not a new form every Sunday.

**Minimum viable form** (about 60 seconds):
1. Name and the email used in PlaybyPoint, to match the account.
2. NPRP rating, pre-filled or verified later.
3. Usual days (checkboxes) and time blocks (morning, midday, after work, evening, late).
4. Games per week wanted (1, 2, 3+).
5. Interested in last-minute games? (yes/no)
6. How to reach me: WhatsApp / email.
7. Consent: "Send me match invitations (at most N per week)". Unticked by default, and a link to pause or stop.

**Optional later:** preferred format (Americano, competitive), partners to play with or avoid, temporary absences, interest in a future concierge-booking arrangement (separate, explicit opt-in).

Submitting the form never books or charges. Registration stays in PlaybyPoint, through the match link.

**Tooling options** (no cost first):
- **Google Forms** feeding a Google Sheet. Free, and the owner already has Google. Fastest pilot. Data stays in the club's Google account.
- A Yamhub form page: later, once hosting and storage are approved.
- PlaybyPoint features: none seen for collecting availability. **[UNKNOWN]** Ask PlaybyPoint whether "Game Match notifications" subscriptions or "Requests" could serve.

## 6. Weekly workflow (flexible)
1. **Sunday:**
   - Yamhub drafts the week's proposals from opted-in availability and free courts.
   - The owner approves in a few taps.
   - Approved matches are created and links shared with the right people (by the owner or staff until automation is authorized).
2. **Daily (morning):** reactive list of under-filled Game Matches for today and tomorrow, with ranked candidates and drafted messages.
3. **Through the week:** a player's "this week" update triggers a top-up proposal.
4. **Monday review:** filled vs proposed, invitations vs registrations, staff-assisted completions.
