import { Router, Request, Response, NextFunction } from 'express';
import pool from '../db/pool';
import { authenticateToken } from '../middleware/auth';
import { createError } from '../middleware/errorHandler';

const router = Router();

const API_BASE = (process.env.API_FOOTBALL_BASE_URL || 'https://v3.football.api-sports.io').replace(/\/+$/, '');

function getApiKey(): string {
  return (process.env.API_FOOTBALL_KEY || '').trim();
}

// ── PostgreSQL Smart Cache Helpers ───────────────────────────────────────────
async function getCached<T>(key: string): Promise<T | null> {
  try {
    const res = await pool.query(
      'SELECT payload FROM football_api_cache WHERE cache_key = $1 AND expires_at > NOW()',
      [key]
    );
    if (res.rows.length > 0) {
      return res.rows[0].payload as T;
    }
  } catch {
    // Table may not exist before migration; fail gracefully
  }
  return null;
}

async function setCached(key: string, payload: unknown, ttlSeconds: number): Promise<void> {
  try {
    await pool.query(
      `INSERT INTO football_api_cache (cache_key, payload, expires_at, updated_at)
       VALUES ($1, $2::jsonb, NOW() + ($3 || ' seconds')::interval, NOW())
       ON CONFLICT (cache_key)
       DO UPDATE SET payload = EXCLUDED.payload, expires_at = EXCLUDED.expires_at, updated_at = NOW()`,
      [key, JSON.stringify(payload), String(ttlSeconds)]
    );
  } catch {
    // Non-fatal cache write error
  }
}

interface ApiFootballEnvelope<T> {
  errors?: Record<string, string> | string[];
  results?: number;
  response?: T;
}

async function fetchApiFootball<T>(endpoint: string, ttlSeconds: number): Promise<T> {
  const cacheKey = `af:${endpoint}`;
  const cached = await getCached<T>(cacheKey);
  if (cached !== null) return cached;

  const key = getApiKey();
  if (!key) {
    throw createError('API_FOOTBALL_KEY is not configured', 503);
  }

  const headers: Record<string, string> = { Accept: 'application/json' };
  if (API_BASE.includes('rapidapi.com')) {
    headers['x-rapidapi-key'] = key;
    headers['x-rapidapi-host'] = new URL(API_BASE).host;
  } else {
    headers['x-apisports-key'] = key;
  }

  const res = await fetch(`${API_BASE}${endpoint}`, { headers });
  if (!res.ok) {
    throw createError(`Football API responded with HTTP ${res.status}`, 502);
  }

  const json = (await res.json()) as ApiFootballEnvelope<T>;
  const hasErrors =
    (Array.isArray(json.errors) && json.errors.length > 0) ||
    (json.errors && !Array.isArray(json.errors) && Object.keys(json.errors).length > 0);
  if (hasErrors) {
    const msg = Array.isArray(json.errors)
      ? json.errors.join(', ')
      : Object.values(json.errors as Record<string, string>).join(', ');
    if (/too many requests|rate limit/i.test(msg)) {
      throw createError('Rate limit reached (10 req/min). Please wait a few seconds and try again.', 429);
    }
    if (/request limit for the day|daily limit/i.test(msg)) {
      throw createError('Daily free API-Football quota (100/day) reached. Cached leagues remain available.', 429);
    }
    throw createError(`Football API error: ${msg}`, 502);
  }

  const data = (json.response ?? []) as T;
  await setCached(cacheKey, data, ttlSeconds);
  return data;
}

// ── Normalized Types ─────────────────────────────────────────────────────────
export interface NormalizedCountry {
  name: string;
  code: string | null;
  flag: string | null;
}

export interface NormalizedLeague {
  id: number;
  name: string;
  type: string;
  country: string;
  logo: string | null;
  flag: string | null;
  current_season: number;
  seasons: number[];
}

export interface NormalizedClub {
  id: number | string;
  name: string;
  code: string | null;
  country: string;
  founded: number | null;
  logo: string | null;
  primary_color?: string | null;
  secondary_color?: string | null;
  venue_name: string | null;
  venue_city: string | null;
  venue_capacity: number | null;
}

export interface NormalizedStandingRow {
  rank: number;
  group: string;
  team_id: number | string;
  team_name: string;
  team_logo: string | null;
  team_color?: string | null;
  played: number;
  won: number;
  drawn: number;
  lost: number;
  goals_for: number;
  goals_against: number;
  goal_diff: number;
  points: number;
  form?: string | null;
  description?: string | null;
}

export interface NormalizedFixture {
  id: number | string;
  date: string;
  status_short: string;
  status_long: string;
  round: string | null;
  venue: string | null;
  home_id: number | string;
  home_name: string;
  home_logo: string | null;
  away_id: number | string;
  away_name: string;
  away_logo: string | null;
  home_score: number | null;
  away_score: number | null;
}

// ── Curated Fallback Preview Dataset (used until API_FOOTBALL_KEY is added) ──
const DEMO_COUNTRIES: NormalizedCountry[] = [
  { name: 'Haiti', code: 'HT', flag: 'https://flagcdn.com/w80/ht.png' },
  { name: 'England', code: 'GB-ENG', flag: 'https://flagcdn.com/w80/gb-eng.png' },
  { name: 'Spain', code: 'ES', flag: 'https://flagcdn.com/w80/es.png' },
  { name: 'France', code: 'FR', flag: 'https://flagcdn.com/w80/fr.png' },
  { name: 'USA', code: 'US', flag: 'https://flagcdn.com/w80/us.png' },
  { name: 'Germany', code: 'DE', flag: 'https://flagcdn.com/w80/de.png' },
  { name: 'Italy', code: 'IT', flag: 'https://flagcdn.com/w80/it.png' },
  { name: 'Brazil', code: 'BR', flag: 'https://flagcdn.com/w80/br.png' },
  { name: 'Argentina', code: 'AR', flag: 'https://flagcdn.com/w80/ar.png' },
  { name: 'Mexico', code: 'MX', flag: 'https://flagcdn.com/w80/mx.png' },
];

