# PlaybyPoint manager interface map

**[OBSERVED 2026-12-15]** These screens were viewed read-only in the owner's signed-in manager account, through Claude in Chrome. Nothing was saved, booked, cancelled, messaged or changed. The only view changes were opening a match's details and re-sorting a report.

- **Facility slug:** `PadelFVRVancouver`.
- **Manager area:** `app.playbypoint.com/admin/facilities/<slug>/manage_bookings#/…`.
- **Player area:** `app.playbypoint.com/play`.

## Navigation (left sidebar)
| Screen | Route | Purpose | Relevance to Yamhub |
|---|---|---|---|
| Calendar | `#/calendar/date/YYYY-MM-DD` | Day grid per court. Each block shows type, booker, time, players "n / cap", status (booked, Pending, checked in, paid, Spots available, Full Game Match). Also has "At a glance", check-ins, orders, a Pros calendar and day notes. | **Core.** The Today/Tomorrow briefing and open-match detection. |
| Search | button | Find a user or booking. | Lookup |
| Add Users | button | Create a user. | *Write; not for Yamhub* |
| Programs | `#/programs` | Programs list: category (Clinic, Event), name, date range, sessions, players, professionals, published, status. Two pages (~30+ programs). | Programming Director |
| Memberships | `#/memberships-v2` | Membership plans | BI |
| Packages & Passes | `#/setup/packages_passes` | Passes | BI |
| Chats | `#/inbox` | In-app chat with players. Content not opened. | Future channel, needs separate approval |
| Requests | `#/requests` | Player requests. Not opened. | **[UNKNOWN]** |
| Marketing Kit | `#/marketing_kit` | Marketing tools. Did not render. | **[UNKNOWN]** |
| Playbypoint Live | `#/setup/court_tv_displays` | Court TV displays | — |
| Reports | `#/reports` | Classic reports (below). | **Core** |
| Data Hub | `#/executive_dashboard` | Club Dashboard and "Email Reports". | BI, briefing |
| Promo Codes, Merchandise, Club Account | | Commerce | BI |
| Settings | `#/setup` | All rules (below). | Rules engine source |
| Audit Logs | `#/setup/audit_logs` | Manager action log. | Safeguards |

## Calendar block types
Reservation (purple), Game Match (blue, with a "Standard" or "Official" badge), Event and Clinic (white/orange), Lesson, Overlap and Maintenance.

**Game Match details popup:**
- Type and joining rule ("Open to all"; the form offers Open or Restricted).
- Players.
- Status ("Spots available") and count ("3 / 4").
- Booked by (Player or manager).
- Time, court, payment status.
- Actions: Check In, Rainout, No-Show, Cancel Booking. *Never used.*

**Game Match "More Info" page** (`#/reservations/i/<RES id>`):
- Unique reservation ID.
- Date, time, court, sport, payment state and count.
- Per player: membership status, price and discount, NPRP rating.
- Notes, Send Message.
- **Activity log** with timestamps: create, "joined as invitee", "added" by a manager, "move", "left".
- Match settings: **rating range** (for example "3.8–7.0 NPRP"), Open/Restricted, Standard/Official, format (Padel Doubles), and team builder (Team A vs Team B).

**Observed on Tue 2026-12-15 (one day, aggregate):**
- 5 Game Matches: one full 4/4, one at 3/4, three at 2/4.
- 2 Event sessions at 6/8.
- Many clinic slots at 0/1.
- 3 Reservations.

## Reports (`#/reports`)
- **Users Database:**
  - All Users (`players2`), Memberships Breakdown and Dashboard, Trials Dashboard, Program Compaction Report, Player Visits Report.
  - The All Users report has a summary of total players, players added this month, monthly and daily actives, and gender and age split.
  - It has a 19-column table: player, member ID and tag, email, phone, gender, age, **NPRP**, DUPR singles and doubles, association (member or non-member), tags, first visit and its type, **total visits**, **last visit** and its type, date joined, last login.
  - The table is paged 30 per page with search, association filter and sort (name, email, phone, first and last visit, joined, last login).
  - **[DOCS]** Export: choose "Player" in the top-left dropdown, then the envelope icon. The export is **emailed** to the manager ([Patch help](https://help.patchretention.com/how-to-export-players-from-your-playbypoint-database-to-use-as-patch-contacts)). Not tried.
- **Sales:**
  - All Sales, All Sales detailed, Deferred Income.
  - Reservation, Membership and Lesson Sales.
  - Sales Summaries for reservations, programs, merchandise and memberships.
  - Conversions Report, Conversions Journey Report, Top Spenders.
- **Club Credits:** balances and activity.
- **Data Hub → Club Dashboard** (cash basis):
  - KPIs: yesterday's revenue, MTD and YTD with comparison, bookings today, players today, **utilization today**.
  - Sections: Revenue (12 months, by category vs the 3-month average), Utilization (booked hours over 12 months, hours by category, average $ per hour), Visitors (12 months, **Repeat & Retention**), Surfaces & Community (revenue by surface, "Player Engine").
  - "Email Reports" button, for scheduled emailed reports. **[UNKNOWN]** what it sends.
  - Figures are visible to the manager. They are deliberately **not** copied into this repository.

## Settings (`#/setup`)
- **General:** calendar settings, widgets (embed calendars on a website), posts, homepage appearance, content manager, general info, schedule management, court management, facility rules, waivers.
- **People:** Managers, Manage Pros.
- **Rules:** No Show Rules, Reservation Rules, Rental Rules, Lesson Rules, **Game Match Rules**, Programs rules, Reservation Pricing, Holiday Pricing, Priority Request, Open Booking Rules, Payment Rules, Membership Rules, Affiliation Types, Default (social) Rules, Leaderboards.
- **Integrations:** Credentials (integration picker), Remote Lock, PDK, Kisi (access control), Stripe and Stripe Readers, Gift Cards, Kiosk, Camera integration, **Patch integration** (CRM/marketing), Playbypoint LIVE.
- **Managers (staff accounts):** 6 users with role **Manager** and 10 with **Operator**. Counts only; no names recorded.
  - No shift scheduling, staff rota or task management screen was found. **[INFERRED]** Staff scheduling lives outside PlaybyPoint.

Key rule values are recorded in `01-operations-knowledge.md`.
