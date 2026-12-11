// WP0-3: the worker lease contract. Atomic claim, renew, idempotent result, stale result after
// expiry, ai_unavailable not counted as an attempt, and grants scoped per project.
import type { FastifyInstance } from 'fastify';
import type pg from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { bootstrap, grantWorker, seedFixtureJob, showJob } from '../src/admin/commands.ts';
import { bearer, freshDatabase, makeKeys, testApp, workerToken, type Keys } from './helpers.ts';

const WORKER = 'worker-app-1';
const OTHER_WORKER = 'worker-app-2';

let pool: pg.Pool;
let keys: Keys;
let app: FastifyInstance;
let projectId: string;
let otherProjectId: string;
let token: string;

const model = { name: 'gpt-oss:20b', digest: 'sha256-test-digest' };
const claim = async (t = token) => app.inject({ method: 'POST', url: '/v1/worker/jobs/claim', headers: bearer(t) });
const post = async (jobId: string, action: string, payload: object, t = token) =>
  app.inject({ method: 'POST', url: `/v1/worker/jobs/${jobId}/${action}`, headers: bearer(t), payload });
const expireLease = (jobId: string) => pool.query(`UPDATE job_fixture SET lease_expires_at = now() - interval '1 second' WHERE job_id = $1`, [jobId]);

beforeAll(async () => {
  pool = await freshDatabase();
  keys = await makeKeys();
  app = await testApp(pool, keys);
  token = await workerToken(keys, WORKER);
  ({ projectId } = await bootstrap(pool, { programmeCode: 'KES', programmeName: 'Kestrel', projectCode: 'KES-01', projectName: 'Project Kestrel', adminUserId: 'oid-admin-1' }));
  ({ projectId: otherProjectId } = await bootstrap(pool, { programmeCode: 'KES', programmeName: 'Kestrel', projectCode: 'KES-02', projectName: 'Other', adminUserId: 'oid-admin-1' }));
  await grantWorker(pool, projectId, WORKER);
  await grantWorker(pool, otherProjectId, OTHER_WORKER);
});
beforeEach(async () => {
  await pool.query('DELETE FROM job_fixture');
});
afterAll(async () => {
  await app?.close();
  await pool?.end();
});

describe('claim', () => {
  it('returns 204 when there is nothing to do', async () => {
    expect((await claim()).statusCode).toBe(204);
  });

  it('returns jobId, leaseId, leaseExpiresAt and the fixture prompt', async () => {
    const jobId = await seedFixtureJob(pool, projectId);
    const res = await claim();
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body).toMatchObject({ jobId, projectId });
    expect(body.leaseId).toMatch(/^lease_/);
    expect(new Date(body.leaseExpiresAt).getTime()).toBeGreaterThan(Date.now());
    expect(body.input.prompt).toContain('Project Kestrel');
    expect((await claim()).statusCode).toBe(204);
  });

  it('is atomic: parallel claims never get the same job', async () => {
    const ids = await Promise.all(Array.from({ length: 5 }, () => seedFixtureJob(pool, projectId)));
    const results = await Promise.all(Array.from({ length: 8 }, () => claim()));
    const claimed = results.filter((r) => r.statusCode === 200).map((r) => r.json().jobId);
    expect(claimed.sort()).toEqual([...ids].sort());
    expect(results.filter((r) => r.statusCode === 204)).toHaveLength(3);
  });

  it('only hands out jobs from projects granted to the worker', async () => {
    const otherJob = await seedFixtureJob(pool, otherProjectId);
    expect((await claim()).statusCode).toBe(204);
    const mine = await claim(await workerToken(keys, OTHER_WORKER));
    expect(mine.json().jobId).toBe(otherJob);
  });
});