const DEMO_LEAGUES: NormalizedLeague[] = [
  { id: 9901, name: 'Championnat National D1', type: 'League', country: 'Haiti', logo: null, flag: 'https://flagcdn.com/w80/ht.png', current_season: 2025, seasons: [2025, 2024] },
  { id: 39, name: 'Premier League', type: 'League', country: 'England', logo: null, flag: 'https://flagcdn.com/w80/gb-eng.png', current_season: 2025, seasons: [2025, 2024, 2023] },
  { id: 140, name: 'La Liga', type: 'League', country: 'Spain', logo: null, flag: 'https://flagcdn.com/w80/es.png', current_season: 2025, seasons: [2025, 2024, 2023] },
  { id: 61, name: 'Ligue 1', type: 'League', country: 'France', logo: null, flag: 'https://flagcdn.com/w80/fr.png', current_season: 2025, seasons: [2025, 2024, 2023] },
  { id: 253, name: 'Major League Soccer', type: 'League', country: 'USA', logo: null, flag: 'https://flagcdn.com/w80/us.png', current_season: 2025, seasons: [2025, 2024] },
  { id: 78, name: 'Bundesliga', type: 'League', country: 'Germany', logo: null, flag: 'https://flagcdn.com/w80/de.png', current_season: 2025, seasons: [2025, 2024] },
  { id: 135, name: 'Serie A', type: 'League', country: 'Italy', logo: null, flag: 'https://flagcdn.com/w80/it.png', current_season: 2025, seasons: [2025, 2024] },
  { id: 71, name: 'Brasileirão Série A', type: 'League', country: 'Brazil', logo: null, flag: 'https://flagcdn.com/w80/br.png', current_season: 2025, seasons: [2025, 2024] },
  { id: 128, name: 'Liga Profesional Argentina', type: 'League', country: 'Argentina', logo: null, flag: 'https://flagcdn.com/w80/ar.png', current_season: 2025, seasons: [2025, 2024] },
  { id: 262, name: 'Liga MX', type: 'League', country: 'Mexico', logo: null, flag: 'https://flagcdn.com/w80/mx.png', current_season: 2025, seasons: [2025, 2024] },
];

interface DemoClubSeed {
  id: number;
  name: string;
  code: string;
  city: string;
  stadium: string;
  capacity: number;
  founded: number;
  color: string;
  p: number;
  w: number;
  d: number;
  l: number;
  gf: number;
  ga: number;
  form: string;
}

