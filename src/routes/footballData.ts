import { Router, Request, Response, NextFunction } from 'express';
import pool from '../db/pool';
import { authenticateToken } from '../middleware/auth';
import { createError } from '../middleware/errorHandler';

const router = Router();

const FOOTBALL_DATA_BASE = 'https://api.football-data.org/v4';
const THESPORTSDB_BASE = () =>
  `https://www.thesportsdb.com/api/v1/json/${(process.env.THESPORTSDB_API_KEY || '123').trim()}`;

function getFootballDataKey(): string {
  return (process.env.FOOTBALL_DATA_API_KEY || '').trim();
}

// ── PostgreSQL Smart Cache Helpers ───────────────────────────────────────────
async function getCached<T>(key: string, allowStale = false): Promise<T | null> {
  try {
    const q = allowStale
      ? 'SELECT payload FROM football_api_cache WHERE cache_key = $1'
      : 'SELECT payload FROM football_api_cache WHERE cache_key = $1 AND expires_at > NOW()';
    const res = await pool.query(q, [key]);
    if (res.rows.length > 0) {
      return res.rows[0].payload as T;
    }
  } catch {
    // Non-fatal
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
    // Non-fatal
  }
}

// ── Normalized Types (exact same contract for all frontend components) ───────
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

// ── Master Competition Registry (Maps IDs across football-data.org + TheSportsDB) ──
interface LeagueRegistryEntry {
  id: number;
  name: string;
  type: 'League' | 'Cup';
  country: string;
  flag: string | null;
  fdCode?: string; // football-data.org free-forever competition code
  tsdbId?: string; // TheSportsDB league ID
  tsdbName?: string; // TheSportsDB exact league name for team lookup
  seasons: number[];
}

const LEAGUE_REGISTRY: LeagueRegistryEntry[] = [
  { id: 379, name: 'Ligue Haïtienne (National D1)', type: 'League', country: 'Haiti', flag: 'https://flagcdn.com/w80/ht.png', seasons: [2026, 2025, 2024] },
  { id: 39, name: 'Premier League', type: 'League', country: 'England', flag: 'https://flagcdn.com/w80/gb-eng.png', fdCode: 'PL', tsdbId: '4328', tsdbName: 'English Premier League', seasons: [2026, 2025, 2024] },
  { id: 40, name: 'EFL Championship', type: 'League', country: 'England', flag: 'https://flagcdn.com/w80/gb-eng.png', fdCode: 'ELC', tsdbId: '4329', tsdbName: 'English League Championship', seasons: [2026, 2025, 2024] },
  { id: 140, name: 'La Liga', type: 'League', country: 'Spain', flag: 'https://flagcdn.com/w80/es.png', fdCode: 'PD', tsdbId: '4335', tsdbName: 'Spanish La Liga', seasons: [2026, 2025, 2024] },
  { id: 61, name: 'Ligue 1', type: 'League', country: 'France', flag: 'https://flagcdn.com/w80/fr.png', fdCode: 'FL1', tsdbId: '4334', tsdbName: 'French Ligue 1', seasons: [2026, 2025, 2024] },
  { id: 78, name: 'Bundesliga', type: 'League', country: 'Germany', flag: 'https://flagcdn.com/w80/de.png', fdCode: 'BL1', tsdbId: '4331', tsdbName: 'German Bundesliga', seasons: [2026, 2025, 2024] },
  { id: 135, name: 'Serie A', type: 'League', country: 'Italy', flag: 'https://flagcdn.com/w80/it.png', fdCode: 'SA', tsdbId: '4332', tsdbName: 'Italian Serie A', seasons: [2026, 2025, 2024] },
  { id: 88, name: 'Eredivisie', type: 'League', country: 'Netherlands', flag: 'https://flagcdn.com/w80/nl.png', fdCode: 'DED', tsdbId: '4337', tsdbName: 'Dutch Eredivisie', seasons: [2026, 2025, 2024] },
  { id: 94, name: 'Primeira Liga', type: 'League', country: 'Portugal', flag: 'https://flagcdn.com/w80/pt.png', fdCode: 'PPL', tsdbId: '4344', tsdbName: 'Portuguese Primeira Liga', seasons: [2026, 2025, 2024] },
  { id: 2, name: 'UEFA Champions League', type: 'Cup', country: 'Europe', flag: null, fdCode: 'CL', tsdbId: '4480', tsdbName: 'UEFA Champions League', seasons: [2026, 2025, 2024] },
  { id: 253, name: 'Major League Soccer', type: 'League', country: 'USA', flag: 'https://flagcdn.com/w80/us.png', tsdbId: '4346', tsdbName: 'American Major League Soccer', seasons: [2026, 2025, 2024] },
  { id: 262, name: 'Liga MX', type: 'League', country: 'Mexico', flag: 'https://flagcdn.com/w80/mx.png', tsdbId: '4350', tsdbName: 'Mexican Primera League', seasons: [2026, 2025, 2024] },
  { id: 71, name: 'Brasileirão Série A', type: 'League', country: 'Brazil', flag: 'https://flagcdn.com/w80/br.png', fdCode: 'BSA', tsdbId: '4351', tsdbName: 'Brazilian Serie A', seasons: [2026, 2025, 2024] },
  { id: 128, name: 'Liga Profesional Argentina', type: 'League', country: 'Argentina', flag: 'https://flagcdn.com/w80/ar.png', tsdbId: '4406', tsdbName: 'Argentinian Primera Division', seasons: [2026, 2025, 2024] },
  { id: 203, name: 'Süper Lig', type: 'League', country: 'Turkey', flag: 'https://flagcdn.com/w80/tr.png', tsdbId: '4339', tsdbName: 'Turkish Super Lig', seasons: [2026, 2025, 2024] },
  { id: 307, name: 'Saudi Pro League', type: 'League', country: 'Saudi Arabia', flag: 'https://flagcdn.com/w80/sa.png', tsdbId: '4668', tsdbName: 'Saudi-Arabian Pro League', seasons: [2026, 2025, 2024] },
  { id: 1, name: 'FIFA World Cup', type: 'Cup', country: 'World', flag: null, fdCode: 'WC', tsdbId: '4429', tsdbName: 'FIFA World Cup', seasons: [2026, 2022] },
  { id: 4, name: 'UEFA Euro', type: 'Cup', country: 'Europe', flag: null, fdCode: 'EC', tsdbId: '4502', tsdbName: 'UEFA European Championships', seasons: [2024] },
  { id: 9, name: 'Copa América', type: 'Cup', country: 'World', flag: null, tsdbId: '4499', tsdbName: 'Copa America', seasons: [2024] },
  { id: 6, name: 'Africa Cup of Nations', type: 'Cup', country: 'World', flag: null, tsdbId: '4497', tsdbName: 'Africa Cup of Nations', seasons: [2025, 2023] },
  { id: 22, name: 'CONCACAF Gold Cup', type: 'Cup', country: 'World', flag: null, tsdbId: '4503', tsdbName: 'CONCACAF Gold Cup', seasons: [2025, 2023] },
  { id: 536, name: 'CONCACAF Nations League', type: 'Cup', country: 'World', flag: null, tsdbId: '4889', tsdbName: 'CONCACAF Nations League', seasons: [2026, 2025, 2024] },
  { id: 16, name: 'CONCACAF Champions Cup', type: 'Cup', country: 'World', flag: null, tsdbId: '4506', tsdbName: 'CONCACAF Champions League', seasons: [2025, 2024] },
  { id: 31, name: 'WC Qualifiers CONCACAF', type: 'Cup', country: 'World', flag: null, tsdbId: '4429', tsdbName: 'FIFA World Cup', seasons: [2025, 2024, 2022] },
  { id: 537, name: 'CONCACAF U-20', type: 'Cup', country: 'World', flag: null, tsdbId: '4503', tsdbName: 'CONCACAF Gold Cup', seasons: [2024, 2023] },
];

