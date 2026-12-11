# WP0: Technical proof (narrow)

| Field | Value |
| --- | --- |
| Package ID | WP0 |
| Status | v0.2 scope approved 11 Dec 2026; built on branch, awaiting checkpoint |
| Owner (approver) | Rob Davis |
| Builder | Claude, using the same structure and instructions Copilot uses |
| Branch | `wp0-technical-proof` |
| Related design | Flux design pack v0.2: Copilot, independence and tenant principles; section 1 (James, POC hosting); section 6 (worker contract); 8a (work packages); `docs/acceptance/acceptance-checks.md` |

## 1. Purpose and capability

Prove the architecture before building features. A signed-in user opens Flux from the "Flux – Development" SharePoint site, the page calls the Flux Core API on Rob's desktop as that user, a second identity is refused and audited, and a minimal worker fixture gets an authenticated result from local James. Flux Core platform, supporting CAP-01 and CAP-02.

The full Core schema (FX-04) is deliberately not built here. It follows once this proof passes and the freeze ADRs are signed off.

## 2. Scope

**In scope**

- FX-01 (foundation part): repo structure in the existing layout (`apps/spfx`, `apps/api`, `apps/worker`, `packages/contracts`, `docs/`), GitHub Actions CI, dev container with PostgreSQL and a James stub, `.env.example`, expanded `.github/copilot-instructions.md`, README with one path from clone to change, pinned versions ADR.
- FX-03: "Flux API" app registration with delegated scope `access_as_user`, app role `Flux.Worker`, SPFx permission request, R1 briefing and written acceptance.
- FX-02 in three stages:
  - (a) Connectivity: the SPFx page reaches `GET /health` on the local API over trusted HTTPS.
  - (b) Identity: after FX-03, `GET /v1/me/projects` succeeds for a member and is refused and audited for the second identity.
  - (c) Worker round trip: a minimal job fixture table, `claim` and `result` with lease fields, one real call to Ollama on `127.0.0.1:11435`.
- FX-05 and FX-06 for WP0 routes only: token validation (tenant, audience, scope), membership check, audit of denials, SPFx shell with project switcher.
- Bootstrap command `flux-admin bootstrap` creating the first programme, project and Admin membership.

**Out of scope**

- Full schema, import, parsing, drafting, job runner with retries (WP1). Review and publish (WP2). Actions register (WP3). Second tenant and independence (WP4). Hosting off the desktop (D06).

## 3. Users and roles

| Role | Who | What they do in this package |
| --- | --- | --- |
| Tenant admin | Rob Davis | Creates site and app registration, accepts R1 in writing, grants consent, uploads the package |
| Programme Admin and member | Rob's normal account | Signs in and sees the test project |
| Second test identity | Non-admin test account, Member of "Flux – Development" (Q-13, available since 11 Dec); credentials never stored in the repo | Proves refusal and audit |
| Worker identity | `Flux.Worker` client credentials | Claims and completes the fixture job |
| Operator | Any authorised person running the checkpoint script | Runs the checkpoint without Claude |

## 4. Workflow

1. Operator starts PostgreSQL, API and worker with the documented script (desktop).
2. User opens the Flux page on "Flux – Development" (SharePoint).
3. Stage (a): page calls `/health` over HTTPS on localhost.
4. Stage (b): SPFx gets a token for `access_as_user` and calls `/v1/me/projects`; Core checks issuer, tenant, audience and scope, then membership, and returns projects or 403 with an audit event.
5. Stage (c): a seed command inserts one fixture job. The worker claims it (atomic claim returns jobId, leaseId, leaseExpiresAt), sends a fixed synthetic prompt to James, and submits the result with jobId and leaseId. Core records it once; a repeat submission returns the same outcome.

**Exceptions**

| Condition | Expected behaviour |
| --- | --- |
| Browser blocks the localhost call (certificate, local-network rule, CORS) | Clear error; follow the runbook. If policy cannot be changed, use the documented fallback HTTPS path below |
| Token from another tenant, wrong audience or missing scope | 401, audited |
| Signed-in user with no membership | Empty switcher with a message; 403 on direct calls; audited |
| James not running | Fixture job reported `waiting_for_ai`; retried when James is back |
| Lease expired before result | Result refused as `stale_result` |
| Configured AI URL not loopback | Worker refuses to start |
| Port in use by Steve or James | Startup fails naming the port; ports are configuration |

