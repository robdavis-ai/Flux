// Settings come from environment variables only (documented in .env.example).
// Nothing tenant-specific (tenant ID, client IDs, URLs, people) is written in code.

export class ConfigError extends Error {}

type Env = Record<string, string | undefined>;

export function required(name: string, env: Env = process.env): string {
  const v = env[name]?.trim();
  if (!v) throw new ConfigError(`Missing required setting ${name}. See .env.example.`);
  return v;
}

export function optional(name: string, fallback: string, env: Env = process.env): string {
  const v = env[name]?.trim();
  return v ? v : fallback;
}

export function int(name: string, fallback: number, env: Env = process.env): number {
  const raw = env[name]?.trim();
  if (!raw) return fallback;
  const n = Number(raw);
  if (!Number.isInteger(n)) throw new ConfigError(`${name} must be a whole number, got "${raw}".`);
  return n;
}

export function list(name: string, env: Env = process.env): string[] {
  return (env[name] ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

/** Port of a URL, using the scheme default when none is written. */
export function portOf(url: URL): number {
  if (url.port) return Number(url.port);
  return url.protocol === 'https:' ? 443 : 80;
}

/**
 * Ports Flux must never listen on or call, because other services share the machine
 * (another assistant, Open WebUI, connectors). Listed in FLUX_RESERVED_PORTS.
 */
export function assertPortAllowed(port: number, what: string, env: Env = process.env): void {
  const reserved = list('FLUX_RESERVED_PORTS', env).map(Number);
  if (reserved.includes(port)) {
    throw new ConfigError(`${what} uses port ${port}, which is listed in FLUX_RESERVED_PORTS. Choose a Flux-own port.`);
  }
}

const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '[::1]', '::1']);

/** True when the URL points at this machine only. */
export function isLoopback(url: URL): boolean {
  return LOOPBACK_HOSTS.has(url.hostname) || /^127\.\d+\.\d+\.\d+$/.test(url.hostname);
}

/** The worker may only call a model on its own machine (design pack: James is local, no hosted AI). */
export function assertLoopbackUrl(raw: string, name: string): URL {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new ConfigError(`${name} is not a valid URL: "${raw}".`);
  }
  if (!isLoopback(url)) {
    throw new ConfigError(`${name} must point at this machine (127.0.0.1 or localhost), got host "${url.hostname}". Flux never sends data to a remote AI service.`);
  }
  return url;
}

export type AuthMode = 'entra' | 'dev';

export interface AuthConfig {
  mode: AuthMode;
  /** The only tenant whose tokens are accepted (entra mode), or the dev tenant label (dev mode). */
  tenantId: string;
  authorityHost: string;
  /** Accepted token audiences: the API client ID and/or Application ID URI. */
  audiences: string[];
  userScope: string;
  workerRole: string;
  /** dev mode only: shared secret for locally signed test tokens. */
  devSecret?: string;
}

export const DEV_ISSUER = 'flux-dev';
export const DEV_AUDIENCE = 'flux-api-dev';
export const DEV_TENANT = 'flux-dev-tenant';

export function loadAuthConfig(env: Env = process.env): AuthConfig {
  const mode = required('FLUX_AUTH_MODE', env);
  if (mode !== 'entra' && mode !== 'dev') throw new ConfigError('FLUX_AUTH_MODE must be "entra" or "dev".');
  const base = {
    authorityHost: optional('FLUX_ENTRA_AUTHORITY_HOST', 'https://login.microsoftonline.com', env).replace(/\/$/, ''),
    userScope: optional('FLUX_API_USER_SCOPE', 'access_as_user', env),
    workerRole: optional('FLUX_API_WORKER_ROLE', 'Flux.Worker', env),
  };
  if (mode === 'entra') {
    const audiences = list('FLUX_API_AUDIENCES', env);
    if (audiences.length === 0) throw new ConfigError('FLUX_API_AUDIENCES must list the Flux API client ID and/or Application ID URI.');
    return { ...base, mode, tenantId: required('FLUX_ENTRA_TENANT_ID', env), audiences };
  }
  const devSecret = required('FLUX_DEV_JWT_SECRET', env);
  if (devSecret.length < 32) throw new ConfigError('FLUX_DEV_JWT_SECRET must be at least 32 characters.');
  return { ...base, mode, tenantId: DEV_TENANT, audiences: [DEV_AUDIENCE], devSecret };
}
