# PADEL FVR operations knowledge

## The business and the owner's role
- **[OWNER 2026-12-14]** Yus manages PADEL FVR (PlaybyPoint facility "FVR Vancouver") and about four to five staff.
- **[OWNER]** Goal: maximize facility utilization, participation and revenue while keeping a good customer experience and smooth daily operations.
- **[OBSERVED 2026-12-15, Calendar]** Courts: Padel Courts 1–4, Pickleball Court 1, Badminton Court 1.
- **[OWNER]** Morning routine, in order:
  1. Today's schedule.
  2. Evening open matches that need players.
  3. Tomorrow's schedule.
  4. Upcoming events that need registrations.
  5. The rest of the week.
  6. Cancellations, anomalies and concerns.
  7. Who works this evening.
  8. Assign staff responsibilities.
- **[OWNER]** Ongoing work: programming, organizing matches, filling events, reviewing sales, finding weak time slots, raising utilization, customer relationships, and staff coordination (WhatsApp, phone, in person).
- **[OWNER]** Biggest frustrations: programming, manually contacting players, and filling matches and events. He would ideally delegate match filling and event filling to Yamhub.

## Priorities
- **[OWNER] Primary:**
  - Fill existing open matches.
  - Fill events and programming.
  - Create extra matches through proactive matchmaking.
  - Use otherwise idle courts.
  - Cut the owner's manual messaging.
- **[OWNER] Secondary:**
  - Forward-looking awareness.
  - Spot cancellations and registration shortfalls.
  - Staff coordination.
  - Commercial analysis.
  - New programming and revenue ideas.

## Terminology
| Owner's word | PlaybyPoint word | Notes |
|---|---|---|
| Open match | **Game Match** | **[OBSERVED]** A reservation type. Shown in blue on the calendar with a count such as "3 / 4", a status ("Spots available", "Full Game Match") and a type ("Standard"; the form also offers "Official"). |
| Closed reservation | **Reservation** | **[OBSERVED]** Its own type, shown in purple. |
| Event / programming | **Program**, category **Event** or **Clinic** | **[OBSERVED]** Programs have sessions, players, professionals, published/active status and a date range. Examples of names: Americano formats, Open Play, beginner and intermediate clinics. |
| Skill rating | **NPRP** | **[DOCS]** PlaybyPoint's own 1.0–7.0 padel rating. It is initially self-assessed ([padelbrowser](https://www.padelbrowser.com/blog/padel-ratings-uspa-fip-wpr-nprp)). DUPR is also stored, for pickleball. |
| Staff in PlaybyPoint | **Manager** / **Operator** users | **[OBSERVED, Settings → Managers]** Two role levels. |

## Matchmaking rules
- **[OWNER]** Both management and customers create open matches. Open matches and closed reservations are different types.
- **[OWNER]** A match has four players. Ratings run from 1 to 7.
- **[OWNER] Hard rule:** the highest and lowest ratings in a group may differ by **at most 0.5**.
  - 3.0 / 3.2 / 3.4 / 3.5 is valid.
  - 3.0 / 3.3 / 3.5 / 3.8 is not.
  - The range is never widened automatically to fill a match.
- **[OWNER]** Suitable players are found today from memory, known availability and past participation. Players register themselves in the app or through shared links.
- **[OWNER]** Filling starts the day before or the same day. About two matches per day need the owner's help. Staff sometimes play to reach four.
- **[OBSERVED, Game Match settings]** Each Game Match has a **rating range** (for example 3.8–7.0 NPRP) and a joining rule (**Open** or **Restricted**).
  - The club setting "Notify Players When a Game Match Is Created" is **ON**. It sends a push and an email to players subscribed to Game Match notifications whose rating falls in the match range.
  - **[OBSERVED]** In one match with a 3.8–7.0 range, a player rated 3.5 had joined as an invitee.
  - **[INFERRED]** Invitations or manager additions can bypass the range, and ranges set by creators can be far wider than 0.5. So PlaybyPoint does not enforce the owner's 0.5 rule; Yamhub must apply it itself.

## Reservation and cancellation rules
- **[OWNER]** Closed reservations need 24 hours' notice to cancel. Open matches can be cancelled when too few players register. Filling is always preferred.
- **[OBSERVED, Settings → Reservation Rules]**
  - "Hours Prior Permitted to Cancel" is on, value 24.
  - The booking window ("Max Hours Prior to book by Surface Type") is 168 hours, with 336 for one surface type.
  - Minimum booking length is 1 hour.
  - Reservations default to 4 players on one surface type and 2 on another.
- **[OBSERVED, Settings → Game Match Rules]**
  - Policy text shown to players: Game Match cancellations must be made 24 hours before the start, or a no-show penalty applies.
  - "Game Match Deadline" is on with the value **0 hours**, which means the match stays open to join until the start time (the default is 1 hour).
  - "Hours prior permitted to cancel" is on, value 24.
  - "Policy for Late Cancellations" is on. Options are "Payment Captured", "Payment Refunded", and "Card to Club Credit; others refunded as original". The selected option appears to be "Payment Captured". **[UNKNOWN] confirm.**
  - "Pay Later for Game Match" is off.
  - Game Match is enabled for Padel and Pickleball.