describe('result', () => {
  it('records one result with model name and digest; a repeat returns the same outcome', async () => {
    const jobId = await seedFixtureJob(pool, projectId);
    const { leaseId } = (await claim()).json();
    const body = { leaseId, output: { text: 'Ready.' }, model };
    const first = await post(jobId, 'result', body);
    expect(first.statusCode).toBe(200);
    expect(first.json()).toEqual({ jobId, outcome: 'accepted', duplicate: false });
    const again = await post(jobId, 'result', { ...body, output: { text: 'Different text' } });
    expect(again.statusCode).toBe(200);
    expect(again.json()).toEqual({ jobId, outcome: 'accepted', duplicate: true });
    expect(await showJob(pool, jobId)).toMatchObject({
      state: 'done',
      model_name: 'gpt-oss:20b',
      model_digest: 'sha256-test-digest',
      submitted_lease_id: leaseId,
      result: { text: 'Ready.' },
      lease_id: null,
    });
  });

  it('refuses a result after the lease expired (stale_result) and lets the job be claimed again', async () => {
    const jobId = await seedFixtureJob(pool, projectId);
    const { leaseId } = (await claim()).json();
    await expireLease(jobId);
    const late = await post(jobId, 'result', { leaseId, output: { text: 'Late.' }, model });
    expect(late.statusCode).toBe(409);
    expect(late.json().code).toBe('stale_result');
    const reclaimed = (await claim()).json();
    expect(reclaimed.jobId).toBe(jobId);
    expect(reclaimed.leaseId).not.toBe(leaseId);
    // The old lease stays stale even though the job is running again.
    expect((await post(jobId, 'result', { leaseId, output: { text: 'Late.' }, model })).json().code).toBe('stale_result');
    expect((await post(jobId, 'result', { leaseId: reclaimed.leaseId, output: { text: 'On time.' }, model })).statusCode).toBe(200);
    expect(await showJob(pool, jobId)).toMatchObject({ state: 'done', attempts: 2 });
  });

  it('refuses a made-up lease', async () => {
    const jobId = await seedFixtureJob(pool, projectId);
    await claim();
    const res = await post(jobId, 'result', { leaseId: 'lease_made_up', output: { text: 'x' }, model });
    expect(res.statusCode).toBe(409);
  });

  it('rejects a body that breaks the contract', async () => {
    const jobId = await seedFixtureJob(pool, projectId);
    const { leaseId } = (await claim()).json();
    const res = await post(jobId, 'result', { leaseId, output: { text: 'x', extra: 'no' }, model: { name: '' } });
    expect(res.statusCode).toBe(400);
    expect(res.json().code).toBe('invalid_request');
  });
});

describe('renew', () => {
  it('extends a live lease and refuses an expired one', async () => {
    const jobId = await seedFixtureJob(pool, projectId);
    const c = (await claim()).json();
    await pool.query(`UPDATE job_fixture SET lease_expires_at = now() + interval '5 seconds' WHERE job_id = $1`, [jobId]);
    const renewed = await post(jobId, 'renew', { leaseId: c.leaseId });
    expect(renewed.statusCode).toBe(200);
    expect(new Date(renewed.json().leaseExpiresAt).getTime()).toBeGreaterThan(Date.now() + 30_000);
    await expireLease(jobId);
    expect((await post(jobId, 'renew', { leaseId: c.leaseId })).json().code).toBe('stale_lease');
  });
});

describe('fail', () => {
  it('ai_unavailable puts the job back to waiting_for_ai without using an attempt', async () => {
    const jobId = await seedFixtureJob(pool, projectId);
    const { leaseId } = (await claim()).json();
    const res = await post(jobId, 'fail', { leaseId, code: 'ai_unavailable' });
    expect(res.json()).toEqual({ jobId, state: 'waiting_for_ai', attempts: 0 });
    // Claimable again once James is back.
    expect((await claim()).json().jobId).toBe(jobId);
  });

  it('other failures count, and the job fails after the last attempt', async () => {
    const jobId = await seedFixtureJob(pool, projectId);
    const states: string[] = [];
    for (let i = 0; i < 3; i++) {
      const { leaseId } = (await claim()).json();
      states.push((await post(jobId, 'fail', { leaseId, code: 'invalid_ai_output' })).json().state);
    }
    expect(states).toEqual(['queued', 'queued', 'failed']);
    expect((await claim()).statusCode).toBe(204);
  });

  it('fails a job whose lease expired on its last attempt instead of handing it out again', async () => {
    const jobId = await seedFixtureJob(pool, projectId);
    await pool.query('UPDATE job_fixture SET max_attempts = 1 WHERE job_id = $1', [jobId]);
    await claim();
    await expireLease(jobId);
    expect((await claim()).statusCode).toBe(204);
    expect(await showJob(pool, jobId)).toMatchObject({ state: 'failed', last_error_code: 'lease_expired' });
  });
});
