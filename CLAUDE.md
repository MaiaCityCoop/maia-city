# Maia City — notes for Claude

- **Bun everywhere** (`bun install`, `bun run`, `bunx`). The deployed API runs on Neon Functions' Node 24 runtime, so code under `api/` (except `api/dev.ts`, `api/local.ts`) must not use Bun-only APIs.
- TypeScript everywhere. SvelteKit 3 + Svelte 5 runes; imports use `#lib/...`; public env from `$app/env/public`, declared in `src/env.ts`.
- Two cloud environments only: Neon branches `next` and `live`. Everything else (local dev, sessions, CI, tests) runs on PGlite.
- `api/config.ts` decides the mode: on `live` the API is the **account system** (Better Auth + passkeys + JWT, `api/auth.ts`); everywhere else it only verifies live's JWTs (`api/identity.ts`). Never add accounts, sessions or auth tables outside live.
- **Every query and mutation is an operation in `api/ops/`** (zod input, minimum role). Routes and the MCP (`api/mcp.ts`) only call `runOp`. Admin-only writes are enforced there.
- **Environment differences live only in adapters** (`api/adapters/`, `src/lib/live/`). Never branch on the environment anywhere else. Any adapter change must keep `test/contract.test.ts` passing.
- Migrations: `db/migrations/{accounts,env}/NNNN_*.sql`, applied once and in order. Never edit one that has run on `next` or `live`; add a new one. Seed data in `db/seed.sql` never runs on live.
- Live queries must be read-only, deterministic, on tables with a primary key and no RLS. Writes return `pg_current_xact_id()::text AS txid`.
- MCP is admins only. Keep new routes under `/api/*` (JWT required).

## Branching and shipping

- Each feature on its own branch from `main` (`feat/<name>`, `fix/<name>`), merged into `main` by PR.
- Use `/ship` to commit, push, open the PR into `main`, review and follow it. Never merge yourself.
- Promotion is by PR only: `main` → `next` → `live`.
- Before pushing: `bun run lint && bun run typecheck && bun run test && bun run build`. For behaviour changes also `bun run test:e2e`.
