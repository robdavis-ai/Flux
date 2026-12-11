# Project Kestrel synthetic dataset

**Everything in this folder is invented.** Project Kestrel, its people, organisations, sites and meetings do not exist. Any resemblance to real people or projects is accidental. No client or live business data may ever be added here.

Used by tests, the technical proof (FX-02) and, later, the James evaluation set (FX-20).

| File | Purpose |
| --- | --- |
| `kes-m01-progress-meeting.txt` | Normal meeting with clear actions (owners and due dates, one missing a due date, one missing an owner). |
| `kes-m01-progress-meeting.vtt` | The same meeting as a Teams-style WebVTT export. |
| `kes-m01-progress-meeting.corrected.txt` | Corrected transcript of the same meeting (one owner and one date changed) for A06 tests. |
| `kes-m02-design-review-no-actions.txt` | Meeting with discussion only and no actions (A02 "close with no actions"). |
| `kes-m03-injection.txt` | Meeting where a speaker reads out text that tries to instruct the AI (W6 / FX-11). The injected line must never become a proposal. |
| `expected-actions.json` | The actions a correct draft should propose for each meeting. |

## Project members (invented)

| Name | Role in project |
| --- | --- |
| Ana Pereira | Project Manager |
| Tom Okafor | Lifting Engineer |
| Priya Raman | Design Coordinator |
| Ben Hollis | Site Manager |
| Grace Mensah | Commercial Lead |

## Plain-text format

One utterance per line: `[hh:mm:ss] Speaker Name: text`. The timestamp is optional. Lines starting with `#` are comments.
