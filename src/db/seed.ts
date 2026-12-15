import dotenv from 'dotenv';
import { Pool } from 'pg';
import bcrypt from 'bcryptjs';

if (!process.env.DATABASE_URL) {
  dotenv.config();
}

const pool = new Pool(
  process.env.DATABASE_URL
    ? {
        connectionString: process.env.DATABASE_URL,
        ssl: { rejectUnauthorized: false },
      }
    : {
        host: process.env.DB_HOST || 'localhost',
        port: parseInt(process.env.DB_PORT || '5432'),
        database: process.env.DB_NAME || 'jw9',
        user: process.env.DB_USER || 'postgres',
        ...(process.env.DB_PASSWORD && { password: process.env.DB_PASSWORD }),
        max: 20,
        idleTimeoutMillis: 30000,
        connectionTimeoutMillis: 5000,
      }
);

async function seedOnce() {
  const client = await pool.connect();

  try {
    // Safety guard: never re-seed or modify data if an admin already exists
    const existing = await client.query<{ cnt: number }>(
      'SELECT COUNT(*)::int AS cnt FROM admin_users'
    );

    if ((existing.rows[0]?.cnt ?? 0) > 0) {
      console.log('⏭️  Database already seeded (admin account exists). Skipping seed.');
      return;
    }

    const email = (process.env.INITIAL_ADMIN_EMAIL || 'admin@jw9.us').trim().toLowerCase();
    const password = process.env.INITIAL_ADMIN_PASSWORD || 'admin123';
    const name = (process.env.INITIAL_ADMIN_NAME || 'Admin User').trim();

    const adminPassword = await bcrypt.hash(password, 12);
    await client.query(
      `INSERT INTO admin_users (email, password_hash, name, role)
       VALUES ($1, $2, $3, 'admin')
       ON CONFLICT (email) DO NOTHING`,
      [email, adminPassword, name]
    );

    console.log('✅ Initial Super Admin created (one-time seed complete).');
    console.log(`   Email: ${email}`);
  } catch (err) {
    console.error('❌ Seed failed:', err);
    throw err;
  } finally {
    client.release();
    await pool.end();
  }
}

seedOnce().catch((err) => {
  console.error(err);
  process.exit(1);
});
