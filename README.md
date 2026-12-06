# Maia City — the game

SvelteKit (TypeScript) SPA + Neon backend. Passkey sign-up/sign-in, a live Kanban board.

- **First user to sign up is `admin`** (full CRUD), everyone after is a **`traveler`** (read only).
- **Sync architecture:** the board is a Neon Realtime live SQL query (the successor to Electric).
  The API seals the query; the browser subscribes and receives every committed change. Writes go
  through the API, which returns the write's `txid` so the UI waits until its own change is synced.
- **Locked down by default:** every API route needs a session, writes need `admin`, CORS and Realtime
  only accept the app's own origin, passwords are off (passkeys only), auth is rate limited, the
  bucket is private (downloads via 60-second presigned URLs), `PUBLIC` has no grants.

## Architecture

| Piece                                    | Where                                                                        |
| ---------------------------------------- | ---------------------------------------------------------------------------- |
| Frontend (static SPA)                    | `src/` → GitHub Pages (`adapter-static`)                                     |
| API: Hono + Better Auth (passkey plugin) | `api/` → Neon Function `api`                                                 |
| Database                                 | Neon Postgres 18 (`db/app.sql`, Better Auth tables via `npm run db:migrate`) |
| Live data                                | Neon Realtime (`api/realtime.ts`, `src/lib/board.svelte.ts`)                 |
| Files                                    | Neon Object Storage bucket `uploads` (card attachments)                      |
| Neon config                              | `neon.ts`                                                                    |

Managed Neon Auth does not expose passkeys, so Better Auth runs self-managed inside the function.
The app and the API are on different sites, so Better Auth's cookies are relayed through
`x-auth-cookies` / `x-auth-set-cookies` headers (`api/cookie-relay.ts`, `src/lib/api.ts`).

## Environments

| Git branch               | Neon branch  | URL                                                     |
| ------------------------ | ------------ | ------------------------------------------------------- |
| feature branches / local | `localhost`  | http://localhost:5173 (API on :8787)                    |
| `main` (integration)     | — (CI only)  | —                                                       |
| `next`                   | `next`       | https://maiacitycoop.github.io/maia-city-the-game/next/ |
| `prod`                   | `production` | https://maiacitycoop.github.io/maia-city-the-game/      |

Flow: `feature/*` → PR → `main` → PR → `next` → PR → `prod`. Pushing to `next` or `prod` runs
`.github/workflows/deploy.yml`: DB migration, `neon deploy` (function, bucket, realtime), health
check, then both Pages builds.

## Local development

```bash
cp .env.example .env.local   # fill in values for the Neon "localhost" branch
npm install
npm run db:migrate
npm run dev:api              # API on http://localhost:8787
npm run dev                  # app on http://localhost:5173
```

End-to-end test (resets the **localhost** branch only; virtual passkey authenticator):

```bash
npm run test:e2e
```

## Secrets (GitHub → Settings → Secrets and variables → Actions)

- `NEON_API_KEY` — Neon API key (console.neon.tech → Account → API keys)
- `BETTER_AUTH_SECRET_NEXT`, `BETTER_AUTH_SECRET_PROD` — random 32-byte hex each
