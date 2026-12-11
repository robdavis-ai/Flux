import type { FastifyInstance } from 'fastify';
import { HealthResponse } from '@flux/contracts';
import { plain, type AppOptions } from '../app.ts';

/** Stage (a): the SharePoint page proves it can reach the API. Anonymous; reveals nothing. */
export function registerHealthRoutes(app: FastifyInstance, o: AppOptions): void {
  app.get('/health', { schema: { response: { 200: plain(HealthResponse) } } }, async (): Promise<HealthResponse> => {
    let database: HealthResponse['database'] = 'ok';
    try {
      await o.pool.query('SELECT 1');
    } catch {
      database = 'unavailable';
    }
    return { status: database === 'ok' ? 'ok' : 'degraded', version: o.version, database };
  });
}
