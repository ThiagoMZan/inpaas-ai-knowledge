---
name: inpaas-project-tracking
description: Version an inPaaS project with git and test it with Playwright — set up a project (git repo, .gitignore/.gitattributes, Playwright MCP in .mcp.json, @playwright/test with login from start-local credentials), verify a delivered change in a real browser through the Playwright MCP, write and run regression specs in tests/, list what changed grouped by resource (source, form, form vue, entity) and draft or make the commit that records a change together with its tests. Use whenever a request mentions versionar/versionamento, git, commit, registrar a alteração, o que mudou no projeto, histórico, Playwright, MCP de navegador, teste automatizado, teste de tela/regressão, or asks to check a change in the browser.
---

# inPaaS Project Tracking (git + Playwright)

The platform stores resources in the database, so the project folder is the
only place where a change can be recorded. Each project is its own git repo;
a delivered change and the tests that cover it go in the same commit.

Full reference: `docs/project-tracking.md` in the shared knowledge base.

## Tool

`scripts/project.js` (Node 18+), run from the project root. It never commits,
never overwrites existing files and never prints the password.

| Command | Use |
| --- | --- |
| `init [--no-install]` | Idempotent setup: `git init -b main`, `.gitignore` (start-local.*, node_modules, test-results, playwright-report, tests/.auth, .playwright-mcp), `.gitattributes` `* -text`, `.mcp.json` Playwright server, `package.json` scripts, templates (`playwright.config.js`, `tests/support/platform.js`, `tests/auth.setup.js`, `tests/smoke.spec.js`), installs `@playwright/test` + Chromium and validates the login. |
| `check` | Setup checklist, credentials found (no password), session age; fails when a credential file is tracked. |
| `status` | Uncommitted changes grouped by resource key and type. |
| `summary [--staged]` | Commit message draft listing resources and tests. |
| `auth` | Logs in again and rewrites `tests/.auth/user.json` (expired session). |

Setup only on request ("prepara o projeto para versionamento/testes"). After
`init`, the session must be reloaded for the `playwright` MCP tools to appear.

## Login

Credentials come from `PLATFORM_API_*` env vars or the project's
`start-local.js`/`start-local.ps1` (the same ones the local server uses).
`tests/auth.setup.js` logs in through the Omni login page (`#login__username`,
`#login__password`, `button[aria-label="login"]`) and saves the session to
`tests/.auth/user.json`. The MCP server starts with `--isolated
--storage-state tests/.auth/user.json`, so the browser opens already logged in —
never type the password through MCP tools. If a page lands on the login screen,
run `auth`, then `browser_close` so the next navigation loads the new session.
A user with MFA cannot be automated: report it.

## Flow when the user asks to record or test a change

Everything in this skill runs only on an explicit request (setup, browser
check, spec, status, commit). It is not a step of every change.

1. **Before:** `status`. Pending changes that are not part of this request →
   tell the user before mixing them.
2. **Change:** use the specific skill (entity, form, strategy, Vue…).
3. **Verify in the browser (MCP):** open the real screen (`/forms/{key}`,
   `/api/vue/render/form/{key}` or the menu path), exercise the change, read
   `browser_console_messages` and `browser_network_requests` (errors, HTTP ≥
   500). Report what was seen; screenshots go to `.playwright-mcp/`.
4. **Test:** when the change has observable behavior, write or update
   `tests/{area}/{resource-or-feature}.spec.js` with the helpers of
   `tests/support/platform.js` (`openForm`, `openVueForm`, `trackErrors`) and
   run `npx playwright test <file>`. Never finish with a failing spec.
5. **Record:** show `status` and the `summary` draft filled in (what and why).
   **Commit only when the user asks.** One commit = the change + its tests.

## Rules

- Never version `start-local.*` or `tests/.auth/`; never echo the password.
- `* -text` is mandatory: git must not rewrite bytes, because the local server
  publishes any source/form file whose content changes.
- **Restoring a file is publishing.** `git checkout/restore/reset/stash/pull`
  over `source/` or `forms/` with the local server running republishes the
  old content to the environment. Do it only when the user asks to roll back,
  and say so first. Entities are not auto-published.
- Commit an `.entity.json` only after its publish (saving the file does not
  publish).
- Tests run against a shared environment that writes to the database: one
  worker, no parallelism. Specs that create or change data only with the
  user's agreement, with identifiable data (`PWTEST {date}`) and cleanup in
  `afterEach`/`afterAll`. Never against production.
- Selectors: ids/names from the form XML or visible labels (`getByRole`,
  `getByLabel`); no fixed waits (`waitForTimeout`) in specs.
- Commit message: first line imperative summary (≤ 72 chars); body with why
  (request/ticket), `Recursos:` and `Testes:` lists as `summary` prints.
