// Flux API contract for the WP0 routes. Each schema is plain JSON Schema (TypeBox builds it)
// and the TypeScript type is derived from it, so the two cannot drift apart.
// openapi.json in this package is generated from these schemas: npm run contracts:openapi
import { Type, type Static } from 'typebox';

/** Bump when a breaking change is made to any WP0 route. */
export const API_VERSION = '0.1.0';

// ---------- Shared ----------

export const ErrorBody = Type.Object(
  {
    code: Type.String({ description: 'Stable machine-readable error code, e.g. not_a_member, stale_result.' }),
    message: Type.String(),
    correlationId: Type.String({ description: 'Quote this when reporting a problem; it is in the API log and audit trail.' }),
  },
  { $id: 'ErrorBody', additionalProperties: false },
);
export type ErrorBody = Static<typeof ErrorBody>;

/** Error codes the WP0 routes can return. */
export const ERROR_CODES = [
  'unauthenticated', // 401: no token, bad signature, wrong tenant, wrong audience, expired
  'missing_scope', // 401: user token without the API scope
  'wrong_identity_type', // 403: a worker on a user route or a user on a worker route
  'not_a_member', // 403: signed-in user is not a member of the project
  'insufficient_role', // 403: member, but the route needs Admin
  'not_found', // 404
  'invalid_request', // 400: body or parameters fail the schema
  'stale_result', // 409: lease expired or replaced before the result arrived
  'stale_lease', // 409: renew or fail with a lease that is no longer current
  'internal_error', // 500
] as const;
export type ErrorCode = (typeof ERROR_CODES)[number];

const Id = (description: string) => Type.String({ minLength: 1, maxLength: 64, pattern: '^[A-Za-z0-9_.:-]+$', description });

// ---------- Health ----------

export const HealthResponse = Type.Object(
  {
    status: Type.Union([Type.Literal('ok'), Type.Literal('degraded')]),
    version: Type.String(),
    database: Type.Union([Type.Literal('ok'), Type.Literal('unavailable')]),
  },
  { $id: 'HealthResponse', additionalProperties: false },
);
export type HealthResponse = Static<typeof HealthResponse>;

// ---------- Signed-in user ----------

export const Role = Type.Union([Type.Literal('admin'), Type.Literal('member')], { description: 'Project role. Admin can read the audit trail.' });
export type Role = Static<typeof Role>;

export const MeResponse = Type.Object(
  {
    userId: Type.String({ description: 'Entra object ID of the signed-in user (oid claim).' }),
    displayName: Type.Union([Type.String(), Type.Null()]),
  },
  { $id: 'MeResponse', additionalProperties: false },
);
export type MeResponse = Static<typeof MeResponse>;

export const ProjectSummary = Type.Object(
  {
    projectId: Type.String(),
    code: Type.String(),
    name: Type.String(),
    programmeName: Type.String(),
    role: Role,
  },
  { $id: 'ProjectSummary', additionalProperties: false },
);
export type ProjectSummary = Static<typeof ProjectSummary>;

export const MyProjectsResponse = Type.Object(
  { items: Type.Array(ProjectSummary) },
  { $id: 'MyProjectsResponse', additionalProperties: false },
);
export type MyProjectsResponse = Static<typeof MyProjectsResponse>;

export const ProjectParams = Type.Object({ projectId: Id('Project ID') }, { additionalProperties: false });
export type ProjectParams = Static<typeof ProjectParams>;

export const AuditEvent = Type.Object(
  {
    id: Type.String(),
    at: Type.String({ format: 'date-time' }),
    actorType: Type.Union([Type.Literal('user'), Type.Literal('worker'), Type.Literal('anonymous'), Type.Literal('system')]),
    actorId: Type.Union([Type.String(), Type.Null()]),
    action: Type.String(),
    outcome: Type.Union([Type.Literal('allowed'), Type.Literal('denied')]),
    reason: Type.Union([Type.String(), Type.Null()]),
    correlationId: Type.Union([Type.String(), Type.Null()]),
  },
  { $id: 'AuditEvent', additionalProperties: false },
);
export type AuditEvent = Static<typeof AuditEvent>;

export const AuditResponse = Type.Object({ items: Type.Array(AuditEvent) }, { $id: 'AuditResponse', additionalProperties: false });
export type AuditResponse = Static<typeof AuditResponse>;

// ---------- Worker lease contract (fixture job in WP0) ----------
// claim -> (renew)* -> result | fail. A result is accepted once per lease; repeating the same
// submission returns the same outcome. A result after the lease expired is refused (stale_result).

export const JobParams = Type.Object({ jobId: Id('Job ID') }, { additionalProperties: false });
export type JobParams = Static<typeof JobParams>;

export const ClaimResponse = Type.Object(
  {
    jobId: Type.String(),
    projectId: Type.String(),
    leaseId: Type.String(),
    leaseExpiresAt: Type.String({ format: 'date-time' }),
    input: Type.Object({ prompt: Type.String({ description: 'Fixed synthetic prompt for the WP0 fixture job.' }) }, { additionalProperties: false }),
  },
  { $id: 'ClaimResponse', additionalProperties: false },
);
export type ClaimResponse = Static<typeof ClaimResponse>;

export const LeaseRequest = Type.Object({ leaseId: Id('Lease ID returned by claim') }, { $id: 'LeaseRequest', additionalProperties: false });
export type LeaseRequest = Static<typeof LeaseRequest>;

