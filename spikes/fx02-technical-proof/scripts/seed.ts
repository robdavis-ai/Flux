// Creates the synthetic Project Kestrel and adds one member.
// Usage: npm run db:seed -- --member-oid <your Entra object ID> [--role Admin]
// The object ID comes from the proof page ("Your Flux user ID") or Entra admin centre > Users.
// It is passed in at run time and never stored in the repository.
import { createPool } from '../src/shared/db.ts';
import { arg } from './args.ts';

const oid = arg('member-oid') ?? process.env.FLUX_SEED_MEMBER_OID;
const role = arg('role') ?? 'Admin';
if (!oid) {
  console.error('Pass --member-oid <object ID>. See runbook step 6.');
  process.exit(1);
}
// SYNTHETIC: invented people from data/kestrel/README.md.
const members = ['Ana Pereira', 'Tom Okafor', 'Priya Raman', 'Ben Hollis', 'Grace Mensah'];
const pool = createPool();
const p = await pool.query<{ project_id: string }>(
  `INSERT INTO project (code, name, members) VALUES ('KES', 'Project Kestrel (synthetic)', $1)
   ON CONFLICT (code) DO UPDATE SET members = EXCLUDED.members RETURNING project_id`,
  [members],
);
const projectId = p.rows[0]!.project_id;
await pool.query(
  `INSERT INTO membership (project_id, user_oid, role) VALUES ($1, $2, $3)
   ON CONFLICT (project_id, user_oid) DO UPDATE SET role = EXCLUDED.role`,
  [projectId, oid, role],
);
console.log(`Project KES (${projectId}) ready; member added with role ${role}.`);
await pool.end();
