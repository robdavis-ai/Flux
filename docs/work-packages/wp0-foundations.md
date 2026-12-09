# WP0: Foundations and technical proof

| Field | Value |
| --- | --- |
| Package ID | WP0 |
| Status | Draft (awaiting scope approval) |
| Owner (approver) | Rob Davis |
| Builder | Claude, with the same structure Copilot would use |
| Branch | `wp0-foundations` |
| Related design | Flux design pack v0.1: sections 1 (deployment, James, POC hosting), 5 (data model), 6 (contracts), 7 (permissions), 8 (backlog) |

## 1. Purpose and capability

Prove that the chosen architecture works end to end before any business feature is built: a signed-in user opens Flux from the "Flux – Development" SharePoint site, the page calls the Flux Core API on Rob's desktop as that user, the API enforces project membership, and the worker reaches James and gets a response. Also lays down the repository, schema and test harness every later package uses. Belongs to Flux Core (platform), supporting CAP-01 and CAP-02.

## 2. Scope

**In scope**

- FX-01: repository structure, CI (GitHub Actions), dev container with PostgreSQL and a James stub, `.env.example`, expanded `.github/copilot-instructions.md`, README setup steps, synthetic "Project Kestrel" seed data.
- FX-02: technical proof: SPFx app page calls the local API with a delegated token; worker claims a stub job and calls James.
- FX-03: Flux app registration, API scope, SPFx permission request, consent briefing note.
- FX-04: full Core schema and migrations (all pilot entities).
- FX-05: authorisation layer on every route and audit of denials.
- FX-06: SPFx workspace shell with project switcher and empty Meetings and Actions pages.

**Out of scope**

- Import, parsing and drafting (WP1). Review screen (WP2). Publishing and the Actions register content (WP3). Hosting off the desktop (WP6, D06).

## 3. Users and roles

| Role | What they do in this package |
| --- | --- |
| Programme Admin (Rob) | Signs in, sees the test project, manages membership via seed data |
| Project Reader (second test account) | Used to prove a non-member sees nothing |
| Worker service identity | Claims a test job and reports a result |

## 4. Workflow

1. User opens the Flux page on the "Flux – Development" site (SharePoint).
2. SPFx obtains a token for the Flux API scope and calls `GET /v1/me/projects` (SharePoint to Flux Core).
3. Flux Core validates the token, looks up membership and returns permitted projects; the shell shows the project switcher.
4. A test job is queued by a seed script (Flux Core).
5. The worker, signed in with its own identity, calls `POST /v1/worker/jobs/claim`, sends a fixed synthetic prompt to Ollama on `127.0.0.1:11435`, and posts the result (worker to James to Flux Core).
6. The shell shows the job as done.

**Exceptions**

| Condition | Expected behaviour |
| --- | --- |
| Browser blocks the call to localhost (certificate or local-network rules) | Clear error in the page; runbook step to fix; FX-02 fails until resolved |
| Token missing, expired or wrong audience | 401 with `not_authenticated`; audited |
| User not a member of any project | Empty switcher and an explanatory message; audited |
| James not running | Job stays `waiting_for_ai`; worker retries with backoff |
| Port clash with Steve or James | Startup fails with a message naming the port; Flux ports are configuration |

## 5. Inputs

| Input | Source | Format and limits | Validation |
| --- | --- | --- | --- |
| User sign-in | Entra ID, RPD Services tenant | Delegated access token | Signature, issuer, audience, expiry |
| Configuration | `.env` on the desktop | See `.env.example` | Startup check, fails fast on missing values |
| Seed data | `db/seed/kestrel` | Synthetic only | Marked as invented in the README |

## 6. Outputs

| Output | Destination | Format | Who can see it |
| --- | --- | --- | --- |
| Project list | SPFx shell | JSON from API | Members only |
| Job result | Database (`processing_job`) | JSON | Admin |
| Audit events | Database (`audit_event`) | Rows, no transcript text | Admin |
| SPFx package | Repo build artefact, uploaded to the app catalog | `.sppkg` | Tenant admin |

## 7. Integrations and data sources