**Fallback HTTPS path.** If the browser or a policy blocks a public site calling loopback, map a local hostname (for example `flux.localtest` in the hosts file) to 127.0.0.1 with a locally trusted certificate and set the API URL tenant property to it. If that is also blocked, record the blocker as a WP0 finding and raise D06 early rather than open the desktop to the internet.

## 5. Inputs

| Input | Source | Format and limits | Validation |
| --- | --- | --- | --- |
| User sign-in | Entra ID, RPD Services tenant | Delegated token for `access_as_user` | Signature, issuer, tenant, audience, scope, expiry |
| Worker sign-in | Entra ID client credentials | App token with role `Flux.Worker` | Same, plus role and project grant |
| Configuration | `.env` on the desktop; SPFx tenant properties | See `.env.example` | Fails fast on missing or non-loopback AI URL |
| Seed data | `db/seed/kestrel` | Synthetic only | Marked as invented |

## 6. Outputs

| Output | Destination | Format | Who can see it |
| --- | --- | --- | --- |
| Project list | SPFx shell | JSON | Members only |
| Fixture job result | `job_fixture` table | JSON, model name and digest | Admin |
| Audit events | `audit_event` | Rows, no transcript text | Admin |
| SPFx package | Release artefact | `.sppkg` | Tenant admin |
| Evidence | `docs/runbooks/wp0-evidence/` | Screenshots, logs, test output | Repository readers |

## 7. Integrations and data sources

| System | Direction | How | Credentials and where they live |
| --- | --- | --- | --- |
| SharePoint Online (RPD Services) | Hosts the page | `.sppkg` in the app catalogue; API URL from tenant properties | None in code |
| Entra ID | Tokens | "Flux API" registration, scope `access_as_user`, role `Flux.Worker` | Tenant and client IDs in `.env`; worker secret or certificate outside the repo |
| PostgreSQL (local) | Read and write | Connection string | `.env`; dev container uses throwaway credentials |
| James (Ollama, 127.0.0.1:11435) | Worker calls it | Ollama HTTP API | None; loopback only |

## 8. Data model changes

Migration `0001_wp0_minimal` (`db/migrations/`): `programme`, `project` (with `operating_mode` solo or team), `membership`, `worker_grant`, `audit_event`, `job_fixture` (job_id, project_id, state, attempts, lease_id, lease_worker_id, lease_expires_at, result, model_name, model_digest, submitted_lease_id). Project-scoped keys are (project_id, id). `worker_grant` was added during the build: section 9 needs "granted projects only" for the worker, which needs a table. The full schema is migration `0002` in WP1.

## 9. Permissions

| Action | Admin | Member | Not a member | Worker |
| --- | --- | --- | --- | --- |
| `GET /v1/me/projects` | Own projects | Own projects | Empty list | No |
| `GET /health` | Yes | Yes | Yes | Yes |
| Claim and submit fixture job | No | No | No | Granted projects only |
| Read audit | Yes | No | No | No |

## 10. AI and James use

- One fixed synthetic prompt per fixture job, to prove connectivity and the lease contract.
- Model `gpt-oss:20b` from `FLUX_AI_MODEL`; endpoint from `FLUX_AI_BASE_URL`, which must be loopback.
- The worker records the model name and Ollama digest.
- No hosted AI at runtime; CI fails if a hosted-AI SDK appears in dependencies.

## 11. Acceptance checks

| Check | Pass condition | Evidence |
| --- | --- | --- |
| WP0-1 | Signed-in member's browser call from the SharePoint page succeeds and shows only their project | Screen recording and API log |
| WP0-2 | Second identity is refused on the page and on direct calls, with audit rows | Test output and audit rows |
| WP0-3 | Worker fixture: atomic claim, one authenticated result from real James, duplicate submission returns the same outcome, expired lease refused | Job row, log excerpt, test output |
| WP0-4 | All automated tests pass in the dev container with the James stub on a clean machine, following only the README | CI run and a clean-machine run |
| WP0-5 | No tenant values, URLs, emails or hosted-AI SDKs in source | CI scan |
| A04 (WP0 routes) | Every WP0 route refuses non-members and wrong-tenant tokens | Authorisation test report |

