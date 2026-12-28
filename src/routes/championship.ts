import { Router, Request, Response, NextFunction } from 'express';
import { body, param, validationResult } from 'express-validator';
import pool from '../db/pool';
import { authenticateToken } from '../middleware/auth';
import { createError } from '../middleware/errorHandler';

const router = Router();

function handleValidationErrors(req: Request, res: Response, next: NextFunction): void {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    res.status(400).json({ errors: errors.array() });
    return;
  }
  next();
}

function slugify(str: string): string {
  return str
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '');
}

async function recalculateAllStandings() {
  const clubsRes = await pool.query('SELECT id FROM championship_clubs');
  const map = new Map<
    string,
    { played: number; won: number; drawn: number; lost: number; gf: number; ga: number; pts: number }
  >();
  for (const row of clubsRes.rows) {
    map.set(row.id, { played: 0, won: 0, drawn: 0, lost: 0, gf: 0, ga: 0, pts: 0 });
  }

  const matchesRes = await pool.query(
    `SELECT home_club_id, away_club_id, home_score, away_score
     FROM championship_matches
     WHERE status = 'finished' AND home_score IS NOT NULL AND away_score IS NOT NULL`
  );

  for (const m of matchesRes.rows) {
    const home = map.get(m.home_club_id);
    const away = map.get(m.away_club_id);
    if (!home || !away) continue;

    home.played += 1;
    away.played += 1;
    home.gf += m.home_score;
    home.ga += m.away_score;
    away.gf += m.away_score;
    away.ga += m.home_score;

    if (m.home_score > m.away_score) {
      home.won += 1;
      home.pts += 3;
      away.lost += 1;
    } else if (m.home_score < m.away_score) {
      away.won += 1;
      away.pts += 3;
      home.lost += 1;
    } else {
      home.drawn += 1;
      away.drawn += 1;
      home.pts += 1;
      away.pts += 1;
    }
  }

  for (const [clubId, s] of map.entries()) {
    await pool.query(
      `UPDATE championship_clubs
       SET played = $1, won = $2, drawn = $3, lost = $4, goals_for = $5, goals_against = $6, points = $7, updated_at = NOW()
       WHERE id = $8`,
      [s.played, s.won, s.drawn, s.lost, s.gf, s.ga, s.pts, clubId]
    );
  }
}

// GET /api/championship/overview — public hub data (clubs, standings by group, schedule, results)
router.get('/overview', async (_req: Request, res: Response, next: NextFunction) => {
  try {
    const [clubsRes, matchesRes] = await Promise.all([
      pool.query(`
        SELECT *, (goals_for - goals_against) AS goal_difference
        FROM championship_clubs
        ORDER BY
          group_name ASC,
          points DESC,
          (goals_for - goals_against) DESC,
          goals_for DESC,
          display_order ASC,
          name ASC
      `),
      pool.query(`
        SELECT
          m.*,
          hc.name AS home_club_name,
          hc.short_name AS home_club_short,
          hc.logo_url AS home_club_logo,
          hc.primary_color AS home_club_color,
          ac.name AS away_club_name,
          ac.short_name AS away_club_short,
          ac.logo_url AS away_club_logo,
          ac.primary_color AS away_club_color
        FROM championship_matches m
        JOIN championship_clubs hc ON m.home_club_id = hc.id
        JOIN championship_clubs ac ON m.away_club_id = ac.id
        ORDER BY m.match_date ASC
      `),
    ]);

    const clubs = clubsRes.rows;
    const groups: Record<string, typeof clubs> = {};
    for (const c of clubs) {
      const g = c.group_name || 'Group A';
      if (!groups[g]) groups[g] = [];
      groups[g].push(c);
    }

    const allMatches = matchesRes.rows;
    const schedule = allMatches.filter((m) => m.status === 'scheduled' || m.status === 'live' || m.status === 'postponed');
    const results = allMatches
      .filter((m) => m.status === 'finished')
      .sort((a, b) => new Date(b.match_date).getTime() - new Date(a.match_date).getTime());

    res.json({
      season: '2025-2026',
      competition: 'Championnat National D1',
      clubs,
      groups,
      schedule,
      results,
    });
  } catch (err) {
    next(err);
  }
});

