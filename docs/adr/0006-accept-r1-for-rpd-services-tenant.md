# 0006. Accept the shared SPFx permission risk (R1) for the RPD Services tenant

- Status: Accepted
- Date: 2026-12-11
- Design pack references: R1, D01, FX-03, WP0 entry gate

## Context

SharePoint Framework API permissions are granted to the tenant-wide SharePoint client principal, not to one solution. Once consent is given, any SPFx solution installed in the tenant could request a token for the Flux API scope (design pack finding R1). A dedicated API registration narrows the scope name but does not remove this.

## Decision

Rob Davis, as tenant administrator for the RPD Services Microsoft 365 tenant, accepted this risk on 11 December 2026 for development, the technical proof and the pilot, on these grounds and conditions:

- The tenant holds no live business data; Flux uses synthetic data only.
- Only trusted SPFx packages are installed in the tenant's app catalogue.
- The Flux API enforces project membership on every call, so a token alone grants no access to Flux data.

## Consequences

- Admin consent for the Flux API permission request may be granted in the RPD Services tenant.
- This acceptance does not carry over: each client tenant's administrator must record their own acceptance before consent.
