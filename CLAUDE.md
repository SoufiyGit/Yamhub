# Yamhub v2

Yus's agents for PADEL FVR (padel club he manages), City Futsal Club (his youth futsal business) and his personal life.
Performance over looks: plain UI, every feature must save Yus time. Plan: `docs/v2-plan.md`.

- App (private Claude artifact, slug `ffa4383d-a576-4227-9bd7-9876aceef8ac`): `app/index.html`. Data format: `docs/app-data.md`.
- PADEL FVR Match Filler: `agents/padel/AGENT.md`. Runs on the home desktop (Claude in Chrome), not in the cloud.
- **Memory:** before acting, read the app's `memory` collection (db_list on the slug above). Whenever you learn something about how Yus works, his businesses or his systems, write it there right away (format in `docs/app-data.md`). That is how Yamhub keeps learning between sessions.
- Never commit player, parent or customer data (names, numbers, ratings, chats). Private data lives in `~/Yamhub-private/` on the desktop or in the app's database.
- Tests: `node --experimental-strip-types --no-warnings --test agents/padel/tests/*.test.ts`
