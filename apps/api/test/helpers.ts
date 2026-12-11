// Test harness: a throwaway schema in a local PostgreSQL and locally signed Entra-style tokens.
// Needs FLUX_TEST_DATABASE_URL (the dev container and CI set it). No Microsoft 365 needed.
import { exportJWK, generateKeyPair, SignJWT, type JSONWebKeySet, type CryptoKey } from 'jose';
import type { FastifyInstance } from 'fastify';
import type pg from 'pg';
import type { AuthConfig } from '@flux/config';
import { buildApp } from '../src/app.ts';
import { createVerifier } from '../src/auth.ts';
import { createPool } from '../src/db/pool.ts';
import { migrateUp } from '../src/db/migrate.ts';

export const TEST_SCHEMA = 'flux_test';
export const TENANT = 'tenant-flux-test';
export const OTHER_TENANT = 'tenant-somebody-else';
export const AUDIENCE = 'api://flux-api-test';

export const AUTH: AuthConfig = {
  mode: 'entra',
  tenantId: TENANT,
  authorityHost: 'https://login.microsoftonline.com',
  audiences: [AUDIENCE],
  userScope: 'access_as_user',
  workerRole: 'Flux.Worker',
};

export function testDatabaseUrl(): string {
  const url = process.env.FLUX_TEST_DATABASE_URL;
  if (!url) throw new Error('Set FLUX_TEST_DATABASE_URL to a PostgreSQL 16 database (see README, "Run the tests").');
  return url;
}

/** Fresh schema with every migration applied. */
export async function freshDatabase(): Promise<pg.Pool> {
  const pool = createPool(testDatabaseUrl(), TEST_SCHEMA);
  await pool.query(`DROP SCHEMA IF EXISTS ${TEST_SCHEMA} CASCADE`);
  await migrateUp(pool, TEST_SCHEMA);
  return pool;
}

export interface Keys {
  privateKey: CryptoKey;
  jwks: JSONWebKeySet;
}

export async function makeKeys(kid = 'test-key-1'): Promise<Keys> {
  const { privateKey, publicKey } = await generateKeyPair('RS256');
  const jwk = { ...(await exportJWK(publicKey)), kid, alg: 'RS256', use: 'sig' };
  return { privateKey, jwks: { keys: [jwk] } };
}

export interface TokenOptions {
  tenant?: string;
  audience?: string;
  issuer?: string;
  expiresIn?: string | number;
  claims?: Record<string, unknown>;
  kid?: string;
}

async function sign(keys: Keys, claims: Record<string, unknown>, o: TokenOptions): Promise<string> {
  const tenant = o.tenant ?? TENANT;
  return new SignJWT({ tid: tenant, ...claims, ...(o.claims ?? {}) })
    .setProtectedHeader({ alg: 'RS256', kid: o.kid ?? 'test-key-1' })
    .setIssuer(o.issuer ?? `https://login.microsoftonline.com/${tenant}/v2.0`)
    .setAudience(o.audience ?? AUDIENCE)
    .setIssuedAt()
    .setExpirationTime(o.expiresIn ?? '1h')
    .sign(keys.privateKey);
}

export const userToken = (keys: Keys, userId: string, o: TokenOptions = {}) => sign(keys, { oid: userId, name: `Test ${userId}`, scp: 'access_as_user' }, o);
export const workerToken = (keys: Keys, workerId: string, o: TokenOptions = {}) => sign(keys, { azp: workerId, roles: ['Flux.Worker'] }, o);

export async function testApp(pool: pg.Pool, keys: Keys, leaseSeconds = 60): Promise<FastifyInstance> {
  const app = buildApp({
    pool,
    verify: createVerifier(AUTH, { jwks: keys.jwks }),
    corsOrigins: ['https://contoso.sharepoint.com'],
    leaseSeconds,
    version: 'test',
  });
  await app.ready();
  return app;
}

export const bearer = (token: string) => ({ authorization: `Bearer ${token}` });
