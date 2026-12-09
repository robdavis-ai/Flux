// Token validation for the proof API.
//  - entra mode: Microsoft Entra access tokens, checked against the configured tenant's signing keys.
//      user   = delegated token with the API scope (scp) -> identified by the oid claim
//      worker = app-only token (client credentials) with the worker app role (roles)
//  - dev mode: HS256 tokens signed with FLUX_DEV_JWT_SECRET, same claim rules. For laptops and CI only.
import { createRemoteJWKSet, jwtVerify, type JWTPayload } from 'jose';
import { DEV_AUDIENCE, DEV_ISSUER, type AuthConfig } from '../shared/config.ts';

export type Principal =
  | { kind: 'user'; oid: string; name: string | null }
  | { kind: 'worker'; id: string };

export class AuthError extends Error {
  constructor(message: string) {
    super(message);
  }
}

export type Verifier = (token: string) => Promise<Principal>;

export function createVerifier(cfg: AuthConfig): Verifier {
  let verify: (token: string) => Promise<JWTPayload>;
  if (cfg.mode === 'entra') {
    if (cfg.audiences.length === 0) throw new Error('FLUX_API_AUDIENCES must list the API client ID and/or Application ID URI.');
    const host = cfg.authorityHost.replace(/\/$/, '');
    const jwks = createRemoteJWKSet(new URL(`${host}/${cfg.tenantId}/discovery/v2.0/keys`));
    // v2 tokens use the first issuer, v1 tokens the second. Both are accepted so the proof
    // can report which version SharePoint actually requests (see runbook, step "Token version").
    const issuer = [`${host}/${cfg.tenantId}/v2.0`, `https://sts.windows.net/${cfg.tenantId}/`];
    verify = async (token) => (await jwtVerify(token, jwks, { issuer, audience: cfg.audiences, clockTolerance: 60 })).payload;
  } else {
    const key = new TextEncoder().encode(cfg.devSecret);
    verify = async (token) =>
      (await jwtVerify(token, key, { issuer: DEV_ISSUER, audience: DEV_AUDIENCE, algorithms: ['HS256'] })).payload;
  }

  return async (token: string) => {
    let p: JWTPayload;
    try {
      p = await verify(token);
    } catch (e) {
      throw new AuthError(`token rejected: ${(e as Error).message}`);
    }
    const scopes = typeof p.scp === 'string' ? p.scp.split(' ') : [];
    const roles = Array.isArray(p.roles) ? (p.roles as string[]) : [];
    if (scopes.length > 0) {
      if (!scopes.includes(cfg.userScope)) throw new AuthError(`token lacks scope ${cfg.userScope}`);
      if (typeof p.oid !== 'string') throw new AuthError('token has no oid claim');
      const name = typeof p.name === 'string' ? p.name : null;
      return { kind: 'user', oid: p.oid, name };
    }
    if (roles.includes(cfg.workerRole)) {
      const id = String(p.azp ?? p.appid ?? p.sub ?? 'worker');
      return { kind: 'worker', id };
    }
    throw new AuthError('token is neither a user token with the API scope nor a worker token with the worker role');
  };
}
