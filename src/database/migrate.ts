import 'dotenv/config';
import * as fs from 'fs';
import * as path from 'path';
import { Pool } from 'pg';

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.DATABASE_URL?.includes('sslmode=require')
    ? { rejectUnauthorized: false }
    : false,
  max: 20,
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: 5000,
});

async function migrate() {
  try {
    const result = await pool.query('SELECT NOW()');
    console.log('✓ PostgreSQL connected:', result.rows[0].now);

    const migrationFile = path.join(process.cwd(), 'src', 'database', 'migrations', '001_initial.sql');
    const sql = fs.readFileSync(migrationFile, 'utf8');

    await pool.query(sql);
    console.log('✓ Migration completed successfully');

    await pool.end();
    process.exit(0);
  } catch (error: any) {
    console.error('✗ Migration failed:', error.message || error);
    console.error(error);
    process.exit(1);
  }
}

migrate();
