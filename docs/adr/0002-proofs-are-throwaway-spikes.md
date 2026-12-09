# 0002. Technical proofs are throwaway spikes, separate from Flux

- Status: Accepted
- Date: 2026-12-09
- Design pack references: FX-01, FX-02

## Context

The design pack is not yet signed off, and no production code should be written until it is. Some risks can only be settled by running code in the real tenant and on the real James machine: SharePoint calling a local API as the signed-in user, the browser's local-network rules, the worker's outbound-only path, and James's output quality and speed on a 16k context.

## Decision

Proof code lives under `spikes/<backlog-id>-<name>/`, each with its own README stating that it is throwaway, what it proves and what it leaves out. Spikes:

- may take shortcuts (proof-only routes and tables, simplified parsers, a minimal UI);
- must still follow the hard rules: no hardcoded tenant identifiers, no hosted AI, synthetic data only, secrets only in local `.env` files;
- record what they learn in a `FINDINGS.md`, which feeds back into the design pack;
- are never extended into the product. Flux proper is built under `apps/` and `packages/` from the approved pack, and the spike folder is deleted afterwards.

## Consequences

- Production structure (`apps/`, `packages/contracts/`, `db/migrations/`) stays empty until the pack is approved.
- Some proof code will be rewritten rather than reused. That is the point: the pack, not the spike, defines Flux.
