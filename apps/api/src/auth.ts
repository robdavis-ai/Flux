// Token validation for every non-anonymous route (FX-05).
//  entra mode: Microsoft Entra access tokens. Checks signature (tenant signing keys), audience,
//              issuer and tenant (tid), then either the delegated scope (user) or the app role (worker).
//  dev mode:   HS256 tokens signed with FLUX_DEV_JWT_SECRET carrying the same claims. Laptops and CI only.
import { createLocalJWKSet, createRemoteJWKSet, jwtVerify, type JSONWebKeySet, type JWTPayload, type JWTVerifyGetKey } from 'jose';
import { DEV_AUDIENCE, DEV_ISSUER, type AuthConfig } from '@flux/config';

export type Principal =
  | { kind: 'user'; userId: string; displayName: string | null }
  | { kind: 'worker'; workerId: string };

export type AuthFailure = 'unauthenticated' | 'missing_scope';

export class AuthError extends Error {
  constructor(
    public code: AuthFailure,
    /** Short reason for the audit trail. Never contains the token. */
    public reason: string,
  ) {
    super(reason);
  }
}

export type Verifier = (token: string) => Promise<Principal>;

export interface VerifierOptions {
  /** Tests pass a local key set instead of fetching Entra's published keys. */
  jwks?: JSONWebKeySet;
}

export function createVerifier(cfg: AuthConfig, opts: VerifierOptions = {}): Verifier {
  let verifySignature: (token: string) => Promise<JWTPayload>;
  let issuers: string[];

  if (cfg.mode === 'entra') {
    const keys: JWTVerifyGetKey = opts.jwks
      ? createLocalJWKSet(opts.jwks)
      : createRemoteJWKSet(new URL(`${cfg.authorityHost}/${cfg.tenantId}/discovery/v2.0/keys`));
    // v2 tokens use the first issuer, v1 tokens the second; SharePoint may request either.
    issuers = [`${cfg.authorityHost}/${cfg.tenantId}/v2.0`, `https://sts.windows.net/${cfg.tenantId}/`];
    verifySignature = async (token) => (await jwtVerify(token, keys, { audience: cfg.audiences, clockTolerance: 60, algorithms: ['RS256'] })).payload;
  } else {
    const key = new TextEncoder().encode(cfg.devSecret);
    issuers = [DEV_ISSUER];
    verifySignature = async (token) => (await jwtVerify(token, key, { audience: DEV_AUDIENCE, algorithms: ['HS256'] })).payload;
  }

  return async (token: string) => {
    let p: JWTPayload;
    try {
      p = await verifySignature(token);
    } catch (e) {
      const code = (e as { code?: string }).code ?? 'invalid';
      throw new AuthError('unauthenticated', `token rejected (${code})`);
    }
    // Entra signing keys are shared across tenants, so the tenant must be checked explicitly.
    if (p.tid !== cfg.tenantId) throw new AuthError('unauthenticated', 'token from another tenant');
    if (typeof p.iss !== 'string' || !issuers.includes(p.iss)) throw new AuthError('unauthenticated', 'unexpected issuer');

    const scopes = typeof p.scp === 'string' ? p.scp.split(' ').filter(Boolean) : [];
    const roles = Array.isArray(p.roles) ? (p.roles as unknown[]).filter((r): r is string => typeof r === 'string') : [];

    if (scopes.length > 0) {
      if (!scopes.includes(cfg.userScope)) throw new AuthError('missing_scope', `token lacks scope ${cfg.userScope}`);
      if (typeof p.oid !== 'string' || !p.oid) throw new AuthError('unauthenticated', 'token has no oid claim');
      return { kind: 'user', userId: p.oid, displayName: typeof p.name === 'string' ? p.name : null };
    }
    if (roles.includes(cfg.workerRole)) {
      const workerId = typeof p.azp === 'string' ? p.azp : typeof p.appid === 'string' ? p.appid : null;
      if (!workerId) throw new AuthError('unauthenticated', 'worker token has no client ID');
      return { kind: 'worker', workerId };
    }
    throw new AuthError('missing_scope', 'token has neither the API scope nor the worker role');
  };
}
