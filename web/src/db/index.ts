import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import { env } from '@/lib/env';
import * as schema from './schema';

// One pool per server process (and across dev hot reloads).
const globalForDb = globalThis as unknown as { harborPool?: Pool };
const pool = () => (globalForDb.harborPool ??= new Pool({ connectionString: env().DATABASE_URL, max: 10 }));

export const db = () => drizzle(pool(), { schema });
export { schema };