const DEMO_LEAGUE_CLUBS: Record<number, DemoClubSeed[]> = {
  39: [
    { id: 40, name: 'Liverpool', code: 'LIV', city: 'Liverpool', stadium: 'Anfield', capacity: 61276, founded: 1892, color: '#C8102E', p: 28, w: 20, d: 6, l: 2, gf: 64, ga: 24, form: 'WWDWW' },
    { id: 42, name: 'Arsenal', code: 'ARS', city: 'London', stadium: 'Emirates Stadium', capacity: 60704, founded: 1886, color: '#EF0107', p: 28, w: 18, d: 7, l: 3, gf: 56, ga: 23, form: 'WDWWW' },
    { id: 50, name: 'Manchester City', code: 'MCI', city: 'Manchester', stadium: 'Etihad Stadium', capacity: 53400, founded: 1880, color: '#6CABDD', p: 28, w: 17, d: 5, l: 6, gf: 58, ga: 31, form: 'WLWWD' },
    { id: 49, name: 'Chelsea', code: 'CHE', city: 'London', stadium: 'Stamford Bridge', capacity: 40341, founded: 1905, color: '#034694', p: 28, w: 15, d: 7, l: 6, gf: 51, ga: 33, form: 'WDLWW' },
    { id: 39, name: 'Wolverhampton Wanderers', code: 'WOL', city: 'Wolverhampton', stadium: 'Molineux Stadium', capacity: 31750, founded: 1877, color: '#FDB913', p: 28, w: 11, d: 7, l: 10, gf: 39, ga: 40, form: 'WLDWW' },
    { id: 66, name: 'Aston Villa', code: 'AVL', city: 'Birmingham', stadium: 'Villa Park', capacity: 42657, founded: 1874, color: '#670E36', p: 28, w: 13, d: 6, l: 9, gf: 43, ga: 37, form: 'LWWDD' },
  ],
  140: [
    { id: 541, name: 'Real Madrid', code: 'RMA', city: 'Madrid', stadium: 'Santiago Bernabéu', capacity: 81044, founded: 1902, color: '#00529F', p: 27, w: 20, d: 5, l: 2, gf: 61, ga: 21, form: 'WWWDW' },
    { id: 529, name: 'FC Barcelona', code: 'BAR', city: 'Barcelona', stadium: 'Estadi Olímpic', capacity: 55926, founded: 1899, color: '#A50044', p: 27, w: 19, d: 4, l: 4, gf: 68, ga: 27, form: 'WWWWL' },
    { id: 530, name: 'Atlético Madrid', code: 'ATM', city: 'Madrid', stadium: 'Metropolitano', capacity: 70460, founded: 1903, color: '#CB3524', p: 27, w: 17, d: 7, l: 3, gf: 47, ga: 20, form: 'WDWWD' },
    { id: 531, name: 'Athletic Club', code: 'ATH', city: 'Bilbao', stadium: 'San Mamés', capacity: 53289, founded: 1898, color: '#EE2523', p: 27, w: 14, d: 8, l: 5, gf: 44, ga: 25, form: 'DWWLD' },
  ],
  61: [
    { id: 85, name: 'Paris Saint-Germain', code: 'PSG', city: 'Paris', stadium: 'Parc des Princes', capacity: 47929, founded: 1970, color: '#004170', p: 26, w: 20, d: 5, l: 1, gf: 67, ga: 22, form: 'WWWWW' },
    { id: 81, name: 'Olympique de Marseille', code: 'OM', city: 'Marseille', stadium: 'Stade Vélodrome', capacity: 67394, founded: 1899, color: '#2FAEE0', p: 26, w: 15, d: 5, l: 6, gf: 52, ga: 31, form: 'WLWWD' },
    { id: 91, name: 'AS Monaco', code: 'ASM', city: 'Monaco', stadium: 'Stade Louis-II', capacity: 18523, founded: 1924, color: '#E51B22', p: 26, w: 14, d: 6, l: 6, gf: 49, ga: 30, form: 'DWWLW' },
    { id: 80, name: 'Olympique Lyonnais', code: 'OL', city: 'Lyon', stadium: 'Groupama Stadium', capacity: 59186, founded: 1950, color: '#113F8C', p: 26, w: 13, d: 6, l: 7, gf: 45, ga: 33, form: 'WWDLW' },
    { id: 79, name: 'LOSC Lille', code: 'LIL', city: 'Lille', stadium: 'Stade Pierre-Mauroy', capacity: 50186, founded: 1944, color: '#E01E13', p: 26, w: 12, d: 8, l: 6, gf: 40, ga: 27, form: 'DWWDL' },
  ],
  253: [
    { id: 9568, name: 'Inter Miami CF', code: 'MIA', city: 'Fort Lauderdale', stadium: 'Chase Stadium', capacity: 21550, founded: 2018, color: '#F7B5CD', p: 18, w: 12, d: 4, l: 2, gf: 41, ga: 22, form: 'WWWDW' },
    { id: 1613, name: 'Columbus Crew', code: 'CLB', city: 'Columbus', stadium: 'Lower.com Field', capacity: 20371, founded: 1994, color: '#FEDD00', p: 18, w: 11, d: 4, l: 3, gf: 36, ga: 19, form: 'WDWWL' },
    { id: 1616, name: 'LAFC', code: 'LAF', city: 'Los Angeles', stadium: 'BMO Stadium', capacity: 22000, founded: 2014, color: '#C39E6D', p: 18, w: 10, d: 4, l: 4, gf: 34, ga: 21, form: 'LWWWD' },
    { id: 1605, name: 'Philadelphia Union', code: 'PHI', city: 'Chester', stadium: 'Subaru Park', capacity: 18500, founded: 2008, color: '#071B2C', p: 18, w: 9, d: 5, l: 4, gf: 31, ga: 20, form: 'WDDWW' },
  ],
  78: [
    { id: 157, name: 'Bayern Munich', code: 'FCB', city: 'Munich', stadium: 'Allianz Arena', capacity: 75024, founded: 1900, color: '#DC052D', p: 25, w: 19, d: 4, l: 2, gf: 70, ga: 22, form: 'WWWDW' },
    { id: 168, name: 'Bayer Leverkusen', code: 'B04', city: 'Leverkusen', stadium: 'BayArena', capacity: 30210, founded: 1904, color: '#E32221', p: 25, w: 16, d: 7, l: 2, gf: 56, ga: 26, form: 'WDWWW' },
    { id: 165, name: 'Borussia Dortmund', code: 'BVB', city: 'Dortmund', stadium: 'Signal Iduna Park', capacity: 81365, founded: 1909, color: '#FDE100', p: 25, w: 13, d: 5, l: 7, gf: 48, ga: 34, form: 'WWLWD' },
  ],
  135: [
    { id: 505, name: 'Inter Milan', code: 'INT', city: 'Milan', stadium: 'San Siro', capacity: 75817, founded: 1908, color: '#010E80', p: 28, w: 19, d: 6, l: 3, gf: 62, ga: 24, form: 'WWDWW' },
    { id: 492, name: 'Napoli', code: 'NAP', city: 'Naples', stadium: 'Stadio Diego Armando Maradona', capacity: 54726, founded: 1926, color: '#12A0D7', p: 28, w: 18, d: 6, l: 4, gf: 48, ga: 23, form: 'WDWWD' },
    { id: 496, name: 'Juventus', code: 'JUV', city: 'Turin', stadium: 'Allianz Stadium', capacity: 41507, founded: 1897, color: '#111111', p: 28, w: 14, d: 10, l: 4, gf: 43, ga: 22, form: 'WWDLD' },
  ],
  71: [
    { id: 127, name: 'Flamengo', code: 'FLA', city: 'Rio de Janeiro', stadium: 'Maracanã', capacity: 78838, founded: 1895, color: '#C52613', p: 22, w: 14, d: 4, l: 4, gf: 39, ga: 18, form: 'WWWDL' },
    { id: 121, name: 'Palmeiras', code: 'PAL', city: 'São Paulo', stadium: 'Allianz Parque', capacity: 43713, founded: 1914, color: '#006437', p: 22, w: 13, d: 5, l: 4, gf: 36, ga: 17, form: 'WDWWW' },
    { id: 120, name: 'Botafogo', code: 'BOT', city: 'Rio de Janeiro', stadium: 'Nilton Santos', capacity: 46931, founded: 1904, color: '#111111', p: 22, w: 12, d: 6, l: 4, gf: 35, ga: 20, form: 'DWWLW' },
  ],
  128: [
    { id: 435, name: 'River Plate', code: 'RIV', city: 'Buenos Aires', stadium: 'Estadio Monumental', capacity: 84567, founded: 1901, color: '#E31837', p: 18, w: 11, d: 5, l: 2, gf: 31, ga: 14, form: 'WWDDW' },
    { id: 451, name: 'Boca Juniors', code: 'BOC', city: 'Buenos Aires', stadium: 'La Bombonera', capacity: 54000, founded: 1905, color: '#0033A0', p: 18, w: 10, d: 5, l: 3, gf: 27, ga: 15, form: 'WLWWD' },
    { id: 436, name: 'Racing Club', code: 'RAC', city: 'Avellaneda', stadium: 'El Cilindro', capacity: 55389, founded: 1903, color: '#6CB4EE', p: 18, w: 10, d: 4, l: 4, gf: 29, ga: 17, form: 'WWLWD' },
  ],
  262: [
    { id: 2287, name: 'Club América', code: 'AME', city: 'Mexico City', stadium: 'Estadio Azteca', capacity: 87523, founded: 1916, color: '#FDE047', p: 15, w: 10, d: 3, l: 2, gf: 30, ga: 14, form: 'WWWDW' },
    { id: 2295, name: 'Cruz Azul', code: 'CAZ', city: 'Mexico City', stadium: 'Estadio Ciudad de los Deportes', capacity: 36681, founded: 1927, color: '#0055A4', p: 15, w: 9, d: 4, l: 2, gf: 28, ga: 13, form: 'WDWWW' },
    { id: 2282, name: 'Monterrey', code: 'MTY', city: 'Monterrey', stadium: 'Estadio BBVA', capacity: 53500, founded: 1945, color: '#0A2240', p: 15, w: 8, d: 4, l: 3, gf: 25, ga: 16, form: 'LWWDD' },
  ],
};

