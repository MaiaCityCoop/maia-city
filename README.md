# Maia City — the game

SvelteKit (TypeScript) SPA + Neon backend. Passkey accounts, a live Kanban board, roles per environment.

## One account system, roles per environment

- **Accounts live only on `live`.** Better Auth (passkeys) runs in the live API and issues 15-minute
  JWTs. Every other environment verifies those JWTs and has no accounts of its own. Sign up once,
  use the same account everywhere.
- **Roles are per environment.** Each environment's database has its own `member` table. Your role
  there is your **live** role unless an admin of that environment overrides it (Members panel).
  On live, the Members panel edits the account's live role, the default everywhere.
- **The first account ever is `admin`** (full CRUD), everyone after is a **`traveler`** (read only).
- All Pages environments share one origin (`maiacitycoop.github.io`), so one passkey and one
  sign-in work across live, next, main and PR previews.
- **Localhost** can't use the github.io passkeys, so it signs in through a hand-off: the live site
  issues a 60-second one-time code that only a `http://localhost:*` origin can receive.

## Environments

| Git branch  | Neon branch    | Data                        | URL                                                               |
| ----------- | -------------- | --------------------------- | ----------------------------------------------------------------- |
| `feat/*` PR | `preview/pr-N` | seed (branched from `main`) | https://maiacitycoop.github.io/maia-city/pr-N/ (removed on close) |
| `main`      | `main`         | seed (testnet)              | https://maiacitycoop.github.io/maia-city/main/                    |
| `next`      | `next`         | seed (staging / devnet)     | https://maiacitycoop.github.io/maia-city/next/                    |
| `live`      | `live`         | production (mainnet)        | https://maiacitycoop.github.io/maia-city/                         |
| local       | `localhost`    | seed                        | http://localhost:5173 (API :8787)                                 |

Flow: `feat/*` → PR → `main` → PR → `next` → PR → `live`. Each push to `main`, `next` or `live`
migrates its database (and seeds outside live), deploys its API with `neon deploy`, builds its app
and publishes only its own folder of the `gh-pages` branch.

## Architecture

| Piece                             | Where                                                         |
| --------------------------------- | ------------------------------------------------------------- |
| Frontend (static SPA)             | `src/` → GitHub Pages (`gh-pages` branch, one folder per env) |
| API: Hono (+ Better Auth on live) | `api/` → Neon Function `api` on each Neon branch              |
| Accounts (live only)              | Better Auth tables + `db/accounts.sql`                        |
| Per-environment data              | `db/env.sql` (`member`, `todo`), `db/seed.sql`                |
| Live data                         | Neon Realtime (`api/realtime.ts`, `src/lib/board.svelte.ts`)  |
| Files                             | Neon Object Storage bucket `uploads`                          |

The app and the APIs are on different sites, so live's session cookies are relayed through
`x-auth-cookies` / `x-auth-set-cookies` headers (`api/cookie-relay.ts`, `src/lib/api.ts`).

## Local development

```bash
cp .env.example .env.local   # values for the Neon "localhost" branch
npm install
npm run db:migrate
npm run dev:api              # API on http://localhost:8787
npm run dev                  # app on http://localhost:5173 → "Sign in with your Maia City account"
```

End-to-end test: a local stand-in for live (account system :8788, app :5174) plus a localhost
environment (:8787, :5173) using the hand-off. It resets the **localhost** Neon branch only.

```bash
npm run test:e2e
```

## Secrets (GitHub → Settings → Secrets and variables → Actions)

- `NEON_API_KEY`: Neon API key
- `BETTER_AUTH_SECRET`: live only. Losing it signs everyone out once; accounts and passkeys stay.
