# Flux

Flux is a SharePoint (SPFx) application with a TypeScript Node API (Flux Core API) and a background worker that uses a locally hosted AI model.

> Status: repository skeleton. No application code yet. The build follows the release sequence in the solution design; the design pack comes before production code.

## Planned layout

| Folder | Purpose |
| --- | --- |
| `apps/spfx/` | SharePoint Framework web parts and extensions |
| `apps/api/` | Flux Core API (TypeScript, Node) |
| `apps/worker/` | Background worker that pulls jobs from the API (outbound only) |
| `packages/contracts/` | OpenAPI and JSON Schema contracts shared by all parts |
| `docs/adr/` | Architecture decision records |
| `docs/runbooks/` | How to run, deploy and support Flux |

## Principles

- **Maintainable with GitHub Copilot.** Everything needed to develop, build, test and deploy Flux lives in this repository. See `.github/copilot-instructions.md`.
- **No vendor-specific AI on the critical path.** No runtime calls to hosted AI services; the worker talks to a configurable local model endpoint.
- **Tenant independent.** No tenant IDs, site URLs, client IDs or email addresses in code. All environment values come from configuration (see `.env.example` once added).
- **Client data stays segregated** per environment and tenant.

## Getting started

Setup instructions will be added with the first technical proof.
