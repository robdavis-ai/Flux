// Starts the proof API. HTTPS when a certificate is configured (needed for SharePoint to call it),
// plain HTTP otherwise (dev container and tests).
import { readFileSync } from 'node:fs';
import { buildApp } from './app.ts';
import { createVerifier } from './auth.ts';
import { createPool } from '../shared/db.ts';
import { assertPortAllowed, int, list, loadAuthConfig, optional } from '../shared/config.ts';

const port = int('FLUX_API_PORT', 7443);
assertPortAllowed(port, 'FLUX_API_PORT');
const host = optional('FLUX_API_HOST', '127.0.0.1');
const auth = loadAuthConfig();
if (auth.mode === 'dev') console.warn('WARNING: FLUX_AUTH_MODE=dev. Tokens are not checked against Entra. Never use with real users.');

const pfx = process.env.FLUX_API_TLS_PFX_FILE?.trim();
const certFile = process.env.FLUX_API_TLS_CERT_FILE?.trim();
const keyFile = process.env.FLUX_API_TLS_KEY_FILE?.trim();
const https = pfx
  ? { pfx: readFileSync(pfx), passphrase: process.env.FLUX_API_TLS_PFX_PASSPHRASE ?? '' }
  : certFile && keyFile
    ? { cert: readFileSync(certFile), key: readFileSync(keyFile) }
    : null;

const pool = createPool();
const app = buildApp({
  pool,
  verify: createVerifier(auth),
  corsOrigins: list('FLUX_CORS_ORIGINS'),
  leaseSeconds: int('FLUX_JOB_LEASE_SECONDS', 300),
  maxAttempts: int('FLUX_JOB_MAX_ATTEMPTS', 5),
  logger: true,
  https,
});

await app.listen({ port, host });
console.log(`Flux proof API listening on ${https ? 'https' : 'http'}://${host === '127.0.0.1' ? 'localhost' : host}:${port}`);
