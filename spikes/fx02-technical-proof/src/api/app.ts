// THROWAWAY PROOF API (FX-02). Proves: SharePoint page -> API as the signed-in user,
// project membership checked on every call, and a pull-based worker claiming jobs.
// Route shapes follow design pack section 6 where they exist; /proof-jobs routes are proof-only.
import Fastify, { type FastifyInstance, type FastifyReply, type FastifyRequest } from 'fastify';
import { randomUUID } from 'node:crypto';
import type pg from 'pg';
import { AuthError, type Principal, type Verifier } from './auth.ts';
import { parsePlainTranscript, type Segment } from '../shared/transcript.ts';
import { validateDraftResult } from '../shared/jamesContract.ts';

export interface AppOptions {
  pool: pg.Pool;
  verify: Verifier;
  corsOrigins: string[];
  leaseSeconds: number;
  maxAttempts: number;
  logger?: boolean;
  /** TLS options (pfx or cert/key). Omit for plain HTTP. */
  https?: Record<string, unknown> | null;
}

const ROLE_RANK = { Reader: 1, Contributor: 2, Reviewer: 3, Admin: 4 } as const;
type Role = keyof typeof ROLE_RANK;

interface JobInput {
  transcriptVersionId: string;
  meetingDate: string;
  segments: Segment[];
}

declare module 'fastify' {
  interface FastifyRequest {
    principal?: Principal;
  }
}

class HttpError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
  ) {
    super(message);
  }
}

