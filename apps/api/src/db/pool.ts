import pg from 'pg';
import { ConfigError, optional, required } from '@flux/config';

/** Schema that holds the Flux tables. Tests use their own schema so they never touch dev data. */
export function dbSchema(env: Record<string, string | undefined> = process.env): string {
  const s = optional('FLUX_DB_SCHEMA', 'flux', env);
  if (!/^[a-z_][a-z0-9_]*$/.test(s)) throw new ConfigError('FLUX_DB_SCHEMA must be a lower-case identifier.');
  return s;
}

export function createPool(connectionString = required('FLUX_DATABASE_URL'), schema = dbSchema()): pg.Pool {
  return new pg.Pool({ connectionString, max: 10, options: `-c search_path=${schema}` });
}
