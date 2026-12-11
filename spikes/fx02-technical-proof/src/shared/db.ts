import pg from 'pg';
import { readFileSync } from 'node:fs';
import { optional, required } from './config.ts';

export function dbSchema(): string {
  const s = optional('FLUX_DB_SCHEMA', 'flux_proof');
  if (!/^[a-z_][a-z0-9_]*$/.test(s)) throw new Error('FLUX_DB_SCHEMA must be a lower-case identifier.');
  return s;
}

export function createPool(connectionString = required('FLUX_DATABASE_URL'), schema = dbSchema()): pg.Pool {
  return new pg.Pool({ connectionString, max: 5, options: `-c search_path=${schema}` });
}

/** Drop and recreate the proof schema. Destroys proof data. */
export async function initSchema(pool: pg.Pool, schema = dbSchema()): Promise<void> {
  const sql = readFileSync(new URL('../../schema.sql', import.meta.url), 'utf8').replaceAll(':"schema"', `"${schema}"`);
  await pool.query(sql);
}
