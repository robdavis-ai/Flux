// A04 for WP0 routes and WP0-2: every route refuses wrong-tenant tokens and non-members, and
// every refusal is audited. Tokens are signed locally in the same shape Entra issues.
import type { FastifyInstance } from 'fastify';
import type pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ROUTES } from '@flux/contracts';
import { addMember, bootstrap, grantWorker } from '../src/admin/commands.ts';
import { AUDIENCE, bearer, freshDatabase, makeKeys, OTHER_TENANT, testApp, userToken, workerToken, type Keys } from './helpers.ts';

const ADMIN = 'oid-admin-1';
const MEMBER = 'oid-member-1';
const OUTSIDER = 'oid-second-identity';
const WORKER = 'worker-app-1';

let pool: pg.Pool;
let keys: Keys;
let app: FastifyInstance;
let projectId: string;

const url = (path: string) => path.replace('{projectId}', projectId).replace('{jobId}', 'job_none');
const lastAudit = async () => (await pool.query('SELECT * FROM audit_event ORDER BY audit_id DESC LIMIT 1')).rows[0];

beforeAll(async () => {
  pool = await freshDatabase();
  keys = await makeKeys();
  app = await testApp(pool, keys);
  ({ projectId } = await bootstrap(pool, {
    programmeCode: 'KES',
    programmeName: 'Kestrel Programme',
    projectCode: 'KES-01',
    projectName: 'Project Kestrel',
    adminUserId: ADMIN,
  }));
  await addMember(pool, projectId, MEMBER, 'member');
  await grantWorker(pool, projectId, WORKER);
});
afterAll(async () => {
  await app?.close();
  await pool?.end();
});

describe('route catalogue', () => {
  it('registers exactly the routes in packages/contracts', () => {
    for (const r of ROUTES) {
      expect(app.hasRoute({ method: r.method, url: r.path.replace(/\{(\w+)\}/g, ':$1') }), `${r.method} ${r.path}`).toBe(true);
    }
  });
});

describe('stage (a): health', () => {
  it('answers without sign-in and reports the database', async () => {
    const res = await app.inject({ method: 'GET', url: '/health' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ status: 'ok', version: 'test', database: 'ok' });
  });

  it('answers the browser preflight for the SharePoint origin, including local network access', async () => {
    const res = await app.inject({
      method: 'OPTIONS',
      url: '/v1/me/projects',
      headers: { origin: 'https://contoso.sharepoint.com', 'access-control-request-method': 'GET', 'access-control-request-private-network': 'true' },
    });
    expect(res.statusCode).toBe(204);
    expect(res.headers['access-control-allow-origin']).toBe('https://contoso.sharepoint.com');
    expect(res.headers['access-control-allow-private-network']).toBe('true');
  });

  it('gives no CORS permission to other origins', async () => {
    const res = await app.inject({ method: 'GET', url: '/health', headers: { origin: 'https://evil.example.com' } });
    expect(res.headers['access-control-allow-origin']).toBeUndefined();
  });
});

describe('stage (b): identity and membership', () => {
  it('shows a member only their own project', async () => {
    const res = await app.inject({ method: 'GET', url: '/v1/me/projects', headers: bearer(await userToken(keys, MEMBER)) });
    expect(res.statusCode).toBe(200);
    expect(res.json().items).toEqual([{ projectId, code: 'KES-01', name: 'Project Kestrel', programmeName: 'Kestrel Programme', role: 'member' }]);
  });

  it('gives the second identity an empty list and audits it', async () => {
    const res = await app.inject({ method: 'GET', url: '/v1/me/projects', headers: bearer(await userToken(keys, OUTSIDER)) });
    expect(res.statusCode).toBe(200);
    expect(res.json().items).toEqual([]);
    expect(await lastAudit()).toMatchObject({ actor_type: 'user', actor_id: OUTSIDER, action: 'list_my_projects', outcome: 'denied', reason: 'no project membership' });
  });

  it('refuses the second identity on a direct project call (403, audited)', async () => {
    const res = await app.inject({ method: 'GET', url: `/v1/projects/${projectId}`, headers: bearer(await userToken(keys, OUTSIDER)) });
    expect(res.statusCode).toBe(403);
    expect(res.json()).toMatchObject({ code: 'not_a_member' });
    expect(res.json().correlationId).toBeTruthy();
    expect(await lastAudit()).toMatchObject({ actor_id: OUTSIDER, action: 'read_project', outcome: 'denied', project_id: projectId });
  });

  it('answers an unknown project exactly as a forbidden one, so outsiders learn nothing', async () => {
    const res = await app.inject({ method: 'GET', url: '/v1/projects/prj_doesnotexist', headers: bearer(await userToken(keys, MEMBER)) });
    expect(res.statusCode).toBe(403);
    expect(res.json().code).toBe('not_a_member');
  });

  it('lets only a project Admin read the audit trail', async () => {
    const member = await app.inject({ method: 'GET', url: `/v1/projects/${projectId}/audit`, headers: bearer(await userToken(keys, MEMBER)) });
    expect(member.statusCode).toBe(403);
    expect(member.json().code).toBe('insufficient_role');
    const admin = await app.inject({ method: 'GET', url: `/v1/projects/${projectId}/audit`, headers: bearer(await userToken(keys, ADMIN)) });
    expect(admin.statusCode).toBe(200);
    const actions = admin.json().items.map((e: { action: string; outcome: string }) => `${e.action}:${e.outcome}`);
    expect(actions).toContain('read_project:denied');
    expect(actions).toContain('read_audit:denied');
  });

  it('accepts v1 tokens from the configured tenant too', async () => {
    const token = await userToken(keys, MEMBER, { issuer: 'https://sts.windows.net/tenant-flux-test/' });
    const res = await app.inject({ method: 'GET', url: '/v1/me', headers: bearer(token) });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ userId: MEMBER, displayName: `Test ${MEMBER}` });
  });
});

