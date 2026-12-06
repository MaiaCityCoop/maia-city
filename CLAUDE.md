# Maia City — notes for Claude

- TypeScript everywhere. SvelteKit 3 + Svelte 5 runes; imports use `#lib/...`; public env from `$app/env/public`, declared in `src/env.ts`.
- `api/` (Hono) is deployed as the Neon Function `api` on every Neon branch. `api/config.ts` decides the mode: on `live` it is the **account system** (Better Auth + passkeys + JWT, `api/auth.ts`); everywhere else it only verifies live's JWTs (`api/identity.ts`).
- Never add accounts, sessions or auth tables outside live. Per-environment state goes in `db/env.sql`; account-only state in `db/accounts.sql`; demo data in `db/seed.sql` (never runs on live).
- Roles: `account_role` (live) is the default everywhere; `member.role` overrides it per environment, except on live. Admin-only writes are enforced in the API routes.
- Live queries live in `api/realtime.ts`: read-only, deterministic, tables with a primary key and no RLS. Writes return `pg_current_xact_id()::text AS txid`.
- Keep it locked down: new routes go under `/api/*` (JWT required); add admin checks for writes.

## Branching and shipping

- Each feature on its own branch from `main` (`feat/<name>`, `fix/<name>`), merged into `main` by PR. Each PR gets a Neon branch `preview/pr-N` and a preview at `https://next.maia.city/pr-N/`.
- Use `/ship` to commit, push, open the PR into `main`, review and follow it. Never merge yourself.
- Promotion is by PR only: `main` → `next` → `live`.
- Before pushing: `npm run lint && npm run typecheck && npm run build`. For behaviour changes also `npm run test:e2e` (localhost Neon branch only).
