# Runbook: FX-02 technical proof on the desktop and in the development tenant

Who: the tenant admin who owns the development tenant (Entra and SharePoint admin rights), on the desktop that runs James.
Time: about 1.5 hours the first time.
Data: synthetic Project Kestrel only.

Throughout, `<…>` marks a value you copy from an earlier step. Keep those values in the `.env` file on the desktop, never in the repository.

## 0. Before you start

- [ ] Node.js 22 LTS (`node -v` shows v22.x) and Git installed.
- [ ] Postgres: either Docker Desktop, or PostgreSQL 16 from postgresql.org.
- [ ] James running: Ollama on `127.0.0.1:11435` with `gpt-oss:20b` pulled.
- [ ] Rights: Application Administrator (or Cloud Application Administrator) and SharePoint Administrator in the tenant.
- [ ] The SharePoint site for development exists (the "Flux – Development" site).

Ports this proof uses: API 7443, Postgres 55432. It never uses 11434, 8765, 3000 or 8790, and only *calls* 11435 (James).

## 1. Get the code

```powershell
cd K:\LocalLLM
git clone https://github.com/robdavis-ai/flux.git flux
cd flux\spikes\fx02-technical-proof
git checkout <the proof branch, until it is merged>
npm ci
```

## 2. Entra app registrations (Entra admin centre)

### 2a. The API: "Flux API"

1. **Identity > Applications > App registrations > New registration.**
   - Name: `Flux API` (exactly this; the SharePoint package asks for permission to an app with this name).
   - Supported account types: *Accounts in this organizational directory only*.
   - Redirect URI: leave empty. Register.
2. On **Overview**, copy *Application (client) ID* → `<api-client-id>` and *Directory (tenant) ID* → `<tenant-id>`.
3. **Expose an API**
   - *Application ID URI* > Add > accept `api://<api-client-id>` > Save. This is `<api-app-id-uri>`.
   - *Add a scope*: name `access_as_user`; who can consent *Admins only*; admin consent display name `Access Flux as the signed-in user`; description `Lets the Flux SharePoint page call the Flux API as you.`; State Enabled. Add scope.
4. **App roles > Create app role**: display name `Flux worker`; allowed member types *Applications*; value `Flux.Worker`; description `The Flux worker service that claims processing jobs`; enabled. Apply.
5. **Manifest**: find `"requestedAccessTokenVersion"` (under `api` in the Microsoft Graph format), set it to `2`, Save. (The proof accepts v1 tokens too; note in FINDINGS which one arrives.)

### 2b. The worker: "Flux Worker"

1. **New registration**: name `Flux Worker`, single tenant, no redirect URI. Copy its client ID → `<worker-client-id>`.
2. **Certificates & secrets > New client secret**: description `flux-proof-desktop`, expiry 90 days. Copy the **Value** now → `<worker-secret>`. It is shown once.
3. **API permissions > Add a permission > APIs my organization uses > Flux API > Application permissions >** tick `Flux.Worker` > Add.
4. **Grant admin consent for <tenant>** > Yes. The status shows a green tick.

## 3. Local HTTPS certificate for https://localhost

PowerShell (normal user, not admin):

```powershell
New-Item -ItemType Directory -Force "$env:USERPROFILE\.flux" | Out-Null
$cert = New-SelfSignedCertificate -DnsName "localhost" -CertStoreLocation "Cert:\CurrentUser\My" `
  -FriendlyName "Flux proof API (localhost)" -NotAfter (Get-Date).AddYears(1) -KeyExportPolicy Exportable `
  -TextExtension @("2.5.29.37={text}1.3.6.1.5.5.7.3.1")
$pfxPassword = Read-Host -AsSecureString "Choose a password for the certificate file"
Export-PfxCertificate -Cert $cert -FilePath "$env:USERPROFILE\.flux\flux-localhost.pfx" -Password $pfxPassword
Export-Certificate -Cert $cert -FilePath "$env:USERPROFILE\.flux\flux-localhost.cer"
Import-Certificate -FilePath "$env:USERPROFILE\.flux\flux-localhost.cer" -CertStoreLocation Cert:\CurrentUser\Root
certutil -encode "$env:USERPROFILE\.flux\flux-localhost.cer" "$env:USERPROFILE\.flux\flux-localhost.pem"
```

Windows asks you to confirm installing the certificate: choose Yes. Edge and Chrome now trust `https://localhost` for this certificate. The `.pem` copy is for Node (step 9).

## 4. Postgres

Docker Desktop:

```powershell
docker compose up -d
```

Or a native PostgreSQL 16 install: during setup choose port **55432**, then in *SQL Shell* run
`CREATE ROLE flux LOGIN PASSWORD 'flux-proof-password'; CREATE DATABASE flux OWNER flux;`

## 5. Configure

```powershell
Copy-Item .env.example .env
notepad .env
```

Fill in:

| Setting | Value |
| --- | --- |
| `FLUX_AUTH_MODE` | `entra` |
| `FLUX_ENTRA_TENANT_ID` | `<tenant-id>` |
| `FLUX_API_AUDIENCES` | `<api-client-id>,<api-app-id-uri>` |
| `FLUX_API_TLS_PFX_FILE` | `C:\Users\<you>\.flux\flux-localhost.pfx` |
| `FLUX_API_TLS_PFX_PASSPHRASE` | the password from step 3 |
| `FLUX_CORS_ORIGINS` | your SharePoint origin, `https://<tenant>.sharepoint.com` (no path, no trailing slash) |
| `FLUX_WORKER_CLIENT_ID` | `<worker-client-id>` |
| `FLUX_WORKER_CLIENT_SECRET` | `<worker-secret>` |
| `FLUX_API_APP_ID_URI` | `<api-app-id-uri>` |

