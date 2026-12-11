// Worker settings, all from environment variables (see .env.example).
import { assertLoopbackUrl, ConfigError, int, list, loadAuthConfig, optional, portOf, required, type AuthConfig } from '@flux/config';

export interface WorkerConfig {
  apiBaseUrl: string;
  ai: { baseUrl: string; model: string; contextTokens: number; timeoutMs: number };
  pollMs: number;
  auth: AuthConfig;
}

export function loadWorkerConfig(env: Record<string, string | undefined> = process.env): WorkerConfig {
  const apiBaseUrl = required('FLUX_WORKER_API_BASE_URL', env);
  if (!apiBaseUrl.startsWith('https://') && optional('FLUX_ALLOW_PLAIN_HTTP', 'false', env) !== 'true') {
    throw new ConfigError('FLUX_WORKER_API_BASE_URL must use https:// (FLUX_ALLOW_PLAIN_HTTP=true is for local tests only).');
  }

  // James must be on this machine, and never on a port that belongs to another local service.
  const aiUrl = assertLoopbackUrl(required('FLUX_AI_BASE_URL', env), 'FLUX_AI_BASE_URL');
  const aiPort = portOf(aiUrl);
  const forbidden = list('FLUX_AI_FORBIDDEN_PORTS', env).map(Number);
  if (forbidden.includes(aiPort)) {
    throw new ConfigError(`FLUX_AI_BASE_URL uses port ${aiPort}, which is listed in FLUX_AI_FORBIDDEN_PORTS (another local service). Point it at James.`);
  }

  return {
    apiBaseUrl: apiBaseUrl.replace(/\/$/, ''),
    ai: {
      baseUrl: aiUrl.origin,
      model: required('FLUX_AI_MODEL', env),
      contextTokens: int('FLUX_AI_CONTEXT_TOKENS', 16384, env),
      timeoutMs: int('FLUX_AI_TIMEOUT_MS', 600_000, env),
    },
    pollMs: int('FLUX_WORKER_POLL_MS', 5000, env),
    auth: loadAuthConfig(env),
  };
}