async function buildLocalHaitiLeaguePayload() {
  const [clubsRes, matchesRes] = await Promise.all([
    pool.query(`
      SELECT *, (goals_for - goals_against) AS goal_difference
      FROM championship_clubs
      ORDER BY group_name ASC, points DESC, (goals_for - goals_against) DESC, goals_for DESC, name ASC
    `),
    pool.query(`
      SELECT m.*, hc.name AS home_name, hc.logo_url AS home_logo, ac.name AS away_name, ac.logo_url AS away_logo
      FROM championship_matches m
      JOIN championship_clubs hc ON m.home_club_id = hc.id
      JOIN championship_clubs ac ON m.away_club_id = ac.id
      ORDER BY m.match_date ASC
    `),
  ]);

  const clubs: NormalizedClub[] = clubsRes.rows.map((c) => ({
    id: c.id,
    name: c.name,
    code: c.short_name || c.name.slice(0, 3).toUpperCase(),
    country: 'Haiti',
    founded: c.founded_year ?? null,
    logo: c.logo_url ?? null,
    primary_color: c.primary_color || '#00209F',
    secondary_color: c.secondary_color || '#D21034',
    venue_name: c.stadium ?? null,
    venue_city: c.city ?? null,
    venue_capacity: null,
  }));

  const groupCounters: Record<string, number> = {};
  const standings: NormalizedStandingRow[] = clubsRes.rows.map((c) => {
    const grp = c.group_name || 'Group A';
    groupCounters[grp] = (groupCounters[grp] || 0) + 1;
    const rank = groupCounters[grp];
    return {
      rank,
      group: grp,
      team_id: c.id,
      team_name: c.name,
      team_logo: c.logo_url ?? null,
      team_color: c.primary_color || '#00209F',
      played: c.played,
      won: c.won,
      drawn: c.drawn,
      lost: c.lost,
      goals_for: c.goals_for,
      goals_against: c.goals_against,
      goal_diff: Number(c.goal_difference ?? c.goals_for - c.goals_against),
      points: c.points,
      description: rank <= 4 ? 'Next Round' : null,
    };
  });

  const schedule: NormalizedFixture[] = [];
  const results: NormalizedFixture[] = [];
  for (const m of matchesRes.rows) {
    const item: NormalizedFixture = {
      id: m.id,
      date: m.match_date,
      status_short: m.status === 'finished' ? 'FT' : m.status === 'live' ? 'LIVE' : 'NS',
      status_long: m.status,
      round: m.matchday ? `${m.group_name} · ${m.matchday}` : m.group_name,
      venue: m.venue ?? null,
      home_id: m.home_club_id,
      home_name: m.home_name,
      home_logo: m.home_logo ?? null,
      away_id: m.away_club_id,
      away_name: m.away_name,
      away_logo: m.away_logo ?? null,
      home_score: m.home_score,
      away_score: m.away_score,
    };
    if (m.status === 'finished') results.unshift(item);
    else schedule.push(item);
  }

  return {
    source: 'local_db' as const,
    league: DEMO_LEAGUES[0],
    season: 2025,
    clubs,
    standings,
    schedule,
    results,
  };
}

function buildDemoLeaguePayload(leagueId: number, season: number) {
  const league = DEMO_LEAGUES.find((l) => l.id === leagueId) || DEMO_LEAGUES[1];
  const seeds = DEMO_LEAGUE_CLUBS[league.id] || DEMO_LEAGUE_CLUBS[39];

  const clubs: NormalizedClub[] = seeds.map((s) => ({
    id: s.id,
    name: s.name,
    code: s.code,
    country: league.country,
    founded: s.founded,
    logo: null,
    primary_color: s.color,
    secondary_color: '#FFFFFF',
    venue_name: s.stadium,
    venue_city: s.city,
    venue_capacity: s.capacity,
  }));

  const standings: NormalizedStandingRow[] = seeds.map((s, idx) => ({
    rank: idx + 1,
    group: league.name,
    team_id: s.id,
    team_name: s.name,
    team_logo: null,
    team_color: s.color,
    played: s.p,
    won: s.w,
    drawn: s.d,
    lost: s.l,
    goals_for: s.gf,
    goals_against: s.ga,
    goal_diff: s.gf - s.ga,
    points: s.w * 3 + s.d,
    form: s.form,
    description: idx < 4 ? 'Continental Qualification' : null,
  }));

  const now = Date.now();
  const schedule: NormalizedFixture[] = [];
  const results: NormalizedFixture[] = [];
  for (let i = 0; i < Math.min(3, seeds.length - 1); i++) {
    const home = seeds[i];
    const away = seeds[(i + 1) % seeds.length];
    schedule.push({
      id: league.id * 1000 + i + 1,
      date: new Date(now + (i + 2) * 86400000).toISOString(),
      status_short: 'NS',
      status_long: 'Not Started',
      round: 'Regular Season',
      venue: home.stadium,
      home_id: home.id,
      home_name: home.name,
      home_logo: null,
      away_id: away.id,
      away_name: away.name,
      away_logo: null,
      home_score: null,
      away_score: null,
    });
    results.push({
      id: league.id * 1000 + 100 + i + 1,
      date: new Date(now - (i + 3) * 86400000).toISOString(),
      status_short: 'FT',
      status_long: 'Match Finished',
      round: 'Regular Season',
      venue: away.stadium,
      home_id: away.id,
      home_name: away.name,
      home_logo: null,
      away_id: home.id,
      away_name: home.name,
      away_logo: null,
      home_score: 1 + (i % 2),
      away_score: 2 - (i % 2),
    });
  }

  return {
    source: 'demo' as const,
    league,
    season,
    clubs,
    standings,
    schedule,
    results,
  };
}

