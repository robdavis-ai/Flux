# FX-02 technical proof (THROWAWAY)

> **This is proof code, not Flux.** It exists to test the riskiest technical assumptions in the design pack before the design is signed off. Nothing here is the production design: not the API routes marked "proof", not the database tables, not the UI. When the pack is approved, Flux is built fresh under `apps/` from the pack, and this folder is deleted. Do not extend it into the product.

## What it proves

| # | Question | Design pack reference | How |
| --- | --- | --- | --- |
| P1 | Can a SharePoint Single Part App Page call a Flux API **as the signed-in user** with an Entra delegated token? | FX-02, FX-03, R1 | SPFx web part using `AadHttpClient`; API validates the token against the tenant's keys |
| P2 | Can a public SharePoint page reach an API on **https://localhost** in Rob's browser? | POC hosting, R2 | Local HTTPS certificate, CORS, browser loopback-network permission |
| P3 | Does the API enforce **project membership** itself, whatever the UI shows? | Section 7, A04 | Non-members get `not_a_member`, audited |
| P4 | Can a **pull-based worker** on the James machine claim jobs with only outbound calls? | R4, D01 | Worker uses its own Entra app identity (client credentials) and a job lease |
| P5 | Does **James** (Ollama, gpt-oss:20b, 16k context) return usable structured proposals for a Kestrel transcript, and how long does it take? | FX-10, D05 | Ollama `/api/chat` with a JSON Schema `format`; chunking for 16k |
| P6 | Do Core's **validation rules** behave as designed (schema, excerpt-in-segment, missing owner/due flags, injection)? | Section 6, W6 | `validateDraftResult` on every result |
| P7 | With James **off**, do jobs wait and then complete once it is back? | A05 | Worker checks James before claiming; `waiting_for_ai` state |

Record results in [FINDINGS.md](FINDINGS.md). Findings feed back into the design pack.

## What is deliberately left out

Meetings, transcript versions, evidence store, approval, publication, the Actions register, real parsers, the real data model and migrations (FX-04 onwards). The proof stores draft proposals only and never approves or publishes anything.

## Layout

| Path | What it is |
| --- | --- |
| `src/api/` | Proof API (Fastify). `auth.ts` validates Entra or dev tokens; `app.ts` has the routes. |
| `src/worker/` | Pull-based worker and the James (Ollama) client. |
| `src/stub/` | James stub: Ollama-compatible, deterministic, for laptops and CI. |
| `src/shared/` | Config, transcript parser (proof only), chunking, James contract validation. |
| `contracts/` | JSON Schemas for `flux.james.draft` v1 (request, result, and the model's own output). |
| `schema.sql` | Proof-only tables. Re-created by `npm run db:init`. |
| `spfx/` | SPFx 1.24 solution: one web part supporting Single Part App Pages. |
| `runbook/` | Step-by-step instructions for running the proof on the desktop and in the tenant. |
| `test/` | Unit tests and an end-to-end test (API + Postgres + worker + stub). |

## Run it on any laptop (no Microsoft 365, no James)

Needs Node.js 22 and Docker (or any Postgres 16 you can reach).

```bash
cd spikes/fx02-technical-proof
npm ci
docker compose up -d                 # Postgres on 127.0.0.1:55432
cp .env.dev.example .env
npm run db:init
npm run db:seed -- --member-oid dev-user-1
npm test                             # set FLUX_TEST_DATABASE_URL to include the end-to-end tests
npm run james-stub &                 # terminal 1
npm run api &                        # terminal 2
npm run worker                       # terminal 3
```

Then call the API with a dev token: `curl -H "Authorization: Bearer $(npm run -s dev:token -- --oid dev-user-1)" http://127.0.0.1:7443/v1/me/projects`.

## Run the real proof (desktop + tenant)

Follow [runbook/desktop-proof.md](runbook/desktop-proof.md). It covers the Entra app registrations, the local certificate, Postgres, the SharePoint package and page, and the test script.
