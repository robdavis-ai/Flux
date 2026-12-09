// Drops and recreates the proof schema. Destroys proof data only (schema FLUX_DB_SCHEMA).
import { createPool, dbSchema, initSchema } from '../src/shared/db.ts';

const pool = createPool();
await initSchema(pool);
console.log(`Proof schema "${dbSchema()}" created.`);
await pool.end();