- **[OBSERVED, Settings → No Show Rules]** Counted over a configurable look-back window: 1 no-show is a warning, 2 is a warning, 3 is a penalty of 3 days.
- **[UNKNOWN]**
  - Whether an under-filled Game Match is cancelled automatically or by staff.
  - Whether it stays visible until the start.
  - How players are told.
  - Whether staff who play are recorded differently, and whether that affects revenue reporting. (Members appeared as "Free" with a member discount in one match.)
  - See `06-open-questions.md`.

## Staff participation (future owner-defined policy)
- **[OWNER]** Staff sometimes join to complete a match. This is a fallback, not the default.
- **[PROPOSED]** The Matchmaker may *recommend* a staff player only when all of these hold:
  - No eligible paying player has been found.
  - The match would otherwise be cancelled.
  - The staff member is working, has a compatible rating, and front-desk coverage is kept.
  - The owner approves.
- It never assigns staff on its own.

## WhatsApp community
- **[OWNER]** There is an established PADEL FVR WhatsApp community of about 500 members. The exact count and group structure are unverified.
- Being a member is not consent to private automated messages or to automatic registration.
- WhatsApp was not accessed in this cycle. It needs its own discovery (see `04-integration-feasibility.md`).

## Proactive weekly matchmaking (concept)
- **[OWNER]** Many players would play more if someone organized games for them. PADEL FVR could offer a voluntary matchmaking service.
- There are two functions:
  - **Reactive:** fill existing Game Matches.
  - **Proactive:** propose new matches from known demand before players organize them.
- **[OWNER]** Sunday is the proposed main planning day, with new opportunities through the week. Design in `03-matchmaking-design.md`.

## Owner answers, 2026-12-15 (Prompt 006 follow-up) [OWNER]
- **Authorization:** Yamhub may read player data and keep a private player-knowledge store. It still stays out of Git and out of project docs.
- **Ratings:**
  - NPRP (1–7) is the rating scale. The owner trusts his own memory of players' levels.
  - Active players showing 1.0 should be re-rated if they are regulars. Others will be rated another way later.
- **Under-filled Game Matches:**
  - Staff cancel them about 1 hour, or even 30 minutes, before the start.
  - If nobody can be found, everyone in the match is told.
  - Typically a match ends at 3/4 and **staff fill the last spot**.
  - Players are notified instantly by PlaybyPoint.
- **Late cancellation:** charged. A player who leaves a Reservation or a Game Match within 24 hours of the start still pays ("Payment Captured" confirmed).
- **Staff as players:**
  - Staff who play are **comped** (free).
  - All staff are high-level players, so they can fill any level of match.
  - **[INFERRED]** A staff-filled spot earns no revenue for that spot, so a paying fourth player is worth recruiting first. The 0.5 rule is relaxed in practice when staff fill; to be confirmed as policy.
- **Staff schedule:** kept in **Connecteam** (a separate system), not PlaybyPoint.
- **Event targets:** each event's own capacity is the target. Capacities vary (some 8 players, some 30). Alerts measure registrations against capacity.
- **WhatsApp:**
  - There are general groups and **level-based groups**.
  - The work phone (staff) posts, and members post too.
  - The owner plans to connect the work WhatsApp to Chrome so Yamhub can *see* the groups. Viewing will be read-only; sending stays manual unless approved separately.
- **Availability form:** a Google Form is acceptable. The owner wants Claude's recommendation.
- **Briefing delivery:** the owner prefers opening it **inside Yamhub** to receiving email. Email (or emailed PlaybyPoint reports) may still be used behind the scenes as a data feed.
- **Success measure:** **revenue first**. Target: **at least CAD 60K per month**; anything above that is a win.
- **Confirmed 2026-12-15:**
  - "Active" means played in the last 30 days; "regular" means 10 or more visits.
  - Yamhub may ask PlaybyPoint support about API and webhook access, with no cost commitment.
  - The Google Forms pilot is approved in principle. It is not created yet.

## Owner rules added in Prompt 007 (2026-12-15) [OWNER]
- **Public rating ranges stay wide.** PADEL FVR deliberately opens Game Matches with wide public ranges so they are discoverable. Yamhub must **not** recommend narrowing them to 0.5 and never changes public restrictions. In practice similar players join.
- **Two different things:** *public PlaybyPoint eligibility* (the match's range, who may join) versus *internal Yamhub compatibility* (who Yamhub recommends: paying players within 0.5 of each other as a whole group).
- **Staff exception:** staff are among the strongest players and may play any level. The 0.5 rule does **not** apply to a staff member filling a spot. Staff remain a fallback, not the preferred outcome.
- **Proactive matches:** the owner opens matches in quiet periods, sometimes with nobody confirmed, to create demand. Yamhub should support this ("speculative" proposals), labelled as such.
- **Price:** the standard player price the owner quoted is CAD 35 + tax (CAD 37.80 with tax). Prices vary by time and conditions, so Yamhub uses each match's own price from PlaybyPoint. **[OBSERVED 2026-12-15]** a 90-minute evening Game Match showed CAD 36.00 + CAD 1.80 tax (5%) = 37.80 per player; a member on a daytime plan showed as fully discounted.
- **Invitations:** the owner knows many players personally; invitations should read like a real message from the club, not a campaign. No numeric frequency limit has been set: Yamhub tracks history and offers a configurable limit (default: none).
- **Connecteam:** read-only discovery approved; the owner will sign in when available.
- **Daily cycle approved:** day before → morning → 6 h → 3 h → 30–60 min final call → end-of-day outcomes. Logic only; no unattended runs yet.