const FEATURED_COUNTRIES: NormalizedCountry[] = [
  { name: 'Haiti', code: 'HT', flag: 'https://flagcdn.com/w80/ht.png' },
  { name: 'England', code: 'GB-ENG', flag: 'https://flagcdn.com/w80/gb-eng.png' },
  { name: 'Spain', code: 'ES', flag: 'https://flagcdn.com/w80/es.png' },
  { name: 'France', code: 'FR', flag: 'https://flagcdn.com/w80/fr.png' },
  { name: 'Germany', code: 'DE', flag: 'https://flagcdn.com/w80/de.png' },
  { name: 'Italy', code: 'IT', flag: 'https://flagcdn.com/w80/it.png' },
  { name: 'Netherlands', code: 'NL', flag: 'https://flagcdn.com/w80/nl.png' },
  { name: 'Portugal', code: 'PT', flag: 'https://flagcdn.com/w80/pt.png' },
  { name: 'USA', code: 'US', flag: 'https://flagcdn.com/w80/us.png' },
  { name: 'Mexico', code: 'MX', flag: 'https://flagcdn.com/w80/mx.png' },
  { name: 'Brazil', code: 'BR', flag: 'https://flagcdn.com/w80/br.png' },
  { name: 'Argentina', code: 'AR', flag: 'https://flagcdn.com/w80/ar.png' },
  { name: 'Turkey', code: 'TR', flag: 'https://flagcdn.com/w80/tr.png' },
  { name: 'Saudi Arabia', code: 'SA', flag: 'https://flagcdn.com/w80/sa.png' },
  { name: 'Europe', code: 'EU', flag: null },
  { name: 'World', code: 'INT', flag: null },
];

// ── Provider 1: football-data.org v4 (FREE FOREVER — 10 req/min, NO daily cap!) ──
// Automatic throttling via X-Requests-Available-Minute & X-RequestCounter-Reset response headers
let fdoPausedUntil = 0;

