// API settings, all from environment variables (see .env.example).
import { readFileSync } from 'node:fs';
import { assertPortAllowed, ConfigError, int, list, loadAuthConfig, optional, type AuthConfig } from '@flux/config';

export interface ApiConfig {
  host: string;
  port: number;
  corsOrigins: string[];
  leaseSeconds: number;
  auth: AuthConfig;
  https: Record<string, unknown> | null;
}

const LOOPBACK = new Set(['127.0.0.1', 'localhost', '::1']);

export function loadApiConfig(env: Record<string, string | undefined> = process.env): ApiConfig {
  const host = optional('FLUX_API_HOST', '127.0.0.1', env);
  const port = int('FLUX_API_PORT', 7443, env);
  assertPortAllowed(port, 'FLUX_API_PORT', env);
  const auth = loadAuthConfig(env);
  // Dev tokens are signed with a shared secret, so dev mode must never be reachable from another machine.
  if (auth.mode === 'dev' && !LOOPBACK.has(host)) throw new ConfigError('FLUX_AUTH_MODE=dev is only allowed when FLUX_API_HOST is 127.0.0.1 or localhost.');

  const pfx = env.FLUX_TLS_PFX_PATH?.trim();
  const cert = env.FLUX_TLS_CERT_PATH?.trim();
  const key = env.FLUX_TLS_KEY_PATH?.trim();
  let https: Record<string, unknown> | null = null;
  if (pfx) https = { pfx: readFileSync(pfx), passphrase: env.FLUX_TLS_PFX_PASSPHRASE ?? '' };
  else if (cert && key) https = { cert: readFileSync(cert), key: readFileSync(key) };
  else if (optional('FLUX_ALLOW_PLAIN_HTTP', 'false', env) !== 'true') {
    throw new ConfigError('Set FLUX_TLS_PFX_PATH (or FLUX_TLS_CERT_PATH and FLUX_TLS_KEY_PATH). SharePoint pages can only call the API over HTTPS. FLUX_ALLOW_PLAIN_HTTP=true is for local tests only.');
  }

  return { host, port, corsOrigins: list('FLUX_CORS_ORIGINS', env), leaseSeconds: int('FLUX_WORKER_LEASE_SECONDS', 300, env), auth, https };
}
