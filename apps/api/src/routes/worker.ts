// Worker lease contract (stage c). The worker runs beside James and only makes outbound calls.
//   claim  -> atomic (FOR UPDATE SKIP LOCKED), returns jobId, leaseId, leaseExpiresAt
//   renew  -> extends the current lease
//   result -> accepted once per lease; the same lease submitting again gets the same answer;
//             a lease that expired or was replaced gets stale_result
//   fail   -> hands the job back; ai_unavailable is not counted as an attempt (FINDINGS 5, 6)
// A worker only sees jobs in projects granted to it (worker_grant).
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { randomBytes } from 'node:crypto';
import type pg from 'pg';
import { ClaimResponse, FailRequest, FailResponse, JobParams, LeaseRequest, RenewResponse, ResultRequest, ResultResponse, type JobState } from '@flux/contracts';
import { HttpError, plain, type AppOptions, type Guards } from '../app.ts';
import { audit } from '../audit.ts';

interface JobRow {
  job_id: string;
  project_id: string;
  state: JobState;
  prompt: string;
  attempts: number;
  max_attempts: number;
  lease_id: string | null;
  lease_worker_id: string | null;
  lease_live: boolean;
  lease_expires_at: Date | null;
  submitted_lease_id: string | null;
}

const newLeaseId = () => `lease_${randomBytes(12).toString('hex')}`;
const iso = (d: Date) => d.toISOString();

async function inTransaction<T>(pool: pg.Pool, fn: (c: pg.PoolClient) => Promise<T>): Promise<T> {
  const c = await pool.connect();
  try {
    await c.query('BEGIN');
    const out = await fn(c);
    await c.query('COMMIT');
    return out;
  } catch (e) {
    await c.query('ROLLBACK');
    throw e;
  } finally {
    c.release();
  }
}

