# Seed data: Project Kestrel (synthetic)

Everything here is invented. "Project Kestrel" is a made-up programme used for development, tests and checkpoints. No client or live business data may be added (copilot-instructions rule 7).

WP0 needs only one programme, one project, an Admin, a worker grant and one fixture job. Create them with:

```bash
npm run flux-admin -- seed-kestrel --admin-user-id <your Flux user ID> --worker-id <worker client ID>
```

- `--admin-user-id` is the Entra object ID of the person who will be the project Admin. The Flux page shows it as "Your Flux user ID" after sign-in. In dev mode use any label, for example `oid-dev-admin`.
- `--worker-id` is the Application (client) ID of the "Flux Worker" app registration. In dev mode use `dev-worker` (the default `FLUX_DEV_WORKER_ID`).

The command is safe to re-run: it reuses the programme and project and adds one more fixture job each time.

Synthetic meeting transcripts for later packages are in `data/kestrel/`.
