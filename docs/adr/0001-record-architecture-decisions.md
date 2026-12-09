# 0001. Record architecture decisions in the repository

- Status: Accepted
- Date: 2026-12-09
- Design pack references: FX-27, FX-28, A07

## Context

Flux must be maintainable by a developer using only GitHub Copilot and this repository, on a customer site, with no access to the people or tools that built it (design pack: "Claude is never on the critical path", acceptance check A07). Decisions that live only in chat history, meeting notes or an assistant's memory are lost to that developer.

## Decision

Every significant design decision is recorded as an ADR in `docs/adr/`, using `template.md`. Contracts live as files (OpenAPI, JSON Schema), procedures live in runbooks, and `.github/copilot-instructions.md` holds the rules Copilot must follow. Design pack decisions (D01 to D06) get ADRs once the pack is approved (FX-27).

## Consequences

- A reviewer can reject a PR that changes a design rule without an ADR.
- ADRs are short; the design pack remains the full reference until exported into `docs/`.