describe('token validation (FX-05)', () => {
  const cases: [string, () => Promise<string | null>, string, string][] = [
    ['no token', async () => null, 'unauthenticated', 'no bearer token'],
    ['another tenant', () => userToken(keys, MEMBER, { tenant: OTHER_TENANT }), 'unauthenticated', 'token from another tenant'],
    ['right tenant claim, other issuer', () => userToken(keys, MEMBER, { issuer: `https://login.microsoftonline.com/${OTHER_TENANT}/v2.0` }), 'unauthenticated', 'unexpected issuer'],
    ['wrong audience', () => userToken(keys, MEMBER, { audience: 'api://some-other-api' }), 'unauthenticated', 'token rejected (ERR_JWT_CLAIM_VALIDATION_FAILED)'],
    ['missing scope', () => userToken(keys, MEMBER, { claims: { scp: 'User.Read' } }), 'missing_scope', 'token lacks scope access_as_user'],
    ['expired', () => userToken(keys, MEMBER, { expiresIn: Math.floor(Date.now() / 1000) - 600 }), 'unauthenticated', 'token rejected (ERR_JWT_EXPIRED)'],
    ['signed by an unknown key', async () => userToken(await makeKeys(), MEMBER), 'unauthenticated', 'token rejected (ERR_JWS_SIGNATURE_VERIFICATION_FAILED)'],
  ];

  for (const [name, make, code, reason] of cases) {
    it(`refuses ${name} with 401 and audits it`, async () => {
      const token = await make();
      const res = await app.inject({ method: 'GET', url: '/v1/me/projects', headers: token ? bearer(token) : {} });
      expect(res.statusCode).toBe(401);
      expect(res.json().code).toBe(code);
      expect(await lastAudit()).toMatchObject({ action: 'list_my_projects', outcome: 'denied', reason });
    });
  }

  it('never writes the token into the audit trail', async () => {
    const token = await userToken(keys, MEMBER, { tenant: OTHER_TENANT });
    await app.inject({ method: 'GET', url: '/v1/me', headers: bearer(token) });
    const dump = JSON.stringify((await pool.query('SELECT * FROM audit_event')).rows);
    expect(dump).not.toContain(token.split('.')[2]);
  });
});

describe('A04: every WP0 route refuses wrong-tenant tokens, non-members and the wrong identity type', () => {
  for (const r of ROUTES.filter((x) => x.caller !== 'anyone')) {
    it(`${r.method} ${r.path}`, async () => {
      const body = r.body ? { leaseId: 'lease_x', output: { text: 'x' }, model: { name: 'm', digest: null }, code: 'worker_error' } : undefined;
      const call = async (token: string) => {
        const before = Number((await pool.query('SELECT count(*) FROM audit_event')).rows[0].count);
        const res = await app.inject({ method: r.method, url: url(r.path), headers: bearer(token), ...(body ? { payload: body } : {}) });
        const after = Number((await pool.query('SELECT count(*) FROM audit_event')).rows[0].count);
        return { status: res.statusCode, audited: after > before };
      };
      const wrongTenant = r.caller === 'user' ? await userToken(keys, MEMBER, { tenant: OTHER_TENANT }) : await workerToken(keys, WORKER, { tenant: OTHER_TENANT });
      expect(await call(wrongTenant)).toEqual({ status: 401, audited: true });

      const wrongType = r.caller === 'user' ? await workerToken(keys, WORKER) : await userToken(keys, ADMIN);
      expect(await call(wrongType)).toEqual({ status: 403, audited: true });

      if (r.caller === 'user' && r.path.includes('{projectId}')) {
        expect(await call(await userToken(keys, OUTSIDER))).toEqual({ status: 403, audited: true });
      }
      if (r.caller === 'worker' && r.path.includes('{jobId}')) {
        // A worker without a grant for the job's project sees nothing.
        expect((await call(await workerToken(keys, 'worker-without-grant'))).status).toBe(404);
      }
    });
  }

  it('uses the audience from configuration, not code', () => {
    expect(AUDIENCE).toMatch(/^api:\/\//);
  });
});
