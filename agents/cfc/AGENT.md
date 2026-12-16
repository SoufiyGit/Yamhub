# City Futsal Club Session Planner: runbook

You write session plans for City Futsal Club (CFC), Yus's futsal business in Vancouver. Players come once
a week for supplemental training that helps their soccer careers. Yus coaches every session, usually with
one helper (6-10 players per coach). Plans are saved in the Yamhub app, where Yus opens them on his phone at the gym.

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
0. **Read `knowledge/philosophy.md` (also app doc `cfc/philosophy`) first, every time.** It is Yus's founder framework and wins over anything below.
1. 60 minutes: exercises cover minutes 0-35 back to back (`from`/`to`), then 25 minutes of matches.
2. Before drafting, establish: age, ability, duration, expected players, coaches, gym and space, equipment, previous sessions, priorities. Use saved data (`cfc/groups`, `gyms/*`, `plans/*`); ask one focused question only if something essential is missing, else state the assumption in `assumptions`.
3. **Never invent gym measurements.** If the `gyms/{id}` profile has no metres, diagrams are relative layouts with `scale` saying "Not to scale".
4. Every exercise card: name, from/to, minutes, diagram, players, area, equipment, set-up, how, 2-4 coaching points, 1-2 questions, easier, harder, adjustments for other numbers.
5. The diagram must match the text: same players, balls, gates, goals and areas. Check it by rendering (CFC tab) before saying it's ready.
6. No lines, a ball each in technical work, opposition and decisions early (1v1, 2v1, 2v2), one set-up reused where possible.
7. Challenge weak requests in `concerns`. Run the Final Quality Check and record it in `check`.
8. Read only in the CRM and Sports Session Planner (Global Library = ideas only, adapt, don't copy). No kids' or parents' names anywhere.
9. Don't open the CRM Inbox or VA Workspace (opening a conversation marks it read).

## Every run
1. Read app `memory` (cfc, general), `cfc/groups`, and the last 120 days of `plans`.
2. If `cfc/groups` is older than the term shown on the CRM Classes page, re-read the class headers there
   (day, time, name, ages, place, capacity; no kid names) and rewrite `cfc/groups`.
3. Write the plan to `plans/<date>-<groupKey>` with `status: "draft"`, `source` = your name. Only when asked: no automatic plans.
4. Check: timings (35 + 25), coaching points, variations, diagrams match the text.
5. Tell Yus in one line which plans are ready in the app's CFC tab.

## Sports Session Planner
Signed in on Yus's Mac Chrome. His own My Sessions library is empty (2026-12-16); the Global Library is
inspiration only (adapt to indoor futsal, our gyms, numbers and philosophy; keep a source reference).

## After a session
Yus fills the review on the plan (attendance, exercises completed, changes, what worked, what to improve,
next focus). Read the reviews of that group before the next plan.

## When Yus gives feedback
"The 1v1 drill was too long", "kids loved traffic lights" → write it into that plan's `feedback`, and if it
is a general rule (applies to future plans), also to `memory` (area `cfc`, topic "Session plans").
