import { afterAll, describe, expect, it } from 'vitest';
import { migrateDown, migrateUp } from '../src/db/migrate.ts';
import { freshDatabase, TEST_SCHEMA } from './helpers.ts';

describe('migrations', () => {
  let pool: Awaited<ReturnType<typeof freshDatabase>>;
  afterAll(async () => pool?.end());

  it('apply, roll back and re-apply cleanly', async () => {
    pool = await freshDatabase();
    expect(await migrateUp(pool, TEST_SCHEMA)).toEqual([]);
    expect(await migrateDown(pool, TEST_SCHEMA)).toBe('0001_wp0_minimal');
    const tables = await pool.query(`SELECT table_name FROM information_schema.tables WHERE table_schema = $1`, [TEST_SCHEMA]);
    expect(tables.rows.map((r) => r.table_name)).toEqual(['schema_migrations']);
    expect(await migrateUp(pool, TEST_SCHEMA)).toEqual(['0001_wp0_minimal']);
  });

  it('keeps membership tied to an existing project', async () => {
    await expect(pool.query(`INSERT INTO membership (project_id, user_oid, role) VALUES ('prj_missing', 'u1', 'member')`)).rejects.toThrow(/foreign key/);
  });
});