// ── GET /api/football-data/status ────────────────────────────────────────────
router.get('/status', async (_req: Request, res: Response) => {
  const configured = Boolean(getApiKey());
  let cacheEntries = 0;
  try {
    const r = await pool.query('SELECT COUNT(*) FROM football_api_cache WHERE expires_at > NOW()');
    cacheEntries = parseInt(r.rows[0].count, 10) || 0;
  } catch {
    // ignore
  }
  res.json({
    configured,
    mode: configured ? 'live' : 'demo',
    provider: 'API-Football (v3.football.api-sports.io)',
    cache_entries: cacheEntries,
  });
});

// ── GET /api/football-data/countries ─────────────────────────────────────────
router.get('/countries', async (_req: Request, res: Response, next: NextFunction) => {
  try {
    if (!getApiKey()) {
      res.json({ mode: 'demo', countries: DEMO_COUNTRIES });
      return;
    }

    const raw = await fetchApiFootball<Array<{ name: string; code: string | null; flag: string | null }>>(
      '/countries',
      7 * 24 * 3600 // 7 days cache
    );
    const countries: NormalizedCountry[] = raw
      .filter((c) => c.name)
      .sort((a, b) => a.name.localeCompare(b.name));

    res.json({ mode: 'live', countries });
  } catch (err) {
    next(err);
  }
});

// ── GET /api/football-data/leagues?country=Haiti ─────────────────────────────
router.get('/leagues', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const country = String(req.query.country || 'Haiti').trim();

    if (!getApiKey()) {
      const filtered = country
        ? DEMO_LEAGUES.filter((l) => l.country.toLowerCase() === country.toLowerCase())
        : DEMO_LEAGUES;
      res.json({
        mode: 'demo',
        country,
        leagues: filtered.length > 0 ? filtered : DEMO_LEAGUES,
      });
      return;
    }

    interface RawLeagueItem {
      league: { id: number; name: string; type: string; logo: string | null };
      country: { name: string; flag: string | null };
      seasons: Array<{ year: number; current: boolean }>;
    }

    const raw = await fetchApiFootball<RawLeagueItem[]>(
      `/leagues?country=${encodeURIComponent(country)}`,
      24 * 3600 // 24h cache
    );

    const leagues: NormalizedLeague[] = raw
      .map((item) => {
        const seasons = (item.seasons || []).map((s) => s.year).sort((a, b) => b - a);
        const currentObj = (item.seasons || []).find((s) => s.current);
        return {
          id: item.league.id,
          name: item.league.name,
          type: item.league.type || 'League',
          country: item.country?.name || country,
          logo: item.league.logo || null,
          flag: item.country?.flag || null,
          current_season: currentObj?.year || seasons[0] || new Date().getFullYear(),
          seasons: seasons.slice(0, 6),
        };
      })
      .sort((a, b) => (a.type === 'League' ? -1 : 1) - (b.type === 'League' ? -1 : 1) || a.id - b.id);

    res.json({ mode: 'live', country, leagues });
  } catch (err) {
    next(err);
  }
});

