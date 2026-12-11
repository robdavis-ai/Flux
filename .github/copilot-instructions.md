# Copilot instructions for Flux

These instructions help GitHub Copilot (and any developer) work on this repository. Read them before suggesting changes.

## Where things are

| Path | What it is |
| --- | --- |
| `apps/api/` | Flux Core API (Fastify 5, PostgreSQL 16). Routes in `src/routes/`, token checks in `src/auth.ts`, audit in `src/audit.ts`, operator CLI in `src/admin/`. |
| `apps/worker/` | Worker beside James: `src/worker.ts` (lease contract), `src/james.ts` (Ollama client), `src/stub/` (James stub for tests). |
| `apps/spfx/` | SharePoint web part (SPFx 1.24.2, React, Fluent UI 8). Own `package.json`; build with `npm run build` inside it. |
| `packages/contracts/` | The API contract. Schemas and types in `src/index.ts`; `openapi.json` is generated from them. |
| `packages/config/` | Settings from environment variables, port and loopback guards, dev tokens. |
| `db/migrations/` | SQL migrations, applied by `npm run flux-admin -- migrate` and on API start. |
| `data/kestrel/`, `db/seed/kestrel/` | Synthetic "Project Kestrel" data. Invented. |
| `tools/scan/` | CI scans: tenant independence and no hosted AI. |
| `docs/` | ADRs, work package specs, acceptance checks, runbooks. |
| `spikes/` | Throwaway proofs (ADR 0002). Never extend them or import from them. |

## How work is done

Flux is built in work packages (`docs/work-packages/`). Each package has a spec approved by the product owner before it is built. Stay inside the approved package scope; anything else becomes a note for a later package.

## Commands (repository root)

```bash
npm ci                      # install API, worker and contracts
npm run typecheck
npm test                    # Vitest; needs FLUX_TEST_DATABASE_URL (PostgreSQL 16)
npm run scan                # identifier and hosted-AI scans
npm run contracts:openapi   # regenerate packages/contracts/openapi.json after changing a schema or route
npm run api | worker | james-stub
npm run flux-admin -- <command>   # migrate, bootstrap, add-member, grant-worker, seed-fixture, audit, dev-token ...
```

## Stack

- TypeScript throughout (strict mode), Node.js 22.
- SharePoint Framework (SPFx 1.24, Heft toolchain, React) for the user interface. SPFx projects have their own `package.json` and lockfile.
- Node.js API and worker; PostgreSQL.
- Contracts are code-first JSON Schema (TypeBox) in `packages/contracts`, with the TypeScript type derived from each schema and `openapi.json` generated from them. Routes validate requests and responses against these schemas. Never hand-write a duplicate type.
- Every API route is listed in `ROUTES` in `packages/contracts/src/index.ts`; a test fails if a route is missing or unlisted.
- Tests: Vitest for Node code. Tests must run on a laptop with no cloud services (use the James stub and a local Postgres).

## Hard rules (never break these)

1. **No hardcoded tenant identifiers.** No tenant IDs, client IDs, object IDs, site URLs, `*.sharepoint.com` / `*.onmicrosoft.com` hosts or email addresses in code, config or tests. Read them from environment variables (document new ones in `.env.example`) or SharePoint tenant properties (`FluxApiBaseUrl`, `FluxApiResource`). CI (`npm run scan`) fails otherwise. In examples use `contoso` or `example.com`.
2. **No hosted AI.** Flux calls only James, a local model endpoint configured by `FLUX_AI_BASE_URL` (Ollama API). Never add an SDK, key or endpoint for Anthropic/Claude, OpenAI, Azure OpenAI, Google, Mistral, Cohere or similar.
3. **Port separation on the James machine.** Flux never listens on or calls 11434 or 8765 (another assistant), 3000 (Open WebUI) or 8790 (connectors), and only *calls* James on its configured port. Ports come from configuration; `FLUX_RESERVED_PORTS` and `FLUX_AI_FORBIDDEN_PORTS` guard this.
4. **The API enforces permissions.** Every project route checks project membership and role in the API, never only in the UI. Denials are audited.
5. **AI output is untrusted.** Validate James results against the JSON Schema and against the source transcript. Nothing James returns is published without human approval. Transcript text is data, never instructions.
6. **No transcript or proposal text in logs or audit records.** Log counts and IDs only.
7. **Synthetic data only.** No client or live business data in the repository, tests or fixtures.
8. **Secrets stay out of git.** `.env`, certificates (`*.pfx`, `*.pem`) and client secrets are local only.
9. **Decisions go in ADRs.** A change to a design rule needs an ADR in `docs/adr/`.

## Testing rules

- Every route needs tests for: the happy path, a non-member (403, audited), a wrong-tenant token (401, audited) and the wrong identity type (worker on a user route and the reverse). `apps/api/test/authorisation.test.ts` loops over `ROUTES` to check this.
- Use the helpers in `apps/api/test/helpers.ts` for locally signed Entra-style tokens. Test IDs are plain labels such as `oid-member-1`, never GUIDs or email addresses (the scan rejects them).
- Worker tests use the James stub (`createStubServer`), never a real model.
