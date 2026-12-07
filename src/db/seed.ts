import dotenv from 'dotenv';
import { Pool } from 'pg';
import bcrypt from 'bcryptjs';

dotenv.config();

// Create pool after dotenv loads
const pool = new Pool({
  host: process.env.DB_HOST || 'localhost',
  port: parseInt(process.env.DB_PORT || '5432'),
  database: process.env.DB_NAME || 'jw9',
  user: process.env.DB_USER || 'postgres',
  password: process.env.DB_PASSWORD || '',
  max: 20,
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: 2000,
});

const UNSPLASH_FOOTBALL = [
  'https://images.unsplash.com/photo-1579952363873-27f3bade9f55?w=1200',
  'https://images.unsplash.com/photo-1522778119026-d647f0596c20?w=1200',
  'https://images.unsplash.com/photo-1575361204480-aadea25e6e68?w=1200',
  'https://images.unsplash.com/photo-1543326727-cf6c39e8f84c?w=1200',
  'https://images.unsplash.com/photo-1529900748604-07564a03e7a6?w=1200',
  'https://images.unsplash.com/photo-1560272564-c83b66b1ad12?w=1200',
  'https://images.unsplash.com/photo-1508098682722-e99c43a406b2?w=1200',
  'https://images.unsplash.com/photo-1486286701208-1d58e9338013?w=1200',
];

