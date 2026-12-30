import dotenv from 'dotenv';
import { Pool } from 'pg';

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
        port: parseInt(process.env.DB_PORT || '5432', 10),
        database: process.env.DB_NAME || 'jw9',
        user: process.env.DB_USER || 'postgres',
        ...(process.env.DB_PASSWORD && { password: process.env.DB_PASSWORD }),
      }
);

function daysFromNow(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return d.toISOString();
}

async function seedDemo() {
  const client = await pool.connect();
  const autoSeedOnce = process.env.AUTO_SEED_ONCE === 'true';

  try {
    await client.query(`
      CREATE TABLE IF NOT EXISTS seed_markers (
        key VARCHAR(100) PRIMARY KEY,
        applied_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
      )
    `);

    if (autoSeedOnce) {
      const check = await client.query('SELECT 1 FROM seed_markers WHERE key = $1', ['demo_v1']);
      if (check.rows.length > 0) {
        console.log('⏭️  One-time demo seed (demo_v1) already applied. Skipping.');
        return;
      }
    }

    console.log('🌱 Seeding JW9 demo data across all sections...');

    // 1. Authors (idempotent)
    const demoAuthors = [
      {
        name: 'Jerry Wolf Jean Louis',
        slug: 'jerry-wolf-jean-louis',
        role: 'Founder & Chief Editor — JW9 Sports',
        bio: 'Covering Haitian national teams, diaspora talents, and international football across CONCACAF and Europe.',
        avatar_url: 'https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?w=300&h=300&fit=crop',
        credentials: 'CONCACAF Accredited Journalist',
        social_links: { twitter: 'https://x.com/jw9sports', instagram: 'https://instagram.com/jw9sports' },
      },
      {
        name: 'Marc-Antoine Pierre',
        slug: 'marc-antoine-pierre',
        role: 'Senior Tactical Analyst',
        bio: 'Tactical breakdowns, match reports, and pressing metrics covering Haitian and European football.',
        avatar_url: 'https://images.unsplash.com/photo-1500648767791-00dcc994a43e?w=300&h=300&fit=crop',
        credentials: 'UEFA B Coaching License · Football Analyst',
        social_links: { twitter: 'https://x.com/jw9sports' },
      },
      {
        name: 'Nadia Jean-Baptiste',
        slug: 'nadia-jean-baptiste',
        role: 'International & Features Correspondent',
        bio: 'Long-form football history, exclusive player interviews, and women’s football storytelling.',
        avatar_url: 'https://images.unsplash.com/photo-1531123897727-8f129e1688ce?w=300&h=300&fit=crop',
        credentials: 'Sports Broadcaster & Historian',
        social_links: { instagram: 'https://instagram.com/jw9sports' },
      },
    ];

    for (const a of demoAuthors) {
      await client.query(
        `INSERT INTO authors (name, slug, role, bio, avatar_url, credentials, social_links)
         VALUES ($1,$2,$3,$4,$5,$6,$7)
         ON CONFLICT (slug) DO NOTHING`,
        [a.name, a.slug, a.role, a.bio, a.avatar_url, a.credentials, JSON.stringify(a.social_links)]
      );
    }

    const authorRows = await client.query<{ id: string; slug: string }>('SELECT id, slug FROM authors');
    const authorBySlug = new Map(authorRows.rows.map((r) => [r.slug, r.id]));
    const fallbackAuthor = authorRows.rows[0]?.id;
    const jerryId = authorBySlug.get('jerry-wolf-jean-louis') || fallbackAuthor;
    const marcId = authorBySlug.get('marc-antoine-pierre') || fallbackAuthor;
    const nadiaId = authorBySlug.get('nadia-jean-baptiste') || fallbackAuthor;

    // 2. Articles for Interviews, Analysis, and History
    const demoArticles: Array<{
      title: string;
      slug: string;
      excerpt: string | null;
      content: string;
      category: string;
      section: string;
      subsection: string | null;
      status: string;
      cover_image: string | null;
      video_url?: string | null;
      image_caption: string | null;
      image_credit: string | null;
      author_id: string;
      is_featured: boolean;
      tags: string[];
      language: string;
      published_at: string;
    }> = [
      // INTERVIEWS
      {
        title: 'Yon ti mo ankourajman 🔥🇭🇹',
        slug: 'yon-ti-mo-ankourajman-jerrynho',
        excerpt:
          'Jerrynho te pase bay jwè yo vizit ak anpil motivasyon. Li fè yo konnen li fyè de tout ekip la, kèlkeswa rezilta a.\nTravay la, detèminasyon an ak lanmou pou drapo a se sa ki pi enpòtan! 💪🏽🇭🇹\nAnn kenbe tèt — ansanm nou fò !',
        content:
          'Jerrynho te pase bay jwè yo vizit ak anpil motivasyon. Li fè yo konnen li fyè de tout ekip la, kèlkeswa rezilta a.\nTravay la, detèminasyon an ak lanmou pou drapo a se sa ki pi enpòtan! 💪🏽🇭🇹\nAnn kenbe tèt — ansanm nou fò !',
        category: 'INTERVIEWS',
        section: 'interviews',
        subsection: null,
        status: 'published',
        cover_image: null,
        video_url:
          'https://www.facebook.com/plugins/video.php?height=314&href=https%3A%2F%2Fwww.facebook.com%2Freel%2F854851320463687%2F&show_text=false&width=560&t=0',
        image_caption: null,
        image_credit: null,
        author_id: jerryId,
        is_featured: true,
        tags: ['jw9sports', 'interviews', 'grenadye'],
        language: 'ht',
        published_at: daysFromNow(0),
      },
      {
        title: 'Exclusive: Duckens Nazon on Leading the Grenadye Toward the 2026 World Cup',
        slug: 'exclusive-duckens-nazon-leading-grenadye-2026-world-cup',
        excerpt: 'Haiti’s talismanic forward opens up about mentality, squad unity, and what qualifying for 2026 means for millions of Haitians.',
        content:
          '<p>Sitting down with JW9 Sports after an intense training camp, Duckens Nazon reflects on a decade wearing the Grenadye shirt.</p><h2>A Generation Ready to Deliver</h2><p>"Every time we step onto the pitch, we play for our families and for every neighborhood in Port-au-Prince, Cap-Haïtien, and the diaspora," Nazon tells JW9.</p><blockquote>"We don’t just want to compete in CONCACAF anymore—we want to dictate games and earn our place on the biggest stage."</blockquote><p>With young talent emerging across France, Belgium, and MLS, the striker believes this squad has the depth to go the distance.</p>',
        category: 'INTERVIEWS',
        section: 'interviews',
        subsection: null,
        status: 'published',
        cover_image: null,
        image_caption: null,
        image_credit: null,
        author_id: jerryId,
        is_featured: true,
        tags: ['jw9sports', 'interviews', 'exclusive', 'grenadye', 'world-cup'],
        language: 'en',
        published_at: daysFromNow(-1),
      },
      {
        title: 'Melchie Dumornay: Inside Her Rapid Rise in European Women’s Football',
        slug: 'melchie-dumornay-inside-rapid-rise-european-football',
        excerpt: 'From Mirebalais pitches to UEFA Women’s Champions League nights, Corventina shares how she stays grounded at the top.',
        content:
          '<p>Few players in world football carry the effortless composure of Melchie Dumornay. Speaking exclusively to JW9, the Haitian midfielder breaks down her transition to Europe’s elite stage.</p><h3>Never Forgetting Home</h3><p>"Everything I learned about creativity and bravery with the ball started on dusty fields back home," she says with a smile.</p>',
        category: 'INTERVIEWS',
        section: 'interviews',
        subsection: null,
        status: 'published',
        cover_image: null,
        image_caption: null,
        image_credit: null,
        author_id: nadiaId,
        is_featured: false,
        tags: ['jw9sports', 'interviews', 'grenadyez', 'exclusive'],
        language: 'en',
        published_at: daysFromNow(-3),
      },
      {
        title: 'One-on-One: How Diaspora Academies Are Scouting the Next Wave of Haitian Midfielders',
        slug: 'one-on-one-diaspora-academies-scouting-haitian-midfielders',
        excerpt: 'Youth academy director Jean-Luc Desir explains how structured video scouting is opening doors for teenagers.',
        content:
          '<p>Modern recruitment is no longer limited to metropolitan stadiums. With digital player profiles and highlight reels, scouts are tracking U-19 talent across Haiti, Florida, and Montreal.</p><p>"When a player puts together clean footage, verified stats, and a clear career history, clubs take notice within days," Desir tells JW9.</p>',
        category: 'INTERVIEWS',
        section: 'interviews',
        subsection: null,
        status: 'published',
        cover_image: null,
        image_caption: null,
        image_credit: null,
        author_id: jerryId,
        is_featured: false,
        tags: ['jw9sports', 'interviews', 'youth', 'academy'],
        language: 'en',
        published_at: daysFromNow(-6),
      },
      {
        title: 'Draft Q&A: Former National Team Goalkeeper on Preparing for Knockout Penalties',
        slug: 'draft-qa-former-goalkeeper-knockout-penalties',
        excerpt: 'Unpublished interview notes on goalkeeper preparation and shot-stopping psychology.',
        content: '<p>Draft transcript awaiting final quote verification before publishing live.</p>',
        category: 'INTERVIEWS',
        section: 'interviews',
        subsection: null,
        status: 'draft',
        cover_image: null,
        image_caption: null,
        image_credit: null,
        author_id: nadiaId,
        is_featured: false,
        tags: ['jw9sports', 'interviews'],
        language: 'en',
        published_at: daysFromNow(-2),
      },

      // ANALYSIS — match-reports, tactical, opinion
      {
        title: 'Match Report: Haiti 3–1 Jamaica — Relentless Transitions Seal Statement Victory',
        slug: 'match-report-haiti-3-1-jamaica-statement-victory',
        excerpt: 'Sharp vertical passing and clinical finishing in the second half gave the Grenadye a commanding derby triumph.',
        content:
          '<p>Haiti delivered one of their sharpest collective performances of the year, punishing Jamaica on the break with three sweeping counterattacks.</p><h2>Key Turning Point</h2><p>In the 54th minute, a high turnover forced by the midfield double pivot unlocked the right half-space and set up the decisive second goal.</p>',
        category: 'ANALYSIS',
        section: 'analysis',
        subsection: 'match-reports',
        status: 'published',
        cover_image: 'https://images.unsplash.com/photo-1575361204480-aadea25e6e68?w=1200&h=700&fit=crop',
        image_caption: 'Stadium crowd celebrating a decisive goal',
        image_credit: 'JW9 Matchdesk',
        author_id: marcId,
        is_featured: true,
        tags: ['jw9sports', 'analysis', 'match-reports', 'grenadye'],
        language: 'en',
        published_at: daysFromNow(-1),
      },
      {
        title: 'Match Report: Barcelona Edge Tight El Clásico Thriller Behind Midfield Control',
        slug: 'match-report-barcelona-edge-el-clasico-midfield-control',
        excerpt: 'Sustained possession and relentless counter-pressing tilted La Liga’s marquee fixture.',
        content:
          '<p>Barcelona controlled 61% of the ball and restricted transitions through central zones, walking away with three crucial points in the title race.</p>',
        category: 'ANALYSIS',
        section: 'analysis',
        subsection: 'match-reports',
        status: 'published',
        cover_image: 'https://images.unsplash.com/photo-1522778119026-d647f0596c20?w=1200&h=700&fit=crop',
        image_caption: 'Floodlit European stadium pitch',
        image_credit: 'JW9 Matchdesk',
        author_id: marcId,
        is_featured: false,
        tags: ['jw9sports', 'analysis', 'match-reports', 'laliga'],
        language: 'en',
        published_at: daysFromNow(-4),
      },
      {
        title: 'Tactical Breakdown: How a 4-2-3-1 High Press Maximizes Haiti’s Wing Speed',
        slug: 'tactical-breakdown-4-2-3-1-high-press-haiti-wing-speed',
        excerpt: 'Examining pressing traps, full-back overlaps, and spacing between the lines in CONCACAF fixtures.',
        content:
          '<p>Modern international football rewards compact out-of-possession shapes that spring forward in under six seconds.</p><h2>Pressing Triggers</h2><p>By funneling opposing center-backs toward the touchline, Haiti’s inverted wingers win possession high enough to attack disorganized back fours immediately.</p>',
        category: 'ANALYSIS',
        section: 'analysis',
        subsection: 'tactical',
        status: 'published',
        cover_image: 'https://images.unsplash.com/photo-1431324155629-1a6deb1dec8d?w=1200&h=700&fit=crop',
        image_caption: 'Tactical pitch geometry and spacing',
        image_credit: 'JW9 Tactical Lab',
        author_id: marcId,
        is_featured: false,
        tags: ['jw9sports', 'analysis', 'tactical', 'formations'],
        language: 'en',
        published_at: daysFromNow(-2),
      },
      {
        title: 'Tactical Deep Dive: Why Inverted Full-Backs Are Reshaping the Champions League',
        slug: 'tactical-deep-dive-inverted-full-backs-champions-league',
        excerpt: 'Numerical superiority in midfield has become Europe’s defining tactical battleground.',
        content:
          '<p>From Manchester to Madrid, managers are tucking full-backs alongside the holding midfielder to form a 3-2 rest-defense structure against fast counters.</p>',
        category: 'ANALYSIS',
        section: 'analysis',
        subsection: 'tactical',
        status: 'published',
        cover_image: 'https://images.unsplash.com/photo-1579952363873-27f3bade9f55?w=1200&h=700&fit=crop',
        image_caption: 'Ball control in midfield zones',
        image_credit: 'JW9 Tactical Lab',
        author_id: marcId,
        is_featured: false,
        tags: ['jw9sports', 'analysis', 'tactical', 'ucl'],
        language: 'en',
        published_at: daysFromNow(-7),
      },
      {
        title: 'Opinion: Why Investing in Youth Scouting Platforms Is Essential for Caribbean Football',
        slug: 'opinion-investing-youth-scouting-platforms-caribbean-football',
        excerpt: 'Talent has never been missing in Haiti—structured visibility and verified player data are the missing link.',
        content:
          '<p>Across Haiti and the wider Caribbean, thousands of gifted 16-to-21-year-olds play without a single verified scouting profile.</p><blockquote>"Visibility turns raw neighborhood talent into professional opportunity."</blockquote><p>Building open, verified player directories gives every ambitious footballer a fair shot in front of international recruiters.</p>',
        category: 'ANALYSIS',
        section: 'analysis',
        subsection: 'opinion',
        status: 'published',
        cover_image: 'https://images.unsplash.com/photo-1489944440615-453fc2b6a9a9?w=1200&h=700&fit=crop',
        image_caption: 'Evening stadium lights',
        image_credit: 'JW9 Editorial',
        author_id: jerryId,
        is_featured: false,
        tags: ['jw9sports', 'analysis', 'opinion', 'editorial'],
        language: 'en',
        published_at: daysFromNow(-5),
      },
      {
        title: 'Draft Tactical Notes: Set-Piece Routines Ahead of Gold Cup',
        slug: 'draft-tactical-notes-set-piece-routines-gold-cup',
        excerpt: 'Draft analysis on near-post corner routines and zonal marking adjustments.',
        content: '<p>Working draft with diagrams pending final review.</p>',
        category: 'ANALYSIS',
        section: 'analysis',
        subsection: 'tactical',
        status: 'draft',
        cover_image: 'https://images.unsplash.com/photo-1518091043644-c1d4457512c6?w=1200&h=700&fit=crop',
        image_caption: 'Corner flag preparation',
        image_credit: 'JW9 Tactical Lab',
        author_id: marcId,
        is_featured: false,
        tags: ['jw9sports', 'analysis', 'tactical'],
        language: 'en',
        published_at: daysFromNow(-1),
      },

      // HISTORY — archives, legends, documentaries
      {
        title: 'Munich 1974: The Afternoon Haiti Shocked Italy and Broke Dino Zoff’s Record',
        slug: 'munich-1974-afternoon-haiti-shocked-italy-dino-zoff',
        excerpt: 'Rewinding to June 15, 1974, when Emmanuel Sanon raced clear at the Olympiastadion and stunned world football.',
        content:
          '<p>Dino Zoff had gone 1,142 consecutive minutes without conceding an international goal. Then came Emmanuel "Manno" Sanon in Munich.</p><h2>A Goal Heard Around the World</h2><p>Latching onto a razor-sharp through ball from Philippe Vorbe, Sanon rounded Zoff and rolled the ball into an empty net, handing Haiti a 1–0 lead over the Azzurri and etching Haitian football into World Cup immortality.</p>',
        category: 'NEWS',
        section: 'history',
        subsection: 'archives',
        status: 'published',
        cover_image: 'https://images.unsplash.com/photo-1556056504-5c7696c4c28d?w=1200&h=700&fit=crop',
        image_caption: 'Classic World Cup stadium atmosphere',
        image_credit: 'JW9 Historical Archives',
        author_id: nadiaId,
        is_featured: true,
        tags: ['jw9sports', 'history', 'archives', '1974'],
        language: 'en',
        published_at: daysFromNow(-2),
      },
      {
        title: 'Archive Vault: Violette AC’s Historic 1984 CONCACAF Champions’ Cup Triumph',
        slug: 'archive-vault-violette-ac-1984-concacaf-champions-cup',
        excerpt: 'Remembering the golden era of Port-au-Prince club football on the continental stage.',
        content:
          '<p>Long before modern club competitions expanded, Violette AC carried the Haitian flag to the summit of CONCACAF club football in 1984.</p>',
        category: 'NEWS',
        section: 'history',
        subsection: 'archives',
        status: 'published',
        cover_image: 'https://images.unsplash.com/photo-1522778526097-ce0a22ceb253?w=1200&h=700&fit=crop',
        image_caption: 'Historic football matchday memories',
        image_credit: 'JW9 Historical Archives',
        author_id: nadiaId,
        is_featured: false,
        tags: ['jw9sports', 'history', 'archives', 'championship'],
        language: 'en',
        published_at: daysFromNow(-9),
      },
      {
        title: 'Football Legends: Emmanuel "Manno" Sanon — The Eternal Icon of Haitian Football',
        slug: 'football-legends-emmanuel-manno-sanon-eternal-icon',
        excerpt: 'Celebrating the pace, grace, and enduring legacy of Haiti’s all-time greatest forward.',
        content:
          '<p>From Don Bosco FC to Beerschot in Belgium and the 1974 FIFA World Cup, Manno Sanon inspired generations of Haitian strikers to dream without boundaries.</p>',
        category: 'NEWS',
        section: 'history',
        subsection: 'legends',
        status: 'published',
        cover_image: 'https://images.unsplash.com/photo-1560272564-c83b66b1ad12?w=1200&h=700&fit=crop',
        image_caption: 'Tribute to football legends',
        image_credit: 'JW9 Heritage Desk',
        author_id: nadiaId,
        is_featured: false,
        tags: ['jw9sports', 'history', 'legends', '1974'],
        language: 'en',
        published_at: daysFromNow(-4),
      },
      {
        title: 'Football Legends: Philippe Vorbe — The Maestro Behind Haiti’s Golden Generation',
        slug: 'football-legends-philippe-vorbe-maestro-golden-generation',
        excerpt: 'Vision, leadership, and the unforgettable assist that sparked football history in 1974.',
        content:
          '<p>Midfield elegance defined Philippe Vorbe’s career. His intelligence and composure turned Haiti into CONCACAF champions in 1973.</p>',
        category: 'NEWS',
        section: 'history',
        subsection: 'legends',
        status: 'published',
        cover_image: 'https://images.unsplash.com/photo-1511886929837-354d827aae26?w=1200&h=700&fit=crop',
        image_caption: 'Midfield mastery across eras',
        image_credit: 'JW9 Heritage Desk',
        author_id: jerryId,
        is_featured: false,
        tags: ['jw9sports', 'history', 'legends'],
        language: 'en',
        published_at: daysFromNow(-11),
      },
      {
        title: 'Documentary Feature: One Game, One City — Street Football Culture in Port-au-Prince & Miami',
        slug: 'documentary-one-game-one-city-street-football-culture',
        excerpt: 'A visual journey exploring how small-sided street games shape Haiti’s unmistakable technical flair.',
        content:
          '<p>Before the academies and stadium floodlights, Haitian football lives on concrete courts, beachfront pitches, and neighborhood tournaments from Carrefour to Little Haiti.</p>',
        category: 'NEWS',
        section: 'history',
        subsection: 'documentaries',
        status: 'published',
        cover_image: 'https://images.unsplash.com/photo-1517927033932-b3d18e61fb3a?w=1200&h=700&fit=crop',
        image_caption: 'Street football at golden hour',
        image_credit: 'JW9 Documentary Unit',
        author_id: nadiaId,
        is_featured: false,
        tags: ['jw9sports', 'history', 'documentaries', 'culture'],
        language: 'en',
        published_at: daysFromNow(-6),
      },
      {
        title: 'Documentary: The Road to Auckland — How the Grenadyèz Reached Their First Women’s World Cup',
        slug: 'documentary-road-to-auckland-grenadyez-womens-world-cup',
        excerpt: 'Behind the resilience, sacrifice, and historic playoff victory that booked Haiti’s ticket to 2023.',
        content:
          '<p>Against all odds, the Grenadyèz captivated the globe in 2023—standing toe-to-toe with England and inspiring young girls across Haiti.</p>',
        category: 'NEWS',
        section: 'history',
        subsection: 'documentaries',
        status: 'published',
        cover_image: 'https://images.unsplash.com/photo-1543326727-cf6c39e8f84c?w=1200&h=700&fit=crop',
        image_caption: 'Historic women’s football celebration',
        image_credit: 'JW9 Documentary Unit',
        author_id: nadiaId,
        is_featured: false,
        tags: ['jw9sports', 'history', 'documentaries', 'grenadyez'],
        language: 'en',
        published_at: daysFromNow(-12),
      },
      {
        title: 'Draft Archive: 1973 CONCACAF Championship Full Squad Profiles',
        slug: 'draft-archive-1973-concacaf-championship-squad',
        excerpt: 'Draft research dossier on the 1973 title-winning squad.',
        content: '<p>Compiling verified appearances and photos for the 1973 roster.</p>',
        category: 'NEWS',
        section: 'history',
        subsection: 'archives',
        status: 'draft',
        cover_image: null,
        image_caption: null,
        image_credit: null,
        author_id: nadiaId,
        is_featured: false,
        tags: ['jw9sports', 'history', 'archives'],
        language: 'en',
        published_at: daysFromNow(-3),
      },
    ];

    for (const a of demoArticles) {
      await client.query(
        `INSERT INTO articles
          (title, slug, excerpt, content, category, section, subsection, status,
           cover_image, video_url, image_caption, image_credit, author_id, is_featured, tags, language, published_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17)
         ON CONFLICT (slug) DO NOTHING`,
        [
          a.title, a.slug, a.excerpt, a.content, a.category, a.section, a.subsection, a.status,
          a.cover_image, a.video_url ?? null, a.image_caption, a.image_credit, a.author_id, a.is_featured, a.tags, a.language, a.published_at,
        ]
      );
    }

    // 3. Events (all 3 categories + upcoming, past, draft)
    const existingEvents = await client.query<{ title: string }>('SELECT title FROM events');
    const existingEventTitles = new Set(existingEvents.rows.map((r) => r.title));

    const demoEvents = [
      {
        title: 'JW9 Miami Watch Party: Haiti vs Jamaica Qualifier',
        city: 'Miami, FL',
        venue: 'Little Haiti Cultural Complex',
        event_date: daysFromNow(14),
        category: 'watch-parties',
        status: 'published',
        description: 'Big-screen live screening, live DJ, Haitian street food, jersey giveaways, and post-match analysis with JW9 Sports hosts.',
        cover_image: 'https://images.unsplash.com/photo-1574629810360-7efbbe195018?w=1000&h=600&fit=crop',
        external_link: 'https://jw9.us/events',
      },
      {
        title: 'Montreal Grenadye Matchday Watch Party',
        city: 'Montreal, QC',
        venue: 'Complexe Sportif Saint-Michel',
        event_date: daysFromNow(28),
        category: 'watch-parties',
        status: 'published',
        description: 'Gather with the Montreal Haitian football community for live match coverage and supporter chants.',
        cover_image: 'https://images.unsplash.com/photo-1522778119026-d647f0596c20?w=1000&h=600&fit=crop',
        external_link: 'https://jw9.us/events',
      },
      {
        title: 'Behind-the-Scenes Stadium Tour: Chase Stadium Matchday Experience',
        city: 'Fort Lauderdale, FL',
        venue: 'Chase Stadium',
        event_date: daysFromNow(21),
        category: 'stadium-tours',
        status: 'published',
        description: 'Guided pitch-side walk, press box access, and photography workshop hosted by JW9 Media.',
        cover_image: 'https://images.unsplash.com/photo-1556056504-5c7696c4c28d?w=1000&h=600&fit=crop',
        external_link: 'https://jw9.us/events',
      },
      {
        title: 'European Football Heritage Tour: Paris Matchday & Stadium Visit',
        city: 'Paris, France',
        venue: 'Parc des Princes District',
        event_date: daysFromNow(45),
        category: 'stadium-tours',
        status: 'published',
        description: 'Meet Haitian players based in France and explore iconic Parisian football venues with JW9 correspondents.',
        cover_image: 'https://images.unsplash.com/photo-1489944440615-453fc2b6a9a9?w=1000&h=600&fit=crop',
        external_link: null,
      },
      {
        title: 'JW9 Live Panel: Building Pathways for Haitian Youth Talent',
        city: 'New York, NY',
        venue: 'Brooklyn Football Hub',
        event_date: daysFromNow(35),
        category: 'general',
        status: 'published',
        description: 'Scouts, former internationals, and academy coaches discuss college and European recruitment.',
        cover_image: 'https://images.unsplash.com/photo-1526232761682-d26e03ac148e?w=1000&h=600&fit=crop',
        external_link: 'https://jw9.us/events',
      },
      {
        title: 'Champions League Final Supporter Night (Past Recap)',
        city: 'Miami, FL',
        venue: 'Wynwood Pitch Lounge',
        event_date: daysFromNow(-20),
        category: 'watch-parties',
        status: 'published',
        description: 'Over 400 fans joined JW9 Sports for an unforgettable night of football.',
        cover_image: null,
        external_link: null,
      },
      {
        title: 'Draft Event: Summer Youth Combine & Scouting Showcase',
        city: 'Orlando, FL',
        venue: 'Central Florida Sports Complex',
        event_date: daysFromNow(60),
        category: 'general',
        status: 'draft',
        description: 'Draft schedule for upcoming U-20 scouting showcase.',
        cover_image: null,
        external_link: null,
      },
    ];

    for (const ev of demoEvents) {
      if (!existingEventTitles.has(ev.title)) {
        await client.query(
          `INSERT INTO events (title, city, venue, event_date, category, status, description, cover_image, external_link)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
          [ev.title, ev.city, ev.venue, ev.event_date, ev.category, ev.status, ev.description, ev.cover_image, ev.external_link]
        );
      }
    }

    // 4. Shop Products (all 5 categories + featured, low-stock, sold-out, draft)
    const demoProducts = [
      {
        name: 'JW9 Grenadye Heritage Home Jersey 2026',
        slug: 'jw9-grenadye-heritage-home-jersey-2026',
        price: 74.99,
        stock: 35,
        category: 'jerseys',
        status: 'published',
        is_featured: true,
        images: ['https://images.unsplash.com/photo-1580087256394-dc596e1c8f4f?w=900&h=1200&fit=crop'],
        description: 'Breathable match-grade royal blue & crimson supporter jersey inspired by Haiti’s proud football heritage.',
      },
      {
        name: 'JW9 1974 Munich Retro Edition Shirt',
        slug: 'jw9-1974-munich-retro-edition-shirt',
        price: 68.00,
        stock: 4,
        category: 'jerseys',
        status: 'published',
        is_featured: true,
        images: ['https://images.unsplash.com/photo-1522778119026-d647f0596c20?w=900&h=1200&fit=crop'],
        description: 'Limited-run tribute jersey honoring Haiti’s iconic 1974 World Cup squad. Low stock remaining.',
      },
      {
        name: 'JW9 "One Game · One City" Heavyweight Hoodie',
        slug: 'jw9-one-game-one-city-heavyweight-hoodie',
        price: 89.00,
        stock: 22,
        category: 'streetwear',
        status: 'published',
        is_featured: true,
        images: ['https://images.unsplash.com/photo-1556821840-3a63f95609a7?w=900&h=1200&fit=crop'],
        description: '420 GSM matte-black cotton hoodie with embroidered JW9 crest on the chest and back print.',
      },
      {
        name: 'JW9 Matchday Oversized Graphic Tee (Draft)',
        slug: 'jw9-matchday-oversized-graphic-tee',
        price: 38.00,
        stock: 50,
        category: 'streetwear',
        status: 'draft',
        is_featured: false,
        images: ['https://images.unsplash.com/photo-1521572163474-6864f9cf17ab?w=900&h=1200&fit=crop'],
        description: 'Upcoming summer drop streetwear tee.',
      },
      {
        name: 'JW9 Supporter Jacquard Knit Scarf',
        slug: 'jw9-supporter-jacquard-knit-scarf',
        price: 29.99,
        stock: 40,
        category: 'accessories',
        status: 'published',
        is_featured: false,
        images: ['https://images.unsplash.com/photo-1517466787929-bc90951d0974?w=900&h=1200&fit=crop'],
        description: 'Double-sided knitted supporter scarf in red, blue, and obsidian black.',
      },
      {
        name: 'JW9 Press Corps Cap — Matte Black',
        slug: 'jw9-press-corps-cap-matte-black',
        price: 28.00,
        stock: 0,
        category: 'accessories',
        status: 'published',
        is_featured: false,
        images: ['https://images.unsplash.com/photo-1521369909029-2afed882baee?w=900&h=1200&fit=crop'],
        description: 'Structured 6-panel cap with red JW9 embroidery. Currently sold out—restocking soon.',
      },
      {
        name: 'JW9 Street Futsal Turf Trainers',
        slug: 'jw9-street-futsal-turf-trainers',
        price: 115.00,
        stock: 14,
        category: 'footwear',
        status: 'published',
        is_featured: false,
        images: ['https://images.unsplash.com/photo-1542291026-7eec264c27ff?w=900&h=1200&fit=crop'],
        description: 'Low-profile rubber traction turf shoes engineered for tight small-sided street football.',
      },
      {
        name: 'JW9 Pro Technical Training Top',
        slug: 'jw9-pro-technical-training-top',
        price: 54.00,
        stock: 19,
        category: 'training',
        status: 'published',
        is_featured: false,
        images: ['https://images.unsplash.com/photo-1574629810360-7efbbe195018?w=900&h=1200&fit=crop'],
        description: 'Lightweight sweat-wicking quarter-zip training jersey for daily sessions.',
      },
    ];

    for (const p of demoProducts) {
      await client.query(
        `INSERT INTO products (name, slug, price, stock, images, category, status, is_featured, description)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
         ON CONFLICT (slug) DO NOTHING`,
        [p.name, p.slug, p.price, p.stock, p.images, p.category, p.status, p.is_featured, p.description]
      );
    }

    // 5. Players Directory (5 approved, 2 pending review, 1 rejected — all 4 position groups)
    const demoPlayers = [
      {
        full_name: 'Jean-Marc Pierre',
        slug: 'jean-marc-pierre',
        email: 'jeanmarc.pierre@example.com',
        phone: '+1 (305) 555-0192',
        date_of_birth: '2003-04-18',
        nationality: 'Haiti',
        city: 'Miami',
        country: 'USA',
        address: 'NE 2nd Ave, Little Haiti, Miami',
        photo_url: 'https://images.unsplash.com/photo-1506794778202-cad84cf45f1d?w=600&h=750&fit=crop',
        cover_image: 'https://images.unsplash.com/photo-1574629810360-7efbbe195018?w=1200&h=600&fit=crop',
        position: 'Striker (ST)',
        position_group: 'forward',
        secondary_position: 'Left Winger (LW)',
        current_club: 'Miami United FC',
        league_level: 'NPSL / Semi-Pro',
        jersey_number: 9,
        preferred_foot: 'right',
        height_cm: 183,
        weight_kg: 77,
        bio: 'Explosive central striker with sharp off-the-ball movement, strong hold-up play, and clinical finishing inside the box. Comfortable drifting into the left channel to attack full-backs 1v1.',
        stats: { season: '2025/26', matches: 26, goals: 19, assists: 7, clean_sheets: 0 },
        career_path: [
          { club: 'Violette AC U-20', years: '2021–2023', league: 'Haiti Youth Championship', role: 'Top Scorer' },
          { club: 'Miami Dade College', years: '2023–2024', league: 'NJCAA Div I', role: 'All-Conference Forward' },
        ],
        highlight_videos: [
          { title: '2025/26 Season Goals & Pressing Highlights', url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ' },
        ],
        social_links: { instagram: 'https://instagram.com/jw9sports', youtube: 'https://youtube.com' },
        show_contact_public: true,
        status: 'approved',
        is_featured: true,
        admin_notes: 'Verified club roster and highlight footage.',
      },
      {
        full_name: 'Kervens Belizaire',
        slug: 'kervens-belizaire',
        email: 'kervens.b@example.com',
        phone: '+509 3700-1142',
        date_of_birth: '2004-09-11',
        nationality: 'Haiti',
        city: 'Port-au-Prince',
        country: 'Haiti',
        address: 'Pétion-Ville, Port-au-Prince',
        photo_url: 'https://images.unsplash.com/photo-1539571696357-5a69c17a67c6?w=600&h=750&fit=crop',
        cover_image: 'https://images.unsplash.com/photo-1522778119026-d647f0596c20?w=1200&h=600&fit=crop',
        position: 'Attacking Midfielder (CAM)',
        position_group: 'midfielder',
        secondary_position: 'Central Midfielder (CM)',
        current_club: 'Violette AC',
        league_level: 'Ligue Haïtienne de Football',
        jersey_number: 10,
        preferred_foot: 'left',
        height_cm: 176,
        weight_kg: 70,
        bio: 'Creative left-footed playmaker who thrives between the lines. Known for line-breaking through balls, dead-ball delivery, and high press resistance.',
        stats: { season: '2025/26', matches: 24, goals: 8, assists: 14, clean_sheets: 0 },
        career_path: [
          { club: 'Don Bosco FC Academy', years: '2019–2022', league: 'Youth Academy', role: 'Captain' },
          { club: 'Violette AC', years: '2022–Present', league: 'LHF First Division', role: 'Starting #10' },
        ],
        highlight_videos: [
          { title: 'Kervens Belizaire — Vision & Assists Reel', url: 'https://www.youtube.com/watch?v=aqz-KE-bpKQ' },
        ],
        social_links: { instagram: 'https://instagram.com/jw9sports', transfermarkt: 'https://www.transfermarkt.com' },
        show_contact_public: false,
        status: 'approved',
        is_featured: true,
        admin_notes: 'Recommended by LHF coaching staff.',
      },
      {
        full_name: 'Stephane Jean-Louis',
        slug: 'stephane-jean-louis',
        email: 'stephane.jl@example.com',
        phone: '+33 6 12 34 56 78',
        date_of_birth: '2001-11-27',
        nationality: 'Haiti',
        city: 'Lyon',
        country: 'France',
        address: 'Lyon, France',
        photo_url: 'https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?w=600&h=750&fit=crop',
        cover_image: null,
        position: 'Center Back (CB)',
        position_group: 'defender',
        secondary_position: 'Defensive Midfielder (CDM)',
        current_club: 'AS Saint-Priest',
        league_level: 'National 2 (France)',
        jersey_number: 4,
        preferred_foot: 'right',
        height_cm: 189,
        weight_kg: 83,
        bio: 'Commanding ball-playing center back dominant in aerial duels with calm progression from the backline.',
        stats: { season: '2025/26', matches: 28, goals: 3, assists: 2, clean_sheets: 13 },
        career_path: [
          { club: 'FC Villefranche B', years: '2020–2023', league: 'National 3', role: 'Starter' },
        ],
        highlight_videos: [],
        social_links: { instagram: 'https://instagram.com/jw9sports' },
        show_contact_public: false,
        status: 'approved',
        is_featured: false,
        admin_notes: null,
      },
      {
        full_name: 'Woodson Joseph',
        slug: 'woodson-joseph',
        email: 'woodson.gk@example.com',
        phone: '+1 (514) 555-0148',
        date_of_birth: '2002-06-05',
        nationality: 'Haiti',
        city: 'Montreal',
        country: 'Canada',
        address: 'Montreal, QC',
        photo_url: 'https://images.unsplash.com/photo-1500648767791-00dcc994a43e?w=600&h=750&fit=crop',
        cover_image: null,
        position: 'Goalkeeper (GK)',
        position_group: 'goalkeeper',
        secondary_position: null,
        current_club: 'CS Saint-Laurent',
        league_level: 'Ligue1 Québec',
        jersey_number: 1,
        preferred_foot: 'both',
        height_cm: 192,
        weight_kg: 86,
        bio: 'Agile sweeper-keeper comfortable playing out with both feet, quick reflexes in 1v1 situations, and strong box command on crosses.',
        stats: { season: '2025/26', matches: 22, goals: 0, assists: 1, clean_sheets: 11 },
        career_path: [
          { club: 'CF Montréal Academy', years: '2018–2021', league: 'MLS Next', role: 'Youth GK' },
        ],
        highlight_videos: [],
        social_links: { instagram: 'https://instagram.com/jw9sports' },
        show_contact_public: true,
        status: 'approved',
        is_featured: false,
        admin_notes: null,
      },
      {
        full_name: 'Rose-Merline Augustin',
        slug: 'rose-merline-augustin',
        email: 'rose.augustin@example.com',
        phone: '+1 (954) 555-0183',
        date_of_birth: '2005-02-14',
        nationality: 'Haiti',
        city: 'Fort Lauderdale',
        country: 'USA',
        address: 'Broward County, FL',
        photo_url: 'https://images.unsplash.com/photo-1531123897727-8f129e1688ce?w=600&h=750&fit=crop',
        cover_image: null,
        position: 'Right Winger (RW)',
        position_group: 'forward',
        secondary_position: 'Attacking Midfielder (CAM)',
        current_club: 'South Florida Women FC',
        league_level: 'WPSL',
        jersey_number: 11,
        preferred_foot: 'both',
        height_cm: 168,
        weight_kg: 60,
        bio: 'Two-footed winger with electric acceleration and relentless defensive work rate on the flank. U-20 Haitian prospect.',
        stats: { season: '2025/26', matches: 18, goals: 11, assists: 9, clean_sheets: 0 },
        career_path: [
          { club: 'Exafoot Academy', years: '2020–2023', league: 'Haiti Youth', role: 'Winger' },
        ],
        highlight_videos: [],
        social_links: { instagram: 'https://instagram.com/jw9sports' },
        show_contact_public: false,
        status: 'approved',
        is_featured: false,
        admin_notes: null,
      },
      // PENDING REVIEW (for testing Admin approval queue!)
      {
        full_name: 'Junior Exantus',
        slug: 'junior-exantus',
        email: 'junior.exantus@example.com',
        phone: '+509 3611-8890',
        date_of_birth: '2006-08-19',
        nationality: 'Haiti',
        city: 'Cap-Haïtien',
        country: 'Haiti',
        address: 'Cap-Haïtien',
        photo_url: 'https://images.unsplash.com/photo-1519085360753-af0119f7cbe7?w=600&h=750&fit=crop',
        cover_image: null,
        position: 'Defensive Midfielder (CDM)',
        position_group: 'midfielder',
        secondary_position: 'Center Back (CB)',
        current_club: 'AS Capoise U-20',
        league_level: 'Youth Division',
        jersey_number: 6,
        preferred_foot: 'right',
        height_cm: 181,
        weight_kg: 75,
        bio: 'Box-to-box ball winner with strong tackling timing and composed short passing.',
        stats: { season: '2025/26', matches: 19, goals: 2, assists: 5, clean_sheets: 0 },
        career_path: [{ club: 'AS Capoise Youth', years: '2022–Present', league: 'Nord Youth League', role: 'Captain' }],
        highlight_videos: [],
        social_links: {},
        show_contact_public: false,
        status: 'pending',
        is_featured: false,
        admin_notes: 'Self-registered — awaiting club verification.',
      },
      {
        full_name: 'Derrick Noel',
        slug: 'derrick-noel',
        email: 'derrick.noel@example.com',
        phone: '+1 (617) 555-0177',
        date_of_birth: '2004-01-23',
        nationality: 'Haiti',
        city: 'Boston',
        country: 'USA',
        address: 'Mattapan, Boston, MA',
        photo_url: 'https://images.unsplash.com/photo-1522075469751-3a6694fb2f61?w=600&h=750&fit=crop',
        cover_image: null,
        position: 'Left Back (LB)',
        position_group: 'defender',
        secondary_position: 'Wing Back (WB)',
        current_club: 'Boston Bolts',
        league_level: 'USL League Two',
        jersey_number: 3,
        preferred_foot: 'left',
        height_cm: 178,
        weight_kg: 73,
        bio: 'Attacking left-back with overlapping pace and whipped early crosses.',
        stats: { season: '2025/26', matches: 16, goals: 1, assists: 6, clean_sheets: 6 },
        career_path: [],
        highlight_videos: [],
        social_links: { instagram: 'https://instagram.com/jw9sports' },
        show_contact_public: true,
        status: 'pending',
        is_featured: false,
        admin_notes: 'New submission waiting for admin approval.',
      },
      {
        full_name: 'Test Incomplete Submission',
        slug: 'test-incomplete-submission',
        email: 'incomplete@example.com',
        phone: null,
        date_of_birth: null,
        nationality: 'Haiti',
        city: 'Orlando',
        country: 'USA',
        address: null,
        photo_url: null,
        cover_image: null,
        position: 'Striker (ST)',
        position_group: 'forward',
        secondary_position: null,
        current_club: 'Free Agent',
        league_level: null,
        jersey_number: null,
        preferred_foot: 'right',
        height_cm: null,
        weight_kg: null,
        bio: 'Sample rejected profile for testing status filter.',
        stats: {},
        career_path: [],
        highlight_videos: [],
        social_links: {},
        show_contact_public: false,
        status: 'rejected',
        is_featured: false,
        admin_notes: 'Missing club verification and bio info.',
      },
    ];

    for (const pl of demoPlayers) {
      await client.query(
        `INSERT INTO players (
          full_name, slug, email, phone, date_of_birth, nationality, city, country, address,
          photo_url, cover_image, position, position_group, secondary_position,
          current_club, league_level, jersey_number, preferred_foot, height_cm, weight_kg,
          bio, stats, career_path, highlight_videos, social_links,
          show_contact_public, status, is_featured, admin_notes
        ) VALUES (
          $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26,$27,$28,$29
        ) ON CONFLICT (slug) DO NOTHING`,
        [
          pl.full_name, pl.slug, pl.email, pl.phone, pl.date_of_birth, pl.nationality,
          pl.city, pl.country, pl.address, pl.photo_url, pl.cover_image, pl.position,
          pl.position_group, pl.secondary_position, pl.current_club, pl.league_level,
          pl.jersey_number, pl.preferred_foot, pl.height_cm, pl.weight_kg, pl.bio,
          JSON.stringify(pl.stats), JSON.stringify(pl.career_path), JSON.stringify(pl.highlight_videos),
          JSON.stringify(pl.social_links), pl.show_contact_public, pl.status, pl.is_featured, pl.admin_notes,
        ]
      );
    }

    // 6. Press & Media Stats
    const existingPress = await client.query<{ label: string }>('SELECT label FROM press_stats');
    const existingPressLabels = new Set(existingPress.rows.map((r) => r.label));
    const demoPressStats = [
      { label: 'Monthly Readers', value: '1.8M+', subtext: 'Across Haiti, USA, Canada & Europe', display_order: 1 },
      { label: 'Social Reach', value: '650K+', subtext: 'Instagram, X, YouTube & Facebook', display_order: 2 },
      { label: 'Countries Reached', value: '42', subtext: 'Global Haitian & football diaspora', display_order: 3 },
      { label: 'Accredited Coverage', value: 'CONCACAF', subtext: 'Gold Cup, World Cup Qualifiers & Europe', display_order: 4 },
    ];
    for (const ps of demoPressStats) {
      if (!existingPressLabels.has(ps.label)) {
        await client.query(
          `INSERT INTO press_stats (label, value, subtext, display_order) VALUES ($1,$2,$3,$4)`,
          [ps.label, ps.value, ps.subtext, ps.display_order]
        );
      }
    }

    // 7. Contact Inbox Messages
    const existingContact = await client.query<{ subject: string }>('SELECT subject FROM contact_submissions');
    const existingSubjects = new Set(existingContact.rows.map((r) => r.subject));
    const demoContacts = [
      {
        name: 'Laurent Deschamps',
        email: 'l.deschamps@eurosport-agency.example',
        subject: 'Scouting Inquiry — Players Directory Partnership',
        message: 'Hello JW9 team, we represent European second-division clubs looking to scout Haitian U-21 players listed on your new Players Directory. Could we connect this week?',
        category: 'press',
      },
      {
        name: 'Claudette Moise',
        email: 'claudette.moise@example.com',
        subject: 'Story Tip: Haitian U-17 Girls Camp in Miami',
        message: 'Hi editorial desk, there is a three-day Haitian-American youth invitational happening next month in North Miami with 60 players attending.',
        category: 'editorial',
      },
      {
        name: 'Samuel Theodore',
        email: 'samuel.t@example.com',
        subject: 'Bulk Jersey Order for Supporter Club',
        message: 'We run a 40-member Grenadye fan club in Montreal and would love to order 30 home jerseys before the next qualifier.',
        category: 'general',
      },
    ];
    for (const c of demoContacts) {
      if (!existingSubjects.has(c.subject)) {
        await client.query(
          `INSERT INTO contact_submissions (name, email, subject, message, category) VALUES ($1,$2,$3,$4,$5)`,
          [c.name, c.email, c.subject, c.message, c.category]
        );
      }
    }

    // 8. Championnat National D1 (2025-2026) — Exact 14 Clubs (Group A & Group B) with Official Crest Logos
    const demoClubs = [
      // Group A (8 clubs)
      { name: 'FICA', short_name: 'FIC', slug: 'fica', group_name: 'Group A', city: 'Cap-Haïtien', stadium: 'Parc Saint-Victor', founded_year: 1972, logo_url: 'https://media.api-sports.io/football/teams/4433.png', primary_color: '#15803D', secondary_color: '#FACC15', played: 7, won: 5, drawn: 1, lost: 1, goals_for: 14, goals_against: 6, points: 16, display_order: 1 },
      { name: 'Tempête FC', short_name: 'TEM', slug: 'tempete-fc', group_name: 'Group A', city: 'Saint-Marc', stadium: 'Parc Levelt', founded_year: 1970, logo_url: 'https://media.api-sports.io/football/teams/4439.png', primary_color: '#1D4ED8', secondary_color: '#FFFFFF', played: 7, won: 4, drawn: 2, lost: 1, goals_for: 11, goals_against: 6, points: 14, display_order: 2 },
      { name: 'Racing FC (I)', short_name: 'RFC', slug: 'racing-fc-gonaives', group_name: 'Group A', city: 'Gonaïves', stadium: 'Parc Miguel Saint-Jean', founded_year: 1962, logo_url: 'https://media.api-sports.io/football/teams/4437.png', primary_color: '#EAB308', secondary_color: '#1D4ED8', played: 7, won: 4, drawn: 1, lost: 2, goals_for: 10, goals_against: 7, points: 13, display_order: 3 },
      { name: 'Baltimore SC', short_name: 'BAL', slug: 'baltimore-sc', group_name: 'Group A', city: 'Saint-Marc', stadium: 'Parc Levelt', founded_year: 1974, logo_url: 'https://media.api-sports.io/football/teams/4428.png', primary_color: '#B91C1C', secondary_color: '#111827', played: 7, won: 3, drawn: 2, lost: 2, goals_for: 9, goals_against: 7, points: 11, display_order: 4 },
      { name: 'Real Hope', short_name: 'RHP', slug: 'real-hope', group_name: 'Group A', city: 'Cap-Haïtien', stadium: 'Parc Saint-Victor', founded_year: 2014, logo_url: 'https://media.api-sports.io/football/teams/4438.png', primary_color: '#DC2626', secondary_color: '#FFFFFF', played: 7, won: 3, drawn: 1, lost: 3, goals_for: 8, goals_against: 9, points: 10, display_order: 5 },
      { name: 'AS Capoise', short_name: 'ASC', slug: 'as-capoise', group_name: 'Group A', city: 'Cap-Haïtien', stadium: 'Parc Saint-Victor', founded_year: 1945, logo_url: 'https://media.api-sports.io/football/teams/4429.png', primary_color: '#18181B', secondary_color: '#F4F4F5', played: 7, won: 2, drawn: 2, lost: 3, goals_for: 7, goals_against: 9, points: 8, display_order: 6 },
      { name: 'Cosmopolites (I)', short_name: 'COS', slug: 'cosmopolites-sc', group_name: 'Group A', city: 'Delmas', stadium: 'Parc Sainte-Thérèse', founded_year: 1986, logo_url: 'https://media.api-sports.io/football/teams/4431.png', primary_color: '#27272A', secondary_color: '#E4E4E7', played: 7, won: 1, drawn: 2, lost: 4, goals_for: 5, goals_against: 11, points: 5, display_order: 7 },
      { name: 'Ouanaminthe FC', short_name: 'OFC', slug: 'ouanaminthe-fc', group_name: 'Group A', city: 'Ouanaminthe', stadium: 'Parc Notre-Dame', founded_year: 2011, logo_url: 'https://media.api-sports.io/football/teams/4435.png', primary_color: '#2563EB', secondary_color: '#93C5FD', played: 7, won: 0, drawn: 1, lost: 6, goals_for: 4, goals_against: 13, points: 1, display_order: 8 },
      // Group B (6 clubs)
      { name: 'Violette AC', short_name: 'VAC', slug: 'violette-ac', group_name: 'Group B', city: 'Port-au-Prince', stadium: 'Stade Sylvio Cator', founded_year: 1918, logo_url: 'https://media.api-sports.io/football/teams/4441.png', primary_color: '#1E40AF', secondary_color: '#FFFFFF', played: 6, won: 4, drawn: 2, lost: 0, goals_for: 12, goals_against: 4, points: 14, display_order: 1 },
      { name: 'Juventus Cayes (C)', short_name: 'JUV', slug: 'juventus-cayes', group_name: 'Group B', city: 'Les Cayes', stadium: 'Parc Gabion', founded_year: 1995, logo_url: 'https://media.api-sports.io/football/teams/4446.png', primary_color: '#6D28D9', secondary_color: '#FACC15', played: 6, won: 4, drawn: 1, lost: 1, goals_for: 10, goals_against: 5, points: 13, display_order: 2 },
      { name: 'América FC', short_name: 'AME', slug: 'america-fc', group_name: 'Group B', city: 'Les Cayes', stadium: 'Land des Gabions', founded_year: 1978, logo_url: 'https://media.api-sports.io/football/teams/4426.png', primary_color: '#0284C7', secondary_color: '#F97316', played: 6, won: 3, drawn: 1, lost: 2, goals_for: 9, goals_against: 7, points: 10, display_order: 3 },
      { name: 'Don Bosco', short_name: 'DBO', slug: 'don-bosco', group_name: 'Group B', city: 'Pétion-Ville', stadium: 'Parc Sainte-Thérèse', founded_year: 1963, logo_url: 'https://media.api-sports.io/football/teams/4432.png', primary_color: '#CA8A04', secondary_color: '#18181B', played: 6, won: 2, drawn: 2, lost: 2, goals_for: 7, goals_against: 7, points: 8, display_order: 4 },
      { name: 'Cavaly AS', short_name: 'CAV', slug: 'cavaly-as', group_name: 'Group B', city: 'Léogâne', stadium: 'Parc Julia Vilbon', founded_year: 1975, logo_url: 'https://media.api-sports.io/football/teams/4430.png', primary_color: '#DC2626', secondary_color: '#FFFFFF', played: 6, won: 1, drawn: 2, lost: 3, goals_for: 5, goals_against: 9, points: 5, display_order: 5 },
      { name: 'RC Haïtien', short_name: 'RCH', slug: 'rc-haitien', group_name: 'Group B', city: 'Port-au-Prince', stadium: 'Stade Sylvio Cator', founded_year: 1923, logo_url: 'https://media.api-sports.io/football/teams/4436.png', primary_color: '#1D4ED8', secondary_color: '#FACC15', played: 6, won: 0, drawn: 2, lost: 4, goals_for: 3, goals_against: 14, points: 2, display_order: 6 },
    ];

    for (const cl of demoClubs) {
      await client.query(
        `INSERT INTO championship_clubs (
          name, short_name, slug, group_name, city, stadium, founded_year, logo_url,
          primary_color, secondary_color, played, won, drawn, lost,
          goals_for, goals_against, points, display_order
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18)
        ON CONFLICT (slug) DO UPDATE SET logo_url = COALESCE(NULLIF(championship_clubs.logo_url, ''), EXCLUDED.logo_url)`,
        [
          cl.name, cl.short_name, cl.slug, cl.group_name, cl.city, cl.stadium, cl.founded_year, cl.logo_url,
          cl.primary_color, cl.secondary_color, cl.played, cl.won, cl.drawn, cl.lost,
          cl.goals_for, cl.goals_against, cl.points, cl.display_order,
        ]
      );
    }

    const clubRows = await client.query<{ id: string; slug: string }>('SELECT id, slug FROM championship_clubs');
    const clubId = new Map(clubRows.rows.map((r) => [r.slug, r.id]));

    const existingMatches = await client.query<{ cnt: number }>('SELECT COUNT(*)::int AS cnt FROM championship_matches');
    if ((existingMatches.rows[0]?.cnt ?? 0) === 0) {
      const demoMatches = [
        // Finished results
        { group: 'Group A', md: 'Matchday 7', home: 'fica', away: 'as-capoise', date: daysFromNow(-6), venue: 'Parc Saint-Victor', status: 'finished', hs: 2, as: 1 },
        { group: 'Group A', md: 'Matchday 7', home: 'tempete-fc', away: 'baltimore-sc', date: daysFromNow(-5), venue: 'Parc Levelt', status: 'finished', hs: 1, as: 1 },
        { group: 'Group A', md: 'Matchday 7', home: 'racing-fc-gonaives', away: 'real-hope', date: daysFromNow(-5), venue: 'Parc Miguel Saint-Jean', status: 'finished', hs: 2, as: 0 },
        { group: 'Group A', md: 'Matchday 7', home: 'cosmopolites-sc', away: 'ouanaminthe-fc', date: daysFromNow(-4), venue: 'Parc Sainte-Thérèse', status: 'finished', hs: 2, as: 1 },
        { group: 'Group B', md: 'Matchday 6', home: 'violette-ac', away: 'don-bosco', date: daysFromNow(-4), venue: 'Stade Sylvio Cator', status: 'finished', hs: 2, as: 0 },
        { group: 'Group B', md: 'Matchday 6', home: 'juventus-cayes', away: 'america-fc', date: daysFromNow(-3), venue: 'Parc Gabion', status: 'finished', hs: 2, as: 1 },
        { group: 'Group B', md: 'Matchday 6', home: 'cavaly-as', away: 'rc-haitien', date: daysFromNow(-3), venue: 'Parc Julia Vilbon', status: 'finished', hs: 1, as: 1 },
        // Upcoming schedule
        { group: 'Group A', md: 'Matchday 8', home: 'fica', away: 'tempete-fc', date: daysFromNow(4), venue: 'Parc Saint-Victor', status: 'scheduled', hs: null, as: null },
        { group: 'Group A', md: 'Matchday 8', home: 'baltimore-sc', away: 'racing-fc-gonaives', date: daysFromNow(5), venue: 'Parc Levelt', status: 'scheduled', hs: null, as: null },
        { group: 'Group A', md: 'Matchday 8', home: 'real-hope', away: 'as-capoise', date: daysFromNow(5), venue: 'Parc Saint-Victor', status: 'scheduled', hs: null, as: null },
        { group: 'Group A', md: 'Matchday 8', home: 'ouanaminthe-fc', away: 'cosmopolites-sc', date: daysFromNow(6), venue: 'Parc Notre-Dame', status: 'scheduled', hs: null, as: null },
        { group: 'Group B', md: 'Matchday 7', home: 'violette-ac', away: 'juventus-cayes', date: daysFromNow(7), venue: 'Stade Sylvio Cator', status: 'scheduled', hs: null, as: null },
        { group: 'Group B', md: 'Matchday 7', home: 'america-fc', away: 'cavaly-as', date: daysFromNow(8), venue: 'Land des Gabions', status: 'scheduled', hs: null, as: null },
        { group: 'Group B', md: 'Matchday 7', home: 'don-bosco', away: 'rc-haitien', date: daysFromNow(8), venue: 'Parc Sainte-Thérèse', status: 'scheduled', hs: null, as: null },
      ];

      for (const m of demoMatches) {
        const hId = clubId.get(m.home);
        const aId = clubId.get(m.away);
        if (hId && aId) {
          await client.query(
            `INSERT INTO championship_matches
              (season, group_name, matchday, home_club_id, away_club_id, match_date, venue, status, home_score, away_score)
             VALUES ('2025-2026',$1,$2,$3,$4,$5,$6,$7,$8,$9)`,
            [m.group, m.md, hId, aId, m.date, m.venue, m.status, m.hs, m.as]
          );
        }
      }
    }

    // 9. Monthly Player Awards Polls (Exact October 2026 Winner + Active Haitian & International Polls)
    const demoAwards = [
      {
        title: 'Meyè Jwè Ayisyen — October 2026',
        slug: 'haiti-player-of-the-month-october-2026',
        month_label: 'October 2026',
        scope: 'haiti',
        description:
          'Felisitasyon Jean-Ricner Bellegarde! Suite a yon vòt sere sere (48% pou Bellegarde kont 40% pou Danley epi 12% pou Deedson), Jean-Ricner Bellegarde fini meyè jwè mwa Oktòb la pou fanatik JW9 Sports.',
        status: 'closed',
        ends_at: daysFromNow(-25),
        nominees: [
          {
            name: 'Jean-Ricner Bellegarde',
            club: 'Wolverhampton Wanderers',
            position: 'Central Midfielder',
            photo_url: 'https://images.unsplash.com/photo-1506794778202-cad84cf45f1d?w=500&h=600&fit=crop',
            votes_count: 480,
          },
          {
            name: 'Danley Jean-Jacques',
            club: 'Philadelphia Union',
            position: 'Defensive Midfielder',
            photo_url: 'https://images.unsplash.com/photo-1539571696357-5a69c17a67c6?w=500&h=600&fit=crop',
            votes_count: 400,
          },
          {
            name: 'Louicius Deedson',
            club: 'FC Sochaux / Odense',
            position: 'Winger',
            photo_url: 'https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?w=500&h=600&fit=crop',
            votes_count: 120,
          },
        ],
      },
      {
        title: 'Haitian Player of the Month — December 2026',
        slug: 'haiti-player-of-the-month-december-2026',
        month_label: 'December 2026',
        scope: 'haiti',
        description: 'Vote for the best Haitian footballer across clubs and national team action this month!',
        status: 'active',
        ends_at: daysFromNow(10),
        nominees: [
          {
            name: 'Wilson Isidor',
            club: 'Sunderland AFC',
            position: 'Striker',
            photo_url: 'https://images.unsplash.com/photo-1506794778202-cad84cf45f1d?w=500&h=600&fit=crop',
            votes_count: 142,
          },
          {
            name: 'Melchie Dumornay',
            club: 'Olympique Lyonnais',
            position: 'Attacking Midfielder',
            photo_url: 'https://images.unsplash.com/photo-1531123897727-8f129e1688ce?w=500&h=600&fit=crop',
            votes_count: 168,
          },
          {
            name: 'Duckens Nazon',
            club: 'Kayserispor',
            position: 'Forward',
            photo_url: 'https://images.unsplash.com/photo-1500648767791-00dcc994a43e?w=500&h=600&fit=crop',
            votes_count: 95,
          },
          {
            name: 'Danley Jean-Jacques',
            club: 'Philadelphia Union',
            position: 'Midfielder',
            photo_url: 'https://images.unsplash.com/photo-1539571696357-5a69c17a67c6?w=500&h=600&fit=crop',
            votes_count: 84,
          },
        ],
      },
      {
        title: 'International Player of the Month — December 2026',
        slug: 'international-player-of-the-month-december-2026',
        month_label: 'December 2026',
        scope: 'international',
        description: 'Cast your vote for the standout star in world football across Europe and international leagues.',
        status: 'active',
        ends_at: daysFromNow(10),
        nominees: [
          {
            name: 'Lamine Yamal',
            club: 'FC Barcelona',
            position: 'Right Winger',
            photo_url: 'https://images.unsplash.com/photo-1519085360753-af0119f7cbe7?w=500&h=600&fit=crop',
            votes_count: 210,
          },
          {
            name: 'Kylian Mbappé',
            club: 'Real Madrid',
            position: 'Forward',
            photo_url: 'https://images.unsplash.com/photo-1522075469751-3a6694fb2f61?w=500&h=600&fit=crop',
            votes_count: 185,
          },
          {
            name: 'Mohamed Salah',
            club: 'Liverpool FC',
            position: 'Right Winger',
            photo_url: 'https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?w=500&h=600&fit=crop',
            votes_count: 140,
          },
        ],
      },
    ];

    for (const poll of demoAwards) {
      const existing = await client.query('SELECT id FROM award_polls WHERE slug = $1', [poll.slug]);
      if (existing.rows.length === 0) {
        const ins = await client.query(
          `INSERT INTO award_polls (title, slug, month_label, scope, description, status, ends_at)
           VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id`,
          [poll.title, poll.slug, poll.month_label, poll.scope, poll.description, poll.status, poll.ends_at]
        );
        const pollId = ins.rows[0].id;
        for (let i = 0; i < poll.nominees.length; i++) {
          const n = poll.nominees[i];
          await client.query(
            `INSERT INTO award_nominees (poll_id, name, club, position, photo_url, votes_count, display_order)
             VALUES ($1,$2,$3,$4,$5,$6,$7)`,
            [pollId, n.name, n.club, n.position, n.photo_url, n.votes_count, i + 1]
          );
        }
      }
    }

    await client.query(
      `INSERT INTO seed_markers (key) VALUES ($1) ON CONFLICT (key) DO NOTHING`,
      ['demo_v1']
    );

    // Final summary counts
    const tables = [
      'authors',
      'articles',
      'events',
      'products',
      'orders',
      'players',
      'championship_clubs',
      'championship_matches',
      'award_polls',
      'press_stats',
      'contact_submissions',
    ];
    console.log('✅ Demo seed complete! Current totals:');
    for (const t of tables) {
      const r = await client.query(`SELECT COUNT(*)::int AS c FROM ${t}`);
      console.log(`   - ${t}: ${r.rows[0].c}`);
    }
  } catch (err) {
    console.error('❌ Demo seed failed:', err);
    throw err;
  } finally {
    client.release();
    await pool.end();
  }
}

seedDemo().catch((err) => {
  console.error(err);
  process.exit(1);
});

