# @wabot-dev/monitor

**An open-source, read-only operational dashboard for apps built with [`@wabot-dev/framework`](https://www.npmjs.com/package/@wabot-dev/framework).**

Point it at any wabot app's PostgreSQL database and get a server-rendered view of its conversations, messages, errors, async jobs, cron schedules, and response-latency metrics. The monitor never sends messages, runs commands, schedules jobs, or mutates the `wabot` schema — it only observes. It scales with your project: tune pagination, run one instance per database, and configure everything from environment variables.

## What it is

- A **standalone Node process** that connects to a wabot app's Postgres (`DATABASE_URL`), reads the framework's standard `wabot.*` tables, and renders an SSR dashboard at `/monitor`.
- **Authenticated** via a username/password login backed by a stateless JWT session cookie.
- **Portable**: works with _any_ `@wabot-dev/framework` app that uses Postgres persistence — no code changes, no AI/LLM keys required (it never chats).

## What it is not

- **Not a bot.** It sends no messages and runs no commands.
- **Not a writer.** It issues only `SELECT`. A read-only Postgres role is recommended (see [Read-only posture](#read-only-posture)).

## Features

- **Overview** — KPIs (conversations, messages, errors, running jobs, unanswered turns) plus bar charts by channel/type/command and the cron table.
- **Chats** — paginated list with channel/type/search filters and a thread detail view with human/bot bubbles and collapsible function-call JSON.
- **Latency** — turn-based response latency (p50/p95 + histogram) and the unanswered-turn count, derived from `chat_item` sequences.
- **Errors / Jobs / Messages** — paginated browsers with state/type filters and inline error details.
- **Contract-drift protection** — a boot-time check that warns loudly if a framework release changes the JSONB shapes this monitor reads.
- **JWT login** — secure session cookie, logout, and configurable lifetime.

## Requirements

- Node.js **22**
- A PostgreSQL database that the target wabot app writes to (the monitor reads the `wabot` schema)

## Quick start

```bash
npm install
cp .env.example .env   # then fill in DATABASE_URL + your login + JWT secret
npm run dev            # http://localhost:3000/monitor
```

Open `/monitor` — you'll be redirected to the login page. Sign in with the `MONITOR_USERNAME` / `MONITOR_PASSWORD` you set.

## Configuration

Everything is driven by environment variables (see [`.env.example`](./.env.example) for the full reference).

### Required (the app refuses to boot without these)

| Variable                                | Description                                                     |
| --------------------------------------- | --------------------------------------------------------------- |
| `DATABASE_URL`                          | Postgres connection string of the wabot app you want to observe |
| `MONITOR_USERNAME` / `MONITOR_PASSWORD` | Login credentials (constant-time compared)                      |
| `MONITOR_JWT_SECRET`                    | HS256 secret that signs the session JWT                         |

### Optional (defaults shown)

| Variable                      | Default           | Description                                 |
| ----------------------------- | ----------------- | ------------------------------------------- |
| `MONITOR_SESSION_TTL_SECONDS` | `43200` (12h)     | session JWT lifetime                        |
| `MONITOR_SESSION_COOKIE`      | `monitor_session` | cookie name                                 |
| `MONITOR_COOKIE_SECURE`       | `false`           | set `true` behind HTTPS in production       |
| `MONITOR_PAGE_SIZE`           | `50`              | default rows per page on list views         |
| `MONITOR_MAX_PAGE_SIZE`       | `200`             | upper bound for the `?limit=` query param   |
| `MONITOR_THREAD_LIMIT`        | `1000`            | max messages loaded in a chat-thread detail |
| `PORT`                        | `3000`            | HTTP port                                   |
| `DEBUG`                       | —                 | framework log filter, e.g. `wabot:*:info`   |

### Intentionally not configurable

The DB schema (`wabot`), the table shapes (`IChat`/`IChatItem`/`IJobData`), the mount path (`/monitor`), and the design-system stylesheet are defined by `@wabot-dev/framework` and are identical across projects — so they are not exposed as variables.

## Scripts

| Script                     | Description                                                                   |
| -------------------------- | ----------------------------------------------------------------------------- |
| `npm run dev`              | Run in development (TypeScript via `@yucacodes/ts`)                           |
| `npm run dev:watch`        | Dev mode with file watching                                                   |
| `npm start`                | Run in production (via the TypeScript loader — see [Production](#production)) |
| `npm run build`            | Bundle the server to `./dist`                                                 |
| `npm run tsc`              | Type-check only                                                               |
| `npm run fmt`              | Format with Prettier                                                          |
| `npm run test:unit`        | Run unit tests (`src/**/*.unit.test.ts`)                                      |
| `npm run test:integration` | Run integration tests (needs `MONITOR_TEST_DATABASE_URL`)                     |

## How it boots

The entry `src/_run_.ts` validates the required env vars at module load (fail-fast), imports every `@uiController` module for its decorator side effects, then calls the framework's `run()` with `directories: []`:

```ts
import './controllers/MonitorController'
import './controllers/ChatBrowserController'
import './controllers/LatencyController'
import './controllers/AuthController'
import { run, type IProjectRunnerConfig } from '@wabot-dev/framework'

requireEnv('DATABASE_URL')
requireEnv('MONITOR_USERNAME')
requireEnv('MONITOR_PASSWORD')
requireEnv('MONITOR_JWT_SECRET')

export const config: IProjectRunnerConfig = { directories: [] }
if (process.env.WABOT_BUNDLED !== '1') run(config)
```

`directories: []` tells the framework not to scan for bots, chat controllers, commands, or cron handlers — only the Postgres pool, the HTTP server, and the monitor's own UI controllers come up.

## Authentication

The monitor uses a **session JWT in an httpOnly cookie** (not the framework's `Jwt` service, which persists refresh tokens to Postgres — the monitor must stay read-only). The flow:

- `GET /monitor/login` renders a login form (reachable while unauthenticated).
- `POST /monitor/_action/login` validates credentials against the env vars and, on success, signs an HS256 JWT and stores it in an `HttpOnly; SameSite=Lax; Secure?(env)` cookie, then redirects to `/monitor`.
- `POST /monitor/_action/logout` clears the cookie.
- `MonitorAuthMiddleware` guards the dashboard routes: missing/invalid/expired session → `302` to `/monitor/login`.

## Contract-drift protection

The monitor reads the framework's internal JSONB serialization format through raw SQL. The shapes are enforced only inside the framework's TypeScript build, not at the database boundary, so a framework rename could silently break the dashboard (returning `0`/`[]`). The `ContractValidator` samples one row per table and asserts the expected JSONB shapes on the first authenticated request; on mismatch it logs a loud, specific warning (`contract drift: wabot.job data.error.message expected string but missing`). Validation is non-fatal — a drifted field degrades one metric, not the whole product.

## Read-only posture

The monitor issues only `SELECT`. As defense in depth, create a Postgres role with no write grants and point `DATABASE_URL` at it:

```sql
CREATE ROLE monitor_reader LOGIN PASSWORD '...';
GRANT USAGE ON SCHEMA wabot TO monitor_reader;
GRANT SELECT ON ALL TABLES IN SCHEMA wabot TO monitor_reader;
ALTER DEFAULT PRIVILEGES IN SCHEMA wabot GRANT SELECT ON TABLES TO monitor_reader;
```

## Production

Terminate TLS at a reverse proxy and set `MONITOR_COOKIE_SECURE=true` so the session cookie is marked `Secure`. `npm start` runs the monitor via the TypeScript loader (`@yucacodes/ts`), which preserves the decorator metadata the DI container needs; `npm run build` + `npm run start:bundle` produces a bundled artifact (currently limited by the framework build not emitting decorator metadata — prefer `npm start` until that lands upstream).

## Scaling with your project

- **One monitor per database.** Run a separate instance pointed at each wabot app's `DATABASE_URL` — they're independent, stateless, and read-only.
- **Tunable limits.** `MONITOR_PAGE_SIZE`, `MONITOR_MAX_PAGE_SIZE`, and `MONITOR_THREAD_LIMIT` adapt the dashboard to projects with small or very high-volume tables.
- **Safe to co-locate.** Because it only reads, you can point it at a read-replica or the bot's primary DB without affecting bot traffic.
- **Portable across projects.** It reads the framework's standard schema and shapes — no per-project code.

## Project structure

```
src/
  _run_.ts                # entry: env guards + run({ directories: [] })
  config/MonitorConfig.ts # env-driven config (singleton)
  auth/
    MonitorAuthMiddleware.ts  # JWT-cookie guard → /monitor/login
    ContractDriftMiddleware.ts# lazy one-shot contract validation
    SessionJwt.ts             # self-contained HS256 (no DB writes)
  controllers/            # @uiController SSR views + @action login/logout
  repos/                  # read-only SQL repositories over wabot.*
  services/               # stats orchestration + turn-based latency
  ui/                     # Preact SSR pages, components, styles, login
```

## Contributing

This is an open-source project. Contributions are welcome — please run `npm run tsc`, `npm run test:unit`, and `npm run fmt` before submitting a change.

## License

[ISC](./LICENSE)
