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
      }
);

async function seedFull() {
  const client = await pool.connect();
  
  try {
    console.log('🌱 Starting production database seed...');

    // Clear existing data
    await client.query('DELETE FROM articles');
    await client.query('DELETE FROM authors');
    await client.query('DELETE FROM events');
    await client.query('DELETE FROM products');
    await client.query('DELETE FROM press_stats');
    await client.query('DELETE FROM admin_users');
    console.log('🗑️  Cleared existing data');

    // Create admin user
    const adminPassword = await bcrypt.hash('admin123', 12);
    await client.query(
      `INSERT INTO admin_users (email, password_hash, name, role)
       VALUES ($1, $2, $3, 'admin')`,
      ['admin@jw9.us', adminPassword, 'Admin User']
    );
    console.log('✅ Admin user created');

    console.log('\n🎉 PRODUCTION DATABASE SEEDED SUCCESSFULLY!');
    console.log('\n📊 Summary:');
    console.log('   - Admin user created');
    console.log('   - Database ready for production content');
    console.log('\n📝 Admin Login:');
    console.log('   Email: admin@jw9.us');
    console.log('   Password: admin123');
    console.log('\n🌐 Frontend: http://localhost:3000');
    console.log('🔌 Backend API: http://localhost:4000');
    console.log('\n💡 Next steps:');
    console.log('   - Create authors from admin dashboard');
    console.log('   - Start publishing articles with Haiti (grenadye) and World Football (laliga) tags');
    
  } catch (err) {
    console.error('❌ Seed failed:', err);
    throw err;
  } finally {
    client.release();
    await pool.end();
  }
}

seedFull();