async function fetchFootballDataOrg<T>(endpoint: string, ttlSeconds: number): Promise<T | null> {
  const key = getFootballDataKey();
  if (!key) return null;

  const cacheKey = `fdo:${endpoint}`;
  const cached = await getCached<T>(cacheKey);
  if (cached !== null) return cached;

  // Respect automatic rate-limit cooldown window from previous response headers
  if (Date.now() < fdoPausedUntil) {
    return await getCached<T>(cacheKey, true);
  }

  try {
    const res = await fetch(`${FOOTBALL_DATA_BASE}${endpoint}`, {
      headers: { 'X-Auth-Token': key, Accept: 'application/json' },
    });

    const availHeader = res.headers.get('x-requests-available-minute');
    const resetHeader = res.headers.get('x-requestcounter-reset');
    const avail = availHeader !== null ? parseInt(availHeader, 10) : null;
    const resetSec = resetHeader !== null ? parseInt(resetHeader, 10) : 60;

    if (res.status === 429 || (avail !== null && avail <= 1)) {
      const waitSec = Number.isFinite(resetSec) && resetSec > 0 ? Math.min(resetSec, 65) : 60;
      fdoPausedUntil = Date.now() + waitSec * 1000;
    }

    if (!res.ok) {
      return await getCached<T>(cacheKey, true);
    }
    const json = (await res.json()) as T;
    await setCached(cacheKey, json, ttlSeconds);
    return json;
  } catch {
    return await getCached<T>(cacheKey, true);
  }
}

async function fetchLeagueFromFootballDataOrg(entry: LeagueRegistryEntry, requestedSeason: number) {
  if (!entry.fdCode || !getFootballDataKey()) return null;

  interface FDStandingsRes {
    competition?: { name?: string; emblem?: string; area?: { name?: string; flag?: string } };
    season?: { startDate?: string };
    standings?: Array<{
      type?: string;
      group?: string | null;
      table?: Array<{
        position: number;
        team: { id: number; name: string; shortName?: string; tla?: string; crest?: string };
        playedGames: number;
        won: number;
        draw: number;
        lost: number;
        points: number;
        goalsFor: number;
        goalsAgainst: number;
        goalDifference: number;
        form?: string | null;
      }>;
    }>;
  }

  interface FDTeamsRes {
    teams?: Array<{
      id: number;
      name: string;
      tla?: string;
      crest?: string;
      founded?: number;
      venue?: string;
      address?: string;
      area?: { name?: string };
    }>;
  }

  interface FDMatchesRes {
    matches?: Array<{
      id: number;
      utcDate: string;
      status: string;
      matchday?: number;
      stage?: string;
      homeTeam: { id: number; name: string; crest?: string };
      awayTeam: { id: number; name: string; crest?: string };
      score?: { fullTime?: { home: number | null; away: number | null } };
    }>;
  }

  // Omit ?season= for current/latest season so football-data.org always returns the active live season
  const useExplicitSeason = requestedSeason && requestedSeason >= 2022 && requestedSeason <= 2025;
  const seasonQuery = useExplicitSeason ? `?season=${requestedSeason}` : '';
  const [stRes, teamsRes, matchesRes] = await Promise.all([
    fetchFootballDataOrg<FDStandingsRes>(`/competitions/${entry.fdCode}/standings${seasonQuery}`, 4 * 3600),
    fetchFootballDataOrg<FDTeamsRes>(`/competitions/${entry.fdCode}/teams${seasonQuery}`, 24 * 3600),
    fetchFootballDataOrg<FDMatchesRes>(`/competitions/${entry.fdCode}/matches${seasonQuery}`, 3 * 3600),
  ]);

  if (!stRes && !teamsRes && !matchesRes) return null;

  const actualSeason = stRes?.season?.startDate
    ? parseInt(stRes.season.startDate.slice(0, 4), 10) || requestedSeason
    : requestedSeason;

  const clubs: NormalizedClub[] = (teamsRes?.teams || []).map((t) => ({
    id: t.id,
    name: t.name,
    code: t.tla || t.name.slice(0, 3).toUpperCase(),
    country: t.area?.name || entry.country,
    founded: t.founded ?? null,
    logo: t.crest ?? null,
    venue_name: t.venue ?? null,
    venue_city: null,
    venue_capacity: null,
  }));

  const standings: NormalizedStandingRow[] = [];
  const totalTables = (stRes?.standings || []).filter((s) => !s.type || s.type === 'TOTAL');
  for (const tbl of totalTables) {
    const grp = tbl.group ? tbl.group.replace(/_/g, ' ') : stRes?.competition?.name || entry.name;
    for (const row of tbl.table || []) {
      standings.push({
        rank: row.position,
        group: grp,
        team_id: row.team.id,
        team_name: row.team.name,
        team_logo: row.team.crest ?? null,
        played: row.playedGames,
        won: row.won,
        drawn: row.draw,
        lost: row.lost,
        goals_for: row.goalsFor,
        goals_against: row.goalsAgainst,
        goal_diff: row.goalDifference,
        points: row.points,
        form: row.form ?? null,
        description: row.position <= 4 ? 'Qualification' : null,
      });
    }
  }

  const schedule: NormalizedFixture[] = [];
  const results: NormalizedFixture[] = [];
  for (const m of matchesRes?.matches || []) {
    const isFinished = m.status === 'FINISHED';
    const isLive = m.status === 'IN_PLAY' || m.status === 'PAUSED';
    const normalized: NormalizedFixture = {
      id: m.id,
      date: m.utcDate,
      status_short: isFinished ? 'FT' : isLive ? 'LIVE' : m.status === 'POSTPONED' ? 'PST' : 'NS',
      status_long: m.status,
      round: m.matchday ? `Matchday ${m.matchday}` : m.stage?.replace(/_/g, ' ') || null,
      venue: null,
      home_id: m.homeTeam.id,
      home_name: m.homeTeam.name,
      home_logo: m.homeTeam.crest ?? null,
      away_id: m.awayTeam.id,
      away_name: m.awayTeam.name,
      away_logo: m.awayTeam.crest ?? null,
      home_score: m.score?.fullTime?.home ?? null,
      away_score: m.score?.fullTime?.away ?? null,
    };
    if (isFinished) results.push(normalized);
    else schedule.push(normalized);
  }

  schedule.sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());
  results.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());

  return {
    source: 'live' as const,
    provider: 'football-data.org',
    plan_note: null as string | null,
    league: {
      id: entry.id,
      name: stRes?.competition?.name || entry.name,
      type: entry.type,
      country: stRes?.competition?.area?.name || entry.country,
      logo: stRes?.competition?.emblem ?? null,
      flag: stRes?.competition?.area?.flag || entry.flag,
      current_season: actualSeason,
      seasons: Array.from(new Set([actualSeason, ...entry.seasons])).sort((a, b) => b - a),
    },
    season: actualSeason,
    clubs,
    standings,
    schedule: schedule.slice(0, 60),
    results: results.slice(0, 60),
  };
}

