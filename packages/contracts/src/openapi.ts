// Builds the OpenAPI 3.1 document for the WP0 routes from the schemas in index.ts.
import { API_VERSION, ROUTES, SCHEMAS, type RouteSpec } from './index.ts';

type Json = Record<string, unknown>;

/** Replace embedded schemas that have an $id with a $ref to components/schemas. */
function refs(schema: unknown): unknown {
  if (Array.isArray(schema)) return schema.map(refs);
  if (!schema || typeof schema !== 'object') return schema;
  const s = schema as Json;
  if (typeof s.$id === 'string') return { $ref: `#/components/schemas/${s.$id}` };
  return Object.fromEntries(Object.entries(s).map(([k, v]) => [k, refs(v)]));
}

function stripId(schema: unknown): Json {
  const { $id: _id, ...rest } = schema as Json;
  return Object.fromEntries(Object.entries(rest).map(([k, v]) => [k, refs(v)]));
}

const security = (r: RouteSpec) => (r.caller === 'anyone' ? [] : r.caller === 'user' ? [{ entraUser: ['access_as_user'] }] : [{ entraWorker: [] }]);

export function buildOpenApi(): Json {
  const paths: Record<string, Json> = {};
  for (const r of ROUTES) {
    const params = r.params ? Object.keys((r.params as { properties: Json }).properties).map((name) => ({ name, in: 'path', required: true, schema: { type: 'string' } })) : undefined;
    const responses = Object.fromEntries(
      Object.entries(r.responses).map(([status, schema]) => [
        status,
        schema === null ? { description: 'No content' } : { description: status.startsWith('2') ? 'Success' : 'Error', content: { 'application/json': { schema: refs(schema) } } },
      ]),
    );
    paths[r.path] = {
      ...(paths[r.path] ?? {}),
      [r.method.toLowerCase()]: {
        summary: r.summary,
        'x-flux-caller': r.caller,
        security: security(r),
        ...(params ? { parameters: params } : {}),
        ...(r.body ? { requestBody: { required: true, content: { 'application/json': { schema: refs(r.body) } } } } : {}),
        responses,
      },
    };
  }
  return {
    openapi: '3.1.0',
    info: {
      title: 'Flux Core API',
      version: API_VERSION,
      description: 'WP0 routes. Generated from packages/contracts/src/index.ts by npm run contracts:openapi; do not edit by hand.',
    },
    paths,
    components: {
      schemas: Object.fromEntries(SCHEMAS.map((s) => [(s as unknown as Json).$id as string, stripId(s)])),
      securitySchemes: {
        entraUser: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT', description: 'Delegated Entra token for the Flux API with scope access_as_user.' },
        entraWorker: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT', description: 'App-only Entra token with app role Flux.Worker.' },
      },
    },
  };
}

export const renderOpenApi = (): string => JSON.stringify(buildOpenApi(), null, 2) + '\n';
