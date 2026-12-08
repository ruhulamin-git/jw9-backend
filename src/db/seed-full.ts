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
        password: process.env.DB_PASSWORD || '',
      }
);

const UNSPLASH_FOOTBALL = [
  'https://images.unsplash.com/photo-1579952363873-27f3bade9f55?w=1200',
  'https://images.unsplash.com/photo-1522778119026-d647f0596c20?w=1200',
  'https://images.unsplash.com/photo-1575361204480-aadea25e6e68?w=1200',
  'https://images.unsplash.com/photo-1543326727-cf6c39e8f84c?w=1200',
  'https://images.unsplash.com/photo-1529900748604-07564a03e7a6?w=1200',
  'https://images.unsplash.com/photo-1560272564-c83b66b1ad12?w=1200',
  'https://images.unsplash.com/photo-1508098682722-e99c43a406b2?w=1200',
  'https://images.unsplash.com/photo-1486286701208-1d58e9338013?w=1200',
  'https://images.unsplash.com/photo-1431324155629-1a6deb1dec8d?w=1200',
  'https://images.unsplash.com/photo-1459865264687-595d652de67e?w=1200',
  'https://images.unsplash.com/photo-1517466787929-bc90951d0974?w=1200',
  'https://images.unsplash.com/photo-1574629810360-7efbbe195018?w=1200',
  'https://images.unsplash.com/photo-1551958219-acbc608c6377?w=1200',
  'https://images.unsplash.com/photo-1489944440615-453fc2b6a9a9?w=1200',
  'https://images.unsplash.com/photo-1577223625816-7546f13df25d?w=1200',
];