export function buildApp(o: AppOptions): FastifyInstance {
  const app = Fastify({
    logger: o.logger ?? false,
    genReqId: () => randomUUID(),
    bodyLimit: 2 * 1024 * 1024,
    ...(o.https ? { https: o.https } : {}),
  }) as unknown as FastifyInstance;
  const { pool } = o;

  // --- CORS + Private Network Access -------------------------------------------------
  // The SharePoint page (a public origin) calls this API on localhost. Browsers need CORS
  // and, for public -> local calls, the Private/Local Network Access preflight header.
  app.addHook('onRequest', async (req, reply) => {
    const origin = req.headers.origin;
    if (origin && o.corsOrigins.includes(origin)) {
      reply.header('Access-Control-Allow-Origin', origin);
      reply.header('Vary', 'Origin');
      reply.header('Access-Control-Allow-Headers', 'authorization,content-type');
      reply.header('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
      reply.header('Access-Control-Max-Age', '600');
      if (req.headers['access-control-request-private-network'] === 'true') {
        reply.header('Access-Control-Allow-Private-Network', 'true');
      }
    }
    if (req.method === 'OPTIONS') {
      return reply.code(204).send();
    }
  });

  app.setErrorHandler((err, req, reply) => {
    if (err instanceof HttpError) {
      return reply.code(err.status).send({ code: err.code, message: err.message, correlationId: req.id });
    }
    const e = err as { validation?: unknown; statusCode?: number; message?: string };
    if (e.validation) {
      return reply.code(400).send({ code: 'validation_failed', message: e.message, correlationId: req.id });
    }
    req.log.error(err);
    return reply.code(e.statusCode ?? 500).send({ code: 'internal_error', message: 'Unexpected error', correlationId: req.id });
  });

  async function audit(req: FastifyRequest, a: { projectId?: string | null; action: string; targetType?: string; targetId?: string; outcome: 'allowed' | 'denied' }) {
    const actor = req.principal ? (req.principal.kind === 'user' ? req.principal.oid : `worker:${req.principal.id}`) : null;
    await pool.query(
      `INSERT INTO audit_event (project_id, actor_oid, action, target_type, target_id, outcome, correlation_id)
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [a.projectId ?? null, actor, a.action, a.targetType ?? null, a.targetId ?? null, a.outcome, req.id],
    );
  }

  async function authenticate(req: FastifyRequest): Promise<Principal> {
    const h = req.headers.authorization;
    if (!h?.startsWith('Bearer ')) throw new HttpError(401, 'unauthenticated', 'Missing bearer token');
    try {
      req.principal = await o.verify(h.slice(7));
      return req.principal;
    } catch (e) {
      if (e instanceof AuthError) {
        req.log.warn({ reason: e.message }, 'token rejected');
        throw new HttpError(401, 'unauthenticated', 'Token not accepted');
      }
      throw e;
    }
  }

  async function requireUser(req: FastifyRequest) {
    const p = await authenticate(req);
    if (p.kind !== 'user') throw new HttpError(403, 'role_insufficient', 'A user token is required');
    return p;
  }

  async function requireWorker(req: FastifyRequest) {
    const p = await authenticate(req);
    if (p.kind !== 'worker') {
      await audit(req, { action: 'worker_route', outcome: 'denied' });
      throw new HttpError(403, 'role_insufficient', 'Only the worker identity may call worker routes');
    }
    return p;
  }

  /** Membership is checked on every project route, whatever the UI shows (design pack section 7). */
  async function requireRole(req: FastifyRequest, projectId: string, min: Role, action: string) {
    const user = await requireUser(req);
    if (!/^[0-9a-f-]{36}$/i.test(projectId)) throw new HttpError(404, 'not_found', 'Unknown project');
    const r = await pool.query<{ role: Role }>('SELECT role FROM membership WHERE project_id = $1 AND user_oid = $2', [projectId, user.oid]);
    const role = r.rows[0]?.role;
    if (!role) {
      await audit(req, { projectId, action, outcome: 'denied' });
      throw new HttpError(403, 'not_a_member', 'You are not a member of this project');
    }
    if (ROLE_RANK[role] < ROLE_RANK[min]) {
      await audit(req, { projectId, action, outcome: 'denied' });
      throw new HttpError(403, 'role_insufficient', `This needs the ${min} role or higher`);
    }
    return { user, role };
  }

  // --- Public ------------------------------------------------------------------------
  app.get('/v1/health', async () => {
    await pool.query('SELECT 1');
    return { status: 'ok', component: 'flux-proof-api' };
  });

  // --- User routes -------------------------------------------------------------------
  /** Proof helper: shows the caller who the API thinks they are, so they can be added as a member. */
  app.get('/v1/me', async (req) => {
    const u = await requireUser(req);
    return { oid: u.oid, name: u.name };
  });

  app.get('/v1/me/projects', async (req) => {
    const u = await requireUser(req);
    const r = await pool.query(
      `SELECT p.project_id AS "projectId", p.code, p.name, m.role
         FROM membership m JOIN project p USING (project_id)
        WHERE m.user_oid = $1 ORDER BY p.code`,
      [u.oid],
    );
    return { items: r.rows };
  });

  app.post<{ Params: { p: string }; Body: { title: string; meetingDate: string; transcriptText: string } }>(
    '/v1/projects/:p/proof-jobs',
    {
      schema: {
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['title', 'meetingDate', 'transcriptText'],
          properties: {
            title: { type: 'string', minLength: 1, maxLength: 200 },
            meetingDate: { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$' },
            transcriptText: { type: 'string', minLength: 1, maxLength: 1_000_000 },
          },
        },
      },
    },
    async (req, reply) => {
      const { user } = await requireRole(req, req.params.p, 'Contributor', 'create_proof_job');
      const segments = parsePlainTranscript(req.body.transcriptText);
      if (segments.length === 0) throw new HttpError(400, 'validation_failed', 'The transcript has no utterances');
      const input: JobInput = { transcriptVersionId: `tv_${randomUUID().slice(0, 8)}`, meetingDate: req.body.meetingDate, segments };
      const r = await pool.query<{ job_id: string }>(
        `INSERT INTO processing_job (project_id, title, input, created_by) VALUES ($1, $2, $3, $4) RETURNING job_id`,
        [req.params.p, req.body.title, input, user.oid],
      );
      const jobId = r.rows[0]!.job_id;
      await audit(req, { projectId: req.params.p, action: 'create_proof_job', targetType: 'job', targetId: jobId, outcome: 'allowed' });
      return reply.code(201).send(await jobView(req.params.p, jobId));
    },
  );

  app.get<{ Params: { p: string } }>('/v1/projects/:p/proof-jobs', async (req) => {
    await requireRole(req, req.params.p, 'Reader', 'list_proof_jobs');
    const r = await pool.query(
      `SELECT job_id AS "jobId", title, state, attempts, last_error_code AS "lastErrorCode", created_at AS "createdAt", updated_at AS "updatedAt"
         FROM processing_job WHERE project_id = $1 ORDER BY created_at DESC LIMIT 20`,
      [req.params.p],
    );
    return { items: r.rows };
  });

  app.get<{ Params: { p: string; j: string } }>('/v1/projects/:p/proof-jobs/:j', async (req) => {
    await requireRole(req, req.params.p, 'Reader', 'read_proof_job');
    return jobView(req.params.p, req.params.j);
  });

  app.post<{ Params: { p: string; j: string } }>('/v1/projects/:p/proof-jobs/:j/retry', async (req) => {
    await requireRole(req, req.params.p, 'Contributor', 'retry_job');
    const r = await pool.query(
      `UPDATE processing_job SET state = 'queued', attempts = 0, next_attempt_at = now(), last_error_code = NULL, updated_at = now()
        WHERE project_id = $1 AND job_id = $2 AND state IN ('failed', 'waiting_for_ai') RETURNING job_id`,
      [req.params.p, req.params.j],
    );
    if (r.rowCount === 0) throw new HttpError(409, 'not_retryable', 'Only failed or waiting jobs can be retried');
    await audit(req, { projectId: req.params.p, action: 'retry_job', targetType: 'job', targetId: req.params.j, outcome: 'allowed' });
    return jobView(req.params.p, req.params.j);
  });

  async function jobView(projectId: string, jobId: string) {
    if (!/^[0-9a-f-]{36}$/i.test(jobId)) throw new HttpError(404, 'not_found', 'Unknown job');
    const j = await pool.query(
      `SELECT job_id, title, state, attempts, last_error_code, model, dropped_count, input, created_at, updated_at
         FROM processing_job WHERE project_id = $1 AND job_id = $2`,
      [projectId, jobId],
    );
    const job = j.rows[0];
    if (!job) throw new HttpError(404, 'not_found', 'Unknown job');
    const p = await pool.query(
      `SELECT proposal_id AS "proposalId", fields, evidence, flags, confidence, state FROM proposal WHERE job_id = $1 ORDER BY created_at, proposal_id`,
      [jobId],
    );
    return {
      jobId: job.job_id,
      title: job.title,
      state: job.state,
      attempts: job.attempts,
      lastErrorCode: job.last_error_code,
      model: job.model,
      droppedCount: job.dropped_count,
      transcriptVersionId: job.input.transcriptVersionId,
      segments: job.input.segments,
      proposals: p.rows,
      createdAt: job.created_at,
      updatedAt: job.updated_at,
    };
  }

  // --- Worker routes (worker service identity only) -----------------------------------
  app.post('/v1/worker/jobs/claim', async (req, reply) => {
    const w = await requireWorker(req);
    const r = await pool.query(
      `UPDATE processing_job SET state = 'running', attempts = attempts + 1, leased_by = $1,
              lease_expires_at = now() + make_interval(secs => $2), updated_at = now()
        WHERE job_id = (
          SELECT job_id FROM processing_job
           WHERE (state IN ('queued', 'waiting_for_ai') AND next_attempt_at <= now())
              OR (state = 'running' AND lease_expires_at < now())
           ORDER BY created_at
           FOR UPDATE SKIP LOCKED
           LIMIT 1)
        RETURNING job_id, project_id, lease_expires_at, contract_version`,
      [w.id, o.leaseSeconds],
    );
    const job = r.rows[0];
    if (!job) return reply.code(204).send();
    return { jobId: job.job_id, projectId: job.project_id, contract: job.contract_version, leaseExpiresAt: job.lease_expires_at };
  });

  async function leasedJob(jobId: string) {
    if (!/^[0-9a-f-]{36}$/i.test(jobId)) throw new HttpError(404, 'not_found', 'Unknown job');
    const r = await pool.query(
      `SELECT j.job_id, j.project_id, j.state, j.attempts, j.input, p.code, p.members
         FROM processing_job j JOIN project p USING (project_id) WHERE j.job_id = $1`,
      [jobId],
    );
    const job = r.rows[0];
    if (!job) throw new HttpError(404, 'not_found', 'Unknown job');
    if (job.state !== 'running') throw new HttpError(409, 'lease_lost', `Job is ${job.state}, not running`);
    return job as { job_id: string; project_id: string; state: string; attempts: number; input: JobInput; code: string; members: string[] };
  }

  /** Minimal context for one job: segments, members and meeting date. Nothing else leaves Core. */
  app.get<{ Params: { j: string } }>('/v1/worker/jobs/:j/input', async (req) => {
    await requireWorker(req);
    const job = await leasedJob(req.params.j);
    return {
      jobId: job.job_id,
      transcriptVersionId: job.input.transcriptVersionId,
      projectContext: { projectCode: job.code, members: job.members, today: job.input.meetingDate },
      segments: job.input.segments.map((s) => ({ segmentId: s.segmentId, speaker: s.speaker, startMs: s.startMs, text: s.text })),
    };
  });

  app.post<{ Params: { j: string } }>('/v1/worker/jobs/:j/result', async (req) => {
    await requireWorker(req);
    const job = await leasedJob(req.params.j);
    const outcome = validateDraftResult(req.body, {
      jobId: job.job_id,
      transcriptVersionId: job.input.transcriptVersionId,
      segments: job.input.segments,
      members: job.members,
    });
    if (!outcome.ok) {
      req.log.warn({ jobId: job.job_id, reason: outcome.reason }, 'invalid AI output');
      await pool.query(
        `UPDATE processing_job SET state = 'failed', last_error_code = 'invalid_ai_output', lease_expires_at = NULL, updated_at = now() WHERE job_id = $1`,
        [job.job_id],
      );
      throw new HttpError(422, 'invalid_ai_output', 'Result rejected; job marked failed');
    }
    const model = (req.body as { model: unknown }).model;
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query('DELETE FROM proposal WHERE job_id = $1', [job.job_id]);
      for (const p of outcome.proposals) {
        await client.query(
          `INSERT INTO proposal (job_id, project_id, fields, evidence, flags, confidence) VALUES ($1, $2, $3, $4, $5, $6)`,
          [job.job_id, job.project_id, p.fields, JSON.stringify(p.evidence), p.flags, p.confidence],
        );
      }
      await client.query(
        `UPDATE processing_job SET state = 'done', model = $2, dropped_count = $3, last_error_code = NULL, lease_expires_at = NULL, updated_at = now()
          WHERE job_id = $1`,
        [job.job_id, model, outcome.dropped],
      );
      await client.query('COMMIT');
    } catch (e) {
      await client.query('ROLLBACK');
      throw e;
    } finally {
      client.release();
    }
    // Counts only: transcript text and proposal text never go to logs (design pack section 5, AuditEvent).
    req.log.info({ jobId: job.job_id, stored: outcome.proposals.length, dropped: outcome.dropped }, 'draft stored');
    return { stored: outcome.proposals.length, dropped: outcome.dropped };
  });

  /** Proof addition to the pack's three worker routes: lets the worker hand a job back. */
  app.post<{ Params: { j: string }; Body: { code: 'ai_unavailable' | 'invalid_ai_output' | 'worker_error' } }>(
    '/v1/worker/jobs/:j/fail',
    { schema: { body: { type: 'object', required: ['code'], properties: { code: { enum: ['ai_unavailable', 'invalid_ai_output', 'worker_error'] } } } } },
    async (req) => {
      await requireWorker(req);
      const job = await leasedJob(req.params.j);
      const code = req.body.code;
      if (code === 'ai_unavailable') {
        // James being off is expected (A05): the job waits and the attempt is not counted.
        await pool.query(
          `UPDATE processing_job SET state = 'waiting_for_ai', attempts = GREATEST(attempts - 1, 0), last_error_code = $2,
                  next_attempt_at = now() + interval '30 seconds', lease_expires_at = NULL, updated_at = now() WHERE job_id = $1`,
          [job.job_id, code],
        );
      } else if (code === 'invalid_ai_output' || job.attempts >= o.maxAttempts) {
        await pool.query(
          `UPDATE processing_job SET state = 'failed', last_error_code = $2, lease_expires_at = NULL, updated_at = now() WHERE job_id = $1`,
          [job.job_id, code],
        );
      } else {
        await pool.query(
          `UPDATE processing_job SET state = 'queued', last_error_code = $2, lease_expires_at = NULL,
                  next_attempt_at = now() + make_interval(secs => 30 * $3), updated_at = now() WHERE job_id = $1`,
          [job.job_id, code, job.attempts],
        );
      }
      return { ok: true };
    },
  );

  return app;
}
