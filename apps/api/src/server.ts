// Starts the Flux API: npm run api (reads .env at the repository root).
import { API_VERSION } from '@flux/contracts';
import { buildApp } from './app.ts';
import { createVerifier } from './auth.ts';
import { loadApiConfig } from './config.ts';
import { createPool, dbSchema } from './db/pool.ts';
import { migrateUp } from './db/migrate.ts';

const cfg = loadApiConfig();
const pool = createPool();
const applied = await migrateUp(pool, dbSchema());
const app = buildApp({
  pool,
  verify: createVerifier(cfg.auth),
  corsOrigins: cfg.corsOrigins,
  leaseSeconds: cfg.leaseSeconds,
  version: API_VERSION,
  logger: { level: process.env.FLUX_LOG_LEVEL ?? 'info' },
  https: cfg.https,
});

try {
  await app.listen({ host: cfg.host, port: cfg.port });
  app.log.info({ authMode: cfg.auth.mode, corsOrigins: cfg.corsOrigins.length, migrationsApplied: applied }, 'Flux API started');
} catch (e) {
  const err = e as { code?: string };
  if (err.code === 'EADDRINUSE') console.error(`Port ${cfg.port} is already in use. Another service may own it; set FLUX_API_PORT to a free Flux port.`);
  else console.error(e);
  process.exit(1);
}
