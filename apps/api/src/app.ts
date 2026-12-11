// Flux Core API: WP0 routes (FX-02 stages a to c, FX-05 for WP0 routes).
// Every route is listed in packages/contracts ROUTES; a test checks the two match.
import Fastify, { type FastifyInstance, type FastifyReply, type FastifyRequest } from 'fastify';
import { randomUUID } from 'node:crypto';
import type pg from 'pg';
import type { ErrorCode } from '@flux/contracts';
import { AuthError, type Principal, type Verifier } from './auth.ts';
import { audit } from './audit.ts';
import { registerHealthRoutes } from './routes/health.ts';
import { registerUserRoutes } from './routes/user.ts';
import { registerWorkerRoutes } from './routes/worker.ts';

export interface AppOptions {
  pool: pg.Pool;
  verify: Verifier;
  /** Browser origins allowed to call the API (the SharePoint site origin). */
  corsOrigins: string[];
  /** How long a worker lease lasts before another worker may take the job. */
  leaseSeconds: number;
  version: string;
  logger?: boolean | object;
  /** TLS options (pfx or cert/key). Omit for plain HTTP (tests only). */
  https?: Record<string, unknown> | null;
}

declare module 'fastify' {
  interface FastifyRequest {
    principal?: Principal;
  }
}

export class HttpError extends Error {
  constructor(
    public status: number,
    public code: ErrorCode,
    message: string,
  ) {
    super(message);
  }
}

/** Strip $id so the same contract schema can be embedded in several routes. */
export function plain<T>(schema: T): T {
  return JSON.parse(JSON.stringify(schema), (k, v) => (k === '$id' ? undefined : v)) as T;
}

export interface Guards {
  requireUser(req: FastifyRequest, action: string): Promise<Extract<Principal, { kind: 'user' }>>;
  requireWorker(req: FastifyRequest, action: string): Promise<Extract<Principal, { kind: 'worker' }>>;
}

export function buildApp(o: AppOptions): FastifyInstance {
  const app = Fastify({
    logger: o.logger ?? false,
    genReqId: () => randomUUID(),
    bodyLimit: 256 * 1024,
    ...(o.https ? { https: o.https } : {}),
  }) as unknown as FastifyInstance;

  // CORS and Local Network Access: the SharePoint page (public origin) calls this API on
  // localhost, so browsers need CORS and the private-network preflight answer (FINDINGS 1).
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
    if (req.method === 'OPTIONS') return reply.code(204).send();
  });

  app.setErrorHandler((err, req, reply: FastifyReply) => {
    if (err instanceof HttpError) {
      return reply.code(err.status).send({ code: err.code, message: err.message, correlationId: req.id });
    }
    const e = err as { validation?: unknown; statusCode?: number; message?: string };
    if (e.validation) return reply.code(400).send({ code: 'invalid_request', message: e.message ?? 'Invalid request', correlationId: req.id });
    if (e.statusCode && e.statusCode >= 400 && e.statusCode < 500) {
      return reply.code(e.statusCode).send({ code: 'invalid_request', message: e.message ?? 'Invalid request', correlationId: req.id });
    }
    req.log.error(err);
    return reply.code(500).send({ code: 'internal_error', message: 'Unexpected error', correlationId: req.id });
  });

  app.setNotFoundHandler((req, reply) => reply.code(404).send({ code: 'not_found', message: 'No such route', correlationId: req.id }));

  async function authenticate(req: FastifyRequest, action: string): Promise<Principal> {
    const h = req.headers.authorization;
    if (!h?.startsWith('Bearer ')) {
      await audit(o.pool, req, { action, outcome: 'denied', reason: 'no bearer token' });
      throw new HttpError(401, 'unauthenticated', 'Sign-in required');
    }
    try {
      req.principal = await o.verify(h.slice(7).trim());
      return req.principal;
    } catch (e) {
      if (e instanceof AuthError) {
        await audit(o.pool, req, { action, outcome: 'denied', reason: e.reason });
        req.log.warn({ reason: e.reason }, 'token refused');
        throw new HttpError(401, e.code, 'Your sign-in was not accepted by Flux');
      }
      throw e;
    }
  }

  const guards: Guards = {
    async requireUser(req, action) {
      const p = await authenticate(req, action);
      if (p.kind !== 'user') {
        await audit(o.pool, req, { action, outcome: 'denied', reason: 'worker identity on a user route' });
        throw new HttpError(403, 'wrong_identity_type', 'This route is for signed-in users');
      }
      return p;
    },
    async requireWorker(req, action) {
      const p = await authenticate(req, action);
      if (p.kind !== 'worker') {
        await audit(o.pool, req, { action, outcome: 'denied', reason: 'user identity on a worker route' });
        throw new HttpError(403, 'wrong_identity_type', 'This route is for the Flux worker');
      }
      return p;
    },
  };

  registerHealthRoutes(app, o);
  registerUserRoutes(app, o, guards);
  registerWorkerRoutes(app, o, guards);
  return app;
}
