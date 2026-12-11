// WP0-3 with the James stub: the real API and the real worker code, end to end over HTTP.
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import type { FastifyInstance } from 'fastify';
import type pg from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { bootstrap, grantWorker, seedFixtureJob, showJob } from '../../api/src/admin/commands.ts';
import { freshDatabase, makeKeys, testApp, workerToken, type Keys } from '../../api/test/helpers.ts';
import { createStubServer, STUB_DIGEST, STUB_MODEL, STUB_REPLY } from '../src/stub/james-stub.ts';
import { runOnce, type WorkerDeps } from '../src/worker.ts';

const WORKER = 'worker-app-1';
let pool: pg.Pool;
let keys: Keys;
let app: FastifyInstance;
let stub: Server;
let stubMode = 'ok';
let projectId: string;
let deps: WorkerDeps;
const logs: string[] = [];

beforeAll(async () => {
  pool = await freshDatabase();
  keys = await makeKeys();
  app = await testApp(pool, keys, 60);
  await app.listen({ host: '127.0.0.1', port: 0 });
  stub = createStubServer(() => stubMode);
  await new Promise<void>((r) => stub.listen(0, '127.0.0.1', r));
  ({ projectId } = await bootstrap(pool, { programmeCode: 'KES', programmeName: 'Kestrel', projectCode: 'KES-01', projectName: 'Project Kestrel', adminUserId: 'oid-admin-1' }));
  await grantWorker(pool, projectId, WORKER);
  deps = {
    apiBaseUrl: `http://127.0.0.1:${(app.server.address() as AddressInfo).port}`,
    getToken: () => workerToken(keys, WORKER),
    james: { baseUrl: `http://127.0.0.1:${(stub.address() as AddressInfo).port}`, model: STUB_MODEL, contextTokens: 16384, timeoutMs: 5000 },
    log: (msg, extra) => logs.push(JSON.stringify({ msg, ...extra })),
  };
});
beforeEach(async () => {
  stubMode = 'ok';
  logs.length = 0;
  await pool.query('DELETE FROM job_fixture');
});
afterAll(async () => {
  await app?.close();
  await new Promise((r) => stub?.close(r));
  await pool?.end();
});

describe('worker round trip with the James stub', () => {
  it('claims the fixture job, calls James and records one result with model name and digest', async () => {
    const jobId = await seedFixtureJob(pool, projectId);
    expect(await runOnce(deps)).toBe('done');
    expect(await showJob(pool, jobId)).toMatchObject({ state: 'done', model_name: STUB_MODEL, model_digest: STUB_DIGEST, result: { text: STUB_REPLY }, attempts: 1 });
    expect(await runOnce(deps)).toBe('idle');
  });

  it('leaves jobs queued while James is down', async () => {
    const jobId = await seedFixtureJob(pool, projectId);
    stubMode = 'down';
    expect(await runOnce(deps)).toBe('james_unavailable');
    expect(await showJob(pool, jobId)).toMatchObject({ state: 'queued', attempts: 0 });
  });

  it('hands the job back as waiting_for_ai when James fails mid-job, then finishes it when James is back', async () => {
    const jobId = await seedFixtureJob(pool, projectId);
    stubMode = 'chat-down';
    expect(await runOnce(deps)).toBe('handed_back');
    expect(await showJob(pool, jobId)).toMatchObject({ state: 'waiting_for_ai', attempts: 0, last_error_code: 'ai_unavailable' });
    stubMode = 'ok';
    expect(await runOnce(deps)).toBe('done');
  });

  it('does not take work when the configured model is not installed', async () => {
    await seedFixtureJob(pool, projectId);
    expect(await runOnce({ ...deps, james: { ...deps.james, model: 'not-installed:1b' } })).toBe('james_unavailable');
  });

  it('never logs the model text', async () => {
    await seedFixtureJob(pool, projectId);
    await runOnce(deps);
    expect(logs.join('\n')).not.toContain(STUB_REPLY);
  });
});
