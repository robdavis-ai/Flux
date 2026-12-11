// Locally signed tokens for FLUX_AUTH_MODE=dev (laptops, dev container, CI). They carry the same
// claims Entra issues, so the API runs the same checks. Never used against a real tenant.
import { SignJWT } from 'jose';
import { DEV_AUDIENCE, DEV_ISSUER, type AuthConfig } from './index.ts';

export type DevTokenSubject = { kind: 'user'; userId: string; name?: string; scope?: string } | { kind: 'worker'; workerId: string };

export async function mintDevToken(auth: AuthConfig, s: DevTokenSubject, overrides: Record<string, unknown> = {}): Promise<string> {
  if (auth.mode !== 'dev' || !auth.devSecret) throw new Error('Dev tokens need FLUX_AUTH_MODE=dev and FLUX_DEV_JWT_SECRET.');
  const claims =
    s.kind === 'user'
      ? { tid: auth.tenantId, oid: s.userId, name: s.name ?? 'Dev User', scp: s.scope ?? auth.userScope }
      : { tid: auth.tenantId, azp: s.workerId, roles: [auth.workerRole] };
  return new SignJWT({ ...claims, ...overrides })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuer(DEV_ISSUER)
    .setAudience(DEV_AUDIENCE)
    .setSubject(s.kind === 'user' ? s.userId : s.workerId)
    .setIssuedAt()
    .setExpirationTime('1h')
    .sign(new TextEncoder().encode(auth.devSecret));
}