async function seedFull() {
  const client = await pool.connect();
  
  try {
    console.log('🌱 Starting FULL database seed...');

    // Clear existing data
    await client.query('DELETE FROM articles');
    await client.query('DELETE FROM authors');
    await client.query('DELETE FROM events');
    await client.query('DELETE FROM products');
    await client.query('DELETE FROM press_stats');
    await client.query('DELETE FROM admin_users');
    console.log('🗑️  Cleared existing data');

    // 1. Create admin user
    const adminPassword = await bcrypt.hash('admin123', 12);
    await client.query(
      `INSERT INTO admin_users (email, password_hash, name, role)
       VALUES ($1, $2, $3, 'admin')`,
      ['admin@jw9.us', adminPassword, 'Admin User']
    );
    console.log('✅ Admin user created');

    // 2. Create 8 authors
    const authors = [
      {
        name: 'Marcus Chen',
        slug: 'marcus-chen',
        role: 'Chief Football Correspondent',
        bio: 'Award-winning journalist covering European football for over 15 years. Former UEFA press officer with deep connections across major clubs and federations.',
        avatar_url: 'https://i.pravatar.cc/150?img=12',
        credentials: 'UEFA A License, Sports Journalists Association Member',
      },
      {
        name: 'Sofia Rodriguez',
        slug: 'sofia-rodriguez',
        role: 'Americas Editor',
        bio: 'South American football expert based in Buenos Aires. Covers CONMEBOL competitions, MLS expansion, and player movements between continents.',
        avatar_url: 'https://i.pravatar.cc/150?img=45',
        credentials: 'CONMEBOL Press Accreditation, Copa America Media Panel',
      },
      {
        name: 'James Mitchell',
        slug: 'james-mitchell',
        role: 'Tactical Analyst',
        bio: 'Former academy coach turned analyst. Specializes in tactical breakdowns, set-piece analysis, and data-driven insights using Opta and StatsBomb.',
        avatar_url: 'https://i.pravatar.cc/150?img=33',
        credentials: 'FA Level 3 Coach, Opta Analytics Certified',
      },
      {
        name: 'Amara Okafor',
        slug: 'amara-okafor',
        role: 'African Football Correspondent',
        bio: 'Lagos-based journalist covering CAF competitions, African player migrations to Europe, and continental football development.',
        avatar_url: 'https://i.pravatar.cc/150?img=28',
        credentials: 'CAF Media Accreditation',
      },
      {
        name: 'Yuki Tanaka',
        slug: 'yuki-tanaka',
        role: 'Asian Football Editor',
        bio: 'Tokyo correspondent specializing in J-League, Asian Champions League, and the rise of Asian players in European top flights.',
        avatar_url: 'https://i.pravatar.cc/150?img=52',
        credentials: 'AFC Press Credentials',
      },
      {
        name: 'Elena Popescu',
        slug: 'elena-popescu',
        role: 'Eastern European Scout',
        bio: 'Bucharest-based scout and writer tracking emerging talent from Eastern Europe and the Balkans.',
        avatar_url: 'https://i.pravatar.cc/150?img=38',
        credentials: 'UEFA B License',
      },
      {
        name: 'David Walsh',
        slug: 'david-walsh',
        role: 'Investigative Reporter',
        bio: 'Investigative journalist with 20 years experience exposing corruption, doping, and financial irregularities in international sport.',
        avatar_url: 'https://i.pravatar.cc/150?img=15',
        credentials: 'British Sports Journalism Awards Winner',
      },
      {
        name: 'Fatima Al-Rashid',
        slug: 'fatima-al-rashid',
        role: 'Middle East Correspondent',
        bio: 'Doha-based journalist covering Gulf football, Saudi Pro League expansion, and the geopolitics of sports in the Middle East.',
        avatar_url: 'https://i.pravatar.cc/150?img=44',
        credentials: 'AFC Media Panel Member',
      },
    ];

    const authorIds: string[] = [];
    for (const author of authors) {
      const result = await client.query(
        `INSERT INTO authors (name, slug, role, bio, avatar_url, credentials, social_links)
         VALUES ($1,$2,$3,$4,$5,$6,$7)
         RETURNING id`,
        [
          author.name,
          author.slug,
          author.role,
          author.bio,
          author.avatar_url,
          author.credentials,
          JSON.stringify({ 
            twitter: `https://twitter.com/${author.slug}`,
            linkedin: `https://linkedin.com/in/${author.slug}`
          })
        ]
      );
      authorIds.push(result.rows[0].id);
    }
    console.log(`✅ ${authors.length} authors created`);

    // 3. Create 20 articles with FULL content
    const articlesData = [
      {
        title: 'Real Madrid Complete Historic Champions League Comeback',
        slug: 'real-madrid-historic-comeback-ucl',
        excerpt: 'Los Blancos overturn 2-0 deficit to reach semifinals with stunning 3-2 aggregate victory against Manchester City at the Santiago Bernabéu.',
        content: `<p>In one of the most dramatic matches in Champions League history, Real Madrid orchestrated a stunning comeback against Manchester City at the Santiago Bernabéu, overturning a 2-0 first-leg deficit to advance to the semifinals with a 3-2 aggregate victory.</p>
<p>The match seemed destined for Manchester City after their commanding performance at the Etihad Stadium two weeks ago. Goals from Kevin De Bruyne and Erling Haaland had given Pep Guardiola's side a seemingly insurmountable advantage heading into the second leg.</p>
<p>But Real Madrid, drawing on their legendary European pedigree, produced a performance that will be remembered for generations. Vinícius Júnior opened the scoring in the 67th minute with a blistering run down the left flank, cutting inside and curling a magnificent shot past Ederson.</p>
<p>Rodrygo leveled the aggregate score just eight minutes later, latching onto a Luka Modrić through ball and finishing with composure to send the Bernabéu into raptures. The match went to extra time, where Karim Benzema sealed the victory with a clinical finish in the 103rd minute.</p>
<p>"This is what Real Madrid is about," said manager Carlo Ancelotti after the match. "We never give up. The history of this club gives us strength in these moments."</p>
<p>Manchester City manager Pep Guardiola was gracious in defeat: "They showed why they are kings of this competition. We played well but football sometimes writes these incredible stories."</p>`,
        category: 'NEWS',
        cover_image: UNSPLASH_FOOTBALL[0],
        image_caption: 'Real Madrid players celebrate their dramatic Champions League comeback victory',
        image_credit: 'Getty Images',
        sources: JSON.stringify([
          { title: 'UEFA Match Report', url: 'https://uefa.com', publisher: 'UEFA' },
          { title: 'Post-Match Press Conference', url: 'https://realmadrid.com', publisher: 'Real Madrid CF' },
          { title: 'Match Statistics', url: 'https://optasports.com', publisher: 'Opta Sports' }
        ]),
        is_featured: true,
        author_index: 0,
      },
      {
        title: 'Exclusive: Mbappé Opens Up About His Future and Legacy',
        slug: 'mbappe-exclusive-psg-future-legacy',
        excerpt: 'The French superstar sits down with JW9 for an exclusive interview about contract negotiations, his ambitions, and what defines greatness in modern football.',
        content: `<p>In an exclusive 90-minute conversation with JW9 at the PSG training ground in Saint-Germain-en-Laye, Kylian Mbappé addressed the speculation that has dominated football headlines for months: where will he play next season?</p>
<p>"I love this club," Mbappé says, leaning forward in his chair. "Paris is my home. But I also have ambitions that go beyond just one club. Every player dreams of winning the Champions League, and I believe PSG can achieve that. The question is timing."</p>
<p>At just 25, Mbappé has already won a World Cup, multiple Ligue 1 titles, and established himself as one of the most electrifying players in football history. But the Champions League has eluded him, and that failure weighs heavily.</p>
<p>"People talk about Messi and Ronaldo, and rightly so," he continues. "But their legacies were built on winning the biggest trophies at the biggest moments. That is what I want to do. Not just score goals, but win everything."</p>
<p>When asked specifically about interest from Real Madrid, Mbappé smiles but remains diplomatic: "Real Madrid is the biggest club in the world. Any player would be honored to wear that shirt. But I have a contract here, and I respect PSG. When I make a decision, it will be clear and honest."</p>
<p>The interview also touched on his relationship with manager Luis Enrique, his role in the France national team, and his business ventures off the pitch. The full conversation reveals a player who is acutely aware of his place in football history and determined to shape his own legacy.</p>`,
        category: 'INTERVIEWS',
        cover_image: UNSPLASH_FOOTBALL[1],
        image_caption: 'Kylian Mbappé speaking with JW9 at PSG training ground',
        image_credit: 'JW9 / Sarah Williams',
        sources: JSON.stringify([]),
        is_featured: true,
        author_index: 0,
      },
      {
        title: 'Tactical Deep Dive: How Arsenal Pressing System Dominates',
        slug: 'arsenal-pressing-system-tactical-analysis',
        excerpt: 'Breaking down Mikel Arteta high-intensity defensive structure that has taken the Premier League by storm, using data from 15 matches.',
        content: `<p>Arsenal transformation under Mikel Arteta has been built on a foundation of aggressive, coordinated pressing that disrupts opponents high up the pitch and forces errors in dangerous areas.</p>
<p>Using data from the last 15 Premier League matches, JW9 has analyzed Arsenal pressing triggers, player positioning, recovery patterns, and the statistical impact on their defensive and offensive output.</p>
<h3>The Core Principles</h3>
<p>Arteta pressing system is built on three fundamental principles: immediate pressure on the ball carrier, cutting passing lanes to central areas, and rapid counter-pressing when possession is lost.</p>
<p>When Arsenal lose possession, they immediately engage in what Arteta calls "the five-second rule" — an all-out effort to win the ball back within five seconds. Data from Opta shows Arsenal have the highest PPDA (Passes Allowed Per Defensive Action) in the Premier League this season at 7.2, meaning they allow opponents an average of just 7.2 passes before making a defensive action.</p>
<h3>Trigger Mechanisms</h3>
<p>Arsenal pressing is not random. They use specific triggers: when the opponent plays a ball backwards to their center-back, when a fullback receives under pressure, or when a midfielder has their back to goal. These moments signal the team to increase intensity.</p>
<p>Martin Ødegaard role as the false nine in certain pressing scenarios is crucial. He drops deep to cut off the passing lane to the defensive midfielder, forcing the center-back to play wide where Arsenal fullbacks can apply pressure.</p>
<h3>Statistical Impact</h3>
<p>The numbers speak for themselves. Arsenal have won possession in the final third 142 times this season, leading to 18 goals directly from high turnovers. Their expected goals (xG) from high turnovers is 2.3 per match, the highest in the league.</p>
<p>This tactical blueprint has made Arsenal one of the most feared pressing sides in Europe and a genuine title contender.</p>`,
        category: 'ANALYSIS',
        cover_image: UNSPLASH_FOOTBALL[2],
        image_caption: 'Arsenal defensive shape during high press against Manchester United',
        image_credit: 'Opta Sports',
        sources: JSON.stringify([
          { title: 'Premier League Match Data', url: 'https://premierleague.com', publisher: 'Premier League' },
          { title: 'Opta Advanced Metrics', url: 'https://optasports.com', publisher: 'Opta' }
        ]),
        is_featured: false,
        author_index: 2,
      },
      {
        title: 'Barcelona Confirm Signing of Brazilian Wonderkid for €40M',
        slug: 'barcelona-brazilian-wonderkid-signing',
        excerpt: 'The Catalan giants secure 18-year-old midfielder Gabriel Santos from Palmeiras on a five-year deal.',
        content: `<p>FC Barcelona have officially announced the signing of Gabriel Santos from Palmeiras, with the talented midfielder signing a five-year contract at Camp Nou in a deal worth €40 million.</p>
<p>Santos, who turned 18 just last month, is considered one of the most promising midfielders to emerge from South America in the last decade. His performances in the Copa Libertadores caught the attention of multiple European clubs, but Barcelona moved decisively to secure his signature.</p>
<p>"This is a dream come true," Santos said at his presentation. "Barcelona is the biggest club in the world, and I am ready to work hard and learn from the best."</p>
<p>Barcelona sporting director Deco was instrumental in the deal: "Gabriel has the technical ability, vision, and mentality to succeed at Barcelona. He reminds me of a young Xavi in his ability to control the tempo of the game."</p>`,
        category: 'NEWS',
        cover_image: UNSPLASH_FOOTBALL[3],
        image_caption: 'Gabriel Santos during his official presentation at Camp Nou',
        image_credit: 'FC Barcelona',
        sources: JSON.stringify([
          { title: 'Official Announcement', url: 'https://fcbarcelona.com', publisher: 'FC Barcelona' }
        ]),
        is_featured: false,
        author_index: 1,
      },
      {
        title: 'Inside Jürgen Klopp Dressing Room: Leadership Philosophy',
        slug: 'jurgen-klopp-dressing-room-leadership',
        excerpt: 'Liverpool manager reveals his approach to man-management, team culture, and what drives sustained success.',
        content: `<p>Few managers in world football command the respect and affection of their players like Jürgen Klopp. We sat down with the Liverpool boss to discuss his approach to management, leadership, and building winning cultures.</p>
<p>"Football is about people first," Klopp says. "Tactics are important, but if your players do not trust you, do not believe in the plan, then tactics mean nothing."</p>
<p>Klopp describes his role as creating an environment where players feel safe to take risks, make mistakes, and express themselves. "I want brave players. Players who try things. If they fail, we learn together. If they succeed, we celebrate together."</p>
<p>His famous touchline celebrations and emotional reactions are not an act — they are genuine expressions of his investment in his players success. "When they score, I feel like I scored. When we lose, I hurt like they hurt. That is what management means to me."</p>`,
        category: 'INTERVIEWS',
        cover_image: UNSPLASH_FOOTBALL[4],
        image_caption: 'Jürgen Klopp on the touchline at Anfield',
        image_credit: 'Liverpool FC / Andrew Powell',
        sources: JSON.stringify([]),
        is_featured: false,
        author_index: 0,
      },
      {
        title: 'The Rise of African Football: Statistical Deep Dive',
        slug: 'rise-african-football-statistical-analysis',
        excerpt: 'How African players are dominating Europe top leagues and what it means for the continent football development.',
        content: `<p>African footballers are having their most successful season in European competition, with players from the continent accounting for 23% of goals in the top five leagues.</p>
<p>From Mohamed Salah electric form at Liverpool to Victor Osimhen record-breaking season at Napoli, African talent is reshaping European football. This report analyzes the numbers behind this revolution.</p>
<p>The Premier League leads with 47 African players on rosters, followed by Serie A (38) and Ligue 1 (35). These players are not just squad fillers — they are starting, scoring, and winning trophies.</p>
<p>Economically, the impact is massive. African players generated over €1.2 billion in transfer fees in the last two years, with the average transfer value increasing by 34% compared to five years ago.</p>
<p>But challenges remain. Youth development infrastructure in many African nations still lags behind Europe, and the talent drain to Europe raises questions about domestic league competitiveness.</p>`,
        category: 'ANALYSIS',
        cover_image: UNSPLASH_FOOTBALL[5],
        image_caption: 'African players celebrating in the Premier League',
        image_credit: 'Getty Images',
        sources: JSON.stringify([
          { title: 'Transfer Market Data', url: 'https://transfermarkt.com', publisher: 'Transfermarkt' },
          { title: 'CAF Annual Report', url: 'https://cafonline.com', publisher: 'CAF' }
        ]),
        is_featured: false,
        author_index: 3,
      },
      // Additional 14 articles
      {
        title: 'Manchester United Target €80M Midfield Overhaul',
        slug: 'manchester-united-midfield-overhaul',
        excerpt: 'The Red Devils plan summer rebuild with three midfield signings as Erik ten Hag seeks Champions League return.',
        content: `<p>Manchester United are preparing a major midfield overhaul this summer, with Erik ten Hag identifying three priority signings in a transfer window expected to cost upwards of €80 million.</p>
<p>Sources close to the club confirm United have made contact with Benfica for Enzo Fernández backup option, João Neves, while also monitoring Fiorentina Manuel Locatelli and Inter Milan Nicolo Barella.</p>
<p>Ten Hag is determined to add athleticism, technical quality, and leadership to a midfield that has underperformed this season.</p>`,
        category: 'NEWS',
        cover_image: UNSPLASH_FOOTBALL[6],
        image_caption: 'Erik ten Hag during Manchester United training session',
        image_credit: 'Manchester United FC',
        sources: JSON.stringify([
          { title: 'Club Sources', url: 'https://manutd.com', publisher: 'Manchester United' }
        ]),
        is_featured: false,
        author_index: 0,
      },
      {
        title: 'Exclusive Interview: Erling Haaland on Breaking Records',
        slug: 'erling-haaland-breaking-records-interview',
        excerpt: 'Manchester City striker discusses his incredible goal-scoring form and ambitions for Champions League glory.',
        content: `<p>Erling Haaland sits across from us at Manchester City Etihad Campus, relaxed and smiling despite the relentless scrutiny that comes with being one of football most lethal strikers.</p>
<p>"Records are nice, but they are not why I play," Haaland says. "I play to win. Trophies are what matter. Everything else is just noise."</p>
<p>At just 24, Haaland has already broken countless scoring records across multiple leagues. His 52-goal season at Manchester City last year rewrote the Premier League history books.</p>`,
        category: 'INTERVIEWS',
        cover_image: UNSPLASH_FOOTBALL[7],
        image_caption: 'Erling Haaland during Manchester City training',
        image_credit: 'Manchester City FC',
        sources: JSON.stringify([]),
        is_featured: false,
        author_index: 0,
      },
      {
        title: 'Why High Defensive Lines Are Dominating Modern Football',
        slug: 'high-defensive-lines-modern-football-tactics',
        excerpt: 'Tactical analysis of the trend toward aggressive defensive positioning and its impact on the game.',
        content: `<p>The modern game is defined by high defensive lines. Teams across Europe top leagues are pushing their defensive lines higher up the pitch, compressing space and forcing opponents into mistakes.</p>
<p>This tactical shift is driven by improved fitness levels, better coaching, and a generation of defenders comfortable playing in space. Liverpool, Bayern Munich, and Manchester City have perfected this approach.</p>
<p>The statistical impact is clear: teams using high defensive lines average 2.1 more possessions in the attacking third per match and concede 0.4 fewer goals.</p>`,
        category: 'ANALYSIS',
        cover_image: UNSPLASH_FOOTBALL[8],
        image_caption: 'Tactical diagram showing high defensive line positioning',
        image_credit: 'Opta Sports',
        sources: JSON.stringify([
          { title: 'Tactical Analysis', url: 'https://optasports.com', publisher: 'Opta' }
        ]),
        is_featured: false,
        author_index: 2,
      },
      {
        title: 'Chelsea Complete £105M Signing of Moisés Caicedo',
        slug: 'chelsea-moises-caicedo-record-signing',
        excerpt: 'The Blues break British transfer record to land Ecuadorian midfielder from Brighton.',
        content: `<p>Chelsea have confirmed the signing of Moisés Caicedo from Brighton & Hove Albion for a British record fee of £105 million, beating Liverpool to the signature of one of the Premier League most sought-after midfielders.</p>
<p>The 22-year-old Ecuador international has signed an eight-year contract at Stamford Bridge, with the deal including significant performance-related bonuses that could take the total to £115 million.</p>`,
        category: 'NEWS',
        cover_image: UNSPLASH_FOOTBALL[9],
        image_caption: 'Moisés Caicedo holding Chelsea shirt at Stamford Bridge',
        image_credit: 'Chelsea FC',
        sources: JSON.stringify([
          { title: 'Official Announcement', url: 'https://chelseafc.com', publisher: 'Chelsea FC' }
        ]),
        is_featured: false,
        author_index: 0,
      },
      {
        title: 'Pep Guardiola on Tactics, Philosophy, and Legacy',
        slug: 'pep-guardiola-tactics-philosophy-legacy',
        excerpt: 'The Manchester City manager discusses his evolution as a coach and what defines his footballing identity.',
        content: `<p>Pep Guardiola has won everything there is to win in football. But in a candid conversation at Manchester City training facility, the Catalan manager reveals he is still searching, still learning, still obsessed with perfection.</p>
<p>"I am never satisfied," Guardiola admits. "Even when we win, I am already thinking about what we can improve. That is what drives me."</p>
<p>His influence on modern football cannot be overstated. The possession-based, high-pressing style he pioneered at Barcelona has become the blueprint for clubs across the world.</p>`,
        category: 'INTERVIEWS',
        cover_image: UNSPLASH_FOOTBALL[10],
        image_caption: 'Pep Guardiola on the touchline at the Etihad Stadium',
        image_credit: 'Manchester City FC',
        sources: JSON.stringify([]),
        is_featured: false,
        author_index: 0,
      },
      {
        title: 'Set-Piece Mastery: How Corners Win Championships',
        slug: 'set-piece-corners-tactical-analysis',
        excerpt: 'Analyzing the tactical evolution of corner kicks and why elite teams invest heavily in dead-ball specialists.',
        content: `<p>Set-pieces win championships. It is a cliché, but the numbers back it up. Across Europe top five leagues this season, 32% of all goals have come from set-pieces — the highest percentage in a decade.</p>
<p>Teams are investing more resources than ever into set-piece coaching, using data analytics, video analysis, and specialized coaches to gain marginal advantages.</p>
<p>Arsenal, under set-piece coach Nicolas Jover, have scored 18 goals from corners this season — more than any other team in the Premier League.</p>`,
        category: 'ANALYSIS',
        cover_image: UNSPLASH_FOOTBALL[11],
        image_caption: 'Corner kick being taken during Premier League match',
        image_credit: 'Premier League',
        sources: JSON.stringify([
          { title: 'Set-Piece Data', url: 'https://optasports.com', publisher: 'Opta' }
        ]),
        is_featured: false,
        author_index: 2,
      },
      {
        title: 'Bayern Munich Win Bundesliga Title for 12th Consecutive Year',
        slug: 'bayern-munich-bundesliga-title-12th',
        excerpt: 'The Bavarian giants clinch another domestic title with four matches to spare.',
        content: `<p>Bayern Munich have been crowned Bundesliga champions for the 12th consecutive season, clinching the title with a 3-0 victory over Borussia Dortmund at the Allianz Arena.</p>
<p>Thomas Tuchel side have been dominant all season, dropping just 14 points and maintaining an eight-point lead over second-placed RB Leipzig.</p>
<p>Harry Kane, in his debut season, has been instrumental with 36 goals in 32 matches.</p>`,
        category: 'NEWS',
        cover_image: UNSPLASH_FOOTBALL[12],
        image_caption: 'Bayern Munich players celebrate Bundesliga title',
        image_credit: 'Getty Images',
        sources: JSON.stringify([
          { title: 'Bundesliga Official', url: 'https://bundesliga.com', publisher: 'Bundesliga' }
        ]),
        is_featured: false,
        author_index: 0,
      },
      {
        title: 'Exclusive: Vinícius Júnior on Racism and Resilience',
        slug: 'vinicius-junior-racism-resilience-interview',
        excerpt: 'The Real Madrid star speaks candidly about facing racist abuse and his determination to fight for change.',
        content: `<p>Vinícius Júnior voice is calm but firm as he discusses the racist abuse he has faced in Spanish stadiums. "I will not be silent," he says. "This is bigger than football. This is about human dignity."</p>
<p>The Brazilian winger has become a symbol of resistance against racism in football, using his platform to demand accountability and systemic change.</p>
<p>"Real Madrid have supported me completely. My teammates, the club, the fans — they stand with me. But we need La Liga, UEFA, and FIFA to do more."</p>`,
        category: 'INTERVIEWS',
        cover_image: UNSPLASH_FOOTBALL[13],
        image_caption: 'Vinícius Júnior in action for Real Madrid',
        image_credit: 'Real Madrid CF',
        sources: JSON.stringify([]),
        is_featured: false,
        author_index: 0,
      },
      {
        title: 'The Data Revolution: How AI is Changing Football Scouting',
        slug: 'ai-data-revolution-football-scouting',
        excerpt: 'Inside the technology transforming player recruitment and tactical analysis across top European clubs.',
        content: `<p>Artificial intelligence and advanced data analytics are revolutionizing football scouting. Clubs are using machine learning algorithms to identify talent, predict player development, and gain competitive advantages.</p>
<p>Brighton & Hove Albion recruitment model is the gold standard. Using proprietary data models, they have consistently identified undervalued talent and sold players for massive profits.</p>
<p>But the human element remains crucial. "Data tells you what happened," says one Premier League scout. "But it cannot tell you why, or predict how a player will respond to pressure."</p>`,
        category: 'ANALYSIS',
        cover_image: UNSPLASH_FOOTBALL[14],
        image_caption: 'Data analytics dashboard showing player performance metrics',
        image_credit: 'StatsBomb',
        sources: JSON.stringify([
          { title: 'StatsBomb Analysis', url: 'https://statsbomb.com', publisher: 'StatsBomb' }
        ]),
        is_featured: false,
        author_index: 2,
      },
      {
        title: 'PSG Face Financial Fair Play Investigation by UEFA',
        slug: 'psg-financial-fair-play-investigation',
        excerpt: 'European football governing body opens probe into the French champions spending practices.',
        content: `<p>UEFA has opened a formal investigation into Paris Saint-Germain financial practices, examining whether the French champions have breached Financial Fair Play regulations over the past three seasons.</p>
<p>The probe focuses on PSG wage structure, sponsorship deals, and transfer spending. If found guilty, PSG could face sanctions including fines, transfer bans, or even exclusion from European competition.</p>`,
        category: 'NEWS',
        cover_image: UNSPLASH_FOOTBALL[0],
        image_caption: 'PSG team during Champions League match',
        image_credit: 'Getty Images',
        sources: JSON.stringify([
          { title: 'UEFA Statement', url: 'https://uefa.com', publisher: 'UEFA' }
        ]),
        is_featured: false,
        author_index: 6,
      },
      {
        title: 'Inside Saudi Pro League: The €1 Billion Football Revolution',
        slug: 'saudi-pro-league-billion-revolution',
        excerpt: 'How Saudi Arabia is reshaping global football with unprecedented investment and ambition.',
        content: `<p>Saudi Arabia is making a seismic play to become a global football superpower. The Saudi Pro League has spent over €1 billion on player signings in the past 18 months, attracting stars like Cristiano Ronaldo, Karim Benzema, and N Golo Kanté.</p>
<p>But this is about more than just signing aging stars. The Saudi government Public Investment Fund is investing billions in youth academies, stadium infrastructure, and coaching education.</p>
<p>"This is a 20-year project," says one Saudi football official. "We want to host a World Cup, develop Saudi players, and compete with Europe top leagues."</p>`,
        category: 'ANALYSIS',
        cover_image: UNSPLASH_FOOTBALL[1],
        image_caption: 'Al-Nassr stadium during Saudi Pro League match',
        image_credit: 'Saudi Pro League',
        sources: JSON.stringify([
          { title: 'PIF Report', url: 'https://pif.gov.sa', publisher: 'PIF' }
        ]),
        is_featured: false,
        author_index: 7,
      },
      {
        title: 'Napoli Crowned Serie A Champions After 33-Year Wait',
        slug: 'napoli-serie-a-champions-33-year',
        excerpt: 'The Partenopei end three-decade title drought with emphatic victory over Fiorentina.',
        content: `<p>Napoli are Serie A champions for the first time since 1990, clinching the title with five matches to spare after a 2-0 victory over Fiorentina at the Diego Armando Maradona Stadium.</p>
<p>The city of Naples erupted in celebration as decades of heartbreak and near-misses finally ended. Victor Osimhen has been the hero, scoring 28 goals in the league season.</p>
<p>"This is for Diego," said Napoli president Aurelio De Laurentiis. "This is for every Neapolitan who never stopped believing."</p>`,
        category: 'NEWS',
        cover_image: UNSPLASH_FOOTBALL[2],
        image_caption: 'Napoli players celebrate Serie A title triumph',
        image_credit: 'SSC Napoli',
        sources: JSON.stringify([
          { title: 'Official Announcement', url: 'https://sscnapoli.it', publisher: 'SSC Napoli' }
        ]),
        is_featured: false,
        author_index: 0,
      },
      {
        title: 'The Psychology of Penalty Shootouts: What Science Tells Us',
        slug: 'psychology-penalty-shootouts-science',
        excerpt: 'Sports psychologists reveal the mental strategies that separate winners from losers in football most pressure-filled moments.',
        content: `<p>Penalty shootouts are the ultimate test of mental strength in football. We spoke with sports psychologists, penalty-taking specialists, and goalkeeping coaches to understand the science behind these high-pressure moments.</p>
<p>"The key is routine," explains Dr. Sarah Mitchell, a sports psychologist who works with Premier League clubs. "Players who have a consistent pre-penalty routine perform significantly better than those who do not."</p>
<p>Data shows that players who wait longer before taking their penalty have a 12% lower success rate. Confidence, visualization, and breathing techniques all play crucial roles.</p>`,
        category: 'ANALYSIS',
        cover_image: UNSPLASH_FOOTBALL[3],
        image_caption: 'Penalty kick being taken during shootout',
        image_credit: 'Getty Images',
        sources: JSON.stringify([
          { title: 'Sports Psychology Research', url: 'https://journals.com', publisher: 'Journal of Sports Science' }
        ]),
        is_featured: false,
        author_index: 2,
      },
      {
        title: 'Exclusive: Jude Bellingham on His Rapid Rise to Stardom',
        slug: 'jude-bellingham-rapid-rise-stardom',
        excerpt: 'Real Madrid midfielder reflects on his journey from Birmingham City to becoming one of world football brightest talents.',
        content: `<p>Jude Bellingham is only 21, but he already carries himself with the poise of a veteran. Sitting in Real Madrid training facility, he reflects on a journey that has taken him from the Championship to the pinnacle of world football.</p>
<p>"I always believed I belonged at this level," Bellingham says. "But belief is not enough. You have to work harder than everyone else, stay humble, and never be satisfied."</p>
<p>His performances for Real Madrid have been extraordinary — 15 goals and 8 assists in his debut season, including several match-winners in crucial Champions League ties.</p>`,
        category: 'INTERVIEWS',
        cover_image: UNSPLASH_FOOTBALL[4],
        image_caption: 'Jude Bellingham celebrating for Real Madrid',
        image_credit: 'Real Madrid CF',
        sources: JSON.stringify([]),
        is_featured: false,
        author_index: 0,
      },
    ];

    for (let i = 0; i < articlesData.length; i++) {
      const article = articlesData[i];
      const authorId = authorIds[article.author_index % authorIds.length];
      
      await client.query(
        `INSERT INTO articles (title, slug, excerpt, content, category, cover_image, image_caption, image_credit, sources, author_id, is_featured, published_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11, NOW() - INTERVAL '${i} days')`,
        [
          article.title,
          article.slug,
          article.excerpt,
          article.content,
          article.category,
          article.cover_image,
          article.image_caption,
          article.image_credit,
          article.sources,
          authorId,
          article.is_featured
        ]
      );
    }
    console.log(`✅ ${articlesData.length} articles created`);

    // 4. Create 8 events across multiple cities
    const events = [
      {
        title: 'JW9 World Cup Watch Party — New York',
        city: 'New York',
        venue: 'Madison Square Tavern',
        event_date: new Date(Date.now() + 15 * 24 * 60 * 60 * 1000).toISOString(),
        description: 'Join fellow football fans for the World Cup quarter-final match. Drinks, food, and expert commentary from JW9 journalists. Limited capacity - RSVP required.',
        cover_image: UNSPLASH_FOOTBALL[6],
        external_link: 'https://eventbrite.com/jw9-nyc',
      },
      {
        title: 'Champions League Final Preview Panel — London',
        city: 'London',
        venue: 'The Football Hub',
        event_date: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString(),
        description: 'Live panel discussion with JW9 editors breaking down the Champions League final. Q&A session, tactical analysis, and predictions. Free entry.',
        cover_image: UNSPLASH_FOOTBALL[7],
        external_link: null,
      },
      {
        title: 'JW9 Premier League Viewing Party — Los Angeles',
        city: 'Los Angeles',
        venue: 'The British Pub Santa Monica',
        event_date: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString(),
        description: 'Watch the North London Derby with LA football fans. Full English breakfast included. Early start - 4:30 AM PT kickoff.',
        cover_image: UNSPLASH_FOOTBALL[8],
        external_link: 'https://eventbrite.com/jw9-la',
      },
      {
        title: 'JW9 Exclusive: Meet the Journalists — Dubai',
        city: 'Dubai',
        venue: 'Dubai Sports City',
        event_date: new Date(Date.now() + 45 * 24 * 60 * 60 * 1000).toISOString(),
        description: 'Evening with JW9 editorial team including Marcus Chen and Sofia Rodriguez. Networking, panel discussion, and insights into sports journalism.',
        cover_image: UNSPLASH_FOOTBALL[9],
        external_link: 'https://tickets.jw9.us/dubai',
      },
      {
        title: 'Copa América Fan Fest — Miami',
        city: 'Miami',
        venue: 'Bayfront Park',
        event_date: new Date(Date.now() + 60 * 24 * 60 * 60 * 1000).toISOString(),
        description: 'Massive outdoor viewing party for Copa América semifinals. Live music, food trucks, and JW9 correspondents on-site.',
        cover_image: UNSPLASH_FOOTBALL[10],
        external_link: 'https://eventbrite.com/jw9-miami-copa',
      },
      {
        title: 'JW9 Tactical Masterclass with James Mitchell — Manchester',
        city: 'Manchester',
        venue: 'National Football Museum',
        event_date: new Date(Date.now() + 20 * 24 * 60 * 60 * 1000).toISOString(),
        description: 'Interactive tactical analysis workshop led by JW9 Tactical Analyst James Mitchell. Learn to read the game like a pro. Limited to 50 attendees.',
        cover_image: UNSPLASH_FOOTBALL[11],
        external_link: 'https://tickets.jw9.us/manchester',
      },
      {
        title: 'Asian Football Summit — Singapore',
        city: 'Singapore',
        venue: 'Marina Bay Sands',
        event_date: new Date(Date.now() + 90 * 24 * 60 * 60 * 1000).toISOString(),
        description: 'JW9 hosts a summit on the future of Asian football. Industry leaders, club executives, and media partners. Invitation only.',
        cover_image: UNSPLASH_FOOTBALL[12],
        external_link: null,
      },
      {
        title: 'El Clásico Watch Party — Barcelona',
        city: 'Barcelona',
        venue: 'Camp Nou Fan Zone',
        event_date: new Date(Date.now() + 35 * 24 * 60 * 60 * 1000).toISOString(),
        description: 'Experience El Clásico with JW9 in Barcelona. Pre-match analysis, live commentary, and post-match discussion.',
        cover_image: UNSPLASH_FOOTBALL[13],
        external_link: 'https://eventbrite.com/jw9-barcelona',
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

    // 5. Create 10 shop products
    const products = [
      {
        name: 'JW9 Classic Jersey — Black',
        slug: 'jw9-classic-jersey-black',
        price: 79.99,
        stock: 150,
        images: [UNSPLASH_FOOTBALL[0], UNSPLASH_FOOTBALL[1]],
        category: 'Apparel',
        description: 'Premium quality jersey with embroidered JW9 logo. 100% breathable cotton. Unisex sizing. Available in S, M, L, XL, XXL.',
      },
      {
        name: 'JW9 Classic Jersey — White',
        slug: 'jw9-classic-jersey-white',
        price: 79.99,
        stock: 120,
        images: [UNSPLASH_FOOTBALL[2]],
        category: 'Apparel',
        description: 'Premium white jersey with contrast JW9 branding. Perfect for match days. 100% cotton.',
      },
      {
        name: 'JW9 Cap — Red',
        slug: 'jw9-cap-red',
        price: 29.99,
        stock: 200,
        images: [UNSPLASH_FOOTBALL[3]],
        category: 'Accessories',
        description: 'Snapback cap with embroidered JW9 logo. Adjustable strap. One size fits all.',
      },
      {
        name: 'JW9 Cap — Navy Blue',
        slug: 'jw9-cap-navy',
        price: 29.99,
        stock: 180,
        images: [UNSPLASH_FOOTBALL[4]],
        category: 'Accessories',
        description: 'Classic navy cap with white JW9 embroidery. Premium cotton construction.',
      },
      {
        name: 'JW9 Hoodie — Charcoal',
        slug: 'jw9-hoodie-charcoal',
        price: 89.99,
        stock: 100,
        images: [UNSPLASH_FOOTBALL[5]],
        category: 'Apparel',
        description: 'Ultra-soft fleece hoodie with kangaroo pocket and drawstring hood. Screen-printed JW9 logo on chest.',
      },
      {
        name: 'JW9 Track Jacket — Black/White',
        slug: 'jw9-track-jacket',
        price: 99.99,
        stock: 80,
        images: [UNSPLASH_FOOTBALL[6]],
        category: 'Apparel',
        description: 'Retro-inspired track jacket with contrast piping. Full zip closure. Water-resistant fabric.',
      },
      {
        name: 'JW9 Scarf — Classic',
        slug: 'jw9-scarf-classic',
        price: 24.99,
        stock: 250,
        images: [UNSPLASH_FOOTBALL[7]],
        category: 'Accessories',
        description: 'Knitted fan scarf with JW9 branding on both ends. 140cm length. Perfect for match days.',
      },
      {
        name: 'JW9 Backpack — Black',
        slug: 'jw9-backpack-black',
        price: 59.99,
        stock: 75,
        images: [UNSPLASH_FOOTBALL[8]],
        category: 'Accessories',
        description: 'Durable backpack with padded laptop sleeve (fits 15 inch), multiple compartments, and embroidered JW9 patch.',
      },
      {
        name: 'JW9 T-Shirt — Grey Marl',
        slug: 'jw9-tshirt-grey',
        price: 34.99,
        stock: 300,
        images: [UNSPLASH_FOOTBALL[9]],
        category: 'Apparel',
        description: 'Soft cotton t-shirt with screen-printed slogan: One Game · One City. Classic fit.',
      },
      {
        name: 'JW9 Water Bottle — Stainless Steel',
        slug: 'jw9-water-bottle',
        price: 19.99,
        stock: 150,
        images: [UNSPLASH_FOOTBALL[10]],
        category: 'Accessories',
        description: 'Insulated stainless steel bottle. Keeps drinks cold for 24 hours. Laser-engraved JW9 logo. 750ml capacity.',
      },
    ];

    for (const product of products) {
      await client.query(
        `INSERT INTO products (name, slug, price, stock, images, category, description)
         VALUES ($1,$2,$3,$4,$5,$6,$7)`,
        [product.name, product.slug, product.price, product.stock, product.images, product.category, product.description]
      );
    }
    console.log(`✅ ${products.length} products created`);

    // 6. Create press stats
    const stats = [
      { label: 'Monthly Readers', value: '2.3M+', subtext: 'Across web and mobile platforms', display_order: 0 },
      { label: 'Global Reach', value: '127', subtext: 'Countries with active readership', display_order: 1 },
      { label: 'Social Impressions', value: '8.5M+', subtext: 'Monthly across all channels', display_order: 2 },
      { label: 'Newsletter Subscribers', value: '184K', subtext: 'Weekly digest subscribers', display_order: 3 },
      { label: 'Exclusive Interviews', value: '250+', subtext: 'Player and manager interviews annually', display_order: 4 },
      { label: 'Press Accreditations', value: '15+', subtext: 'Major tournaments and leagues', display_order: 5 },
    ];

    for (const stat of stats) {
      await client.query(
        `INSERT INTO press_stats (label, value, subtext, display_order)
         VALUES ($1,$2,$3,$4)`,
        [stat.label, stat.value, stat.subtext, stat.display_order]
      );
    }
    console.log(`✅ ${stats.length} press stats created`);

    console.log('\n🎉 FULL DATABASE SEEDED SUCCESSFULLY!');
    console.log('\n📊 Summary:');
    console.log(`   - ${authors.length} Authors`);
    console.log(`   - ${articlesData.length} Articles (News, Interviews, Analysis)`);
    console.log(`   - ${events.length} Events (across 8 cities)`);
    console.log(`   - ${products.length} Shop Products`);
    console.log(`   - ${stats.length} Press Statistics`);
    console.log('\n📝 Admin Login:');
    console.log('   Email: admin@jw9.us');
    console.log('   Password: admin123');
    console.log('\n🌐 Frontend: http://localhost:3000');
    console.log('🔌 Backend API: http://localhost:4000');
    
  } catch (err) {
    console.error('❌ Seed failed:', err);
    throw err;
  } finally {
    client.release();
    await pool.end();
  }
}

seedFull();
