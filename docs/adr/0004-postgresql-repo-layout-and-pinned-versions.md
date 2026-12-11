# 0004. PostgreSQL, the existing repository layout and pinned toolchain versions

- Status: Accepted
- Date: 2026-12-11
- Design pack references: D04, FX-01, FX-04, A03, A04, A07, WP0 entry gate

## Context

The architecture review of design pack v0.1 asked for the choices that shape WP0 code to be frozen before building: one database across the proof, development harness and later hosting; one repository layout; and pinned versions so a fresh customer laptop builds the same way (Copilot principle, A07).

## Decision

- **Database:** PostgreSQL 16 everywhere: dev container, Rob's desktop for the POC, and later hosting. SQLite is not used. Exactly-once publication (A03) and project isolation (A04) rely on PostgreSQL unique and composite foreign key constraints.
- **Repository layout:** `apps/spfx`, `apps/api`, `apps/worker`, `packages/contracts`, `docs/adr`, `docs/runbooks`, `docs/acceptance`, `docs/work-packages`; throwaway proofs under `spikes/` (ADR 0002).
- **Pinned versions:** Node.js 22 LTS (`>=22.14.0 <23.0.0`, `.nvmrc` = 22) and npm as shipped with it; SharePoint Framework 1.24.2; PostgreSQL 16. These match the FX-02 proof. Upgrades are made deliberately in a PR that updates this ADR's successor.

## Consequences

- The README's clone-to-change path names exactly these versions.
- Rob's desktop needs PostgreSQL 16 (Docker Desktop or native; Q-14).
- Any later SPFx or Node upgrade needs a new ADR and a green CI run on a clean machine.