export const RenewResponse = Type.Object(
  { leaseId: Type.String(), leaseExpiresAt: Type.String({ format: 'date-time' }) },
  { $id: 'RenewResponse', additionalProperties: false },
);
export type RenewResponse = Static<typeof RenewResponse>;

export const ModelInfo = Type.Object(
  {
    name: Type.String({ minLength: 1, maxLength: 200 }),
    digest: Type.Union([Type.String({ maxLength: 200 }), Type.Null()], { description: 'Ollama model digest, so the exact model build is on record.' }),
  },
  { additionalProperties: false },
);

export const ResultRequest = Type.Object(
  {
    leaseId: Id('Lease ID returned by claim'),
    output: Type.Object({ text: Type.String({ maxLength: 4000 }) }, { additionalProperties: false }),
    model: ModelInfo,
  },
  { $id: 'ResultRequest', additionalProperties: false },
);
export type ResultRequest = Static<typeof ResultRequest>;

export const ResultResponse = Type.Object(
  {
    jobId: Type.String(),
    outcome: Type.Literal('accepted'),
    duplicate: Type.Boolean({ description: 'True when this exact lease had already submitted; nothing was changed.' }),
  },
  { $id: 'ResultResponse', additionalProperties: false },
);
export type ResultResponse = Static<typeof ResultResponse>;

export const FailRequest = Type.Object(
  {
    leaseId: Id('Lease ID returned by claim'),
    code: Type.Union([Type.Literal('ai_unavailable'), Type.Literal('invalid_ai_output'), Type.Literal('worker_error')], {
      description: 'ai_unavailable puts the job back to waiting_for_ai and does not count as an attempt.',
    }),
  },
  { $id: 'FailRequest', additionalProperties: false },
);
export type FailRequest = Static<typeof FailRequest>;

export const JobState = Type.Union([Type.Literal('queued'), Type.Literal('running'), Type.Literal('waiting_for_ai'), Type.Literal('done'), Type.Literal('failed')]);
export type JobState = Static<typeof JobState>;

export const FailResponse = Type.Object(
  { jobId: Type.String(), state: JobState, attempts: Type.Integer() },
  { $id: 'FailResponse', additionalProperties: false },
);
export type FailResponse = Static<typeof FailResponse>;

/** Every schema with an $id, for OpenAPI components and Fastify's shared schema store. */
export const SCHEMAS = [
  ErrorBody,
  HealthResponse,
  MeResponse,
  ProjectSummary,
  MyProjectsResponse,
  AuditEvent,
  AuditResponse,
  ClaimResponse,
  LeaseRequest,
  RenewResponse,
  ResultRequest,
  ResultResponse,
  FailRequest,
  FailResponse,
];

// ---------- Route catalogue ----------
// The API registers exactly these routes (a test checks it) and openapi.json is generated from them.

export type Caller = 'anyone' | 'user' | 'worker';

export interface RouteSpec {
  method: 'GET' | 'POST';
  path: string;
  summary: string;
  caller: Caller;
  params?: unknown;
  body?: unknown;
  responses: Record<number, unknown>;
}

const errors = (...statuses: number[]) => Object.fromEntries(statuses.map((s) => [s, ErrorBody]));

export const ROUTES: RouteSpec[] = [
  { method: 'GET', path: '/health', summary: 'Liveness and database check. No sign-in needed.', caller: 'anyone', responses: { 200: HealthResponse } },
  { method: 'GET', path: '/v1/me', summary: 'The signed-in user as Flux sees them.', caller: 'user', responses: { 200: MeResponse, ...errors(401, 403) } },
  {
    method: 'GET',
    path: '/v1/me/projects',
    summary: 'Projects the signed-in user is a member of. Empty (and audited) for a non-member.',
    caller: 'user',
    responses: { 200: MyProjectsResponse, ...errors(401, 403) },
  },
  {
    method: 'GET',
    path: '/v1/projects/{projectId}',
    summary: 'One project. Members only; refusals are audited.',
    caller: 'user',
    params: ProjectParams,
    responses: { 200: ProjectSummary, ...errors(401, 403, 404) },
  },
  {
    method: 'GET',
    path: '/v1/projects/{projectId}/audit',
    summary: 'Latest audit events for the project. Project Admin only.',
    caller: 'user',
    params: ProjectParams,
    responses: { 200: AuditResponse, ...errors(401, 403, 404) },
  },
  {
    method: 'POST',
    path: '/v1/worker/jobs/claim',
    summary: 'Atomically claim the next job in a project granted to this worker. 204 when there is none.',
    caller: 'worker',
    responses: { 200: ClaimResponse, 204: null, ...errors(401, 403) },
  },
  {
    method: 'POST',
    path: '/v1/worker/jobs/{jobId}/renew',
    summary: 'Extend the current lease.',
    caller: 'worker',
    params: JobParams,
    body: LeaseRequest,
    responses: { 200: RenewResponse, ...errors(400, 401, 403, 404, 409) },
  },
  {
    method: 'POST',
    path: '/v1/worker/jobs/{jobId}/result',
    summary: 'Submit the result for the current lease. Idempotent per lease; stale_result after expiry.',
    caller: 'worker',
    params: JobParams,
    body: ResultRequest,
    responses: { 200: ResultResponse, ...errors(400, 401, 403, 404, 409) },
  },
  {
    method: 'POST',
    path: '/v1/worker/jobs/{jobId}/fail',
    summary: 'Hand the job back. ai_unavailable is not counted as an attempt.',
    caller: 'worker',
    params: JobParams,
    body: FailRequest,
    responses: { 200: FailResponse, ...errors(400, 401, 403, 404, 409) },
  },
];