// ── GET /api/football-data/league/:leagueId?season=2025 ──────────────────────
router.get('/league/:leagueId', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const leagueId = parseInt(String(req.params.leagueId), 10);
    if (!Number.isFinite(leagueId) || leagueId <= 0) {
      return next(createError('Invalid league ID', 400));
    }

    const requestedSeason = parseInt(String(req.query.season || new Date().getFullYear()), 10) || 2025;

    if (!getApiKey()) {
      if (leagueId === 9901) {
        const payload = await buildLocalHaitiLeaguePayload();
        res.json(payload);
        return;
      }
      res.json(buildDemoLeaguePayload(leagueId, requestedSeason));
      return;
    }

    // Live API-Football mode with automatic Free-Plan season fallback (2022-2024)
    let seasonToUse = requestedSeason;
    let planNote: string | null = null;

    interface RawTeamEntry {
      team: { id: number; name: string; code: string | null; country: string; founded: number | null; logo: string | null };
      venue?: { name: string | null; city: string | null; capacity: number | null };
    }
    interface RawStandingEntry {
      rank: number;
      group?: string;
      team: { id: number; name: string; logo: string | null };
      points: number;
      goalsDiff: number;
      form?: string | null;
      description?: string | null;
      all: { played: number; win: number; draw: number; lose: number; goals: { for: number; against: number } };
    }
    interface RawStandingsWrapper {
      league: {
        id: number;
        name: string;
        country: string;
        logo: string | null;
        flag: string | null;
        season: number;
        standings: RawStandingEntry[][];
      };
    }
    interface RawFixtureEntry {
      fixture: { id: number; date: string; venue?: { name: string | null }; status: { short: string; long: string } };
      league: { round?: string | null };
      teams: {
        home: { id: number; name: string; logo: string | null };
        away: { id: number; name: string; logo: string | null };
      };
      goals: { home: number | null; away: number | null };
    }

    let rawTeams: RawTeamEntry[] = [];
    try {
      rawTeams = await fetchApiFootball<RawTeamEntry[]>(
        `/teams?league=${leagueId}&season=${seasonToUse}`,
        24 * 3600
      );
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : '';
      const rangeMatch = msg.match(/from\s+(\d{4})\s+to\s+(\d{4})/i);
      if (rangeMatch || /Free plans do not have access to this season/i.test(msg)) {
        const maxFreeSeason = rangeMatch ? parseInt(rangeMatch[2], 10) : 2024;
        const minFreeSeason = rangeMatch ? parseInt(rangeMatch[1], 10) : 2022;
        seasonToUse = Math.min(Math.max(maxFreeSeason, minFreeSeason), maxFreeSeason);
        planNote = `API-Football Free Plan covers seasons ${minFreeSeason}–${maxFreeSeason} (showing ${seasonToUse}/${String(seasonToUse + 1).slice(-2)}). Upgrade API-Football plan for ${requestedSeason}/${String(requestedSeason + 1).slice(-2)} live fixtures.`;
        rawTeams = await fetchApiFootball<RawTeamEntry[]>(
          `/teams?league=${leagueId}&season=${seasonToUse}`,
          24 * 3600
        );
      } else {
        throw err;
      }
    }

    // If still empty for the current/latest season, try recent accessible seasons (2024, 2023, 2022)
    // This makes biennial/quadrennial cups (Gold Cup 2023, World Cup 2022, Euro/Copa 2024) load automatically!
    if (rawTeams.length === 0) {
      const candidates = [2024, 2023, 2022].filter((y) => y !== seasonToUse);
      for (const candidateYear of candidates) {
        const altTeams = await fetchApiFootball<RawTeamEntry[]>(
          `/teams?league=${leagueId}&season=${candidateYear}`,
          24 * 3600
        ).catch(() => [] as RawTeamEntry[]);
        if (altTeams.length > 0) {
          seasonToUse = candidateYear;
          rawTeams = altTeams;
          break;
        }
      }
    }

    const [rawStandingsRes, rawFixtures] = await Promise.all([
      fetchApiFootball<RawStandingsWrapper[]>(
        `/standings?league=${leagueId}&season=${seasonToUse}`,
        6 * 3600
      ).catch(() => [] as RawStandingsWrapper[]),
      fetchApiFootball<RawFixtureEntry[]>(
        `/fixtures?league=${leagueId}&season=${seasonToUse}`,
        3 * 3600
      ).catch(() => [] as RawFixtureEntry[]),
    ]);

    const clubs: NormalizedClub[] = rawTeams.map((t) => ({
      id: t.team.id,
      name: t.team.name,
      code: t.team.code || t.team.name.slice(0, 3).toUpperCase(),
      country: t.team.country || '',
      founded: t.team.founded ?? null,
      logo: t.team.logo ?? null,
      venue_name: t.venue?.name ?? null,
      venue_city: t.venue?.city ?? null,
      venue_capacity: t.venue?.capacity ?? null,
    }));

    const standingsWrapper = rawStandingsRes[0]?.league;
    const standings: NormalizedStandingRow[] = [];
    if (standingsWrapper?.standings) {
      for (const groupArr of standingsWrapper.standings) {
        for (const row of groupArr) {
          standings.push({
            rank: row.rank,
            group: row.group || standingsWrapper.name || 'Standings',
            team_id: row.team.id,
            team_name: row.team.name,
            team_logo: row.team.logo ?? null,
            played: row.all?.played ?? 0,
            won: row.all?.win ?? 0,
            drawn: row.all?.draw ?? 0,
            lost: row.all?.lose ?? 0,
            goals_for: row.all?.goals?.for ?? 0,
            goals_against: row.all?.goals?.against ?? 0,
            goal_diff: row.goalsDiff ?? 0,
            points: row.points ?? 0,
            form: row.form ?? null,
            description: row.description ?? null,
          });
        }
      }
    }

    const finishedCodes = new Set(['FT', 'AET', 'PEN']);
    const schedule: NormalizedFixture[] = [];
    const results: NormalizedFixture[] = [];

    for (const f of rawFixtures) {
      const normalized: NormalizedFixture = {
        id: f.fixture.id,
        date: f.fixture.date,
        status_short: f.fixture.status?.short || 'NS',
        status_long: f.fixture.status?.long || 'Scheduled',
        round: f.league?.round ?? null,
        venue: f.fixture.venue?.name ?? null,
        home_id: f.teams.home.id,
        home_name: f.teams.home.name,
        home_logo: f.teams.home.logo ?? null,
        away_id: f.teams.away.id,
        away_name: f.teams.away.name,
        away_logo: f.teams.away.logo ?? null,
        home_score: f.goals?.home ?? null,
        away_score: f.goals?.away ?? null,
      };
      if (finishedCodes.has(normalized.status_short)) {
        results.push(normalized);
      } else {
        schedule.push(normalized);
      }
    }

    schedule.sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());
    results.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());

    res.json({
      source: 'live',
      plan_note: planNote,
      league: {
        id: leagueId,
        name: standingsWrapper?.name || `League #${leagueId}`,
        type: 'League',
        country: standingsWrapper?.country || clubs[0]?.country || '',
        logo: standingsWrapper?.logo ?? null,
        flag: standingsWrapper?.flag ?? null,
        current_season: seasonToUse,
        seasons: Array.from(new Set([seasonToUse, 2024, 2023, 2022])).sort((a, b) => b - a),
      },
      season: seasonToUse,
      clubs,
      standings,
      schedule: schedule.slice(0, 60),
      results: results.slice(0, 60),
    });
  } catch (err) {
    next(err);
  }
});

