# WPn: <package name>

> Copy this file to `docs/work-packages/wpN-<short-name>.md` and fill every section before any code is written.
> A package is approved when the Sign-off section's "Scope approved" line is completed. Build starts only after that.
> Keep IDs stable: CAP, module (M0x), workflow (WF-0x), requirement (M0x.xx), backlog (FX-xx), acceptance (Axx), decision (Dxx), question (Q-xx).

| Field | Value |
| --- | --- |
| Package ID | WPn |
| Status | Draft / Scope approved / In build / At checkpoint / Signed off |
| Owner (approver) | |
| Builder | Claude, Copilot or a named developer |
| Branch | `wpN-<short-name>` |
| Related design | Links to the design pack sections, ADRs and contracts |

## 1. Purpose and capability

What this package lets a user or the system do when it is finished, in two or three sentences. Name the CAP and module IDs it belongs to.

## 2. Scope

**In scope**

- Backlog items (FX-xx) and what each delivers.

**Out of scope**

- What a reader might expect here but is deliberately left for a later package, and which package takes it.

## 3. Users and roles

| Role | What they do in this package |
| --- | --- |
| | |

## 4. Workflow

Main steps, in order, with the owning component (user, SharePoint, Flux Core, worker, James).

1. 

**Exceptions**

| Condition | Expected behaviour |
| --- | --- |
| | |

## 5. Inputs

| Input | Source | Format and limits | Validation |
| --- | --- | --- | --- |
| | | | |

## 6. Outputs

| Output | Destination | Format | Who can see it |
| --- | --- | --- | --- |
| | | | |

## 7. Integrations and data sources

| System | Direction | How (API, file, config) | Credentials and where they live |
| --- | --- | --- | --- |
| | | | |

## 8. Data model changes

New or changed entities, fields and constraints. Every record carries `project_id`. Note the migration name.

## 9. Permissions

| Action | Admin | Reviewer | Contributor | Reader | Not a member | Service |
| --- | --- | --- | --- | --- | --- | --- |
| | | | | | | |

## 10. AI and James use

- Does this package call James? If no, say "None".
- Contract and version used (for example `flux.james.draft/1`).
- Model, context size and chunking assumptions.
- What Core validates before trusting the output.
- Confirm: no hosted AI calls at runtime.

## 11. Acceptance checks

| Check | Pass condition | Evidence |
| --- | --- | --- |
| Axx | | |

## 12. Test approach

**Automated (CI, dev container, James stub)**

- 

**Rob's checkpoint (one session, scripted)**

Everything that needs Rob's desktop, the real James, tenant admin rights or a judgement call, batched into one script.

1. 

## 13. Dependencies

- Packages, decisions and questions that must be complete first.

## 14. Open questions

| ID | Question | Blocks |
| --- | --- | --- |
| Q-xx | | |

## 15. Sign-off

| Gate | Who | Date | Notes |
| --- | --- | --- | --- |
| Scope approved (build may start) | | | |
| CI green on package branch | | | |
| Checkpoint completed | | | |
| Package signed off, merged and tagged `wpN-done` | | | |

Docs, ADRs, runbooks and `.github/copilot-instructions.md` must be updated in the same merge so the next builder, human or AI, can continue from this tag.