// GET /api/championship/clubs
router.get('/clubs', async (_req: Request, res: Response, next: NextFunction) => {
  try {
    const result = await pool.query(`
      SELECT *, (goals_for - goals_against) AS goal_difference
      FROM championship_clubs
      ORDER BY group_name ASC, points DESC, (goals_for - goals_against) DESC, display_order ASC, name ASC
    `);
    res.json(result.rows);
  } catch (err) {
    next(err);
  }
});

// POST /api/championship/clubs
router.post(
  '/clubs',
  authenticateToken,
  [
    body('name').isString().trim().notEmpty().isLength({ max: 255 }),
    body('group_name').optional().isString().trim(),
  ],
  handleValidationErrors,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const b = req.body;
      const slug = slugify(b.slug || b.name);
      const result = await pool.query(
        `INSERT INTO championship_clubs (
          name, short_name, slug, group_name, city, stadium, founded_year, logo_url,
          primary_color, secondary_color, played, won, drawn, lost, goals_for, goals_against, points, display_order
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18)
        RETURNING *`,
        [
          b.name.trim(),
          b.short_name?.trim() || b.name.trim().slice(0, 3).toUpperCase(),
          slug,
          b.group_name || 'Group A',
          b.city?.trim() || null,
          b.stadium?.trim() || null,
          b.founded_year ? parseInt(String(b.founded_year), 10) : null,
          b.logo_url?.trim() || null,
          b.primary_color || '#00209F',
          b.secondary_color || '#D21034',
          parseInt(String(b.played ?? 0), 10) || 0,
          parseInt(String(b.won ?? 0), 10) || 0,
          parseInt(String(b.drawn ?? 0), 10) || 0,
          parseInt(String(b.lost ?? 0), 10) || 0,
          parseInt(String(b.goals_for ?? 0), 10) || 0,
          parseInt(String(b.goals_against ?? 0), 10) || 0,
          parseInt(String(b.points ?? 0), 10) || 0,
          parseInt(String(b.display_order ?? 0), 10) || 0,
        ]
      );
      res.status(201).json(result.rows[0]);
    } catch (err: unknown) {
      if ((err as { code?: string }).code === '23505') {
        return next(createError('A club with this name/slug already exists', 409));
      }
      next(err);
    }
  }
);

// PATCH /api/championship/clubs/:id
router.patch(
  '/clubs/:id',
  authenticateToken,
  [param('id').isUUID()],
  handleValidationErrors,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const allowed = [
        'name', 'short_name', 'slug', 'group_name', 'city', 'stadium',
        'founded_year', 'logo_url', 'primary_color', 'secondary_color',
        'played', 'won', 'drawn', 'lost', 'goals_for', 'goals_against', 'points', 'display_order',
      ];
      const intFields = new Set(['founded_year', 'played', 'won', 'drawn', 'lost', 'goals_for', 'goals_against', 'points', 'display_order']);
      const updates: string[] = [];
      const values: unknown[] = [];
      let idx = 1;

      for (const f of allowed) {
        if (req.body[f] !== undefined) {
          updates.push(`${f} = $${idx++}`);
          if (intFields.has(f)) {
            values.push(req.body[f] === '' || req.body[f] === null ? (f === 'founded_year' ? null : 0) : parseInt(String(req.body[f]), 10));
          } else if (['city', 'stadium', 'logo_url'].includes(f) && req.body[f] === '') {
            values.push(null);
          } else {
            values.push(req.body[f]);
          }
        }
      }

      if (updates.length === 0) return next(createError('No valid fields to update', 400));
      updates.push('updated_at = NOW()');
      values.push(req.params.id);

      const result = await pool.query(
        `UPDATE championship_clubs SET ${updates.join(', ')} WHERE id = $${idx} RETURNING *`,
        values
      );
      if (result.rows.length === 0) return next(createError('Club not found', 404));
      res.json(result.rows[0]);
    } catch (err) {
      next(err);
    }
  }
);