// ── GET /api/football-data/team/:teamId — National Team or Club Live Fixtures & Info ──
router.get('/team/:teamId', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const teamId = parseInt(String(req.params.teamId), 10);
    if (!Number.isFinite(teamId) || teamId <= 0) {
      return next(createError('Invalid team ID', 400));
    }

    if (!getApiKey()) {
      res.json({
        source: 'demo',
        team: null,
        season: 2024,
        schedule: [],
        results: [],
      });
      return;
    }

    interface RawTeamInfo {
      team: { id: number; name: string; code: string | null; country: string; founded: number | null; national: boolean; logo: string | null };
      venue?: { name: string | null; city: string | null; capacity: number | null };
    }
    interface RawFixtureEntry {
      fixture: { id: number; date: string; venue?: { name: string | null }; status: { short: string; long: string } };
      league: { name?: string | null; round?: string | null; season?: number };
      teams: {
        home: { id: number; name: string; logo: string | null };
        away: { id: number; name: string; logo: string | null };
      };
      goals: { home: number | null; away: number | null };
    }

    const teamInfoRes = await fetchApiFootball<RawTeamInfo[]>(
      `/teams?id=${teamId}`,
      7 * 24 * 3600
    );
    const info = teamInfoRes[0];

    const requestedSeason = parseInt(String(req.query.season || '2024'), 10) || 2024;
    let seasonToUse = requestedSeason;
    let planNote: string | null = null;
    let rawFixtures: RawFixtureEntry[] = [];

    const tryFetchFixtures = async (yr: number) =>
      fetchApiFootball<RawFixtureEntry[]>(`/fixtures?team=${teamId}&season=${yr}`, 6 * 3600);

    try {
      rawFixtures = await tryFetchFixtures(seasonToUse);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : '';
      const rangeMatch = msg.match(/from\s+(\d{4})\s+to\s+(\d{4})/i);
      if (rangeMatch || /Free plans do not have access to this season/i.test(msg)) {
        seasonToUse = rangeMatch ? parseInt(rangeMatch[2], 10) : 2024;
        planNote = `API-Football Free Plan covers seasons 2022–${seasonToUse}. Showing ${seasonToUse} matches.`;
        rawFixtures = await tryFetchFixtures(seasonToUse).catch(() => []);
      } else {
        throw err;
      }
    }

    if (rawFixtures.length === 0) {
      for (const fallbackYr of [2024, 2023, 2022].filter((y) => y !== seasonToUse)) {
        const alt = await tryFetchFixtures(fallbackYr).catch(() => [] as RawFixtureEntry[]);
        if (alt.length > 0) {
          seasonToUse = fallbackYr;
          rawFixtures = alt;
          break;
        }
      }
    }

    const finishedCodes = new Set(['FT', 'AET', 'PEN']);
    const schedule: NormalizedFixture[] = [];
    const results: NormalizedFixture[] = [];

    for (const f of rawFixtures) {
      const item: NormalizedFixture = {
        id: f.fixture.id,
        date: f.fixture.date,
        status_short: f.fixture.status?.short || 'NS',
        status_long: f.fixture.status?.long || 'Scheduled',
        round: [f.league?.name, f.league?.round].filter(Boolean).join(' · ') || null,
        venue: f.fixture.venue?.name ?? null,
        home_id: f.teams.home.id,
        home_name: f.teams.home.name,
        home_logo: f.teams.home.logo ?? null,
        away_id: f.teams.away.id,
        away_name: f.teams.away.name,
        away_logo: f.teams.away.logo ?? null,
        home_score: f.goals?.home ?? null,
        away_score: f.goals?.away ?? null,
      };
      if (finishedCodes.has(item.status_short)) results.push(item);
      else schedule.push(item);
    }

    schedule.sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());
    results.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());

    res.json({
      source: 'live',
      plan_note: planNote,
      season: seasonToUse,
      team: info
        ? {
            id: info.team.id,
            name: info.team.name,
            code: info.team.code,
            country: info.team.country,
            founded: info.team.founded,
            national: info.team.national,
            logo: info.team.logo,
            venue_name: info.venue?.name ?? null,
            venue_city: info.venue?.city ?? null,
            venue_capacity: info.venue?.capacity ?? null,
          }
        : null,
      schedule: schedule.slice(0, 30),
      results: results.slice(0, 30),
    });
  } catch (err) {
    next(err);
  }
});

