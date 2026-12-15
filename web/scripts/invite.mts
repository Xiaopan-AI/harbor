// Creates invite codes: node scripts/invite.mts [count] [note]
import { Pool } from 'pg';
import { newInviteCode } from '../src/lib/ids.ts';

const count = Number(process.argv[2] ?? 1);
const note = process.argv[3] ?? null;
const pool = new Pool({ connectionString: process.env.DATABASE_URL });
for (let i = 0; i < count; i++) {
  const code = newInviteCode();
  await pool.query('insert into invites (code, note) values ($1, $2)', [code, note]);
  console.log(code);
}
await pool.end();