// DELETE /api/championship/clubs/:id
router.delete(
  '/clubs/:id',
  authenticateToken,
  [param('id').isUUID()],
  handleValidationErrors,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const r = await pool.query('DELETE FROM championship_clubs WHERE id = $1 RETURNING id', [req.params.id]);
      if (r.rows.length === 0) return next(createError('Club not found', 404));
      res.json({ message: 'Club deleted', id: r.rows[0].id });
    } catch (err) {
      next(err);
    }
  }
);

// POST /api/championship/recalculate — recalculate standings from finished matches
router.post('/recalculate', authenticateToken, async (_req: Request, res: Response, next: NextFunction) => {
  try {
    await recalculateAllStandings();
    res.json({ message: 'Standings recalculated from finished matches' });
  } catch (err) {
    next(err);
  }
});

// POST /api/championship/matches — create fixture or result
router.post(
  '/matches',
  authenticateToken,
  [
    body('home_club_id').isUUID(),
    body('away_club_id').isUUID(),
    body('match_date').isISO8601(),
    body('status').optional().isIn(['scheduled', 'live', 'finished', 'postponed']),
  ],
  handleValidationErrors,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const b = req.body;
      if (b.home_club_id === b.away_club_id) {
        return next(createError('Home and away clubs must be different', 400));
      }
      const status = b.status || 'scheduled';
      const homeScore = b.home_score !== '' && b.home_score !== undefined && b.home_score !== null ? parseInt(String(b.home_score), 10) : null;
      const awayScore = b.away_score !== '' && b.away_score !== undefined && b.away_score !== null ? parseInt(String(b.away_score), 10) : null;

      const result = await pool.query(
        `INSERT INTO championship_matches
          (season, group_name, matchday, home_club_id, away_club_id, match_date, venue, status, home_score, away_score)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
         RETURNING *`,
        [
          b.season || '2025-2026',
          b.group_name || 'Group A',
          b.matchday?.trim() || null,
          b.home_club_id,
          b.away_club_id,
          b.match_date,
          b.venue?.trim() || null,
          status,
          homeScore,
          awayScore,
        ]
      );

      if (status === 'finished' && b.sync_standings !== false) {
        await recalculateAllStandings();
      }

      res.status(201).json(result.rows[0]);
    } catch (err) {
      next(err);
    }
  }
);

// PATCH /api/championship/matches/:id
router.patch(
  '/matches/:id',
  authenticateToken,
  [param('id').isUUID()],
  handleValidationErrors,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const allowed = ['season', 'group_name', 'matchday', 'home_club_id', 'away_club_id', 'match_date', 'venue', 'status', 'home_score', 'away_score'];
      const updates: string[] = [];
      const values: unknown[] = [];
      let idx = 1;

      for (const f of allowed) {
        if (req.body[f] !== undefined) {
          updates.push(`${f} = $${idx++}`);
          if (['home_score', 'away_score'].includes(f)) {
            values.push(req.body[f] === '' || req.body[f] === null ? null : parseInt(String(req.body[f]), 10));
          } else if (['matchday', 'venue'].includes(f) && req.body[f] === '') {
            values.push(null);
          } else {
            values.push(req.body[f]);
          }
        }
      }

      if (updates.length === 0) return next(createError('No valid fields to update', 400));
      updates.push('updated_at = NOW()');
      values.push(req.params.id);

      const result = await pool.query(
        `UPDATE championship_matches SET ${updates.join(', ')} WHERE id = $${idx} RETURNING *`,
        values
      );
      if (result.rows.length === 0) return next(createError('Match not found', 404));

      if (req.body.sync_standings !== false) {
        await recalculateAllStandings();
      }

      res.json(result.rows[0]);
    } catch (err) {
      next(err);
    }
  }
);

// DELETE /api/championship/matches/:id
router.delete(
  '/matches/:id',
  authenticateToken,
  [param('id').isUUID()],
  handleValidationErrors,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const r = await pool.query('DELETE FROM championship_matches WHERE id = $1 RETURNING id, status', [req.params.id]);
      if (r.rows.length === 0) return next(createError('Match not found', 404));
      if (r.rows[0].status === 'finished') {
        await recalculateAllStandings();
      }
      res.json({ message: 'Match deleted', id: r.rows[0].id });
    } catch (err) {
      next(err);
    }
  }
);

export default router;

