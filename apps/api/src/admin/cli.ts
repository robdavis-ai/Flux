#!/usr/bin/env -S npx tsx
// flux-admin: operator commands for the Flux database. Run from the repository root:
//   npm run flux-admin -- <command> [options]      (reads .env)
// Commands:
//   migrate [--down]
//   bootstrap --programme-code C --programme-name N --project-code C --project-name N --admin-user-id OID [--admin-name N] [--mode solo|team]
//   add-member --project ID --user-id OID --role admin|member [--name N]
//   remove-member --project ID --user-id OID
//   grant-worker --project ID --worker-id CLIENT_ID
//   seed-fixture --project ID
//   seed-kestrel --admin-user-id OID --worker-id CLIENT_ID   (synthetic Project Kestrel: bootstrap + grant + one fixture job)
//   show-job --job ID
//   audit [--project ID] [--limit N]
//   dev-token --user-id OID [--name N] | --worker      (FLUX_AUTH_MODE=dev only)
import { parseArgs } from 'node:util';
import { loadAuthConfig, optional } from '@flux/config';
import { createPool, dbSchema } from '../db/pool.ts';
import { migrateDown, migrateUp } from '../db/migrate.ts';
import { addMember, bootstrap, grantWorker, listAudit, removeMember, seedFixtureJob, showJob } from './commands.ts';
import { mintDevToken } from '@flux/config/dev-token';

const [command, ...rest] = process.argv.slice(2);
const { values: a } = parseArgs({
  args: rest,
  options: {
    down: { type: 'boolean' },
    'programme-code': { type: 'string' },
    'programme-name': { type: 'string' },
    'project-code': { type: 'string' },
    'project-name': { type: 'string' },
    'admin-user-id': { type: 'string' },
    'admin-name': { type: 'string' },
    mode: { type: 'string' },
    project: { type: 'string' },
    'user-id': { type: 'string' },
    role: { type: 'string' },
    name: { type: 'string' },
    'worker-id': { type: 'string' },
    worker: { type: 'boolean' },
    job: { type: 'string' },
    limit: { type: 'string' },
  },
});

function need(name: keyof typeof a): string {
  const v = a[name];
  if (typeof v !== 'string' || !v) {
    console.error(`Missing --${name}. Run with no arguments for help.`);
    process.exit(2);
  }
  return v;
}

const out = (v: unknown) => console.log(JSON.stringify(v, null, 2));

if (!command || command === 'help') {
  console.log((await import('node:fs')).readFileSync(new URL(import.meta.url), 'utf8').split('\n').filter((l) => l.startsWith('//')).map((l) => l.slice(3)).join('\n'));
  process.exit(0);
}

if (command === 'dev-token') {
  const auth = loadAuthConfig();
  if (auth.mode !== 'dev') {
    console.error('dev-token only works with FLUX_AUTH_MODE=dev.');
    process.exit(2);
  }
  console.log(
    a.worker
      ? await mintDevToken(auth, { kind: 'worker', workerId: optional('FLUX_DEV_WORKER_ID', 'dev-worker') })
      : await mintDevToken(auth, { kind: 'user', userId: need('user-id'), name: a.name }),
  );
  process.exit(0);
}

const pool = createPool();
try {
  switch (command) {
    case 'migrate':
      out(a.down ? { rolledBack: await migrateDown(pool, dbSchema()) } : { applied: await migrateUp(pool, dbSchema()) });
      break;
    case 'bootstrap': {
      await migrateUp(pool, dbSchema());
      const mode = a.mode ?? 'solo';
      if (mode !== 'solo' && mode !== 'team') throw new Error('--mode must be solo or team');
      out(
        await bootstrap(pool, {
          programmeCode: need('programme-code'),
          programmeName: need('programme-name'),
          projectCode: need('project-code'),
          projectName: need('project-name'),
          adminUserId: need('admin-user-id'),
          adminName: a['admin-name'],
          operatingMode: mode,
        }),
      );
      break;
    }
    case 'add-member': {
      const role = need('role');
      if (role !== 'admin' && role !== 'member') throw new Error('--role must be admin or member');
      await addMember(pool, need('project'), need('user-id'), role, a.name);
      out({ ok: true });
      break;
    }
    case 'remove-member':
      out({ removed: await removeMember(pool, need('project'), need('user-id')) });
      break;
    case 'grant-worker':
      await grantWorker(pool, need('project'), need('worker-id'));
      out({ ok: true });
      break;
    case 'seed-kestrel': {
      // Synthetic data only (db/seed/kestrel/README.md).
      await migrateUp(pool, dbSchema());
      const ids = await bootstrap(pool, {
        programmeCode: 'KES',
        programmeName: 'Kestrel Programme (synthetic)',
        projectCode: 'KES-01',
        projectName: 'Project Kestrel',
        adminUserId: need('admin-user-id'),
        adminName: a['admin-name'],
      });
      await grantWorker(pool, ids.projectId, need('worker-id'));
      out({ ...ids, jobId: await seedFixtureJob(pool, ids.projectId) });
      break;
    }
    case 'seed-fixture':
      out({ jobId: await seedFixtureJob(pool, need('project')) });
      break;
    case 'show-job':
      out((await showJob(pool, need('job'))) ?? { error: 'no such job' });
      break;
    case 'audit':
      out(await listAudit(pool, a.project ?? null, a.limit ? Number(a.limit) : 50));
      break;
    default:
      console.error(`Unknown command "${command}". Run with no arguments for help.`);
      process.exitCode = 2;
  }
} catch (e) {
  console.error((e as Error).message);
  process.exitCode = 1;
} finally {
  await pool.end();
}
