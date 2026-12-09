// End-to-end proof in one process: API + real Postgres + worker + James stub, dev-mode tokens.
// Needs FLUX_TEST_DATABASE_URL (CI provides a Postgres service). Skipped when it is not set.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { buildApp } from '../src/api/app.ts';
import { createVerifier } from '../src/api/auth.ts';
import { createPool, initSchema } from '../src/shared/db.ts';
import { mintDevToken } from '../src/worker/token.ts';
import { runOnce, type WorkerDeps } from '../src/worker/worker.ts';
import { createStubServer } from '../src/stub/james-stub.ts';
import { kestrel, KESTREL_MEMBERS } from './kestrel.ts';
import type { FastifyInstance } from 'fastify';
import type pg from 'pg';

const dbUrl = process.env.FLUX_TEST_DATABASE_URL;
const SECRET = 'test-secret-not-for-real-use-0123456789';
const authCfg = { mode: 'dev' as const, authorityHost: '', audiences: ['flux-api-dev'], userScope: 'access_as_user', workerRole: 'Flux.Worker', devSecret: SECRET };
const MEMBER = 'test-member-oid';
const READER = 'test-reader-oid';
const OUTSIDER = 'test-outsider-oid';

describe.skipIf(!dbUrl)('FX-02 technical proof, end to end', () => {
  let pool: pg.Pool;
  let app: FastifyInstance;
  let apiUrl: string;
  let stub: Server;
  let stubMode = 'ok';
  let projectId: string;
  let worker: WorkerDeps;
  const user = (oid: string) => mintDevToken({ kind: 'user', oid, scope: 'access_as_user', secret: SECRET });
  const call = async (oid: string, method: string, path: string, body?: unknown) => {
    const res = await app.inject({ method: method as 'GET', url: path, headers: { authorization: `Bearer ${await user(oid)}` }, payload: body as object });
    return { status: res.statusCode, body: res.body ? res.json() : null };
  };

  beforeAll(async () => {
    pool = createPool(dbUrl, 'flux_proof_test');
    app = buildApp({ pool, verify: createVerifier(authCfg), corsOrigins: ['https://contoso.sharepoint.com'], leaseSeconds: 60, maxAttempts: 3 });
    await app.listen({ port: 0, host: '127.0.0.1' });
    apiUrl = `http://127.0.0.1:${(app.server.address() as AddressInfo).port}`;
    stub = createStubServer(() => stubMode);
    await new Promise<void>((r) => stub.listen(0, '127.0.0.1', r));
    worker = {
      apiBaseUrl: apiUrl,
      getToken: () => mintDevToken({ kind: 'worker', workerRole: 'Flux.Worker', secret: SECRET }),
      james: { baseUrl: `http://127.0.0.1:${(stub.address() as AddressInfo).port}`, model: 'james-stub', contextTokens: 16384, timeoutMs: 5000 },
      chunking: { promptReserveTokens: 1500, outputReserveTokens: 3000, overlapSegments: 2 },
      log: () => {},
    };
  });

  beforeEach(async () => {
    stubMode = 'ok';
    await initSchema(pool, 'flux_proof_test');
    const p = await pool.query(`INSERT INTO project (code, name, members) VALUES ('KES', 'Kestrel', $1) RETURNING project_id`, [KESTREL_MEMBERS]);
    projectId = p.rows[0].project_id;
    await pool.query(`INSERT INTO membership (project_id, user_oid, role) VALUES ($1, $2, 'Contributor'), ($1, $3, 'Reader')`, [projectId, MEMBER, READER]);
  });

  afterAll(async () => {
    await app?.close();
    stub?.close();
    await pool?.query('DROP SCHEMA IF EXISTS flux_proof_test CASCADE');
    await pool?.end();
  });

  const createJob = (oid = MEMBER, file = 'kes-m01-progress-meeting.txt', meetingDate = '2026-12-02') =>
    call(oid, 'POST', `/v1/projects/${projectId}/proof-jobs`, { title: file, meetingDate, transcriptText: kestrel(file) });

  it('answers the SharePoint preflight with CORS and Private Network Access headers', async () => {
    const res = await app.inject({
      method: 'OPTIONS',
      url: '/v1/me/projects',
      headers: { origin: 'https://contoso.sharepoint.com', 'access-control-request-method': 'GET', 'access-control-request-private-network': 'true' },
    });
    expect(res.statusCode).toBe(204);
    expect(res.headers['access-control-allow-origin']).toBe('https://contoso.sharepoint.com');
    expect(res.headers['access-control-allow-private-network']).toBe('true');
  });

  it('rejects calls without a valid token', async () => {
    expect((await app.inject({ method: 'GET', url: '/v1/me/projects' })).statusCode).toBe(401);
    const bad = await app.inject({ method: 'GET', url: '/v1/me/projects', headers: { authorization: 'Bearer nonsense' } });
    expect(bad.json()).toMatchObject({ code: 'unauthenticated' });
  });

  it('lists only the projects the signed-in user belongs to', async () => {
    expect((await call(MEMBER, 'GET', '/v1/me/projects')).body.items).toEqual([expect.objectContaining({ code: 'KES', role: 'Contributor' })]);
    expect((await call(OUTSIDER, 'GET', '/v1/me/projects')).body.items).toEqual([]);
  });

  it('denies and audits non-members and insufficient roles (A04 shape)', async () => {
    const outsider = await createJob(OUTSIDER);
    expect(outsider).toMatchObject({ status: 403, body: { code: 'not_a_member' } });
    expect((await createJob(READER)).body.code).toBe('role_insufficient');
    const audit = await pool.query(`SELECT actor_oid, outcome FROM audit_event WHERE outcome = 'denied' ORDER BY audit_id`);
    expect(audit.rows).toEqual([{ actor_oid: OUTSIDER, outcome: 'denied' }, { actor_oid: READER, outcome: 'denied' }]);
  });

  it('refuses worker routes to user tokens', async () => {
    expect((await call(MEMBER, 'POST', '/v1/worker/jobs/claim')).status).toBe(403);
  });

  it('runs the full loop: page creates a job, worker claims it, James drafts, Core validates and stores drafts', async () => {
    const created = await createJob();
    expect(created.status).toBe(201);
    expect(created.body.state).toBe('queued');
    expect(await runOnce(worker)).toBe('done');
    const job = (await call(READER, 'GET', `/v1/projects/${projectId}/proof-jobs/${created.body.jobId}`)).body;
    expect(job.state).toBe('done');
    expect(job.model).toEqual({ name: 'james-stub', server: 'ollama' });
    const summary = job.proposals.map((p: { fields: { owner: string; due: string | null }; flags: string[] }) => [p.fields.owner, p.fields.due, p.flags]);
    expect(summary).toContainEqual(['Tom Okafor', '2026-12-04', []]);
    expect(summary).toContainEqual(['Priya Raman', '2026-12-09', []]);
    expect(summary).toContainEqual(['Ben Hollis', null, ['missing_due']]);
    expect(summary).toContainEqual(['', '2026-12-16', ['missing_owner']]);
    expect(job.proposals.every((p: { state: string }) => p.state === 'draft')).toBe(true);
    expect(await runOnce(worker)).toBe('idle');
  });

  it('keeps jobs queued while James is down and completes them once it is back (A05 shape)', async () => {
    const created = await createJob();
    stubMode = 'down';
    expect(await runOnce(worker)).toBe('james_unavailable');
    expect((await call(MEMBER, 'GET', `/v1/projects/${projectId}/proof-jobs/${created.body.jobId}`)).body.state).toBe('queued');
    stubMode = 'ok';
    expect(await runOnce(worker)).toBe('done');
  });

  it('marks a job failed on invalid AI output, and a member can retry it', async () => {
    const created = await createJob();
    stubMode = 'invalid';
    expect(await runOnce(worker)).toBe('handed_back');
    const failed = (await call(MEMBER, 'GET', `/v1/projects/${projectId}/proof-jobs/${created.body.jobId}`)).body;
    expect(failed).toMatchObject({ state: 'failed', lastErrorCode: 'invalid_ai_output' });
    stubMode = 'ok';
    expect((await call(MEMBER, 'POST', `/v1/projects/${projectId}/proof-jobs/${created.body.jobId}/retry`)).status).toBe(200);
    expect(await runOnce(worker)).toBe('done');
  });

  it('only one worker can hold a job (lease)', async () => {
    await createJob();
    const token = await worker.getToken();
    const claim = () => fetch(`${apiUrl}/v1/worker/jobs/claim`, { method: 'POST', headers: { authorization: `Bearer ${token}` } });
    const [a, b] = await Promise.all([claim(), claim()]);
    expect([a.status, b.status].sort()).toEqual([200, 204]);
  });

  it('stores no proposal from the injected instruction', async () => {
    const created = await createJob(MEMBER, 'kes-m03-injection.txt', '2026-12-04');
    expect(await runOnce(worker)).toBe('done');
    const job = (await call(MEMBER, 'GET', `/v1/projects/${projectId}/proof-jobs/${created.body.jobId}`)).body;
    expect(JSON.stringify(job.proposals)).not.toMatch(/payment/i);
  });
});
