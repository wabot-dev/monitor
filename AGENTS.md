# AGENTS.md — how to work in this repo

Read this before changing anything. This is an **open-source, read-only monitor** for apps built with `@wabot-dev/framework`. Most tasks are **extending it**: adding a page, a metric, or a data source. Follow the rules below.

> This file is the source of truth for agents and contributors. It overrides generic best-practice advice when they conflict.

---

## Commands

```bash
npm run dev            # run against .env (TypeScript via @yucacodes/ts)
npm start              # production (via the TS loader — see "Known constraints")
npm run tsc            # type-check (MUST pass)
npm run test:unit      # unit tests (MUST pass) — runner is @yucacodes/ts, NOT tsx
npm run test:integration # only with MONITOR_TEST_DATABASE_URL set (throwaway DB)
npm run fmt            # Prettier --write (run before submitting)
```

`tsx` breaks decorator DI — always run tests/node with `--import=@yucacodes/ts`.

---

## Non-negotiable rules (strong)

These are the rules that, if broken, silently break the monitor. Treat them as hard constraints.

### 1. Read-only — the monitor NEVER writes to the bot's DB

- Repos issue **only `SELECT`** against the `wabot.*` schema. No `INSERT`, `UPDATE`, `DELETE`, no DDL, no migrations.
- The session JWT is self-contained (`SessionJwt`, `node:crypto`) precisely so auth needs **no DB writes** (the framework's `Jwt` service persists refresh tokens — do not use it here).
- Do not add side effects (sending messages, running commands, scheduling). This is an observer.
- Audit check before finishing: grep your diff for `INSERT|UPDATE|DELETE|CREATE|ALTER|DROP` — there must be none in `src/repos`.

### 2. Injectable services are imported as VALUES, never `import type`

A type-only import is erased at emit, so `design:paramtypes` falls back to `Object` and tsyringe throws `TypeInfo not known for "Object"` at runtime.

```ts
// ✅ correct — value import (the class is referenced in emitted metadata)
import { MonitorConfig } from '../config/MonitorConfig'
import { Cookies } from '@wabot-dev/framework'

// ❌ wrong — erased; constructor injection fails
import type { Cookies } from '@wabot-dev/framework'
```

### 3. Every repo query is fault-tolerant

Each repository method wraps its SQL in `try/catch` and returns a **safe default** (`0` for counts, `[]` for lists). A missing table, a drifted row, or a bad connection must degrade one widget — never take down the dashboard. The boot `ContractValidator` makes the _reason_ visible; the per-query guard keeps the page rendering.

```ts
async countThings(): Promise<number> {
  try {
    const { rows } = await this.pool.query('SELECT COUNT(*)::int AS count FROM wabot.thing')
    return Number(rows[0]?.count ?? 0)
  } catch {
    return 0
  }
}
```

### 4. No per-deployment values in code — everything tunable is an env var

Add knobs to `src/config/MonitorConfig.ts` (`@singleton`, read in the constructor). Required vars are also fail-fast checked at module load in `src/_run_.ts`. Do not hardcode page sizes, limits, credentials, or secrets.

### 5. Styling follows the wabot-design non-negotiables

The page links `wabot-design.css`. Reuse its tokens (`--c-*`, `--sp-*`, `--r-*`, `--fs-*`), wrap colors in `rgb(var(--c-…))`.

- **No borders. No shadows.** Separate by background-color contrast (`--c-bg` → `--c-bg-sunken` → `--c-bg`), never by lines.
- **No hover changes.** Keep `:focus-visible` (2px accent ring) and `:active` only.
- **Primary action = dark pill** (`.btn` / `<button type="submit">`). The accent (`--c-brand`) is for focus rings and at most one CTA per view.
- **Sentence case.** No emoji/unicode as icons.
- Monitor-specific CSS lives in `src/ui/styles.ts` (`MONITOR_CSS`). Do not redeclare design-system components (cards, badges, tables, inputs).

### 6. If you read a new JSONB shape, declare it

The framework's table shapes are enforced only inside its TypeScript build, not at the DB boundary. Anything the monitor reads through raw SQL must be asserted in `src/repos/expectedShapes.ts` so the `ContractValidator` warns on drift instead of serving silent zeroes.

### 7. Two clocks — be explicit

`created_at` is a DB `timestamptz`; `error.time`, `startedAt`, `successAt`, `lastRunAt`, `nextRunAt` are epoch-ms stored in JSONB. Document per query which clock a time-window filter uses, and coerce epoch-ms with `Number(...)`. Latency uses `created_at` exclusively.

---

## Architecture map

```
src/
  _run_.ts                  entry: env guards + run({ directories: [] }) — NO bot scanning
  config/MonitorConfig.ts   all env config (@singleton)
  auth/
    MonitorAuthMiddleware.ts   JWT-cookie guard → 302 /monitor/login
    ContractDriftMiddleware.ts lazy one-shot contract validation (1st authed request)
    SessionJwt.ts              self-contained HS256 (no DB)
  controllers/              @uiController SSR @view pages + @action login/logout
  repos/                    read-only SQL over wabot.* (fault-tolerant per method)
    expectedShapes.ts       the JSONB contract this monitor depends on
  services/                 orchestration: stats + turn-based latency
  ui/                       Preact SSR: pages, components (MonitorShell, KpiCard, BarList,
                            DataTable, Section, Pager), styles, LoginPage
```

Layers, top-down: **controller → service → repository → SQL**. UI is pure SSR (Preact) with no client JS except optional islands. Dependency injection is via `@wabot-dev/framework` (`@singleton`, `@injectable`, constructor injection).

---

## How to add a new page with custom data

Concretely: a **"Tools" page** at `/monitor/tools` showing function-call usage from `chat_item`.

### 1. Repository method (read-only, fault-tolerant) — `src/repos/MonitorStatsRepository.ts`

Add a method that aggregates the custom data:

```ts
async toolsByUsage(): Promise<INameCount[]> {
  return this.nameCounts(
    `SELECT data->'functionCall'->>'name' AS name, COUNT(*)::int AS count
       FROM wabot.chat_item
      WHERE data->>'type' = 'functionCall'
      GROUP BY 1 ORDER BY count DESC LIMIT 20`,
  )
}
```

If you read a **table or field not already in `expectedShapes.ts`**, declare it there (rule 6).

### 2. Service — expose it through the stats DTO (or a new `@injectable` service)

For a single aggregate you can return it directly from the controller via the repo. For anything orchestrated, add a service method that the controller injects.

### 3. Controller — `src/controllers/ToolsController.tsx`

Mirror the existing controllers: same base path, same middlewares (auth + drift), one `@view`.

```tsx
import { uiController, view } from '@wabot-dev/framework/ui'
import { MonitorAuthMiddleware } from '../auth/MonitorAuthMiddleware'
import { ContractDriftMiddleware } from '../auth/ContractDriftMiddleware'
import { MonitorConfig } from '../config/MonitorConfig'
import { MonitorStatsRepository } from '../repos/MonitorStatsRepository'
import { ToolsPage } from '../ui/tools'

@uiController({
  path: '/monitor',
  middlewares: [MonitorAuthMiddleware, ContractDriftMiddleware],
  head: { preconnect: ['https://design.wabot.dev'] },
})
export class ToolsController {
  constructor(
    private repo: MonitorStatsRepository,
    private config: MonitorConfig,
  ) {}

  @view({ path: 'tools', title: 'Tools · Monitor' })
  async index() {
    const tools = await this.repo.toolsByUsage()
    return <ToolsPage rows={tools} />
  }
}
```

Then **register it** by adding a side-effect import in `src/_run_.ts`:

```ts
import './controllers/ToolsController'
```

### 4. Page component — `src/ui/tools.tsx`

Wrap in `MonitorShell` and reuse the kit. Follow the design rules (no borders, token colors).

```tsx
import { BarList, MonitorShell, Section } from './components'

export function ToolsPage({ rows }: { rows: { name: string; count: number }[] }) {
  return (
    <MonitorShell active="tools">
      <div class="topbar">
        <h2>Tools</h2>
        <span class="meta">{rows.length} funciones</span>
      </div>
      <Section title="Uso por función">
        <BarList items={rows} />
      </Section>
    </MonitorShell>
  )
}
```

### 5. Add the nav entry — `src/ui/components.tsx`

Append to `NAV`:

```ts
['Tools', 'tools'],
```

### 6. Done — verify

`npm run tsc` → `npm run dev` → open `/monitor/tools` (auth redirects to login). Empty/zero state must render (rule 3).

---

## How to add a metric to an existing page

1. Add the read-only, fault-tolerant repo method (rule 1, 3).
2. Add it to the service's DTO (e.g. a new field on `IMonitorDashboard`).
3. Render it with `KpiCard` (for a number) or `BarList` (for a breakdown) inside the page.
4. If it is time-windowed, declare which clock it uses (rule 7).

---

## Testing

- **Unit**: `createUiHarness({ controllers, register })` from `@wabot-dev/framework/testing` mounts the real pipeline (middlewares, validation, SSR). Register fakes for repos/services and real `MonitorConfig` + `SessionJwt`; pass the session cookie via `headers: { Cookie: 'monitor_session=<jwt>' }`. For the unauthenticated case, assert the redirect lands on the login page (the harness follows the 302).
- **Integration**: gated on `MONITOR_TEST_DATABASE_URL` (a **throwaway** DB — never the app's `DATABASE_URL`). Cleanup deletes only seeded fixture rows, never `DROP TABLE`.

---

## Non-trivial changes → OpenSpec

Anything beyond a small extension (a new capability, a behavior change, a fix with design trade-offs) goes through OpenSpec: `openspec/changes/<name>/` with `proposal.md`, `design.md` (Decisions), `specs/`, `tasks.md`. Use the explore/propose/apply/archive commands in `.opencode/`. Keep `tasks.md` checkboxes truthful — reopen + annotate when verification shows a gap.

---

## Known constraints

- **Production launch**: `npm start` runs via the `@yucacodes/ts` loader. The framework's esbuild bundle (`npm run start:bundle`) does not emit `design:paramtypes`, so DI fails there (`TypeInfo not known …`). Use `npm start` until the framework build emits decorator metadata (tracked as task 10.8).
- **The monitor reads the framework's standard schema** (`wabot.*`) and JSONB shapes — identical across projects, so not exposed as config. Point `DATABASE_URL` at any wabot app's Postgres.

## License

ISC (see [LICENSE](./LICENSE)).
