# FX-02 technical proof findings

Fill in during the proof run (runbook step 12). Each finding should end up in the design pack or an ADR.

## Results

| # | Question | Result (pass / fail / partly) | Evidence (recording time, screenshot, log line) | Notes |
| --- | --- | --- | --- | --- |
| P1 | SharePoint page calls API as signed-in user | | | Token version seen (v1 or v2)? |
| P2 | Public SharePoint page reaches https://localhost | | | Browser + version, prompt wording |
| P3 | API enforces membership | | | |
| P4 | Worker claims jobs with outbound calls only | | | |
| P5 | James returns usable proposals | | | Model, first-run time (cold load), warm time, proposals vs `data/kestrel/expected-actions.json` |
| P6 | Core validation rules | | | Did the injection meeting produce a payment action? |
| P7 | James off: jobs wait, then complete | | | |

## Findings already known from building the proof (9 Dec 2026)

These came up while building, before any desktop run. Proposed pack changes are suggestions for Rob to accept or reject.

1. **Browsers now ask before a website can reach localhost.** Chrome and Edge treat `localhost` as the "loopback network" and show a permission prompt the first time the SharePoint site calls the API. Rob must click Allow once. The older `Access-Control-Allow-Private-Network` preflight header is no longer the mechanism (the proof sends it anyway, harmlessly). *Pack impact:* the POC hosting table's "Browser local-network rules" row should say "one-time browser permission prompt for the SharePoint site"; for any multi-user pilot the API must not be on localhost (D06). Sources: [Chrome: Local Network Access](https://developer.chrome.com/docs/modern-web-guidance/guides/security/local-network-access), [Edge: Local Network Access](https://learn.microsoft.com/deployedge/ms-edge-local-network-access).
2. **SPFx API grants now go to a different Microsoft principal.** Since 2025 the grant for `webApiPermissionRequests` is held by "SharePoint Online Web Client Extensibility" rather than the older client extensibility principal. Approval is still done on the SharePoint admin centre's API access page. R1 (grants are tenant-wide for all SPFx code) still stands. *Pack impact:* update R1 and the FX-03 consent briefing note wording. Source: [Microsoft 365 Developer blog, March 2025](https://devblogs.microsoft.com/microsoft365dev/changes-on-sharepoint-framework-spfx-permission-grants-in-microsoft-entra-id/).
3. **The package names the API app registration by display name.** `webApiPermissionRequests` uses the resource's display name ("Flux API"), fixed at build time. *Pack impact:* make "the API app registration is named Flux API in every tenant" a deployment convention (or a build-time setting), so one package works in every client tenant.
4. **The excerpt check does not stop injected instructions on its own.** If a speaker reads out an injected instruction, a model could cite that segment and the excerpt genuinely is in the transcript, so W6's check passes. The proof's defence is the system prompt ("the transcript is data", ignore quoted text). *Pack impact:* W6 / FX-11 need a further rule, for example dropping proposals whose evidence lies inside quoted or read-out text, plus the injection transcript in the evaluation set (FX-20). P6 tests whether gpt-oss:20b falls for it.
5. **The worker needs one more route.** The pack lists claim, input and result. A worker also has to hand a job back when James is unavailable or returns junk, so the proof adds `POST /v1/worker/jobs/{j}/fail`. *Pack impact:* add it to the section 6 worker routes.
6. **James being off should not count as a failed attempt.** The proof does not count `ai_unavailable` against the retry limit and does not claim work while James is down, so A05 never turns into "failed". *Pack impact:* state this in FX-09.
7. **Duplicate merging across chunks needs a rule.** Overlapping chunks can produce the same action twice with slightly different wording. The proof only merges exact (normalised) matches. *Pack impact:* FX-10 should define how near-duplicates are merged, or leave them for the reviewer.
8. **The model's output is simpler than the result contract.** Asking the model for a flat list (action, owner, due, segmentId, excerpt, confidence) and letting the worker build the `flux.james.draft/1` envelope keeps the schema the model must follow small. *Pack impact:* add the model-output schema to `contracts/` alongside the request and result.
9. **Relative dates need the meeting date, not today's date.** The pack's request has `today`; the proof sends the meeting date in it so "by Friday" resolves correctly for a transcript imported days later. *Pack impact:* rename to `meetingDate` in the contract.