// ── POST /api/football-data/sync-championship (Admin) ────────────────────────
// Syncs Haiti's Championnat National D1 standings & club logos from API-Football
router.post('/sync-championship', authenticateToken, async (_req: Request, res: Response, next: NextFunction) => {
  try {
    if (!getApiKey()) {
      res.status(400).json({
        error: 'API_FOOTBALL_KEY is not set in backend/.env. Add a free key from dashboard.api-football.com to enable live sync.',
      });
      return;
    }

    interface RawLeagueItem {
      league: { id: number; name: string };
      seasons: Array<{ year: number; current: boolean }>;
    }

    const haitiLeagues = await fetchApiFootball<RawLeagueItem[]>('/leagues?country=Haiti', 12 * 3600);
    if (!haitiLeagues.length) {
      res.status(404).json({ error: 'No Haiti league found in API-Football.' });
      return;
    }

    const primary = haitiLeagues[0];
    const currentSeason =
      primary.seasons.find((s) => s.current)?.year ||
      primary.seasons.map((s) => s.year).sort((a, b) => b - a)[0] ||
      new Date().getFullYear();

    interface RawStandingEntry {
      group?: string;
      team: { id: number; name: string; logo: string | null };
      points: number;
      all: { played: number; win: number; draw: number; lose: number; goals: { for: number; against: number } };
    }
    interface RawStandingsWrapper {
      league: { standings: RawStandingEntry[][] };
    }

    let seasonToSync = currentSeason;
    let standingsRes: RawStandingsWrapper[] = [];
    try {
      standingsRes = await fetchApiFootball<RawStandingsWrapper[]>(
        `/standings?league=${primary.league.id}&season=${seasonToSync}`,
        1800
      );
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : '';
      const rangeMatch = msg.match(/from\s+(\d{4})\s+to\s+(\d{4})/i);
      if (rangeMatch || /Free plans do not have access to this season/i.test(msg)) {
        seasonToSync = rangeMatch ? parseInt(rangeMatch[2], 10) : 2024;
        standingsRes = await fetchApiFootball<RawStandingsWrapper[]>(
          `/standings?league=${primary.league.id}&season=${seasonToSync}`,
          1800
        );
      } else {
        throw err;
      }
    }

    // Map API-Football Haiti team names/IDs cleanly to our exact 14 local club slugs
    const HAITI_TEAM_SLUG_MAP: Record<number, string> = {
      4433: 'fica',
      4439: 'tempete-fc',
      4437: 'racing-fc-gonaives',
      4428: 'baltimore-sc',
      4438: 'real-hope',
      4429: 'as-capoise',
      4431: 'cosmopolites-sc',
      4435: 'ouanaminthe-fc',
      4441: 'violette-ac',
      4446: 'juventus-cayes',
      4426: 'america-fc',
      4432: 'don-bosco',
      4430: 'cavaly-as',
      4436: 'rc-haitien',
    };

    // Sync official team logos from /teams first
    interface RawHaitiTeam {
      team: { id: number; name: string; logo: string | null };
    }
    const teamsRes = await fetchApiFootball<RawHaitiTeam[]>(
      `/teams?league=${primary.league.id}&season=${seasonToSync}`,
      24 * 3600
    ).catch(() => [] as RawHaitiTeam[]);

    let updatedCount = 0;
    const syncedSlugs = new Set<string>();

    for (const t of teamsRes) {
      const targetSlug = HAITI_TEAM_SLUG_MAP[t.team.id];
      if (!targetSlug || !t.team.logo) continue;
      const r = await pool.query(
        `UPDATE championship_clubs SET logo_url = $1, updated_at = NOW() WHERE slug = $2 RETURNING id`,
        [t.team.logo, targetSlug]
      );
      if (r.rows.length > 0) syncedSlugs.add(targetSlug);
    }

    const groups = standingsRes[0]?.league?.standings || [];
    for (const groupArr of groups) {
      for (const row of groupArr) {
        const targetSlug = HAITI_TEAM_SLUG_MAP[row.team.id];
        const matchRes = targetSlug
          ? await pool.query(
              `UPDATE championship_clubs
               SET played = $1, won = $2, drawn = $3, lost = $4, goals_for = $5, goals_against = $6, points = $7,
                   logo_url = COALESCE(NULLIF($8, ''), logo_url),
                   updated_at = NOW()
               WHERE slug = $9
               RETURNING id`,
              [
                row.all.played,
                row.all.win,
                row.all.draw,
                row.all.lose,
                row.all.goals.for,
                row.all.goals.against,
                row.points,
                row.team.logo || '',
                targetSlug,
              ]
            )
          : await pool.query(
              `UPDATE championship_clubs
               SET played = $1, won = $2, drawn = $3, lost = $4, goals_for = $5, goals_against = $6, points = $7,
                   logo_url = COALESCE(NULLIF($8, ''), logo_url),
                   updated_at = NOW()
               WHERE LOWER(name) = LOWER($9)
               RETURNING id`,
              [
                row.all.played,
                row.all.win,
                row.all.draw,
                row.all.lose,
                row.all.goals.for,
                row.all.goals.against,
                row.points,
                row.team.logo || '',
                row.team.name,
              ]
            );
        if (matchRes.rows.length > 0) {
          updatedCount += 1;
          if (targetSlug) syncedSlugs.add(targetSlug);
        }
      }
    }

    // Also sync REAL Haiti matches (fixtures & results) from API-Football into championship_matches!
    interface RawHaitiFixture {
      fixture: { id: number; date: string; venue?: { name: string | null }; status: { short: string } };
      league: { round?: string | null };
      teams: { home: { id: number }; away: { id: number } };
      goals: { home: number | null; away: number | null };
    }
    const fixturesRes = await fetchApiFootball<RawHaitiFixture[]>(
      `/fixtures?league=${primary.league.id}&season=${seasonToSync}`,
      3 * 3600
    ).catch(() => [] as RawHaitiFixture[]);

    const localClubsRes = await pool.query<{ id: string; slug: string; group_name: string }>(
      'SELECT id, slug, group_name FROM championship_clubs'
    );
    const localBySlug = new Map(localClubsRes.rows.map((r) => [r.slug, r]));

    const mappedFixtures = fixturesRes
      .map((f) => {
        const hSlug = HAITI_TEAM_SLUG_MAP[f.teams.home.id];
        const aSlug = HAITI_TEAM_SLUG_MAP[f.teams.away.id];
        const homeClub = hSlug ? localBySlug.get(hSlug) : undefined;
        const awayClub = aSlug ? localBySlug.get(aSlug) : undefined;
        if (!homeClub || !awayClub || homeClub.id === awayClub.id) return null;

        const st = f.fixture.status?.short || 'NS';
        const status =
          ['FT', 'AET', 'PEN'].includes(st)
            ? 'finished'
            : ['1H', '2H', 'HT', 'ET', 'P', 'LIVE'].includes(st)
              ? 'live'
              : ['PST', 'CANC', 'ABD', 'SUSP'].includes(st)
                ? 'postponed'
                : 'scheduled';

        return {
          season: `${seasonToSync}`,
          group_name: homeClub.group_name === awayClub.group_name ? homeClub.group_name : 'Championship',
          matchday: f.league?.round || null,
          home_club_id: homeClub.id,
          away_club_id: awayClub.id,
          match_date: f.fixture.date,
          venue: f.fixture.venue?.name || null,
          status,
          home_score: f.goals?.home ?? null,
          away_score: f.goals?.away ?? null,
        };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);

    let syncedMatchesCount = 0;
    if (mappedFixtures.length > 0) {
      await pool.query('DELETE FROM championship_matches');
      for (const m of mappedFixtures) {
        await pool.query(
          `INSERT INTO championship_matches
            (season, group_name, matchday, home_club_id, away_club_id, match_date, venue, status, home_score, away_score)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
          [
            m.season,
            m.group_name,
            m.matchday,
            m.home_club_id,
            m.away_club_id,
            m.match_date,
            m.venue,
            m.status,
            m.home_score,
            m.away_score,
          ]
        );
        syncedMatchesCount += 1;
      }
    }

    res.json({
      message: `Synced ${Math.max(updatedCount, syncedSlugs.size)} Haiti club(s) & ${syncedMatchesCount} real match(es) from ${primary.league.name} (${seasonToSync}).`,
      league: primary.league.name,
      season: seasonToSync,
      updated: Math.max(updatedCount, syncedSlugs.size),
      matches_synced: syncedMatchesCount,
    });
  } catch (err) {
    next(err);
  }
});

// ── DELETE /api/football-data/cache (Admin) ──────────────────────────────────
router.delete('/cache', authenticateToken, async (_req: Request, res: Response, next: NextFunction) => {
  try {
    await pool.query('DELETE FROM football_api_cache');
    res.json({ message: 'Football API cache cleared.' });
  } catch (err) {
    next(err);
  }
});

export default router;

