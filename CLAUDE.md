# Yamhub v2

Yus's agents for PADEL FVR (padel club he manages), City Futsal Club (his youth futsal business) and his personal life.
Performance over looks: plain UI, every feature must save Yus time. Plan: `docs/v2-plan.md`.

- App (private Claude artifact, slug `ffa4383d-a576-4227-9bd7-9876aceef8ac`): `app/index.html`. Data format: `docs/app-data.md`.
- PADEL FVR Match Filler: `agents/padel/AGENT.md`. Runs in **Cowork** (Claude desktop app + Claude in Chrome), not in the cloud. Code and Cowork pass work through the app's `handoff`, `memory`, `padel/*` and `invites` (see `docs/app-data.md`). At the start of a session, read `handoff` docs to you with status `new`.
- CFC Session Planner: `agents/cfc/AGENT.md` (app CFC tab, `plans/*`, `cfc/groups`). CFC CRM is the separate repo `SoufiyGit/cfc-website` (site cityfutsalclub.ca).
- After changing `agents/padel/core.ts` or `lib/`, run `npm run build:planner` and commit `tools/yamhub-planner.js`.
- **Memory:** before acting, read the app's `memory` collection (db_list on the slug above). Whenever you learn something about how Yus works, his businesses or his systems, write it there right away (format in `docs/app-data.md`). That is how Yamhub keeps learning between sessions.
- Never commit player, parent or customer data (names, numbers, ratings, chats). Private data lives in `~/Yamhub-private/` on the desktop or in the app's database.
- Tests: `npm test`
