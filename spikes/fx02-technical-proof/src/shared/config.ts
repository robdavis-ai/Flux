// All environment-specific values come from environment variables (see .env.example).
// Nothing tenant-specific (tenant ID, client IDs, URLs, people) may be written in code.

export class ConfigError extends Error {}

export function required(name: string): string {
  const v = process.env[name]?.trim();
  if (!v) throw new ConfigError(`Missing required setting ${name}. See .env.example.`);
  return v;
}

export function optional(name: string, fallback: string): string {
  const v = process.env[name]?.trim();
  return v ? v : fallback;
}

export function int(name: string, fallback: number): number {
  const raw = process.env[name]?.trim();
  if (!raw) return fallback;
  const n = Number(raw);
  if (!Number.isInteger(n)) throw new ConfigError(`${name} must be a whole number, got "${raw}".`);
  return n;
}

export function list(name: string): string[] {
  return (process.env[name] ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

/** Ports Flux must never use (other local services on the same machine). Set in FLUX_RESERVED_PORTS. */
export function assertPortAllowed(port: number, what: string): void {
  const reserved = list('FLUX_RESERVED_PORTS').map(Number);
  if (reserved.includes(port)) {
    throw new ConfigError(`${what} is set to port ${port}, which is listed in FLUX_RESERVED_PORTS. Choose a Flux-own port.`);
  }
}

export type AuthMode = 'entra' | 'dev';

export interface AuthConfig {
  mode: AuthMode;
  /** entra mode */
  tenantId?: string;
  authorityHost: string;
  audiences: string[];
  userScope: string;
  workerRole: string;
  /** dev mode */
  devSecret?: string;
}

export const DEV_ISSUER = 'flux-dev';
export const DEV_AUDIENCE = 'flux-api-dev';

export function loadAuthConfig(): AuthConfig {
  const mode = required('FLUX_AUTH_MODE');
  if (mode !== 'entra' && mode !== 'dev') throw new ConfigError('FLUX_AUTH_MODE must be "entra" or "dev".');
  const base = {
    authorityHost: optional('FLUX_ENTRA_AUTHORITY_HOST', 'https://login.microsoftonline.com'),
    userScope: optional('FLUX_API_USER_SCOPE', 'access_as_user'),
    workerRole: optional('FLUX_API_WORKER_ROLE', 'Flux.Worker'),
  };
  if (mode === 'entra') {
    return { ...base, mode, tenantId: required('FLUX_ENTRA_TENANT_ID'), audiences: list('FLUX_API_AUDIENCES') };
  }
  return { ...base, mode, audiences: [DEV_AUDIENCE], devSecret: required('FLUX_DEV_JWT_SECRET') };
}