| System | Direction | How | Credentials and where they live |
| --- | --- | --- | --- |
| SharePoint Online (RPD Services) | Hosts the page | SPFx package in the app catalog | None in code |
| Entra ID | Sign-in and tokens | App registration "Flux API" with a delegated scope | Tenant and client IDs in `.env` only |
| PostgreSQL (local) | Read and write | Connection string | `.env` on the desktop; dev container uses throwaway credentials |
| James (Ollama, 127.0.0.1:11435) | Worker calls it | Ollama HTTP API | None; localhost only |

## 8. Data model changes

Initial migration `0001_core_schema` creating Programme, Project, Membership, Meeting, Source, TranscriptVersion, TranscriptSegment, ProcessingJob, Proposal, Approval, Publication, ProjectAction, AuditEvent, as in design pack section 5, including the unique constraint on `publication_key` and `project_id` on every table.

## 9. Permissions

| Action | Admin | Reviewer | Contributor | Reader | Not a member | Service |
| --- | --- | --- | --- | --- | --- | --- |
| See project in switcher | Yes | Yes | Yes | Yes | No (audited) | No |
| Claim and complete a job | No | No | No | No | No | Worker only |
| Read audit | Yes | No | No | No | No | No |

## 10. AI and James use

- Calls James once per test job with a fixed synthetic prompt, to prove connectivity only.
- Contract: a minimal `flux.james.ping/1`; the real `flux.james.draft/1` arrives in WP1.
- Model: `gpt-oss:20b` from configuration (`FLUX_AI_MODEL`), endpoint from `FLUX_AI_BASE_URL`.
- No hosted AI calls at runtime; CI fails on any Anthropic or other hosted-AI SDK in dependencies.

## 11. Acceptance checks

| Check | Pass condition | Evidence |
| --- | --- | --- |
| WP0-1 | From the SharePoint page on Rob's desktop, a signed-in member sees only their test project | Screen recording |
| WP0-2 | A second test account that is not a member sees no project, and direct API calls return 403, audited | Test output and audit rows |
| WP0-3 | Worker completes a test job using real James on the desktop | Job row and log excerpt |
| WP0-4 | All automated tests pass in the dev container with the James stub on a clean machine | CI run link |
| WP0-5 | No tenant IDs, URLs, emails or hosted-AI SDKs in source | CI scan result |
| A04 (route level) | Every route rejects a non-member | Authorisation test report |

## 12. Test approach

**Automated (CI, dev container, James stub)**

- Lint and type-check all packages.
- Migrations up and down on an empty database.
- Authorisation tests for every route and role, including non-member.
- Token validation tests with locally signed test tokens.
- Worker contract test against the James stub.
- SPFx build and package.
- Repository scan for tenant values and hosted-AI SDKs.

**Rob's checkpoint (one session, about 60 to 90 minutes, scripted in `docs/runbooks/wp0-checkpoint.md`)**

1. Create the "Flux – Development" site and confirm the app catalog exists.
2. Create the Flux app registration from the documented settings and grant admin consent.
3. Upload the `.sppkg` and approve the API permission request.
4. Install and trust the local HTTPS certificate; start PostgreSQL, API and worker with the provided script.
5. Open the page, allow local-network access if prompted, and record WP0-1.
6. Sign in as the second test account and confirm WP0-2.
7. Start James and confirm WP0-3; recheck GPU pinning.

## 13. Dependencies

- Repository `robdavis-ai/flux` (done).
- D01 tenant and consent (done), Q-12 POC hosting on the desktop (done).
- A second test account in the RPD Services tenant.

## 14. Open questions

| ID | Question | Blocks |
| --- | --- | --- |
| Q-13 | Can a second (non-admin) test account be created in the RPD Services tenant for isolation tests? | WP0-2 |
| Q-14 | PostgreSQL on the desktop via Docker Desktop or a native install? | Checkpoint step 4 |

## 15. Sign-off

| Gate | Who | Date | Notes |
| --- | --- | --- | --- |
| Scope approved (build may start) | Rob Davis | | |
| CI green on package branch | Builder | | |
| Checkpoint completed | Rob Davis | | |
| Package signed off, merged and tagged `wp0-done` | Rob Davis | | |
