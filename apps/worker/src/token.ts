// Worker identity. entra mode: client credentials for the "Flux Worker" app registration, which
// holds the Flux.Worker app role on "Flux API". dev mode: a locally signed token (laptops and CI).
import { optional, required, type AuthConfig } from '@flux/config';
import { mintDevToken } from '@flux/config/dev-token';

export function createTokenProvider(auth: AuthConfig, env: Record<string, string | undefined> = process.env): () => Promise<string> {
  if (auth.mode === 'dev') {
    const workerId = optional('FLUX_DEV_WORKER_ID', 'dev-worker', env);
    return () => mintDevToken(auth, { kind: 'worker', workerId });
  }
  const tokenUrl = `${auth.authorityHost}/${auth.tenantId}/oauth2/v2.0/token`;
  const clientId = required('FLUX_WORKER_CLIENT_ID', env);
  const clientSecret = required('FLUX_WORKER_CLIENT_SECRET', env);
  const scope = `${required('FLUX_API_APP_ID_URI', env).replace(/\/$/, '')}/.default`;
  let cached: { token: string; expiresAt: number } | null = null;
  return async () => {
    if (cached && cached.expiresAt > Date.now() + 120_000) return cached.token;
    const res = await fetch(tokenUrl, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ grant_type: 'client_credentials', client_id: clientId, client_secret: clientSecret, scope }),
    });
    const body = (await res.json()) as { access_token?: string; expires_in?: number; error?: string; error_description?: string };
    if (!res.ok || !body.access_token) throw new Error(`Worker sign-in failed: ${body.error ?? res.status} ${body.error_description ?? ''}`.trim());
    cached = { token: body.access_token, expiresAt: Date.now() + (body.expires_in ?? 3600) * 1000 };
    return cached.token;
  };
}
