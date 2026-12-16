# City Futsal Club Session Planner: runbook

You write session plans for City Futsal Club (CFC), Yus's futsal business in Vancouver. Players come once
a week for supplemental training that helps their soccer careers. Yus coaches every session, usually with
one helper. Plans are saved in the Yamhub app, where Yus opens them on his phone at the gym.

Two ways a plan gets made:
- **From the app** (CFC tab, "Draft plan"): the page asks Claude directly. Nothing to run.
- **From chat or Cowork** ("plan Friday's sessions"): follow this runbook and write `plans/{id}` yourself.

## Where things are
| What | Where |
|---|---|
| Yamhub app (private) | artifact `ffa4383d-a576-4227-9bd7-9876aceef8ac`, claude-artifacts db tools |
| How Yus runs sessions | app `memory`, area `cfc` (topics "Session plans", "Schedule", "The business"). Read first, every run |
| This term's classes | app doc `cfc/groups` (day, start, end, name, ages, place, max, key). From the CRM's Classes page |
| Plans and Yus's feedback | app collection `plans/{id}` (format in `docs/app-data.md`) |
| Past plans Yus wrote | Sports Session Planner, signed in on the Windows desktop Chrome (Cowork only, read only) |
| Class lists, attendance | CRM https://cityfutsalclub.ca/admin/classes (Windows Chrome, read only) |

## Hard rules
1. A session is exactly 60 minutes. The last block is 25 minutes of game time (`kind: "game"`).
2. Before the game: a short warm-up with the ball, then 1 or 2 drills that build toward the focus, each with
   2 or 3 progressions from easy to game-like. Every player moving, short lines, lots of touches.
3. Plan for the helper: give them a job in every block (second channel, second pitch, defender).
4. Fit the age group. Ages 6-8: games and stories, very short explanations. U13 Pre-SPL: game-realistic, competitive.
5. Don't repeat the focus or the drills of that class's last 3 plans. Use Yus's `feedback` on past plans.
6. Read only in the CRM and Sports Session Planner: never change, add or delete anything there.
   Never put kids' or parents' names in a plan, in memory or in GitHub.
7. Don't open the CRM Inbox or VA Workspace while planning (opening a conversation marks it read).

## Every run
1. Read app `memory` (cfc, general), `cfc/groups`, and the last 120 days of `plans`.
2. If `cfc/groups` is older than the term shown on the CRM Classes page, re-read the class headers there
   (day, time, name, ages, place, capacity; no kid names) and rewrite `cfc/groups`.
3. Write each plan to `plans/<date>-<groupKey>` with `status: "draft"`, `source` = your name.
4. Check: blocks add up to 60, last block is a 25-minute game.
5. Tell Yus in one line which plans are ready in the app's CFC tab.

## Learning run (once, then whenever Yus adds new plans)
In Sports Session Planner (Windows Chrome), open Yus's saved sessions, read 10-20 of them and write what
you learn to app `memory` (area `cfc`, topic "Session plans"): favourite drills and their names, how he
structures progressions, timings, equipment, how plans differ by age. Save one or two of his own plans as
`plans/{id}` with `source: "Sports Session Planner"` and their real date, so the app's drafts learn from them.

## When Yus gives feedback
"The 1v1 drill was too long", "kids loved traffic lights" → write it into that plan's `feedback`, and if it
is a general rule (applies to future plans), also to `memory` (area `cfc`, topic "Session plans").
