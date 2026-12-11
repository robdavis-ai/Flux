// Audit trail. Every denial is recorded, and sensitive allowed actions too.
// Never record transcript text, proposal text or tokens here (copilot-instructions rule 6).
import type { FastifyRequest } from 'fastify';
import type pg from 'pg';

export interface AuditEntry {
  action: string;
  outcome: 'allowed' | 'denied';
  reason?: string;
  projectId?: string | null;
  detail?: Record<string, string | number | boolean | null>;
}

export async function audit(pool: pg.Pool, req: FastifyRequest | null, e: AuditEntry): Promise<void> {
  const p = req?.principal;
  const actorType = !req ? 'system' : !p ? 'anonymous' : p.kind;
  const actorId = !p ? null : p.kind === 'user' ? p.userId : p.workerId;
  try {
    await pool.query(
      `INSERT INTO audit_event (actor_type, actor_id, action, outcome, reason, project_id, correlation_id, detail)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [actorType, actorId, e.action, e.outcome, e.reason ?? null, e.projectId ?? null, req?.id ?? null, JSON.stringify(e.detail ?? {})],
    );
  } catch (err) {
    // A project ID from the URL may not exist; record the event without it rather than lose it.
    if ((err as { code?: string }).code === '23503' && e.projectId) {
      await audit(pool, req, { ...e, projectId: null, detail: { ...(e.detail ?? {}), requestedProjectId: e.projectId } });
      return;
    }
    throw err;
  }
}