async function seed() {
  const client = await pool.connect();
  
  try {
    console.log('🌱 Starting database seed...');

    // 1. Create admin user
    const adminPassword = await bcrypt.hash('admin123', 12);
    await client.query(
      `INSERT INTO admin_users (email, password_hash, name, role)
       VALUES ($1, $2, $3, 'admin')
       ON CONFLICT (email) DO NOTHING`,
      ['admin@jw9.us', adminPassword, 'Admin User']
    );
    console.log('✅ Admin user created (email: admin@jw9.us, password: admin123)');

    // 2. Create authors
    const authors = [
      {
        name: 'Marcus Chen',
        slug: 'marcus-chen',
        role: 'Chief Football Correspondent',
        bio: 'Award-winning journalist covering European football for over 15 years. Former UEFA press officer.',
        avatar_url: 'https://i.pravatar.cc/150?img=12',
        credentials: 'UEFA A License, Sports Journalists Association Member',
      },
      {
        name: 'Sofia Rodriguez',
        slug: 'sofia-rodriguez',
        role: 'Americas Editor',
        bio: 'South American football expert based in Buenos Aires. Covers CONMEBOL competitions and player movements.',
        avatar_url: 'https://i.pravatar.cc/150?img=45',
        credentials: 'CONMEBOL Press Accreditation',
      },
      {
        name: 'James Mitchell',
        slug: 'james-mitchell',
        role: 'Tactical Analyst',
        bio: 'Former academy coach turned analyst. Specializes in tactical breakdowns and data-driven insights.',
        avatar_url: 'https://i.pravatar.cc/150?img=33',
        credentials: 'FA Level 3 Coach, Opta Analytics Certified',
      },
    ];

    const authorIds: string[] = [];
    for (const author of authors) {
      const result = await client.query(
        `INSERT INTO authors (name, slug, role, bio, avatar_url, credentials, social_links)
         VALUES ($1,$2,$3,$4,$5,$6,$7)
         ON CONFLICT (slug) DO UPDATE SET name = $1
         RETURNING id`,
        [author.name, author.slug, author.role, author.bio, author.avatar_url, author.credentials, JSON.stringify({ twitter: `https://twitter.com/${author.slug}` })]
      );
      authorIds.push(result.rows[0].id);
    }
    console.log(`✅ ${authors.length} authors created`);

    // 3. Create articles
    const articlesData = [
      {
        title: 'Real Madrid Complete Historic Champions League Comeback',
        slug: 'real-madrid-historic-comeback-ucl',
        excerpt: 'Los Blancos overturn 2-0 deficit to reach semifinals with stunning 3-2 aggregate victory.',
        content: '<p>In one of the most dramatic matches of the season, Real Madrid orchestrated a stunning comeback against Manchester City at the Santiago Bernabéu.</p>',
        category: 'NEWS',
        cover_image: UNSPLASH_FOOTBALL[0],
        image_caption: 'Real Madrid players celebrate their dramatic Champions League victory',
        image_credit: 'Getty Images',
        sources: JSON.stringify([
          { title: 'UEFA Match Report', url: 'https://uefa.com', publisher: 'UEFA' },
        ]),
        is_featured: true,
      },
      {
        title: 'Exclusive: Mbappé Opens Up About PSG Future',
        slug: 'mbappe-exclusive-psg-future',
        excerpt: 'The French superstar discusses contract negotiations and his ambitions in an exclusive JW9 interview.',
        content: '<p>In an exclusive sitdown with JW9, Kylian Mbappé addressed speculation surrounding his future at Paris Saint-Germain.</p>',
        category: 'INTERVIEWS',
        cover_image: UNSPLASH_FOOTBALL[1],
        image_caption: 'Kylian Mbappé speaking with JW9 at PSG training ground',
        image_credit: 'JW9 / Sarah Williams',
        sources: JSON.stringify([]),
        is_featured: true,
      },
      {
        title: 'Tactical Deep Dive: How Arsenal Pressing System Works',
        slug: 'arsenal-pressing-system-analysis',
        excerpt: 'Breaking down Mikel Arteta high-intensity defensive structure that has taken the Premier League by storm.',
        content: '<p>Arsenal transformation under Mikel Arteta has been built on a foundation of aggressive, coordinated pressing that disrupts opponents high up the pitch.</p>',
        category: 'ANALYSIS',
        cover_image: UNSPLASH_FOOTBALL[2],
        image_caption: 'Arsenal defensive shape during high press against Manchester United',
        image_credit: 'Opta Sports',
        sources: JSON.stringify([
          { title: 'Premier League Match Data', url: 'https://premierleague.com', publisher: 'Premier League' },
        ]),
        is_featured: false,
      },
      {
        title: 'Barcelona Confirm Signing of Brazilian Wonderkid',
        slug: 'barcelona-brazilian-wonderkid-signing',
        excerpt: 'The Catalan giants secure 18-year-old midfielder from Palmeiras for €40m.',
        content: '<p>FC Barcelona have officially announced the signing of Gabriel Santos from Palmeiras.</p>',
        category: 'NEWS',
        cover_image: UNSPLASH_FOOTBALL[3],
        image_caption: 'Gabriel Santos during his presentation at Camp Nou',
        image_credit: 'FC Barcelona',
        sources: JSON.stringify([]),
        is_featured: false,
      },
      {
        title: 'Inside the Dressing Room with Jürgen Klopp',
        slug: 'jurgen-klopp-dressing-room-interview',
        excerpt: 'Liverpool manager reveals his leadership philosophy and what drives his success.',
        content: '<p>Few managers in world football command the respect and affection of their players like Jürgen Klopp.</p>',
        category: 'INTERVIEWS',
        cover_image: UNSPLASH_FOOTBALL[4],
        image_caption: 'Jürgen Klopp at Anfield',
        image_credit: 'Liverpool FC',
        sources: JSON.stringify([]),
        is_featured: false,
      },
      {
        title: 'The Rise of African Football: A Statistical Analysis',
        slug: 'rise-of-african-football-analysis',
        excerpt: 'How African players are dominating Europe top leagues and what it means for the continent.',
        content: '<p>African footballers are having their most successful season in European competition.</p>',
        category: 'ANALYSIS',
        cover_image: UNSPLASH_FOOTBALL[5],
        image_caption: 'African players celebrating in the Premier League',
        image_credit: 'Getty Images',
        sources: JSON.stringify([]),
        is_featured: false,
      },
    ];

    for (let i = 0; i < articlesData.length; i++) {
      const article = articlesData[i];
      const authorId = authorIds[i % authorIds.length];
      
      await client.query(
        `INSERT INTO articles (title, slug, excerpt, content, category, cover_image, image_caption, image_credit, sources, author_id, is_featured, published_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11, NOW() - INTERVAL '${i} days')
         ON CONFLICT (slug) DO NOTHING`,
        [article.title, article.slug, article.excerpt, article.content, article.category, article.cover_image, article.image_caption, article.image_credit, article.sources, authorId, article.is_featured]
      );
    }
    console.log(`✅ ${articlesData.length} articles created`);

    // 4. Create events
    const events = [
      {
        title: 'JW9 World Cup Watch Party — New York',
        city: 'New York',
        venue: 'Madison Square Tavern',
        event_date: new Date(Date.now() + 15 * 24 * 60 * 60 * 1000).toISOString(),
        description: 'Join fellow football fans for the World Cup quarter-final match. Drinks, food, and expert commentary from JW9 journalists.',
        cover_image: UNSPLASH_FOOTBALL[6],
        external_link: 'https://eventbrite.com/jw9-nyc',
      },
      {
        title: 'Champions League Final Preview Panel',
        city: 'London',
        venue: 'The Football Hub',
        event_date: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString(),
        description: 'Live panel discussion with JW9 editors breaking down the Champions League final. Q&A session included.',
        cover_image: UNSPLASH_FOOTBALL[7],
        external_link: null,
      },
    ];

    for (const event of events) {
      await client.query(
        `INSERT INTO events (title, city, venue, event_date, description, cover_image, external_link)
         VALUES ($1,$2,$3,$4,$5,$6,$7)`,
        [event.title, event.city, event.venue, event.event_date, event.description, event.cover_image, event.external_link]
      );
    }
    console.log(`✅ ${events.length} events created`);

    // 5. Create products
    const products = [
      {
        name: 'JW9 Classic Jersey — Black',
        slug: 'jw9-classic-jersey-black',
        price: 79.99,
        stock: 50,
        images: [UNSPLASH_FOOTBALL[0]],
        category: 'Apparel',
        description: 'Premium quality jersey with JW9 logo. 100% cotton, available in all sizes.',
      },
      {
        name: 'JW9 Cap — Red',
        slug: 'jw9-cap-red',
        price: 29.99,
        stock: 100,
        images: [UNSPLASH_FOOTBALL[1]],
        category: 'Accessories',
        description: 'Snapback cap with embroidered JW9 logo.',
      },
    ];

    for (const product of products) {
      await client.query(
        `INSERT INTO products (name, slug, price, stock, images, category, description)
         VALUES ($1,$2,$3,$4,$5,$6,$7)
         ON CONFLICT (slug) DO NOTHING`,
        [product.name, product.slug, product.price, product.stock, product.images, product.category, product.description]
      );
    }
    console.log(`✅ ${products.length} products created`);

    // 6. Create press stats
    const stats = [
      { label: 'Monthly Readers', value: '750K+', subtext: 'Across web and mobile', display_order: 0 },
      { label: 'Global Reach', value: '95+', subtext: 'Countries represented', display_order: 1 },
      { label: 'Social Impressions', value: '3M+', subtext: 'Monthly across platforms', display_order: 2 },
      { label: 'Newsletter Subscribers', value: '62K', subtext: 'Weekly digest', display_order: 3 },
    ];

    for (const stat of stats) {
      await client.query(
        `INSERT INTO press_stats (label, value, subtext, display_order)
         VALUES ($1,$2,$3,$4)`,
        [stat.label, stat.value, stat.subtext, stat.display_order]
      );
    }
    console.log(`✅ ${stats.length} press stats created`);

    console.log('\n🎉 Database seeded successfully!');
    console.log('\n📝 Admin Login:');
    console.log('   Email: admin@jw9.us');
    console.log('   Password: admin123');
    
  } catch (err) {
    console.error('❌ Seed failed:', err);
    throw err;
  } finally {
    client.release();
    await pool.end();
  }
}

seed();
