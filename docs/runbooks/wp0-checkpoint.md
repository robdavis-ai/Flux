# Runbook: WP0 checkpoint (desktop and development tenant)

This is the WP0 checkpoint script (`docs/work-packages/wp0-foundations.md`, section 12). Any authorised operator can run it without Claude. It proves, on the desktop that hosts James:

- **Stage (a)** the Flux page on the development SharePoint site reaches the local Flux API over trusted HTTPS;
- **Stage (b)** a member sees only their project, and the second (non-admin) identity is refused and audited;
- **Stage (c)** the worker claims a fixture job, gets one answer from real James and submits it under a lease.

Placeholders in `<angle brackets>` are values you look up; they are never committed. Save evidence in `docs/runbooks/wp0-evidence/` as you go (see the README there).

> **Already did the FX-02 proof setup?** (`spikes/fx02-technical-proof/runbook/desktop-proof.md`). Then steps 2, 3 and 4 are done: the same "Flux API" and "Flux Worker" registrations, the same localhost certificate, PostgreSQL on 55432 and API port 7443 are reused. WP0 uses its own database schema (`flux`), so proof data is untouched.

## 0. Before you start

| Need | Notes |
| --- | --- |
| Tenant admin rights in the development tenant | To register apps, grant consent, upload the package and set tenant properties |
| R1 accepted in writing | ADR 0006 |
| Site "Flux – Development" and a tenant app catalogue | Check *SharePoint admin centre > More features > Apps* opens the catalogue |
| Second test identity (non-admin, Member of the site) | Q-13. Sign in with it in a separate browser profile. Its password is never written down in the repository |
| Node.js 22, Git, PowerShell 7 and PnP PowerShell on the desktop | `node -v` shows v22 inside the repo folder. If another Node version is your default, use a version manager such as fnm that switches on `.nvmrc` |
| PostgreSQL 16 | Native install on port 55432 (Q-14: native, no Docker needed) |
| James running | Ollama on `127.0.0.1:11435` with `gpt-oss:20b` pulled |

## 1. Get the code

```powershell
git clone https://github.com/robdavis-ai/flux.git
cd flux
git checkout wp0-technical-proof   # until WP0 is merged; then use main
npm ci
```

## 2. Entra app registrations

Follow `spikes/fx02-technical-proof/runbook/desktop-proof.md`, section 2, exactly (names `Flux API` and `Flux Worker`, scope `access_as_user`, app role `Flux.Worker`, ADR 0005). Note `<tenant-id>`, `<api-client-id>`, `<api-app-id-uri>`, `<worker-client-id>` and `<worker-secret>`.

## 3. Local HTTPS certificate

Follow section 3 of the same runbook. You end with `%USERPROFILE%\.flux\flux-localhost.pfx` (and its password) and `flux-localhost.pem`.

## 4. PostgreSQL 16 on port 55432

Install PostgreSQL 16 natively on port 55432 and, in *SQL Shell*, run `CREATE ROLE flux LOGIN PASSWORD '<a local password>'; CREATE DATABASE flux OWNER flux;`. (If you set this up for the FX-02 proof, it is already done.) Docker is optional: `docker compose -f .devcontainer/docker-compose.yml up -d db` gives the same database.

## 5. Configure `.env`

```powershell
Copy-Item .env.example .env
notepad .env
```

| Setting | Value |
| --- | --- |
| `FLUX_AUTH_MODE` | `entra` |
| `FLUX_ENTRA_TENANT_ID` | `<tenant-id>` |
| `FLUX_API_AUDIENCES` | `<api-client-id>,<api-app-id-uri>` |
| `FLUX_CORS_ORIGINS` | the SharePoint origin, `https://<tenant>.sharepoint.com` (no path, no trailing slash) |
| `FLUX_TLS_PFX_PATH` / `FLUX_TLS_PFX_PASSPHRASE` | the `.pfx` from step 3 and its password |
| `FLUX_DATABASE_URL` | `postgres://flux:<password>@127.0.0.1:55432/flux` |
| `FLUX_WORKER_API_BASE_URL` | `https://localhost:7443` |
| `FLUX_WORKER_CLIENT_ID` / `FLUX_WORKER_CLIENT_SECRET` | `<worker-client-id>` / `<worker-secret>` |
| `FLUX_API_APP_ID_URI` | `<api-app-id-uri>` |
| `FLUX_AI_BASE_URL` / `FLUX_AI_MODEL` | `http://127.0.0.1:11435` / `gpt-oss:20b` |

Leave `FLUX_ALLOW_PLAIN_HTTP=false`. `.env` is ignored by git; never commit it.

## 6. Start the API (stage a, part 1)

```powershell
npm run api
```

The API applies database migrations on start. Open `https://localhost:7443/health` in Edge: expect `{"status":"ok","version":"0.1.0","database":"ok"}` and **no certificate warning**. Leave this window running.

## 7. Install the SharePoint package and set tenant properties

