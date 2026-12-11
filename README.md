# Flux

Flux is a SharePoint (SPFx) application with a TypeScript Node API (Flux Core API) and a background worker that uses a locally hosted AI model ("James"). Flux runs without any AI: James only feeds draft information into it, and nothing is published without a person approving it.

> **Status: WP0 (narrow technical proof).** Work package 0 builds the foundations: sign-in checks, project membership and audit, the worker lease contract with James, and an empty SharePoint shell. Specification: `docs/work-packages/wp0-foundations.md`. Feature packages (WP1 onwards) follow after WP0 sign-off and the freeze ADRs.

## Layout

| Folder | Purpose |
| --- | --- |
| `apps/api/` | Flux Core API (Fastify, PostgreSQL). Also the `flux-admin` operator CLI. |
| `apps/worker/` | Worker that runs beside James, pulls jobs from the API (outbound only) and calls the local model. Includes the James stub. |
| `apps/spfx/` | SharePoint package (SPFx 1.24.2, React). Own `package.json` and lockfile. |
| `packages/contracts/` | API contract: JSON Schemas, TypeScript types and the generated `openapi.json`. |
| `packages/config/` | Reading settings, port and loopback guards, dev tokens. |
| `db/migrations/` | SQL migrations (`NNNN_name.up.sql` / `.down.sql`). |
| `db/seed/kestrel/` | How to create the synthetic Project Kestrel seed data. |
| `data/kestrel/` | Synthetic "Project Kestrel" transcripts (invented people and meetings). |
| `docs/adr/` | Architecture decision records. |
| `docs/work-packages/` | Work package specifications. |
| `docs/acceptance/` | Acceptance checks A01 to A07. |
| `docs/runbooks/` | How to run, check and support Flux. |
| `tools/scan/` | CI checks for tenant independence and no hosted AI (ADR 0003). |
| `spikes/` | Throwaway proofs (ADR 0002). Not Flux; never imported. |

## From clone to change

1. **Open it.** VS Code: *Reopen in Container* (Node 22 and PostgreSQL 16 on port 55432, no cloud services). Without the container: install Node.js 22 and PostgreSQL 16, create a `flux` database, then `npm ci` and `cp .env.example .env`.
2. **Run the tests.**

   ```bash
   npm run typecheck
   npm test          # needs FLUX_TEST_DATABASE_URL (set in the dev container and .env.example)
   npm run scan      # tenant identifiers and hosted-AI checks
   ```

3. **Run Flux locally** (dev mode: locally signed tokens, the James stub, plain HTTP on this machine only). In `.env` set `FLUX_ALLOW_PLAIN_HTTP=true` and `FLUX_WORKER_API_BASE_URL=http://127.0.0.1:7443`, then in three terminals:

   ```bash
   npm run james-stub
   npm run api
   npm run flux-admin -- seed-kestrel --admin-user-id oid-dev-admin --worker-id dev-worker
   npm run worker -- --once
   ```

   Call the API as a user: `curl -H "authorization: Bearer $(npm run -s flux-admin -- dev-token --user-id oid-dev-admin)" http://127.0.0.1:7443/v1/me/projects`.

4. **Make a change.** Read `.github/copilot-instructions.md` first. If you change an API route or schema, edit `packages/contracts/src/index.ts`, run `npm run contracts:openapi`, and add or update tests. Database changes are new files in `db/migrations/`.
5. **SharePoint package.** `cd apps/spfx && npm ci && npm run build` produces `apps/spfx/sharepoint/solution/flux.sppkg`. CI builds it on every pull request.
6. **Real tenant and James.** Follow `docs/runbooks/wp0-checkpoint.md`.

## Principles

- **Maintainable with GitHub Copilot.** Everything needed to develop, build, test and deploy Flux lives in this repository. See `.github/copilot-instructions.md`.
- **No AI vendor on the critical path.** No hosted AI at runtime; the worker only calls a local model on loopback. Checked in CI. No build, deploy or operating step depends on Claude.
- **Tenant independent.** No tenant IDs, site URLs, client IDs or email addresses in code. All environment values come from configuration. Checked in CI.
- **Client data stays segregated** per environment and tenant.
- **Solo or team.** A project can be run by one person holding every role or by a team.
