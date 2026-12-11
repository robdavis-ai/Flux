// Routes for signed-in users (stage b). Membership is checked here, in the API, on every call;
// the SharePoint page only shows what these routes return (copilot-instructions rule 4).
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { AuditResponse, MeResponse, MyProjectsResponse, ProjectParams, ProjectSummary, type Role } from '@flux/contracts';
import { HttpError, plain, type AppOptions, type Guards } from '../app.ts';
import { audit } from '../audit.ts';

const PROJECT_SQL = `
  SELECT p.project_id AS "projectId", p.code, p.name, g.name AS "programmeName", m.role
    FROM membership m
    JOIN project p ON p.project_id = m.project_id
    JOIN programme g ON g.programme_id = p.programme_id`;

export function registerUserRoutes(app: FastifyInstance, o: AppOptions, guards: Guards): void {
  const { pool } = o;

  /** The caller's role in the project, or a refusal that is audited. */
  async function requireMember(req: FastifyRequest, projectId: string, action: string, min: Role = 'member'): Promise<ProjectSummary> {
    const user = await guards.requireUser(req, action);
    const row = (await pool.query<ProjectSummary>(`${PROJECT_SQL} WHERE m.project_id = $1 AND m.user_oid = $2`, [projectId, user.userId])).rows[0];
    if (!row) {
      // Same answer whether or not the project exists, so non-members learn nothing.
      await audit(pool, req, { action, outcome: 'denied', reason: 'not a member', projectId });
      throw new HttpError(403, 'not_a_member', 'You are not a member of this project');
    }
    if (min === 'admin' && row.role !== 'admin') {
      await audit(pool, req, { action, outcome: 'denied', reason: 'admin role required', projectId });
      throw new HttpError(403, 'insufficient_role', 'This needs the project Admin role');
    }
    return row;
  }

  app.get('/v1/me', { schema: { response: { 200: plain(MeResponse) } } }, async (req): Promise<MeResponse> => {
    const user = await guards.requireUser(req, 'me');
    return { userId: user.userId, displayName: user.displayName };
  });

  app.get('/v1/me/projects', { schema: { response: { 200: plain(MyProjectsResponse) } } }, async (req): Promise<MyProjectsResponse> => {
    const user = await guards.requireUser(req, 'list_my_projects');
    const items = (await pool.query<ProjectSummary>(`${PROJECT_SQL} WHERE m.user_oid = $1 ORDER BY g.name, p.name`, [user.userId])).rows;
    if (items.length === 0) {
      // Signed in to the right tenant but not a member of anything: empty list, recorded.
      await audit(pool, req, { action: 'list_my_projects', outcome: 'denied', reason: 'no project membership' });
    }
    return { items };
  });

  app.get<{ Params: ProjectParams }>(
    '/v1/projects/:projectId',
    { schema: { params: plain(ProjectParams), response: { 200: plain(ProjectSummary) } } },
    async (req): Promise<ProjectSummary> => requireMember(req, req.params.projectId, 'read_project'),
  );

  app.get<{ Params: ProjectParams }>(
    '/v1/projects/:projectId/audit',
    { schema: { params: plain(ProjectParams), response: { 200: plain(AuditResponse) } } },
    async (req): Promise<AuditResponse> => {
      const { projectId } = req.params;
      await requireMember(req, projectId, 'read_audit', 'admin');
      const rows = await pool.query(
        `SELECT audit_id::text AS id, to_char(at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS at,
                actor_type AS "actorType", actor_id AS "actorId", action, outcome, reason, correlation_id AS "correlationId"
           FROM audit_event WHERE project_id = $1 ORDER BY audit_id DESC LIMIT 200`,
        [projectId],
      );
      return { items: rows.rows };
    },
  );
}