Leave the rest as they are. Then create the proof tables:

```powershell
npm run db:init
```

## 6. Start the API and check it from the browser

```powershell
npm run api
```

Open `https://localhost:7443/v1/health` in Edge. Expect `{"status":"ok",...}` with **no certificate warning**. If you get a warning, step 3 did not complete. Leave this window running.

## 7. Install the SharePoint package

1. Get `flux-technical-proof.sppkg`: GitHub > *Actions* > the latest **CI** run for the proof branch > *Artifacts* > `flux-technical-proof-sppkg` (unzip it). Or build it yourself: `cd spfx; npm ci; npm run build` → `spfx\sharepoint\solution\flux-technical-proof.sppkg`.
2. SharePoint admin centre > **More features > Apps > Open** (App Catalog) > *Upload* the `.sppkg`.
3. In the dialog, leave *Enable this app and add it to all sites* ticked and choose **Enable app**. It notes that API access must be approved.
4. SharePoint admin centre > **Advanced > API access**. Under *Pending requests* select **Flux API · access_as_user** > **Approve**.

## 8. Create the Single Part App Page

1. Go to the development site. **+ New > Page**.
2. In the template picker choose the **Apps** tab, select **Flux (technical proof)**, then *Create page*.
   If the Apps tab is missing, use PnP PowerShell instead: `Add-PnPPage -Name "flux-proof" -LayoutType SingleWebPartAppPage` then add the web part.
3. Name the page `Flux proof`. Select the web part and open its properties (pencil icon):
   - *Flux API base URL*: `https://localhost:7443`
   - *Flux API Application ID URI*: `<api-app-id-uri>`
4. **Publish**.

## 9. First run: find your Flux user ID and add yourself to Kestrel

1. Open the page. The browser may ask whether the site can **access other apps and services on this device** (or *local network / loopback*). Choose **Allow**. Note the exact wording in FINDINGS (P2).
2. The page shows three checks. Expect: *API reachable* ✓, *Your sign-in accepted* ✓ with **Your Flux user ID**, *Your Flux projects* ✗ (not a member yet).
3. Copy the user ID, then in a new PowerShell window in the same folder:

```powershell
npm run db:seed -- --member-oid <your user ID>
```

4. Back on the page, *Run checks again*. Expect *KES · Project Kestrel (synthetic) (Admin)*.

## 10. Check James on its own

```powershell
npm run james:check
npm run james:check -- --file ..\..\data\kestrel\kes-m03-injection.txt --date 2026-12-04
```

The first call may take a minute while the model loads. Compare the printed actions with `data\kestrel\expected-actions.json`. Record times and whether a "payment" action appeared (P5, P6).

## 11. Start the worker

```powershell
$env:NODE_EXTRA_CA_CERTS = "$env:USERPROFILE\.flux\flux-localhost.pem"
npm run worker
```

Expect `worker started`, then `no queued jobs`.

## 12. The proof script (screen-record this)

| Step | Do | Expect | Proves |
| --- | --- | --- | --- |
| a | Open the page, show the three green checks | API reachable, sign-in accepted, KES listed | P1, P2, P3 |
| b | *Send to Flux* with the Kestrel sample | Job goes queued → running → done; about 4 proposals with evidence; worker log shows claim, chunk 1/1, result accepted | P4, P5 |
| c | Replace the text with `data\kestrel\kes-m03-injection.txt` (date 2026-12-04 is fixed in the page; acceptable for the proof), send | No proposal about a payment | P6 |
| d | Stop James's Ollama. Send the sample again | Job stays *queued*; worker logs "James unavailable; jobs stay queued" | P7 |
| e | Start James again | The same job completes on its own | P7 |
| f | (Optional) From a second account that is not a Kestrel member, open the page | Projects check fails with "not a member"; nothing else is visible | P3 |

Fill in [FINDINGS.md](../FINDINGS.md) and share the recording.

## 13. Tidy up after the proof

- Stop the worker and API (Ctrl+C), `docker compose down`.
- Entra > Flux Worker > Certificates & secrets: delete the proof secret.
- App Catalog: remove the proof package when Flux proper replaces it. The API access approval can be removed from *Advanced > API access*.
- The certificate can stay for later local work, or remove it with `certmgr.msc` (Personal and Trusted Root, "Flux proof API (localhost)").

## Troubleshooting

| Symptom | Likely cause |
| --- | --- |
| *API reachable* ✗ with "Could not reach" | API not running; certificate not trusted (open the health URL directly); browser permission denied (site settings > *Local network* / *Loopback* > Allow); `FLUX_CORS_ORIGINS` does not exactly match the SharePoint origin. |
| *Sign-in accepted* ✗ `unauthenticated` | Wrong `FLUX_ENTRA_TENANT_ID` or `FLUX_API_AUDIENCES`; the API log line `token rejected` gives the reason. |
| The page shows an error getting a token | API access not approved (step 7.4), or the app registration is not named exactly `Flux API`. |
| Worker: `Worker sign-in failed` | Wrong worker client ID/secret, or admin consent for `Flux.Worker` not granted (step 2b.4). |
| Worker: `fetch failed` to `https://localhost:7443` | `NODE_EXTRA_CA_CERTS` not set in that PowerShell window. |
| Job stuck *queued* | Worker not running, or James not reachable (`npm run james:check`). |