1. Get `flux.sppkg` from the latest green **CI** run for the branch (*Actions > run > Artifacts > flux-sppkg*), or build it: `cd apps/spfx; npm ci; npm run build` → `apps/spfx/sharepoint/solution/flux.sppkg`.
2. Upload it to the tenant app catalogue and choose **Enable app**.
3. *SharePoint admin centre > Advanced > API access*: approve **Flux API · access_as_user**. (FINDINGS 2: the grant now appears under "SharePoint Online Web Client Extensibility"; R1 still applies, ADR 0006.)
4. Set the tenant properties the page reads (PnP PowerShell, signed in as tenant admin to the app catalogue site):

   ```powershell
   Set-PnPStorageEntity -Key FluxApiBaseUrl -Value "https://localhost:7443" -Description "Flux API base URL" -Scope Tenant
   Set-PnPStorageEntity -Key FluxApiResource -Value "<api-app-id-uri>" -Description "Flux API Application ID URI" -Scope Tenant
   ```

5. On "Flux – Development": *+ New > Page > Apps* tab > **Flux** > *Create page*, name it `Flux`, **Publish**.

## 8. Bootstrap the first project

1. Open the Flux page as your normal account. Allow the browser's local network prompt if it appears (FINDINGS 1); note its wording. The page shows "You don't have access to any Flux project yet ... quoting your Flux user ID `<your-oid>`".
2. In a second window:

   ```powershell
   npm run flux-admin -- seed-kestrel --admin-user-id <your-oid> --worker-id <worker-client-id>
   ```

   This creates the synthetic Kestrel programme and project, makes you Admin, grants the worker and queues one fixture job.

## 9. Stage (a) and (b): the page

Start a screen recording, then:

1. Reload the Flux page as your normal account. Expect the header with **Project: KES-01 · Project Kestrel**, the Home tab showing your role **Admin** and "API, sign-in and membership checked", and empty Meetings and Actions tabs. **(WP0-1)**
2. In a separate browser profile, sign in as the second identity and open the same page. Expect the empty-access message and its Flux user ID `<second-oid>`. **(WP0-2, page)**
3. Direct-call check for the second identity: still in that profile, open the browser developer tools on the Flux page, Network tab, and confirm `/v1/me/projects` returned `{"items":[]}`. Then run:

   ```powershell
   npm run flux-admin -- audit --project <project-id> --limit 20
   npm run flux-admin -- audit --limit 20
   ```

   Expect `denied` rows for `<second-oid>` (`list_my_projects`, reason `no project membership`). The automated tests cover direct project calls (403 `not_a_member`) for every route. **(WP0-2, audit)**

## 10. Stage (c): worker with real James

1. Check James: `curl http://127.0.0.1:11435/api/tags` lists `gpt-oss:20b`.
2. In a new PowerShell window: `$env:NODE_EXTRA_CA_CERTS = "$env:USERPROFILE\.flux\flux-localhost.pem"`, then `npm run worker -- --once`.
3. Expect log lines `claimed job` then `result accepted` with the model name and digest.
4. `npm run flux-admin -- show-job --job <job-id>`: `state: done`, `model_name: gpt-oss:20b`, `model_digest` filled, `submitted_lease_id` equal to the lease. **(WP0-3)**
5. Check GPU pinning is unchanged after the run (the James machine setup notes; one model loaded at a time).

The duplicate-submission and expired-lease behaviour is proved by the automated tests (`apps/api/test/worker-lease.test.ts`); attach their output from the CI run. **(WP0-3)**

## 11. Clean-machine run (WP0-4)

On a machine with Node.js 22 and PostgreSQL 16 (no Microsoft 365 or James needed): clone, `npm ci`, set `FLUX_TEST_DATABASE_URL` to the local database, then `npm run typecheck` and `npm test`. With Docker and VS Code you can instead *Reopen in Container*, which sets everything up. Save the output.

## 12. Evidence and sign-off

Save the recording, logs and command output in `docs/runbooks/wp0-evidence/` (no tokens, secrets, tenant names or email addresses; CI scans for them). Then fill in the sign-off table in the WP0 spec.

## Troubleshooting

| Symptom | Likely cause |
| --- | --- |
| Page says Flux is not connected | Tenant properties not set (step 7.4), or set on a different app catalogue |
| *API reachable* ✗ "Could not reach" | API not running; certificate not trusted; local network prompt refused (site settings > *Local network access* > Allow); `FLUX_CORS_ORIGINS` not an exact match. Fallback if policy blocks loopback: map a local name such as `flux.localtest` to 127.0.0.1 with a trusted certificate and set `FluxApiBaseUrl` to it; if that is blocked too, record a WP0 finding and raise D06 |
| *Sign-in accepted* ✗ | API log line `token refused` gives the reason: another tenant, issuer, audience or missing scope |
| API will not start: "port ... in use" | Another service owns the port; set `FLUX_API_PORT` to a free Flux port (never 11434, 8765, 11435, 3000, 8790) |
| Worker: "must point at this machine" | `FLUX_AI_BASE_URL` is not loopback; the worker refuses remote AI by design |
| Worker: `Worker sign-in failed` | Wrong worker client ID or secret, or admin consent for `Flux.Worker` missing |
| Worker: `fetch failed` to `https://localhost:7443` | `NODE_EXTRA_CA_CERTS` not set in that window |
| Worker logs "James unavailable or model not installed" | Ollama not running on 11435, or `FLUX_AI_MODEL` not pulled. The job stays queued and is picked up when James is back |
