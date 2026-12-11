// flux-admin operations. Each one is a plain function so tests and the CLI share it.
import { randomBytes } from 'node:crypto';
import type pg from 'pg';

const newId = (prefix: string) => `${prefix}_${randomBytes(6).toString('hex')}`;

/** Fixed synthetic prompt for the WP0 fixture job. Proves connectivity, not drafting. */
export const FIXTURE_PROMPT =
  'This is a Flux connectivity check using invented data. Reply with exactly one short sentence confirming you are ready to read the "Project Kestrel" meeting notes.';

export interface BootstrapInput {
  programmeCode: string;
  programmeName: string;
  projectCode: string;
  projectName: string;
  adminUserId: string;
  adminName?: string;
  operatingMode?: 'solo' | 'team';
}

/** Creates (or reuses) the first programme and project and makes the given user its Admin. Safe to re-run. */
export async function bootstrap(pool: pg.Pool, i: BootstrapInput): Promise<{ programmeId: string; projectId: string }> {
  const c = await pool.connect();
  try {
    await c.query('BEGIN');
    const programmeId = (
      await c.query<{ programme_id: string }>(
        `INSERT INTO programme (programme_id, code, name) VALUES ($1, $2, $3)
         ON CONFLICT (code) DO UPDATE SET name = EXCLUDED.name RETURNING programme_id`,
        [newId('prg'), i.programmeCode, i.programmeName],
      )
    ).rows[0]!.programme_id;
    const projectId = (
      await c.query<{ project_id: string }>(
        `INSERT INTO project (project_id, programme_id, code, name, operating_mode) VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (programme_id, code) DO UPDATE SET name = EXCLUDED.name RETURNING project_id`,
        [newId('prj'), programmeId, i.projectCode, i.projectName, i.operatingMode ?? 'solo'],
      )
    ).rows[0]!.project_id;
    await c.query(
      `INSERT INTO membership (project_id, user_oid, display_name, role) VALUES ($1, $2, $3, 'admin')
       ON CONFLICT (project_id, user_oid) DO UPDATE SET role = 'admin', display_name = COALESCE(EXCLUDED.display_name, membership.display_name)`,
      [projectId, i.adminUserId, i.adminName ?? null],
    );
    await c.query(
      `INSERT INTO audit_event (actor_type, action, outcome, project_id, detail) VALUES ('system', 'bootstrap', 'allowed', $1, $2)`,
      [projectId, JSON.stringify({ programmeCode: i.programmeCode, projectCode: i.projectCode })],
    );
    await c.query('COMMIT');
    return { programmeId, projectId };
  } catch (e) {
    await c.query('ROLLBACK');
    throw e;
  } finally {
    c.release();
  }
}

export async function addMember(pool: pg.Pool, projectId: string, userId: string, role: 'admin' | 'member', name?: string): Promise<void> {
  await pool.query(
    `INSERT INTO membership (project_id, user_oid, display_name, role) VALUES ($1, $2, $3, $4)
     ON CONFLICT (project_id, user_oid) DO UPDATE SET role = EXCLUDED.role`,
    [projectId, userId, name ?? null, role],
  );
  await pool.query(`INSERT INTO audit_event (actor_type, action, outcome, project_id, detail) VALUES ('system', 'add_member', 'allowed', $1, $2)`, [
    projectId,
    JSON.stringify({ userId, role }),
  ]);
}

export async function removeMember(pool: pg.Pool, projectId: string, userId: string): Promise<boolean> {
  const r = await pool.query('DELETE FROM membership WHERE project_id = $1 AND user_oid = $2', [projectId, userId]);
  await pool.query(`INSERT INTO audit_event (actor_type, action, outcome, project_id, detail) VALUES ('system', 'remove_member', 'allowed', $1, $2)`, [
    projectId,
    JSON.stringify({ userId }),
  ]);
  return (r.rowCount ?? 0) > 0;
}

/** Lets a worker identity (the Entra client ID of the worker app) take jobs for a project. */
export async function grantWorker(pool: pg.Pool, projectId: string, workerId: string): Promise<void> {
  await pool.query('INSERT INTO worker_grant (project_id, worker_id) VALUES ($1, $2) ON CONFLICT DO NOTHING', [projectId, workerId]);
  await pool.query(`INSERT INTO audit_event (actor_type, action, outcome, project_id, detail) VALUES ('system', 'grant_worker', 'allowed', $1, $2)`, [
    projectId,
    JSON.stringify({ workerId }),
  ]);
}

export async function seedFixtureJob(pool: pg.Pool, projectId: string, prompt = FIXTURE_PROMPT): Promise<string> {
  const jobId = newId('job');
  await pool.query('INSERT INTO job_fixture (job_id, project_id, prompt) VALUES ($1, $2, $3)', [jobId, projectId, prompt]);
  return jobId;
}

export async function showJob(pool: pg.Pool, jobId: string): Promise<Record<string, unknown> | undefined> {
  return (
    await pool.query(
      `SELECT job_id, project_id, state, attempts, max_attempts, last_error_code, lease_id, lease_expires_at,
              model_name, model_digest, submitted_lease_id, completed_at, result
         FROM job_fixture WHERE job_id = $1`,
      [jobId],
    )
  ).rows[0];
}

export async function listAudit(pool: pg.Pool, projectId: string | null, limit = 50): Promise<Record<string, unknown>[]> {
  return (
    await pool.query(
      `SELECT audit_id, at, actor_type, actor_id, action, outcome, reason, project_id, correlation_id, detail
         FROM audit_event WHERE ($1::text IS NULL OR project_id = $1) ORDER BY audit_id DESC LIMIT $2`,
      [projectId, limit],
    )
  ).rows;
}