## 12. Test approach

**Automated (CI, dev container, James stub)**

- Lint, type check, build and SPFx package.
- Token validation with locally signed test tokens: right tenant, wrong tenant, wrong audience, missing scope.
- Authorisation tests for every WP0 route and role.
- Fixture contract tests: atomic claim, lease expiry, idempotent submission, stale result.
- Repository scans for tenant values and hosted-AI SDKs.

**Checkpoint (script in `docs/runbooks/wp0-checkpoint.md`, any authorised operator)**

1. Confirm the app catalogue and create the "Flux – Development" site.
2. Create the "Flux API" registration from the documented settings; record R1 acceptance; grant consent.
3. Upload the `.sppkg`; approve the API permission request; set the API URL tenant property.
4. Install and trust the local certificate; start the stack; check CORS and token audience.
5. Stage (a), then (b) with the member and the second identity, then (c) with real James. Recheck GPU pinning.
6. Save evidence to `docs/runbooks/wp0-evidence/`.

## 13. Dependencies (entry gate)

- Repository `robdavis-ai/flux` (done).
- ADRs agreed: 0004 (PostgreSQL 16, repo layout, Node 22 and SPFx 1.24.2), 0005 (scope `access_as_user`, role `Flux.Worker`) — done 11 Dec.
- Rob named as tenant admin and R1 accepted in writing (ADR 0006, 11 Dec).
- Second test identity available (Q-13, done 11 Dec).
- D01 (done), Q-12 POC hosting on the desktop (done).

## 14. Open questions

| ID | Question | Blocks |
| --- | --- | --- |
| Q-14 | Closed 11 Dec: native PostgreSQL 16 on the desktop, no Docker. Docker stays optional for the dev container. | — |

## 15. Sign-off

| Gate | Who | Date | Notes |
| --- | --- | --- | --- |
| Scope approved (build may start) | Rob Davis | 11 Dec 2026 | Approved in the project thread ("go") |
| CI green on package branch | Builder | | |
| Checkpoint completed | Operator | | |
| Exit gate evidence reviewed; merged and tagged `wp0-done` | Rob Davis | | |

After sign-off, write the freeze ADRs (identity and membership bootstrap, project integrity, worker lease contract, evidence store, approval and publication semantics) for Rob's review before WP1 starts.

## 16. Build notes (as built)

| Item | Where |
| --- | --- |
| Routes (all listed in `ROUTES`) | `GET /health`, `GET /v1/me`, `GET /v1/me/projects`, `GET /v1/projects/{projectId}`, `GET /v1/projects/{projectId}/audit` (Admin), worker `claim`, `renew`, `result`, `fail` |
| Contract | `packages/contracts/src/index.ts`, generated `packages/contracts/openapi.json` |
| Token checks (FX-05) | `apps/api/src/auth.ts`: signature, audience, issuer, tenant (`tid`), scope or app role |
| Lease contract | `apps/api/src/routes/worker.ts`; `ai_unavailable` returns the job to `waiting_for_ai` without using an attempt (proof FINDINGS 5 and 6) |
| Worker | `apps/worker/`; refuses a non-loopback or forbidden-port AI URL; records model name and Ollama digest |
| SharePoint shell (FX-06) | `apps/spfx/`; reads tenant properties `FluxApiBaseUrl` and `FluxApiResource`; project switcher; empty Meetings and Actions pages |
| Operator CLI | `npm run flux-admin -- bootstrap / seed-kestrel / add-member / grant-worker / audit / show-job` |
| Automated checks | `apps/api/test/authorisation.test.ts` (A04, WP0-2), `apps/api/test/worker-lease.test.ts` and `apps/worker/test/round-trip.test.ts` (WP0-3) |
| Checkpoint | `docs/runbooks/wp0-checkpoint.md` |
