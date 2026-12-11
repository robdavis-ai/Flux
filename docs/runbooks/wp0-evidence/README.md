# WP0 evidence

Evidence for the WP0 acceptance checks (`docs/work-packages/wp0-foundations.md`, section 11), saved by the operator running `docs/runbooks/wp0-checkpoint.md`.

| Check | File(s) to add here |
| --- | --- |
| WP0-1 | Screen recording (or screenshots) of the Flux page for the member; API log excerpt |
| WP0-2 | Screenshot of the second identity's page; `flux-admin audit` output with the denied rows |
| WP0-3 | Worker log excerpt; `flux-admin show-job` output; link to the CI run with `worker-lease.test.ts` passing |
| WP0-4 | CI run link and clean-machine `npm test` output |
| WP0-5 | CI run link (repository checks job) |
| A04 (WP0 routes) | CI run link (`authorisation.test.ts`) |

Before committing, remove anything the identifier scan would reject: tenant IDs, client IDs, object IDs, tenant host names and email addresses. Replace them with `<tenant-id>`, `<api-client-id>`, `<oid>` and so on. Never include tokens or secrets.
