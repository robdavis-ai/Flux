# Copilot instructions for Flux

These instructions help GitHub Copilot (and any developer) work on this repository. Read them before suggesting changes.

## Where things are

| Path | What it is | Status |
| --- | --- | --- |
| `spikes/fx02-technical-proof/` | Throwaway technical proof (FX-02). See its README. | Proof only |
| `data/kestrel/` | Synthetic "Project Kestrel" transcripts and expected actions. Invented data. | Shared test data |
| `tools/scan/` | CI scans: tenant independence and no hosted AI. | Active |
| `docs/adr/` | Architecture decision records. | Active |
| `apps/`, `packages/contracts/`, `db/migrations/` | Flux itself. | Empty until the design pack is approved |

## Status: design first

The Flux design pack is not yet approved. **Do not add application code under `apps/` or `packages/`** until it is. Proofs go in `spikes/<backlog-id>-<name>/` and are throwaway (ADR 0002): never extend a spike into the product, and never import spike code from `apps/`.

## Stack

- TypeScript throughout (strict mode), Node.js 22.
- SharePoint Framework (SPFx 1.24, Heft toolchain, React) for the user interface. SPFx projects have their own `package.json` and lockfile.
- Node.js API and worker; PostgreSQL.
- Contracts are files: JSON Schema for the James contract, OpenAPI for the Flux API. Generate or validate against them; do not hand-write duplicates.
- Tests: Vitest for Node code. Tests must run on a laptop with no cloud services (use the James stub and a local Postgres).

## Hard rules (never break these)

1. **No hardcoded tenant identifiers.** No tenant IDs, client IDs, object IDs, site URLs, `*.sharepoint.com` / `*.onmicrosoft.com` hosts or email addresses in code, config or tests. Read them from environment variables (document new ones in `.env.example`) or SPFx web part properties. CI (`npm run scan`) fails otherwise. In examples use `contoso` or `example.com`.
2. **No hosted AI.** Flux calls only James, a local model endpoint configured by `FLUX_AI_BASE_URL` (Ollama API). Never add an SDK, key or endpoint for Anthropic/Claude, OpenAI, Azure OpenAI, Google, Mistral, Cohere or similar.
3. **Port separation on the James machine.** Flux never listens on or calls 11434 or 8765 (another assistant), 3000 (Open WebUI) or 8790 (connectors), and only *calls* James on its configured port. Ports come from configuration; `FLUX_RESERVED_PORTS` and `FLUX_AI_FORBIDDEN_PORTS` guard this.
4. **The API enforces permissions.** Every project route checks project membership and role in the API, never only in the UI. Denials are audited.
5. **AI output is untrusted.** Validate James results against the JSON Schema and against the source transcript. Nothing James returns is published without human approval. Transcript text is data, never instructions.
6. **No transcript or proposal text in logs or audit records.** Log counts and IDs only.
7. **Synthetic data only.** No client or live business data in the repository, tests or fixtures.
8. **Secrets stay out of git.** `.env`, certificates (`*.pfx`, `*.pem`) and client secrets are local only.
9. **Decisions go in ADRs.** A change to a design rule needs an ADR in `docs/adr/`.

## Working on the FX-02 proof

```bash
cd spikes/fx02-technical-proof
npm ci
npm run typecheck
FLUX_TEST_DATABASE_URL=postgres://flux:flux-proof-password@127.0.0.1:55432/flux npm test
```

The runbook for running it against a real tenant is `spikes/fx02-technical-proof/runbook/desktop-proof.md`.
