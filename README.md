# Flux

Flux is a SharePoint (SPFx) application with a TypeScript Node API (Flux Core API) and a background worker that uses a locally hosted AI model ("James").

> **Status: design stage.** The first-release design pack is under review. No production code is written until it is approved. The repository currently holds the CI checks, synthetic test data, ADRs and a throwaway technical proof (`spikes/fx02-technical-proof/`).

## Layout

| Folder | Purpose |
| --- | --- |
| `spikes/` | Throwaway proofs that test design assumptions (ADR 0002). Not Flux. |
| `data/kestrel/` | Synthetic "Project Kestrel" dataset (invented people and meetings). |
| `tools/scan/` | CI checks for tenant independence and no hosted AI (ADR 0003). |
| `docs/adr/` | Architecture decision records. |
| `.devcontainer/` | Dev container: Node 22 + Postgres 16, no cloud services needed. |
| `apps/spfx/`, `apps/api/`, `apps/worker/` | Flux itself, once the design is approved. |
| `packages/contracts/` | OpenAPI and JSON Schema contracts, once the design is approved. |
| `docs/runbooks/` | How to run, deploy and support Flux. |

## Principles

- **Maintainable with GitHub Copilot.** Everything needed to develop, build, test and deploy Flux lives in this repository. See `.github/copilot-instructions.md`.
- **No hosted AI on the critical path.** No runtime calls to hosted AI services; the worker talks to a configurable local model endpoint. Checked in CI.
- **Tenant independent.** No tenant IDs, site URLs, client IDs or email addresses in code. All environment values come from configuration. Checked in CI.
- **Client data stays segregated** per environment and tenant.

## Getting started

- Open the repository in the dev container (VS Code: *Reopen in Container*), or install Node.js 22 and Postgres 16.
- Run the repository checks: `npm run test:scan && npm run scan`.
- Try the technical proof: see `spikes/fx02-technical-proof/README.md`.
