import dotenv from 'dotenv';
import { Pool } from 'pg';

// Only load .env if DATABASE_URL is not already set (i.e. not in production)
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

const migration = `
  -- Enable UUID extension
  CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

  -- Enum for article categories
  DO $$ BEGIN
    CREATE TYPE article_category AS ENUM ('NEWS', 'INTERVIEWS', 'ANALYSIS');
  EXCEPTION
    WHEN duplicate_object THEN null;
  END $$;

  -- Authors table
  CREATE TABLE IF NOT EXISTS authors (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    name VARCHAR(255) NOT NULL,
    slug VARCHAR(255) UNIQUE NOT NULL,
    role VARCHAR(255) NOT NULL,
    bio TEXT,
    avatar_url TEXT,
    social_links JSONB DEFAULT '{}',
    credentials TEXT,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
  );

  -- Articles table
  CREATE TABLE IF NOT EXISTS articles (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    title VARCHAR(500) NOT NULL,
    slug VARCHAR(500) UNIQUE NOT NULL,
    excerpt TEXT,
    content TEXT NOT NULL,
    category article_category NOT NULL,
    cover_image TEXT,
    image_caption TEXT,
    image_credit VARCHAR(255),
    sources JSONB DEFAULT '[]',
    author_id UUID NOT NULL REFERENCES authors(id) ON DELETE RESTRICT,
    is_featured BOOLEAN DEFAULT false,
    published_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
  );

  -- Events table
  CREATE TABLE IF NOT EXISTS events (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    title VARCHAR(500) NOT NULL,
    city VARCHAR(255) NOT NULL,
    venue VARCHAR(255) NOT NULL,
    event_date TIMESTAMP WITH TIME ZONE NOT NULL,
    description TEXT,
    cover_image TEXT,
    external_link TEXT,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
  );

  -- Products table
  CREATE TABLE IF NOT EXISTS products (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    name VARCHAR(255) NOT NULL,
    slug VARCHAR(255) UNIQUE NOT NULL,
    price DECIMAL(10, 2) NOT NULL,
    stock INT NOT NULL DEFAULT 0,
    images TEXT[] DEFAULT ARRAY[]::TEXT[],
    category VARCHAR(100) NOT NULL,
    description TEXT,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
  );

  -- Press stats table
  CREATE TABLE IF NOT EXISTS press_stats (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    label VARCHAR(255) NOT NULL,
    value VARCHAR(255) NOT NULL,
    subtext VARCHAR(255),
    display_order INT NOT NULL DEFAULT 0,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
  );

  -- Admin users table
  CREATE TABLE IF NOT EXISTS admin_users (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    email VARCHAR(255) UNIQUE NOT NULL,
    password_hash VARCHAR(255) NOT NULL,
    name VARCHAR(255) NOT NULL,
    role VARCHAR(50) NOT NULL DEFAULT 'editor',
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
  );

  -- Contact submissions table
  CREATE TABLE IF NOT EXISTS contact_submissions (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    name VARCHAR(255) NOT NULL,
    email VARCHAR(255) NOT NULL,
    subject VARCHAR(500) NOT NULL,
    message TEXT NOT NULL,
    category VARCHAR(100) NOT NULL DEFAULT 'general',
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
  );

  -- Orders table
  CREATE TABLE IF NOT EXISTS orders (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    order_number VARCHAR(50) UNIQUE NOT NULL,
    customer_name VARCHAR(255) NOT NULL,
    customer_email VARCHAR(255) NOT NULL,
    customer_phone VARCHAR(50),
    shipping_address JSONB NOT NULL,
    items JSONB NOT NULL,
    subtotal DECIMAL(10, 2) NOT NULL,
    shipping_cost DECIMAL(10, 2) NOT NULL DEFAULT 0,
    total DECIMAL(10, 2) NOT NULL,
    status VARCHAR(50) NOT NULL DEFAULT 'pending',
    notes TEXT,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
  );

  -- Live ticker items table
  CREATE TABLE IF NOT EXISTS ticker_items (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    text VARCHAR(240) NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
  );
  CREATE INDEX IF NOT EXISTS idx_ticker_items_created_at ON ticker_items(created_at DESC);

  -- Create indexes for performance
  CREATE INDEX IF NOT EXISTS idx_articles_slug ON articles(slug);
  CREATE INDEX IF NOT EXISTS idx_articles_category ON articles(category);
  CREATE INDEX IF NOT EXISTS idx_articles_published_at ON articles(published_at DESC);
  CREATE INDEX IF NOT EXISTS idx_articles_is_featured ON articles(is_featured);
  CREATE INDEX IF NOT EXISTS idx_articles_author_id ON articles(author_id);
  CREATE INDEX IF NOT EXISTS idx_authors_slug ON authors(slug);
  CREATE INDEX IF NOT EXISTS idx_products_slug ON products(slug);
  CREATE INDEX IF NOT EXISTS idx_events_event_date ON events(event_date);
  CREATE INDEX IF NOT EXISTS idx_press_stats_display_order ON press_stats(display_order);

  -- Add tags, language, section, subsection, and status to articles (safe if already exists)
  ALTER TABLE articles ADD COLUMN IF NOT EXISTS tags TEXT[] DEFAULT ARRAY[]::TEXT[];
  ALTER TABLE articles ADD COLUMN IF NOT EXISTS language VARCHAR(10) DEFAULT 'en';
  ALTER TABLE articles ADD COLUMN IF NOT EXISTS section VARCHAR(50) DEFAULT 'general';
  ALTER TABLE articles ADD COLUMN IF NOT EXISTS subsection VARCHAR(100);
  ALTER TABLE articles ADD COLUMN IF NOT EXISTS status VARCHAR(20) DEFAULT 'published';
  CREATE INDEX IF NOT EXISTS idx_articles_tags ON articles USING GIN(tags);
  CREATE INDEX IF NOT EXISTS idx_articles_section ON articles(section);
  CREATE INDEX IF NOT EXISTS idx_articles_subsection ON articles(subsection);
  CREATE INDEX IF NOT EXISTS idx_articles_status ON articles(status);

  -- Add category and status to events (safe if already exists)
  ALTER TABLE events ADD COLUMN IF NOT EXISTS category VARCHAR(50) DEFAULT 'general';
  ALTER TABLE events ADD COLUMN IF NOT EXISTS status VARCHAR(20) DEFAULT 'published';
  CREATE INDEX IF NOT EXISTS idx_events_category ON events(category);
  CREATE INDEX IF NOT EXISTS idx_events_status ON events(status);

  -- Add status and is_featured to products (safe if already exists)
  ALTER TABLE products ADD COLUMN IF NOT EXISTS status VARCHAR(20) DEFAULT 'published';
  ALTER TABLE products ADD COLUMN IF NOT EXISTS is_featured BOOLEAN DEFAULT false;
  CREATE INDEX IF NOT EXISTS idx_products_category ON products(category);
  CREATE INDEX IF NOT EXISTS idx_products_status ON products(status);

  -- Players Directory & Sports Bio table
  CREATE TABLE IF NOT EXISTS players (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    full_name VARCHAR(255) NOT NULL,
    slug VARCHAR(255) UNIQUE NOT NULL,
    email VARCHAR(255) NOT NULL,
    phone VARCHAR(60),
    date_of_birth DATE,
    nationality VARCHAR(100) DEFAULT 'Haiti',
    city VARCHAR(150),
    country VARCHAR(150),
    address TEXT,
    photo_url TEXT,
    cover_image TEXT,
    position VARCHAR(100) NOT NULL,
    position_group VARCHAR(50) NOT NULL DEFAULT 'midfielder',
    secondary_position VARCHAR(100),
    current_club VARCHAR(255) NOT NULL,
    league_level VARCHAR(150),
    jersey_number INT,
    preferred_foot VARCHAR(20) DEFAULT 'right',
    height_cm INT,
    weight_kg INT,
    bio TEXT,
    stats JSONB DEFAULT '{}',
    career_path JSONB DEFAULT '[]',
    highlight_videos JSONB DEFAULT '[]',
    social_links JSONB DEFAULT '{}',
    show_contact_public BOOLEAN DEFAULT false,
    status VARCHAR(20) NOT NULL DEFAULT 'pending',
    is_featured BOOLEAN DEFAULT false,
    admin_notes TEXT,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
  );
  CREATE INDEX IF NOT EXISTS idx_players_slug ON players(slug);
  CREATE INDEX IF NOT EXISTS idx_players_status ON players(status);
  CREATE INDEX IF NOT EXISTS idx_players_position_group ON players(position_group);
  CREATE INDEX IF NOT EXISTS idx_players_is_featured ON players(is_featured);

  -- National Championship Clubs (Championnat National D1)
  CREATE TABLE IF NOT EXISTS championship_clubs (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    name VARCHAR(255) NOT NULL,
    short_name VARCHAR(50),
    slug VARCHAR(255) UNIQUE NOT NULL,
    group_name VARCHAR(50) NOT NULL DEFAULT 'Group A',
    city VARCHAR(150),
    stadium VARCHAR(255),
    founded_year INT,
    logo_url TEXT,
    primary_color VARCHAR(20) DEFAULT '#00209F',
    secondary_color VARCHAR(20) DEFAULT '#D21034',
    played INT NOT NULL DEFAULT 0,
    won INT NOT NULL DEFAULT 0,
    drawn INT NOT NULL DEFAULT 0,
    lost INT NOT NULL DEFAULT 0,
    goals_for INT NOT NULL DEFAULT 0,
    goals_against INT NOT NULL DEFAULT 0,
    points INT NOT NULL DEFAULT 0,
    display_order INT NOT NULL DEFAULT 0,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
  );
  CREATE INDEX IF NOT EXISTS idx_championship_clubs_group ON championship_clubs(group_name);

  -- National Championship Matches (Schedule & Results)
  CREATE TABLE IF NOT EXISTS championship_matches (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    season VARCHAR(50) NOT NULL DEFAULT '2025-2026',
    group_name VARCHAR(50) NOT NULL DEFAULT 'Group A',
    matchday VARCHAR(50),
    home_club_id UUID NOT NULL REFERENCES championship_clubs(id) ON DELETE CASCADE,
    away_club_id UUID NOT NULL REFERENCES championship_clubs(id) ON DELETE CASCADE,
    match_date TIMESTAMP WITH TIME ZONE NOT NULL,
    venue VARCHAR(255),
    status VARCHAR(20) NOT NULL DEFAULT 'scheduled',
    home_score INT,
    away_score INT,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
  );
  CREATE INDEX IF NOT EXISTS idx_championship_matches_date ON championship_matches(match_date);
  CREATE INDEX IF NOT EXISTS idx_championship_matches_status ON championship_matches(status);

  -- Monthly Player Awards Polls (Haitian & International)
  CREATE TABLE IF NOT EXISTS award_polls (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    title VARCHAR(255) NOT NULL,
    slug VARCHAR(255) UNIQUE NOT NULL,
    month_label VARCHAR(100) NOT NULL,
    scope VARCHAR(30) NOT NULL DEFAULT 'haiti',
    description TEXT,
    status VARCHAR(20) NOT NULL DEFAULT 'active',
    ends_at TIMESTAMP WITH TIME ZONE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
  );
  CREATE INDEX IF NOT EXISTS idx_award_polls_scope ON award_polls(scope);
  CREATE INDEX IF NOT EXISTS idx_award_polls_status ON award_polls(status);

  -- Award Nominees
  CREATE TABLE IF NOT EXISTS award_nominees (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    poll_id UUID NOT NULL REFERENCES award_polls(id) ON DELETE CASCADE,
    name VARCHAR(255) NOT NULL,
    club VARCHAR(255),
    position VARCHAR(100),
    photo_url TEXT,
    votes_count INT NOT NULL DEFAULT 0,
    display_order INT NOT NULL DEFAULT 0,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
  );
  CREATE INDEX IF NOT EXISTS idx_award_nominees_poll ON award_nominees(poll_id);

  -- Award Votes (1 vote per registered fan / email per poll)
  CREATE TABLE IF NOT EXISTS award_votes (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    poll_id UUID NOT NULL REFERENCES award_polls(id) ON DELETE CASCADE,
    nominee_id UUID NOT NULL REFERENCES award_nominees(id) ON DELETE CASCADE,
    voter_key VARCHAR(128) NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    UNIQUE(poll_id, voter_key)
  );

  -- Registered Fan Users (for verified Player Awards voting)
  CREATE TABLE IF NOT EXISTS fan_users (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    name VARCHAR(255) NOT NULL,
    email VARCHAR(255) UNIQUE NOT NULL,
    password_hash VARCHAR(255) NOT NULL,
    country VARCHAR(100),
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
  );
  CREATE INDEX IF NOT EXISTS idx_fan_users_email ON fan_users(LOWER(email));

  -- Upgrade award_votes with fan account linkage (safe if already exists)
  ALTER TABLE award_votes ADD COLUMN IF NOT EXISTS fan_user_id UUID REFERENCES fan_users(id) ON DELETE SET NULL;
  ALTER TABLE award_votes ADD COLUMN IF NOT EXISTS voter_name VARCHAR(255);
  ALTER TABLE award_votes ADD COLUMN IF NOT EXISTS voter_email VARCHAR(255);
  CREATE UNIQUE INDEX IF NOT EXISTS idx_award_votes_poll_email
    ON award_votes(poll_id, LOWER(voter_email)) WHERE voter_email IS NOT NULL;

  -- Global Football Data API Cache (saves API-Football quota)
  CREATE TABLE IF NOT EXISTS football_api_cache (
    cache_key VARCHAR(255) PRIMARY KEY,
    payload JSONB NOT NULL,
    expires_at TIMESTAMP WITH TIME ZONE NOT NULL,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
  );
  CREATE INDEX IF NOT EXISTS idx_football_api_cache_expires ON football_api_cache(expires_at);

  -- Video URL support for articles/interviews (Facebook embed, YouTube, Vimeo, or uploaded video)
  ALTER TABLE articles ADD COLUMN IF NOT EXISTS video_url TEXT;
`;

async function migrate() {
  console.log('DB Config:', {
    host: process.env.DB_HOST,
    port: process.env.DB_PORT,
    database: process.env.DB_NAME,
    user: process.env.DB_USER,
    passwordSet: !!process.env.DB_PASSWORD,
    passwordType: typeof process.env.DB_PASSWORD
  });
  const client = await pool.connect();
  try {
    console.log('Running database migrations...');
    await client.query(migration);
    console.log('✅ Migrations complete.');
  } catch (err) {
    console.error('Migration failed:', err);
    throw err;
  } finally {
    client.release();
    await pool.end();
  }
}

migrate().catch((err) => {
  console.error(err);
  process.exit(1);
});
