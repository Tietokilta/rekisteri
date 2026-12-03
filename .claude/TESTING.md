# Testing Guide

Single reference for writing and changing tests in `rekisteri` (Vitest unit, Vitest integration, Playwright e2e). Lint enforces mechanical Playwright and Vitest rules via `pnpm check`; this guide covers the judgement calls lint cannot make.

## 1. Choosing the level

**Push down** every check to the lowest level that can catch the bug. Test observable behaviour at every level so refactors rarely break tests.

| Level | Location | Scope |
|---|---|---|
| Vitest unit | `tests/unit/` | Pure logic: parsers, date math, schemas, predicates, state selection, cookie/redirect helpers with fake jars. No Docker. |
| Vitest integration | `tests/integration/` | Real Postgres rules: SQL queries, constraints, triggers, transactions, server guards, multi-table writes, and OIDC HTTP protocol/claims. |
| Playwright `e2e` | `e2e/` | Browser-only wiring and critical user journeys: form → remote → UI re-render, focus/a11y/pointer behaviour, client state machines, storage across reloads, live subscriptions, i18n routing, camera/passkey ceremonies. |

- Extract pure rules from `.svelte` components and `*.remote.ts` handlers into `src/lib/` so permutations live in unit tests instead of booting Postgres or a browser.
- Prefer real-Postgres integration tests over mocked-DB unit tests: mocking the database removes confidence in the integration.
- Keep e2e to one happy path and one representative failure-rendering path per UI surface. When an e2e test's only assertion is a DB check of a server rule, push it down to integration.
- When an e2e test catches a bug no lower test catches, add the lower test.
- Delete an overlapping test only when another test covers the same behaviour *and* fails for the same bug; otherwise push it down.

## 2. Setup and test data

Arrange preconditions directly rather than clicking through the UI, unless that UI step is what you are testing.

- **API vs DB setup**: Playwright's documented mechanism is `APIRequestContext`. `page.request` and `context.request` share cookies with the browser context (use them for authenticated setup calls); create `request.newContext()` when cookie isolation matters. Direct DB seeding via Drizzle is a house convention here for speed and control.
- **Fixtures over hooks**: Encapsulate setup and teardown in fixtures rather than `beforeEach`/`afterEach`. Fixtures are on-demand and still run teardown when a test fails. Build factories as fixtures that record created IDs and delete only those IDs in teardown.
- **Injectable DB for integration tests**: Accept a `db` (or executor) parameter on server functions — or keep the module's DB injectable — so integration tests call the real server module instead of duplicating SQL queries in test files.
- **File uploads**: Pass an in-memory buffer to `setInputFiles({ name, mimeType, buffer: Buffer.from(csv) })` instead of writing temporary files to disk.

## 3. Assertions

### Browser (Playwright)

- **Assert what the user sees first.** If the outcome renders on another page, navigate there — that stays black-box.
- **Positive anchor before negative assertions** (project rule): Before asserting an element is hidden, assert a rendered anchor on the target page (a heading, loaded control, or sibling row). Without an anchor, `toBeHidden()` passes immediately on an unloaded or broken page (e.g. a "hides membership" test passing before `/fi/new` renders).

```ts
await isolatedPage.goto(route("/[locale=locale]/new", { locale: "fi" }));
await expect(isolatedPage.getByRole("heading", { level: 1 })).toBeVisible(); // positive anchor
await expect(isolatedPage.getByText(/1\.8\.2051/)).toBeHidden();
```

- **Assertion helpers** are named `expect…` (e.g. `expectSignedInAs`); lint counts those as assertions. To narrow a value the test needs (a row it just created), use `assert(row, "…")` from `node:assert` instead of an `if`/`throw`.

