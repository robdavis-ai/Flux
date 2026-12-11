// Minimal forward/backward migrator. Migrations are plain SQL files in db/migrations named
// NNNN_name.up.sql and NNNN_name.down.sql, applied in order inside one transaction each.
import { readdirSync, readFileSync } from 'node:fs';
import type pg from 'pg';

export const MIGRATIONS_DIR = new URL('../../../../db/migrations/', import.meta.url);

interface Migration { id: string; up: string; down: string }

export function loadMigrations(dir: URL = MIGRATIONS_DIR): Migration[] {
  const files = readdirSync(dir);
  return files
    .filter((f) => f.endsWith('.up.sql'))
    .sort()
    .map((f) => {
      const id = f.replace(/\.up\.sql$/, '');
      return { id, up: readFileSync(new URL(f, dir), 'utf8'), down: readFileSync(new URL(`${id}.down.sql`, dir), 'utf8') };
    });
}

async function ensureSchema(client: pg.PoolClient, schema: string): Promise<void> {
  await client.query(`CREATE SCHEMA IF NOT EXISTS "${schema}"`);
  await client.query(`SET search_path TO "${schema}"`);
  await client.query('CREATE TABLE IF NOT EXISTS schema_migrations (id text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())');
}

/** Apply every migration not yet applied. Returns the IDs applied. */
export async function migrateUp(pool: pg.Pool, schema: string): Promise<string[]> {
  const client = await pool.connect();
  const applied: string[] = [];
  try {
    await ensureSchema(client, schema);
    const done = new Set((await client.query<{ id: string }>('SELECT id FROM schema_migrations')).rows.map((r) => r.id));
    for (const m of loadMigrations()) {
      if (done.has(m.id)) continue;
      await client.query('BEGIN');
      try {
        await client.query(m.up);
        await client.query('INSERT INTO schema_migrations (id) VALUES ($1)', [m.id]);
        await client.query('COMMIT');
        applied.push(m.id);
      } catch (e) {
        await client.query('ROLLBACK');
        throw new Error(`Migration ${m.id} failed: ${(e as Error).message}`);
      }
    }
  } finally {
    client.release();
  }
  return applied;
}

/** Roll back the latest applied migration. Returns its ID, or null when none is applied. */
export async function migrateDown(pool: pg.Pool, schema: string): Promise<string | null> {
  const client = await pool.connect();
  try {
    await ensureSchema(client, schema);
    const last = (await client.query<{ id: string }>('SELECT id FROM schema_migrations ORDER BY id DESC LIMIT 1')).rows[0];
    if (!last) return null;
    const m = loadMigrations().find((x) => x.id === last.id);
    if (!m) throw new Error(`Applied migration ${last.id} has no file in db/migrations.`);
    await client.query('BEGIN');
    await client.query(m.down);
    await client.query('DELETE FROM schema_migrations WHERE id = $1', [m.id]);
    await client.query('COMMIT');
    return m.id;
  } finally {
    client.release();
  }
}
