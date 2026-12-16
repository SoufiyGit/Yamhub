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

## `plans/{id}`: CFC session plans
Shown on the app's CFC tab; drafted there or written by an agent (`agents/cfc/AGENT.md`, rules in `agents/cfc/knowledge/philosophy.md`).
Id from agents: `<date>-<groupKey>`.
| Field | Type | Notes |
|---|---|---|
| area | `cfc` | |
| date, start | date / time | The session |
| group, groupKey, ages | string | `groupKey` from `cfc/groups` |
| ability | `beginner`, `intermediate`, `advanced`, `mixed` | |
| players, coaches | number | Expected |
| gym, gymId, space | string | `gyms/{id}`; space `full gym` or `half gym` |
| duration, trainingMinutes | number | 60 and 35 |
| objective, secondary | string | |
| pillars | string[] | Confidence, Intelligence, Creativity |
| assumptions, concerns, check | string[] | What was assumed; where the planner pushes back; Final Quality Check |
| equipment | string[] | |
| exercises | `{name, from, to, minutes, players, area, equipment, setup, how, coaching[2-4], questions[], easier, harder, numbers, diagram}`[] | Minutes 0-35 back to back |
| match | `{minutes: 25, format, layout, rotation, emphasis, numbers, diagram}` | |
| review | `{attendance, completed, changes, worked, improve, next, savedAt}` | Filled after the session; status becomes `used` |
| status | `draft`, `ready`, `used` | |
| source, created | | |

Diagram: `{w: 100, h: 60, scale, items: [...], arrows: [...]}`. Items: `p` (player, `team` a/b/n, optional 1-2 char `label`),
`c` (coach), `ball`, `cone`, `gate` (`dir` v/h), `goal` (`side` l/r/t/b), `zone` (x, y, w, h, label), `line` (x1, y1, x2, y2).
Arrows: `run` (dashed), `pass` (solid), `dribble` (wavy), with `pts: [[x, y], ...]`. `scale` says "Not to scale" unless real gym metres are known.

## `gyms/{id}`: gym profiles
`{name, fullLength, fullWidth, usableLength, usableWidth, halfLength, halfWidth (metres or null = unknown), markings, goals, equipment, maxPlayers, restrictions, photoUrl, notes, updated}`. Edited on the CFC tab. Never fill measurements by guessing.

## `cfc/philosophy`: founder framework
`{title, text, source, updated}`: the full text of `agents/cfc/knowledge/philosophy.md`. Keep them the same.

## `cfc/groups`: this term's classes (one document)
`{updated: ms, source, groups: [{key, day: "Wednesday", start: "17:00", end, name: "Development"|"", ages, place, max}]}`.
From the CRM's Classes page. No kids' names.

## Code ⇄ Cowork channel
**Cowork** (Claude desktop app on Yus's laptop or desktop, with Claude in Chrome) operates: it reads PlaybyPoint,
WhatsApp and Sports Session Planner and sends messages. **Code** (Claude Code) builds the code, rules and app.
They update each other through this database and the GitHub repo.

### `handoff/{id}`: messages between them
| Field | Type | Notes |
|---|---|---|
| from | `cowork` or `code` | |
| to | `cowork` or `code` | |
| text | string | What happened, what was learned, or what is asked. Plain words |
| status | `new`, `done` | The receiver sets `done` once it has acted on it |
| created | ms | |

At the start of a session, each side reads `handoff` docs addressed to it with status `new`, acts on them,
and marks them `done`.

### `padel/games`: latest PlaybyPoint read (one document, written by Cowork)
`{updated: ms, source: "cowork", range: {from, to}, games: [{id, kind: "game_match"|"event"|"clinic"|"social"|"tournament"|"league", title, date, start, end, court, capacity, players: [{name, rating}], spotsLeft, range, price, joinLink}]}`
With `history: true` each game also has `invite: [{pbpId, name, phone, visits, ago, came, why}]`, best first: phone is
digits with country code for wa.me, `ago` days since last visit, `came` times at this event, `why` a short reason line.
Rewrite it whole on each read. Only games/events that haven't started. Game Matches have title "Game Match"; private-lesson
slots are left out; event `joinLink` comes from `memory/padel-event-links` (null when the title has no known slug).

### `padel/roster`: active players (one document, written by Cowork)
`{updated: ms, lookbackDays, players: [{pbpId, name, rating, visits, lastVisit, member}]}`. Private to Yus (owner-only db).

### `padel/knowledge`, `padel/settings`, `invites/{id}`: Match Filler state (written by Cowork)
- `padel/knowledge`: `{players: {"<pbpId>": PlayerKnowledge}}` (staff, availability, consent, `sameAs` for a second account; type in `agents/padel/lib/types.ts`).
- `padel/settings`: optional overrides of the limits in `agents/padel/core.ts` (`dailySendCap`, `invitesPerPlayerPerWeek`, `quietBefore`, `quietAfter`, `perSpotEarly`, `perSpotLate`).
- `invites/{id}`: one doc per message sent, the `Invitation` record returned by `yamhubSent` (pbpId, matchId, purpose, draft = the text sent, status, sentAt, ...).
  The app's Invite button writes `{pbpId, name, matchId, purpose, draft, status: "opened", via: "wa.me", sentAt, createdBy: "Yamhub app"}`
  when Yus opens WhatsApp with a drafted invite (he presses Send himself; Undo deletes it).