export function registerWorkerRoutes(app: FastifyInstance, o: AppOptions, guards: Guards): void {
  const { pool } = o;

  /** Lock the job row, refusing (404, audited) jobs outside the worker's granted projects. */
  async function lockGrantedJob(c: pg.PoolClient, req: FastifyRequest, workerId: string, jobId: string, action: string): Promise<JobRow> {
    const job = (
      await c.query<JobRow>(
        `SELECT j.*, (j.lease_expires_at > now()) AS lease_live
           FROM job_fixture j
           JOIN worker_grant g ON g.project_id = j.project_id AND g.worker_id = $2
          WHERE j.job_id = $1
            FOR UPDATE OF j`,
        [jobId, workerId],
      )
    ).rows[0];
    if (!job) {
      await audit(pool, req, { action, outcome: 'denied', reason: 'job not found or project not granted', detail: { jobId } });
      throw new HttpError(404, 'not_found', 'No such job for this worker');
    }
    return job;
  }

  const ownsLiveLease = (job: JobRow, workerId: string, leaseId: string) =>
    job.state === 'running' && job.lease_id === leaseId && job.lease_worker_id === workerId && job.lease_live;

  app.post('/v1/worker/jobs/claim', { schema: { response: { 200: plain(ClaimResponse), 204: { type: 'null' } } } }, async (req, reply) => {
    const worker = await guards.requireWorker(req, 'claim_job');
    const claimed = await inTransaction(pool, async (c) => {
      // A job whose lease expired with no attempts left is failed rather than handed out again.
      await c.query(
        `UPDATE job_fixture SET state = 'failed', last_error_code = 'lease_expired', lease_id = NULL, lease_worker_id = NULL, lease_expires_at = NULL
          WHERE state = 'running' AND lease_expires_at <= now() AND attempts >= max_attempts`,
      );
      return (
        await c.query<{ job_id: string; project_id: string; prompt: string; lease_id: string; lease_expires_at: Date }>(
          `WITH next AS (
             SELECT j.job_id
               FROM job_fixture j
               JOIN worker_grant g ON g.project_id = j.project_id AND g.worker_id = $1
              WHERE (j.state IN ('queued', 'waiting_for_ai') OR (j.state = 'running' AND j.lease_expires_at <= now()))
                AND j.attempts < j.max_attempts
              ORDER BY j.created_at, j.job_id
              LIMIT 1
                FOR UPDATE OF j SKIP LOCKED)
           UPDATE job_fixture j
              SET state = 'running', lease_id = $2, lease_worker_id = $1,
                  lease_expires_at = now() + make_interval(secs => $3), attempts = j.attempts + 1
             FROM next
            WHERE j.job_id = next.job_id
        RETURNING j.job_id, j.project_id, j.prompt, j.lease_id, j.lease_expires_at`,
          [worker.workerId, newLeaseId(), o.leaseSeconds],
        )
      ).rows[0];
    });
    if (!claimed) return reply.code(204).send();
    await audit(pool, req, { action: 'claim_job', outcome: 'allowed', projectId: claimed.project_id, detail: { jobId: claimed.job_id } });
    const body: ClaimResponse = {
      jobId: claimed.job_id,
      projectId: claimed.project_id,
      leaseId: claimed.lease_id,
      leaseExpiresAt: iso(claimed.lease_expires_at),
      input: { prompt: claimed.prompt },
    };
    return body;
  });

  app.post<{ Params: JobParams; Body: LeaseRequest }>(
    '/v1/worker/jobs/:jobId/renew',
    { schema: { params: plain(JobParams), body: plain(LeaseRequest), response: { 200: plain(RenewResponse) } } },
    async (req): Promise<RenewResponse> => {
      const worker = await guards.requireWorker(req, 'renew_lease');
      return inTransaction(pool, async (c) => {
        const job = await lockGrantedJob(c, req, worker.workerId, req.params.jobId, 'renew_lease');
        if (!ownsLiveLease(job, worker.workerId, req.body.leaseId)) {
          await audit(pool, req, { action: 'renew_lease', outcome: 'denied', reason: 'stale lease', projectId: job.project_id, detail: { jobId: job.job_id } });
          throw new HttpError(409, 'stale_lease', 'This lease is no longer current');
        }
        const r = await c.query<{ lease_expires_at: Date }>(
          `UPDATE job_fixture SET lease_expires_at = now() + make_interval(secs => $2) WHERE job_id = $1 RETURNING lease_expires_at`,
          [job.job_id, o.leaseSeconds],
        );
        return { leaseId: req.body.leaseId, leaseExpiresAt: iso(r.rows[0]!.lease_expires_at) };
      });
    },
  );

  app.post<{ Params: JobParams; Body: ResultRequest }>(
    '/v1/worker/jobs/:jobId/result',
    { schema: { params: plain(JobParams), body: plain(ResultRequest), response: { 200: plain(ResultResponse) } } },
    async (req): Promise<ResultResponse> => {
      const worker = await guards.requireWorker(req, 'submit_result');
      const { leaseId, output, model } = req.body;
      return inTransaction(pool, async (c) => {
        const job = await lockGrantedJob(c, req, worker.workerId, req.params.jobId, 'submit_result');
        // Idempotent: the same lease submitting again gets the same outcome and changes nothing.
        if (job.state === 'done' && job.submitted_lease_id === leaseId) return { jobId: job.job_id, outcome: 'accepted', duplicate: true };
        if (!ownsLiveLease(job, worker.workerId, leaseId)) {
          await audit(pool, req, { action: 'submit_result', outcome: 'denied', reason: 'stale result', projectId: job.project_id, detail: { jobId: job.job_id } });
          throw new HttpError(409, 'stale_result', 'The lease for this result has expired or been replaced; the result was not recorded');
        }
        await c.query(
          `UPDATE job_fixture
              SET state = 'done', result = $2, model_name = $3, model_digest = $4, submitted_lease_id = $5,
                  completed_at = now(), last_error_code = NULL, lease_id = NULL, lease_worker_id = NULL, lease_expires_at = NULL
            WHERE job_id = $1`,
          [job.job_id, JSON.stringify(output), model.name, model.digest, leaseId],
        );
        // Counts and IDs only; never the output text.
        await audit(pool, req, {
          action: 'submit_result',
          outcome: 'allowed',
          projectId: job.project_id,
          detail: { jobId: job.job_id, model: model.name, outputChars: output.text.length },
        });
        return { jobId: job.job_id, outcome: 'accepted', duplicate: false };
      });
    },
  );

  app.post<{ Params: JobParams; Body: FailRequest }>(
    '/v1/worker/jobs/:jobId/fail',
    { schema: { params: plain(JobParams), body: plain(FailRequest), response: { 200: plain(FailResponse) } } },
    async (req): Promise<FailResponse> => {
      const worker = await guards.requireWorker(req, 'fail_job');
      const { leaseId, code } = req.body;
      return inTransaction(pool, async (c) => {
        const job = await lockGrantedJob(c, req, worker.workerId, req.params.jobId, 'fail_job');
        if (!ownsLiveLease(job, worker.workerId, leaseId)) {
          await audit(pool, req, { action: 'fail_job', outcome: 'denied', reason: 'stale lease', projectId: job.project_id, detail: { jobId: job.job_id } });
          throw new HttpError(409, 'stale_lease', 'This lease is no longer current');
        }
        // James being down is not the job's fault: wait for it and do not use up an attempt.
        const attempts = code === 'ai_unavailable' ? job.attempts - 1 : job.attempts;
        const state: JobState = code === 'ai_unavailable' ? 'waiting_for_ai' : attempts >= job.max_attempts ? 'failed' : 'queued';
        await c.query(
          `UPDATE job_fixture SET state = $2, attempts = $3, last_error_code = $4, lease_id = NULL, lease_worker_id = NULL, lease_expires_at = NULL
            WHERE job_id = $1`,
          [job.job_id, state, attempts, code],
        );
        await audit(pool, req, { action: 'fail_job', outcome: 'allowed', projectId: job.project_id, detail: { jobId: job.job_id, code, state } });
        return { jobId: job.job_id, state, attempts };
      });
    },
  );
}