// ── Provider 2: TheSportsDB v1 (100% FREE, NO SUSPENSION, key "123" built-in) ──
async function fetchTheSportsDB<T>(endpoint: string, ttlSeconds: number): Promise<T | null> {
  const cacheKey = `tsdb:${endpoint}`;
  const cached = await getCached<T>(cacheKey);
  if (cached !== null) return cached;

  try {
    const res = await fetch(`${THESPORTSDB_BASE()}${endpoint}`, {
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) return await getCached<T>(cacheKey, true);
    const text = await res.text();
    if (!text.trim().startsWith('{') && !text.trim().startsWith('[')) {
      return await getCached<T>(cacheKey, true);
    }
    const json = JSON.parse(text) as T;
    await setCached(cacheKey, json, ttlSeconds);
    return json;
  } catch {
    return await getCached<T>(cacheKey, true);
  }
}

interface TSDBTeam {
  idTeam: string;
  strTeam: string;
  strTeamShort?: string | null;
  strCountry?: string | null;
  intFormedYear?: string | null;
  strBadge?: string | null;
  strStadium?: string | null;
  strLocation?: string | null;
  intStadiumCapacity?: string | null;
  strColour1?: string | null;
  strColour2?: string | null;
}

interface TSDBTableRow {
  intRank: string;
  idTeam: string;
  strTeam: string;
  strBadge?: string | null;
  strForm?: string | null;
  strDescription?: string | null;
  intPlayed: string;
  intWin: string;
  intDraw: string;
  intLoss: string;
  intGoalsFor: string;
  intGoalsAgainst: string;
  intGoalDifference: string;
  intPoints: string;
}

interface TSDBEvent {
  idEvent: string;
  strEvent?: string;
  strLeague?: string;
  intRound?: string | null;
  dateEvent?: string | null;
  strTime?: string | null;
  strTimestamp?: string | null;
  strVenue?: string | null;
  strStatus?: string | null;
  idHomeTeam?: string | null;
  strHomeTeam?: string | null;
  strHomeTeamBadge?: string | null;
  idAwayTeam?: string | null;
  strAwayTeam?: string | null;
  strAwayTeamBadge?: string | null;
  intHomeScore?: string | null;
  intAwayScore?: string | null;
}

function mapTSDBEvent(ev: TSDBEvent): NormalizedFixture {
  const iso =
    ev.strTimestamp ||
    (ev.dateEvent ? `${ev.dateEvent}T${ev.strTime || '12:00:00'}Z` : new Date().toISOString());
  const hs = ev.intHomeScore !== null && ev.intHomeScore !== undefined && ev.intHomeScore !== ''
    ? parseInt(ev.intHomeScore, 10)
    : null;
  const as = ev.intAwayScore !== null && ev.intAwayScore !== undefined && ev.intAwayScore !== ''
    ? parseInt(ev.intAwayScore, 10)
    : null;
  const isFinished = hs !== null && as !== null;
  return {
    id: ev.idEvent,
    date: iso,
    status_short: isFinished ? 'FT' : 'NS',
    status_long: ev.strStatus || (isFinished ? 'Match Finished' : 'Scheduled'),
    round: [ev.strLeague, ev.intRound ? `Round ${ev.intRound}` : null].filter(Boolean).join(' · ') || null,
    venue: ev.strVenue || null,
    home_id: ev.idHomeTeam || ev.strHomeTeam || 'home',
    home_name: ev.strHomeTeam || 'Home',
    home_logo: ev.strHomeTeamBadge || null,
    away_id: ev.idAwayTeam || ev.strAwayTeam || 'away',
    away_name: ev.strAwayTeam || 'Away',
    away_logo: ev.strAwayTeamBadge || null,
    home_score: Number.isNaN(hs as number) ? null : hs,
    away_score: Number.isNaN(as as number) ? null : as,
  };
}

async function fetchLeagueFromTheSportsDB(
  leagueId: number,
  entry: LeagueRegistryEntry | undefined,
  requestedSeason: number
) {
  const tsdbLeagueId = entry?.tsdbId || String(leagueId);
  const seasonStr = `${requestedSeason}-${requestedSeason + 1}`;
  const altSeasonStr = `${requestedSeason - 1}-${requestedSeason}`;

  const [leagueInfoRes, teamsRes, tableRes, nextRes, pastRes] = await Promise.all([
    fetchTheSportsDB<{ leagues?: Array<{ idLeague: string; strLeague: string; strCountry: string; strBadge?: string }> }>(
      `/lookupleague.php?id=${encodeURIComponent(tsdbLeagueId)}`,
      24 * 3600
    ),
    entry?.tsdbName
      ? fetchTheSportsDB<{ teams?: TSDBTeam[] }>(
          `/search_all_teams.php?l=${encodeURIComponent(entry.tsdbName)}`,
          24 * 3600
        )
      : Promise.resolve(null),
    fetchTheSportsDB<{ table?: TSDBTableRow[] }>(
      `/lookuptable.php?l=${encodeURIComponent(tsdbLeagueId)}&s=${encodeURIComponent(seasonStr)}`,
      6 * 3600
    ),
    fetchTheSportsDB<{ events?: TSDBEvent[] }>(
      `/eventsnextleague.php?id=${encodeURIComponent(tsdbLeagueId)}`,
      3 * 3600
    ),
    fetchTheSportsDB<{ events?: TSDBEvent[] }>(
      `/eventspastleague.php?id=${encodeURIComponent(tsdbLeagueId)}`,
      3 * 3600
    ),
  ]);

  let tableRows = tableRes?.table || [];
  let effectiveSeason = requestedSeason;
  if (tableRows.length === 0) {
    const altTable = await fetchTheSportsDB<{ table?: TSDBTableRow[] }>(
      `/lookuptable.php?l=${encodeURIComponent(tsdbLeagueId)}&s=${encodeURIComponent(altSeasonStr)}`,
      6 * 3600
    );
    if (altTable?.table?.length) {
      tableRows = altTable.table;
      effectiveSeason = requestedSeason - 1;
    }
  }

  const lgMeta = leagueInfoRes?.leagues?.[0];
  let rawTeams = teamsRes?.teams || [];
  if (rawTeams.length === 0 && lgMeta?.strLeague) {
    const fallbackTeams = await fetchTheSportsDB<{ teams?: TSDBTeam[] }>(
      `/search_all_teams.php?l=${encodeURIComponent(lgMeta.strLeague)}`,
      24 * 3600
    );
    rawTeams = fallbackTeams?.teams || [];
  }

  const clubs: NormalizedClub[] = rawTeams.map((t) => ({
    id: t.idTeam,
    name: t.strTeam,
    code: t.strTeamShort || t.strTeam.slice(0, 3).toUpperCase(),
    country: t.strCountry || entry?.country || lgMeta?.strCountry || '',
    founded: t.intFormedYear ? parseInt(t.intFormedYear, 10) || null : null,
    logo: t.strBadge || null,
    primary_color: t.strColour1 || null,
    secondary_color: t.strColour2 || null,
    venue_name: t.strStadium || null,
    venue_city: t.strLocation || null,
    venue_capacity: t.intStadiumCapacity ? parseInt(t.intStadiumCapacity, 10) || null : null,
  }));

  const leagueName = lgMeta?.strLeague || entry?.name || `League #${leagueId}`;
  const standings: NormalizedStandingRow[] = tableRows.map((r) => ({
    rank: parseInt(r.intRank, 10) || 1,
    group: leagueName,
    team_id: r.idTeam,
    team_name: r.strTeam,
    team_logo: r.strBadge || null,
    played: parseInt(r.intPlayed, 10) || 0,
    won: parseInt(r.intWin, 10) || 0,
    drawn: parseInt(r.intDraw, 10) || 0,
    lost: parseInt(r.intLoss, 10) || 0,
    goals_for: parseInt(r.intGoalsFor, 10) || 0,
    goals_against: parseInt(r.intGoalsAgainst, 10) || 0,
    goal_diff: parseInt(r.intGoalDifference, 10) || 0,
    points: parseInt(r.intPoints, 10) || 0,
    form: r.strForm || null,
    description: r.strDescription || null,
  }));

  const schedule = (nextRes?.events || []).map(mapTSDBEvent);
  const results = (pastRes?.events || []).map(mapTSDBEvent);

  const note =
    !getFootballDataKey() && entry?.fdCode
      ? 'Powered by TheSportsDB Free Feed. Add a free FOOTBALL_DATA_API_KEY (football-data.org) for full 20-club tables & all live fixtures.'
      : null;

  return {
    source: 'live' as const,
    provider: 'TheSportsDB',
    plan_note: note,
    league: {
      id: leagueId,
      name: leagueName,
      type: entry?.type || 'League',
      country: lgMeta?.strCountry || entry?.country || '',
      logo: lgMeta?.strBadge || null,
      flag: entry?.flag || null,
      current_season: effectiveSeason,
      seasons: entry?.seasons || [2025, 2024, 2023],
    },
    season: effectiveSeason,
    clubs,
    standings,
    schedule,
    results,
  };
}

// ── Provider 3: Local PostgreSQL Haiti D1 Championship + TheSportsDB Enrichment ──
async function buildHaitiChampionshipPayload(requestedSeason = 2025) {
  const [clubsRes, matchesRes] = await Promise.all([
    pool.query(`
      SELECT *, (goals_for - goals_against) AS goal_difference
      FROM championship_clubs
      ORDER BY group_name ASC, points DESC, (goals_for - goals_against) DESC, goals_for DESC, display_order ASC, name ASC
    `),
    pool.query(`
      SELECT m.*, hc.name AS home_name, hc.logo_url AS home_logo, ac.name AS away_name, ac.logo_url AS away_logo
      FROM championship_matches m
      JOIN championship_clubs hc ON m.home_club_id = hc.id
      JOIN championship_clubs ac ON m.away_club_id = ac.id
      ORDER BY m.match_date ASC
    `),
  ]);

  let clubs: NormalizedClub[] = clubsRes.rows.map((c) => ({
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

  // If local championship_clubs is somehow empty, pull Haiti soccer clubs live from TheSportsDB!
  if (clubs.length === 0) {
    const tsdbHaiti = await fetchTheSportsDB<{ teams?: TSDBTeam[] }>(
      '/search_all_teams.php?s=Soccer&c=Haiti',
      24 * 3600
    );
    clubs = (tsdbHaiti?.teams || [])
      .filter((t) => t.strTeam.toLowerCase() !== 'haiti')
      .map((t) => ({
        id: t.idTeam,
        name: t.strTeam,
        code: t.strTeamShort || t.strTeam.slice(0, 3).toUpperCase(),
        country: 'Haiti',
        founded: t.intFormedYear ? parseInt(t.intFormedYear, 10) || null : null,
        logo: t.strBadge || null,
        primary_color: t.strColour1 || '#00209F',
        secondary_color: t.strColour2 || '#D21034',
        venue_name: t.strStadium || null,
        venue_city: t.strLocation || 'Haiti',
        venue_capacity: t.intStadiumCapacity ? parseInt(t.intStadiumCapacity, 10) || null : null,
      }));
  }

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
    source: 'live' as const,
    provider: 'JW9 Haiti D1 + TheSportsDB',
    plan_note: null as string | null,
    league: {
      id: 379,
      name: 'Ligue Haïtienne — Championnat National D1',
      type: 'League',
      country: 'Haiti',
      logo: null,
      flag: 'https://flagcdn.com/w80/ht.png',
      current_season: requestedSeason || 2025,
      seasons: [2026, 2025, 2024],
    },
    season: requestedSeason || 2025,
    clubs,
    standings,
    schedule,
    results,
  };
}

// ── GET /api/football-data/status ────────────────────────────────────────────
router.get('/status', async (_req: Request, res: Response) => {
  const hasFDO = Boolean(getFootballDataKey());
  let cacheEntries = 0;
  try {
    const r = await pool.query('SELECT COUNT(*) FROM football_api_cache WHERE expires_at > NOW()');
    cacheEntries = parseInt(r.rows[0].count, 10) || 0;
  } catch {
    // ignore
  }
  res.json({
    configured: true,
    mode: 'live',
    provider: hasFDO
      ? 'Hybrid Live (football-data.org + TheSportsDB + JW9 Haiti D1)'
      : 'Hybrid Live (TheSportsDB + JW9 Haiti D1)',
    football_data_org_configured: hasFDO,
    thesportsdb_active: true,
    cache_entries: cacheEntries,
  });
});

// ── GET /api/football-data/countries ─────────────────────────────────────────
router.get('/countries', async (_req: Request, res: Response, next: NextFunction) => {
  try {
    const tsdbCountries = await fetchTheSportsDB<{ countries?: Array<{ name_en: string; flag_url_32?: string }> }>(
      '/all_countries.php',
      7 * 24 * 3600
    );

    const byName = new Map<string, NormalizedCountry>();
    for (const c of FEATURED_COUNTRIES) {
      byName.set(c.name.toLowerCase(), c);
    }
    for (const c of tsdbCountries?.countries || []) {
      if (!c.name_en) continue;
      const key = c.name_en.toLowerCase();
      if (!byName.has(key)) {
        byName.set(key, {
          name: c.name_en,
          code: c.name_en.slice(0, 2).toUpperCase(),
          flag: c.flag_url_32 || null,
        });
      }
    }

    const countries = Array.from(byName.values()).sort((a, b) => a.name.localeCompare(b.name));
    res.json({ mode: 'live', countries });
  } catch (err) {
    next(err);
  }
});

// ── GET /api/football-data/leagues?country=Haiti ─────────────────────────────
router.get('/leagues', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const country = String(req.query.country || 'Haiti').trim();

    // 1. Check our primary registry first (clean top leagues & exact IDs)
    const registryMatches: NormalizedLeague[] = LEAGUE_REGISTRY
      .filter((l) => l.country.toLowerCase() === country.toLowerCase())
      .map((l) => ({
        id: l.id,
        name: l.name,
        type: l.type,
        country: l.country,
        logo: null,
        flag: l.flag,
        current_season: l.seasons[0] || 2025,
        seasons: l.seasons,
      }));

    // 2. Also query TheSportsDB for ANY country in the world!
    const tsdbCountry = country === 'USA' ? 'United States' : country;
    const tsdbRes = await fetchTheSportsDB<{
      countries?: Array<{ idLeague: string; strLeague: string; strBadge?: string | null }>;
    }>(`/search_all_leagues.php?c=${encodeURIComponent(tsdbCountry)}&s=Soccer`, 24 * 3600);

    const seenNames = new Set(registryMatches.map((l) => l.name.toLowerCase()));
    for (const item of tsdbRes?.countries || []) {
      const idNum = parseInt(item.idLeague, 10);
      if (!Number.isFinite(idNum) || !item.strLeague) continue;
      if (seenNames.has(item.strLeague.toLowerCase())) continue;
      seenNames.add(item.strLeague.toLowerCase());
      registryMatches.push({
        id: idNum,
        name: item.strLeague,
        type: 'League',
        country,
        logo: item.strBadge || null,
        flag: null,
        current_season: 2025,
        seasons: [2026, 2025, 2024],
      });
    }

    res.json({ mode: 'live', country, leagues: registryMatches });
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

    const requestedSeason = req.query.season ? parseInt(String(req.query.season), 10) : new Date().getFullYear();

    // Haiti Championnat National D1 (379 or 9901) -> Always backed by our 14-club Haiti D1 DB + TheSportsDB
    if (leagueId === 379 || leagueId === 9901) {
      const payload = await buildHaitiChampionshipPayload(requestedSeason);
      res.json(payload);
      return;
    }

    const entry = LEAGUE_REGISTRY.find(
      (l) => l.id === leagueId || (l.tsdbId && parseInt(l.tsdbId, 10) === leagueId)
    );

    // 1. Try football-data.org first (FULL live 20-club standings, clubs, fixtures & results — never suspends!)
    if (entry?.fdCode && getFootballDataKey()) {
      const fdoPayload = await fetchLeagueFromFootballDataOrg(entry, requestedSeason);
      if (fdoPayload && (fdoPayload.clubs.length > 0 || fdoPayload.standings.length > 0 || fdoPayload.results.length > 0)) {
        res.json(fdoPayload);
        return;
      }
    }

    // 2. Live TheSportsDB (100% free, works for all countries & leagues with zero suspension!)
    const tsdbPayload = await fetchLeagueFromTheSportsDB(leagueId, entry, requestedSeason);

    // 3. If a cached API-Football payload exists in PostgreSQL with richer data for this league, merge gently
    if (tsdbPayload.standings.length <= 5 && entry) {
      const cachedStandings = await getCached<Array<{ league?: { standings?: Array<Array<{
        rank: number;
        group?: string;
        team: { id: number; name: string; logo: string | null };
        points: number;
        goalsDiff: number;
        all: { played: number; win: number; draw: number; lose: number; goals: { for: number; against: number } };
      }>> } }>>(`af:/standings?league=${entry.id}&season=2024`, true);

      const rows = cachedStandings?.[0]?.league?.standings?.flat() || [];
      if (rows.length > tsdbPayload.standings.length) {
        tsdbPayload.standings = rows.map((r) => ({
          rank: r.rank,
          group: r.group || tsdbPayload.league.name,
          team_id: r.team.id,
          team_name: r.team.name,
          team_logo: r.team.logo,
          played: r.all.played,
          won: r.all.win,
          drawn: r.all.draw,
          lost: r.all.lose,
          goals_for: r.all.goals.for,
          goals_against: r.all.goals.against,
          goal_diff: r.goalsDiff,
          points: r.points,
        }));
      }
    }

    res.json(tsdbPayload);
  } catch (err) {
    next(err);
  }
});

// ── GET /api/football-data/team/:teamId — National Teams & Clubs (TheSportsDB + Cache) ──
const NATIONAL_TEAM_META: Record<
  number,
  { name: string; tsdbId?: string; logo: string; venue: string; city: string; country: string }
> = {
  2386: {
    name: "Haiti (Grenadye — Men's National Team)",
    tsdbId: '140175',
    logo: 'https://r2.thesportsdb.com/images/media/team/badge/gml8wx1598135302.png',
    venue: 'Stade Sylvio Cator',
    city: 'Port-au-Prince',
    country: 'Haiti',
  },
  14459: {
    name: "Haiti Women (Grenadyèz)",
    logo: 'https://r2.thesportsdb.com/images/media/team/badge/gml8wx1598135302.png',
    venue: 'Stade Sylvio Cator',
    city: 'Port-au-Prince',
    country: 'Haiti',
  },
  11003: {
    name: 'Haiti U-20',
    logo: 'https://r2.thesportsdb.com/images/media/team/badge/gml8wx1598135302.png',
    venue: 'Stade Sylvio Cator',
    city: 'Port-au-Prince',
    country: 'Haiti',
  },
  12508: {
    name: 'Haiti U-17',
    logo: 'https://r2.thesportsdb.com/images/media/team/badge/gml8wx1598135302.png',
    venue: 'Stade Sylvio Cator',
    city: 'Port-au-Prince',
    country: 'Haiti',
  },
  17875: {
    name: 'Haiti U-23',
    logo: 'https://r2.thesportsdb.com/images/media/team/badge/gml8wx1598135302.png',
    venue: 'Stade Sylvio Cator',
    city: 'Port-au-Prince',
    country: 'Haiti',
  },
  18954: {
    name: 'Haiti Women U-17',
    logo: 'https://r2.thesportsdb.com/images/media/team/badge/gml8wx1598135302.png',
    venue: 'Stade Sylvio Cator',
    city: 'Port-au-Prince',
    country: 'Haiti',
  },
};

router.get('/team/:teamId', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const teamId = parseInt(String(req.params.teamId), 10);
    if (!Number.isFinite(teamId) || teamId <= 0) {
      return next(createError('Invalid team ID', 400));
    }

    const meta = NATIONAL_TEAM_META[teamId];
    const tsdbTeamId = meta?.tsdbId || String(teamId);

    const [lastRes, nextRes, lookupRes] = await Promise.all([
      meta?.tsdbId || !meta
        ? fetchTheSportsDB<{ results?: TSDBEvent[] }>(`/eventslast.php?id=${encodeURIComponent(tsdbTeamId)}`, 3 * 3600)
        : Promise.resolve(null),
      meta?.tsdbId || !meta
        ? fetchTheSportsDB<{ events?: TSDBEvent[] }>(`/eventsnext.php?id=${encodeURIComponent(tsdbTeamId)}`, 3 * 3600)
        : Promise.resolve(null),
      !meta
        ? fetchTheSportsDB<{ teams?: TSDBTeam[] }>(`/lookupteam.php?id=${encodeURIComponent(tsdbTeamId)}`, 24 * 3600)
        : Promise.resolve(null),
    ]);

    let results: NormalizedFixture[] = (lastRes?.results || []).map(mapTSDBEvent);
    const schedule: NormalizedFixture[] = (nextRes?.events || []).map(mapTSDBEvent);

    // Enrich from any previously cached fixtures in PostgreSQL (e.g. Grenadye / Grenadyèz full match history)
    const cachedAfFixtures = await getCached<Array<{
      fixture: { id: number; date: string; venue?: { name: string | null }; status: { short: string; long: string } };
      league: { name?: string | null; round?: string | null };
      teams: {
        home: { id: number; name: string; logo: string | null };
        away: { id: number; name: string; logo: string | null };
      };
      goals: { home: number | null; away: number | null };
    }>>(`af:/fixtures?team=${teamId}&season=2024`, true);

    if (Array.isArray(cachedAfFixtures) && cachedAfFixtures.length > 0) {
      const seenDates = new Set(results.map((r) => String(r.date).slice(0, 10)));
      for (const f of cachedAfFixtures) {
        const day = String(f.fixture.date).slice(0, 10);
        if (seenDates.has(day)) continue;
        seenDates.add(day);
        const mapped: NormalizedFixture = {
          id: f.fixture.id,
          date: f.fixture.date,
          status_short: f.fixture.status?.short || 'FT',
          status_long: f.fixture.status?.long || 'Match Finished',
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
        if (['FT', 'AET', 'PEN'].includes(mapped.status_short)) results.push(mapped);
        else schedule.push(mapped);
      }
    }

    results = results.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
    schedule.sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());

    const lookupTeam = lookupRes?.teams?.[0];
    res.json({
      source: 'live',
      provider: 'TheSportsDB',
      plan_note: null,
      season: new Date().getFullYear(),
      team: meta
        ? {
            id: teamId,
            name: meta.name,
            code: 'HTI',
            country: meta.country,
            founded: 1904,
            national: true,
            logo: meta.logo,
            venue_name: meta.venue,
            venue_city: meta.city,
            venue_capacity: 15000,
          }
        : lookupTeam
          ? {
              id: teamId,
              name: lookupTeam.strTeam,
              code: lookupTeam.strTeamShort || null,
              country: lookupTeam.strCountry || '',
              founded: lookupTeam.intFormedYear ? parseInt(lookupTeam.intFormedYear, 10) || null : null,
              national: false,
              logo: lookupTeam.strBadge || null,
              venue_name: lookupTeam.strStadium || null,
              venue_city: lookupTeam.strLocation || null,
              venue_capacity: lookupTeam.intStadiumCapacity
                ? parseInt(lookupTeam.intStadiumCapacity, 10) || null
                : null,
            }
          : null,
      schedule: schedule.slice(0, 30),
      results: results.slice(0, 30),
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