- **Server-side post-conditions**: Legitimate when the effect is invisible to the acting user (audit rows, queued/sent email, revoked tokens, idempotency, or another user's state). Prefer an API read (`page.request`) over SQL so tests survive schema refactors. Fall back to SQL only when no API exposes the state: select narrowly by the ID the test created, assert business-meaningful columns, and wrap in `expect.poll` because writes can settle after the UI.
- **Retrying blocks**: `expect.poll` defaults to a 5 s timeout. `expect(fn).toPass({ timeout })` defaults to timeout `0` and ignores the global expect timeout — always pass an explicit `timeout`.
- **Soft assertions**: `expect.soft` marks the test failed without aborting (no closing hard assertion needed). Use it when checking several form fields or table cells at once; keep regular `expect` for navigation and preconditions.

### Vitest

- **Specific error matchers**: On Postgres constraint errors, assert the constraint name (e.g. `.rejects.toMatchObject({ cause: { constraint_name: "member_user_or_org" } })`) rather than matching any error.
- **Parameterized cases**: Use `it.for([...])` instead of a `for` loop inside one `it` so failures pinpoint the exact case.
- **Unordered SQL aggregates**: Add `ORDER BY` to the query when order matters; otherwise assert length plus `expect.arrayContaining(...)`.

## 4. Test isolation and parallelism

E2E runs with `fullyParallel` (tests within one file spread across workers) and is sharded across CI jobs, so every test must pass in any order alongside every other test, including the others in its own file.

- **Unique data**: Generate IDs and emails with `crypto.randomUUID()` (`Date.now()` collides within one millisecond, and fixed values collide across workers).
- **Tracked cleanup**: Delete only the specific IDs the test created — never broad sweeps in `beforeEach` (e.g. deleting all memberships before 2022 races with parallel workers) or `LIKE` pattern deletes.
- **Independent tests**: Each test arranges its own state instead of chaining off tokens or rows from an earlier test (e.g. chained OIDC token/consent tests). When a file genuinely requires intra-file order, use `test.describe.configure({ mode: "default" })` (in order, one worker) rather than `serial`. Reserve `serial` for when later tests must be skipped if an earlier one fails; `serial` also retries the whole group together.
- **Shared singletons**: `app_customization` (`id = 1`) is a global row. Parallel tests writing to it race each other and any "latest audit row" query; keep e2e writes to it in one in-order file and check the audit diff in integration tests.
- **Multi-user flows**: Open a second `browser.newContext()` inside the same test and close it in `finally`.
- **Retries and flakiness**: CI retries are a safety net, not a fix — a test that fails then passes on retry is a defect. On failure Playwright discards the worker and spawns a new one, so worker-scoped fixtures must be idempotent.

## 5. Waits, time, and external services

- **Actionability and web-first assertions**: Playwright actions auto-wait for visibility, stability, event reception, and enabled state, and web-first assertions retry. Clicking a button then asserting the resulting UI is not a race; use `waitForURL` or `expect(page).toHaveURL` only when the URL itself is the assertion (replaces `waitForNavigation`).
- **Hydration**: Server-rendered buttons are visible before Svelte attaches their handlers, so a click right after a full page load can do nothing. After `goto`/`reload`, call `waitForHydration(page)` (`e2e/helpers/hydration.ts`, waits for the root layouts' `html[data-hydrated]`) before using UI that needs JavaScript: sheets, dialogs, client-side validation. Forms built on remote functions work without it.
- **Toasts**: Dismiss toasts explicitly or assert toast count before and after, rather than waiting out multi-second auto-hide timers.
- **Real waits**: When a test must wait out a real duration (the QR scanner's cooldown, one-second `auth_time` resolution), disable the lint rule on that line with the reason: `// oxlint-disable-next-line playwright/no-wait-for-timeout -- <why>`.
- **Browser time**: Control browser time with `page.clock.setFixedTime(...)`; use `page.clock.install()` (before any other clock call) only when driving timers such as UI cooldowns. `page.clock` changes only the browser, not the Node server or Postgres `now()` — for server-side expiry (sessions, OTPs, membership periods), seed past/future timestamps in DB setup or test in Vitest.
- **Vitest time**: Prefer injecting a `now` parameter. Use `vi.useFakeTimers()` for pure timer logic (e.g. token buckets, retry queues). In DB-backed tests, pass `now` or use `vi.setSystemTime()` for pure date logic only (`vi.useFakeTimers()` freezes live `postgres.js` and container timers). Fake timers do not move Postgres `now()`. Always call `vi.useRealTimers()` in `afterEach`.
- **External services**: Test only what we control. Stub browser-originated requests with `page.route` (set `serviceWorkers: "block"` if a service worker intercepts traffic). SvelteKit server-side `fetch` bypasses `page.route` — stub server-originated calls with a fake server (`stripe-mock`, fake SMTP transport).

## 6. Repo setup and fixtures

### Vitest (`tests/`)

- **Two projects**: `unit` (`tests/unit/`) never starts Docker. `integration` (`tests/integration/`) starts one Postgres container per run in `tests/utils/global-setup.ts` and migrates a template database once. A file that only needs pure code belongs in `unit`, even if it sits next to DB-backed tests of the same feature.
- **Database**: Integration files call `createTestDatabase()` from `tests/utils/db.ts` in `beforeAll`, which clones the template into a database of their own, and `stopTestDatabase()` in `afterAll`. Files run in parallel, so isolation comes from that per-file database; within a file, tests share it and must use unique ids rather than rely on order.
- **Environment overrides**: Under Vitest, `$app/env/private` is snapshotted at startup, so mutating `process.env` does not reach it. Mock `#lib/server/env.js` (or update parsed `env` before importing consumers, as `tests/utils/oidc.ts` does).

### Playwright (`e2e/`)

- **Global setup** (`e2e/global-setup.ts`): Starts fresh Postgres and `stripe-mock` testcontainers in parallel with `pnpm build`, migrates and seeds, saves admin (`root@tietokilta.fi`) and readonly (`readonly@tietokilta.fi`) sessions to `e2e/.auth/` (gitignored), and starts `vite preview` on a random free `E2E_PORT` with `UNSAFE_DISABLE_RATE_LIMITS=true` and `OIDC_ENABLED=true`. Multiple worktrees can run e2e concurrently with no local DB. `stripe-mock` returns fixture data for any ID (every price is a 20.00 USD "T-shirt").
- **Fixture chain**: `e2e/fixtures/auth.ts` → `e2e/fixtures/db.ts` → `e2e/fixtures/isolated-user.ts`. Import `{ test, expect }` from the furthest file in the chain you need so every fixture comes from one `test`.

| Fixture | From | Scope | Notes |
|---|---|---|---|
| `adminPage`, `adminUser` | `auth.ts` | Test | Shared `root@tietokilta.fi` storage state. `UserInfo` is `{ id, email, adminRole }`. |
| `authenticatedPage` | `auth.ts` | Test | Currently shares the admin storage state. |
| `readonlyAdminPage`, `readonlyAdminUser` | `auth.ts` | Test | Shared `readonly@tietokilta.fi` storage state. |
| `db` | `db.ts` | Worker (`dbConnection`) | Drizzle client on `DATABASE_URL_TEST`. Reuse instead of opening `postgres` per file. |
| `isolatedUser`, `isolatedContext`, `isolatedPage` | `isolated-user.ts` | Test | Fresh non-admin user + session per test; teardown deletes its `member`, `session`, and `user` rows. |

- **Shared admin guardrail**: `adminPage` and `readonlyAdminPage` share storage state across all workers. Keep those accounts read-only for account-level state (email, profile, passkeys, language, user memberships). Use `isolatedPage`/`isolatedUser` whenever a test mutates user state or attaches records to the acting user.
- **Unauthenticated flows**: Use Playwright's default `page` fixture (or a fresh `browser.newContext()`).
- **Locked `fi-FI` locale and selectors**: `playwright.config.ts` locks `locale: "fi-FI"` and `timezoneId: "Europe/Helsinki"` so tests keep accessible user-facing Finnish selectors without locale flakiness. Selector priority:
  1. `getByRole` / `getByLabel` (verifies accessibility and rendered text)
  2. `getByTestId` (ambiguous controls, dynamic text, or multi-locale tests)
  3. `getByText` (stable, unique text)
  4. Stable HTML attributes (`type`, `name`, `autocomplete`)
  Add an explicit `data-testid` to our component whenever semantic selectors are insufficient, rather than targeting library internals (`[data-slot="..."]` from `bits-ui`/`shadcn-svelte`), CSS classes, or structural/XPath selectors. To test English or multi-locale behaviour, navigate to `/en/...` explicitly or target via `getByTestId`.

## 7. Specialized harnesses and debugging

- **OIDC HTTP harness** (`tests/utils/oidc.ts`): Runs `oidc-provider` on a local HTTP server against the test DB. Put protocol, token exchange, refresh, claims, discovery, and session/membership policy tests here. Keep Playwright OIDC tests (`e2e/helpers/oidc.ts`) for browser-only behaviour: consent UI, cookie path scoping across parallel tabs, and locale rendering.
- **Passkeys / CDP** (`e2e/fixtures/webauthn.ts`): `WebAuthnHelper` attaches a Chromium CDP virtual CTAP2 authenticator. Navigate and wait for the page to render before calling `enable()`, and call `disable()` in teardown. `passkeys.test.ts` runs in its own Playwright project after `default` to avoid authenticator and session collisions.
- **Native dialogs**: Playwright auto-dismisses `alert`/`confirm`/`prompt`. Attach `page.on("dialog", ...)` before the triggering action when you need to accept or assert the message.
- **Secondary email helpers** (`e2e/helpers/secondary-email.ts`): Seed secondary emails in Playwright tests without pulling in SvelteKit `$env` imports.
- **Debugging failures**: Traces (on first retry) and screenshots (on failure) land in `test-results/`. Inspect with `pnpm exec playwright show-trace <zip>`, `--ui`, or `--debug`; keep `trace` off on passing runs (`trace: "on"` adds heavy runtime overhead).
