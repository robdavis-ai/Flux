# 0005. API scope `access_as_user` and worker app role `Flux.Worker`

- Status: Accepted
- Date: 2026-12-11
- Design pack references: FX-03, FX-05, A04, Tenant independence

## Context

The design pack named the delegated scope `Flux.Access`; the FX-02 proof and its app registration already use `access_as_user`. One name must be used in code, contracts, runbooks and every tenant.

## Decision

- The "Flux API" app registration exposes the delegated scope `access_as_user`. The API accepts user tokens only when issuer and tenant match configuration, the audience is the Flux API, and the `scp` claim contains `access_as_user`.
- The worker signs in with client credentials and must hold the app role `Flux.Worker`, which grants only the worker routes and only for the projects listed against that worker identity.
- The SPFx package requests the API by the display name "Flux API", which is the same in every tenant.

## Consequences

- The design pack's `Flux.Access` is replaced by `access_as_user`.
- Tokens with any other scope, audience or tenant are refused and audited.
