# Copilot instructions for Flux

These instructions help GitHub Copilot (and any developer) work on this repository. They are a placeholder and will grow as the code lands.

## Stack
- TypeScript throughout (strict mode).
- SharePoint Framework (SPFx) for the user interface in `apps/spfx/`.
- Node.js for the Flux Core API in `apps/api/` and the worker in `apps/worker/`.
- Contracts are defined first in `packages/contracts/` (OpenAPI / JSON Schema); generate types from them rather than hand-writing duplicates.

## Rules
- Never hardcode tenant IDs, site URLs, app/client IDs, secrets or email addresses. Read them from configuration and document new settings in `.env.example`.
- Do not add runtime calls to hosted AI services. The worker uses a configurable local model endpoint.
- Every change needs tests that run on a standard developer laptop with no cloud services.
- Record significant design decisions as an ADR in `docs/adr/`.
- Keep all project knowledge in this repository (ADRs, contracts, runbooks), not in external chats or tools.
