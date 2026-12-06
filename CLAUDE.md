# Maia City — notes for Claude

- TypeScript everywhere. SvelteKit 3 + Svelte 5 runes; imports use `#lib/...` (not `$lib`), public env from `$app/env/public` declared in `src/env.ts`.
- Backend is `api/` (Hono) deployed as the Neon Function `api`; it is the only thing that talks to Postgres, Storage and the Realtime secret.
- Every live query lives in `api/realtime.ts` and must be read-only, deterministic, on tables with a primary key and no RLS. Writes return `pg_current_xact_id()::text AS txid`.
- Roles: `db/app.sql` trigger makes the first user `admin`; never let the client set `role`. Admin-only writes are enforced in `api/routes/todos.ts`.
- Keep it locked down: new routes go under `/api/*` (session required); add admin checks for writes.

## Branching and shipping

- Each feature on its own branch from `main` (`feat/<name>`, `fix/<name>`), merged into `main` by PR.
- Use `/ship` to commit, push, open the PR into `main`, review and follow it. Never merge yourself.
- Promotion is by PR only: `main` → `next` (staging, deploys) → `prod` (production, deploys).
- Before pushing: `npm run lint && npm run typecheck && npm run build`. For behaviour changes also run `npm run dev:api`, `npm run dev`, `npm run test:e2e` (localhost Neon branch only).
