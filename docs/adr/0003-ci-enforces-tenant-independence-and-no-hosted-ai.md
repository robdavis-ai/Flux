# 0003. CI enforces tenant independence and no hosted AI

- Status: Accepted
- Date: 2026-12-09
- Design pack references: Tenant independence, "Claude is never on the critical path", A05, A07, FX-28

## Context

Flux must deploy unchanged into any client's Microsoft 365 tenant, and must make no hosted (paid) AI calls at runtime. Both rules are easy to break by accident, for example by pasting a tenant ID into a config file or adding an AI SDK.

## Decision

Two dependency-free Node scripts run in CI on every pull request (`npm run scan` at the repository root):

- `tools/scan/check-identifiers.mjs` fails on GUIDs, email addresses and SharePoint / onmicrosoft.com host names anywhere in the repository, plus any terms listed in the optional `FLUX_SCAN_DENYLIST` repository variable (so a tenant's own name can be blocked without writing it into the repository). SPFx product IDs, documentation domains (example.com, contoso) and generated lockfiles are allow-listed in `tools/scan/allowlist.json`, each with a reason.
- `tools/scan/check-no-hosted-ai.mjs` fails if code, configuration, workflows or dependencies reference a hosted AI SDK, endpoint or key format (Anthropic, OpenAI, Azure OpenAI, Google, Mistral, Cohere, Groq, Bedrock). Markdown is not scanned, so documentation can still discuss the rule.

## Consequences

- Tenant values (tenant ID, client IDs, site URLs, API URLs) can only enter through environment configuration and web part properties.
- An allow-list entry needs a reason a reviewer can challenge.
- The scans are heuristics; they reduce, not remove, the need for review.
