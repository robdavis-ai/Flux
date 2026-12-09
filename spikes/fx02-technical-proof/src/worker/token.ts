// Worker identity. entra mode: client credentials for the worker's own app registration.
// dev mode: a locally signed token with the worker role (laptops and CI only).
import { SignJWT } from 'jose';
import { DEV_AUDIENCE, DEV_ISSUER, optional, required, type AuthConfig } from '../shared/config.ts';

export function createTokenProvider(auth: AuthConfig): () => Promise<string> {
  if (auth.mode === 'dev') {
    return () => mintDevToken({ kind: 'worker', workerRole: auth.workerRole, secret: auth.devSecret! });
  }
  const host = auth.authorityHost.replace(/\/$/, '');
  const tokenUrl = `${host}/${auth.tenantId}/oauth2/v2.0/token`;
  const clientId = required('FLUX_WORKER_CLIENT_ID');
  const clientSecret = required('FLUX_WORKER_CLIENT_SECRET');
  const scope = `${required('FLUX_API_APP_ID_URI').replace(/\/$/, '')}/.default`;
  let cached: { token: string; expiresAt: number } | null = null;
  return async () => {
    if (cached && cached.expiresAt > Date.now() + 120_000) return cached.token;
    const res = await fetch(tokenUrl, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ grant_type: 'client_credentials', client_id: clientId, client_secret: clientSecret, scope }),
    });
    const body = (await res.json()) as { access_token?: string; expires_in?: number; error?: string; error_description?: string };
    if (!res.ok || !body.access_token) throw new Error(`Worker sign-in failed: ${body.error ?? res.status} ${body.error_description ?? ''}`);
    cached = { token: body.access_token, expiresAt: Date.now() + (body.expires_in ?? 3600) * 1000 };
    return cached.token;
  };
}

export async function mintDevToken(
  o: { kind: 'user'; oid: string; name?: string; scope: string; secret: string } | { kind: 'worker'; workerRole: string; secret: string },
): Promise<string> {
  const claims = o.kind === 'user' ? { oid: o.oid, name: o.name ?? 'Dev User', scp: o.scope } : { roles: [o.workerRole], azp: optional('FLUX_DEV_WORKER_ID', 'dev-worker') };
  return new SignJWT(claims)
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuer(DEV_ISSUER)
    .setAudience(DEV_AUDIENCE)
    .setSubject(o.kind === 'user' ? o.oid : 'dev-worker')
    .setIssuedAt()
    .setExpirationTime('1h')
    .sign(new TextEncoder().encode(o.secret));
}
