# Yamhub v2 app: data format

The app is a private Claude artifact: https://claude.ai/artifact/YZvk83B4KCUMRZ3RpBk3tX
(slug `ffa4383d-a576-4227-9bd7-9876aceef8ac`). Source: `app/index.html`.

Its database is **owner-only** (rule `{path:"", read:"owner", write:"owner"}`): only Yus,
and Claude acting for Yus (chat, scheduled tasks, desktop agents), can read or write it.
Claude writes with the artifact tools `db_write` / `db_list` / `db_query` on that slug.

`area` is always one of `padel` (PADEL FVR), `cfc` (City Futsal Club), `personal`.
Dates are local `YYYY-MM-DD` (Vancouver). Times are 24 h `HH:MM`. Timestamps are ms since epoch.

## `items/{id}`: notes and reminders
| Field | Type | Notes |
|---|---|---|
| text | string | The note, short |
| area | string | |
| due | date or null | Reminder day; null = no date |
| time | time or null | Optional |
| done | boolean | |
| doneAt | ms or null | |
| created | ms | |
| source | string | `capture` (app box), `chat`, or an agent name |

## `events/{id}`: calendar
| Field | Type | Notes |
|---|---|---|
| title | string | |
| area | string | Picks the calendar column |
| date | date | |
| start, end | time or null | null start = all day |
| note | string | Optional, e.g. "2/4 players" |
| series | string or null | Same value for a weekly series created together |
| source | string | `app`, `capture`, `chat`, or an agent name |
| created | ms | |

The app loads events from 60 days ago onwards.

## `needs/{id}`: things an agent wants Yus to see
Shown under "Needs you" while `status` is `open`.
| Field | Type | Notes |
|---|---|---|
| title | string | One line, e.g. "7:30pm Game Match needs 2 players" |
| detail | string | Optional second line |
| area | string | |
| date, time | date / time | Optional, when it matters |
| link | string | Optional, `https://` only |
| status | `open` or `done` | Yus taps Done to close |
| source | string | Agent name |
| key | string | Agent's own stable key, so it updates instead of duplicating (use it as the doc id) |
| created, doneAt | ms | |

## `briefs/{YYYY-MM-DD}`: morning brief
| Field | Type | Notes |
|---|---|---|
| date | date | Same as the id |
| focus | string[] | Up to 3 most important things today |
| sections | `{title, lines[]}`[] | e.g. PADEL FVR, CFC, Personal |
| written | ms | |
| by | string | Who wrote it |

With no brief stored for today, the app shows a quick summary built from the other collections,
and a button to have Claude write one.

## `memory/{id}`: what Claude has learned about how Yus works
Shown on the app's Memory tab, where Yus can edit or delete any entry. **Every agent and chat reads
this before acting and adds to it whenever it learns something new** (a rule, a preference, how Yus phrases
things, how a system works). Update an existing entry instead of adding a near-duplicate.
| Field | Type | Notes |
|---|---|---|
| text | string | One fact, in one or two plain sentences |
| area | string | `padel`, `cfc`, `personal` or `general` |
| topic | string | Short group name, e.g. "Matchmaking rules", "Outreach", "Session plans" |
| source | string | `Yus` (he said it), `observed` (seen in PlaybyPoint, WhatsApp, the CRM...), or the agent's name |
| learned | ms | |
| edited | ms | Optional; set when Yus edits it |

Facts about individual players or parents (availability, contact names, ratings) do **not** go here:
PADEL player facts go in the private `~/Yamhub-private/padel/knowledge.json` on the desktop.
