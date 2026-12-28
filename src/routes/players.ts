import { Router, Request, Response, NextFunction } from 'express';
import { body, param, query, validationResult } from 'express-validator';
import jwt from 'jsonwebtoken';
import pool from '../db/pool';
import { authenticateToken } from '../middleware/auth';
import { getPagination, buildPaginatedResponse } from '../utils/pagination';
import { createError } from '../middleware/errorHandler';
import { isValidUUID } from '../utils/sections';

const router = Router();

const POSITION_GROUPS = ['forward', 'midfielder', 'defender', 'goalkeeper'] as const;
const PLAYER_STATUSES = ['pending', 'approved', 'rejected'] as const;
const PREFERRED_FEET = ['right', 'left', 'both'] as const;

function handleValidationErrors(req: Request, res: Response, next: NextFunction): void {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    res.status(400).json({ errors: errors.array() });
    return;
  }
  next();
}

function isRequestAuthenticated(req: Request): boolean {
  const token = req.cookies?.jw9_token || req.headers.authorization?.replace('Bearer ', '');
  const secret = process.env.JWT_SECRET;
  if (!token || !secret) return false;
  try {
    jwt.verify(token, secret);
    return true;
  } catch {
    return false;
  }
}

function slugify(str: string): string {
  return str
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '');
}

function inferPositionGroup(position: string, explicit?: string | null): string {
  if (explicit && (POSITION_GROUPS as readonly string[]).includes(explicit.toLowerCase())) {
    return explicit.toLowerCase();
  }
  const p = position.toLowerCase();
  if (p.includes('goal') || p === 'gk') return 'goalkeeper';
  if (p.includes('back') || p.includes('defend') || p === 'cb' || p === 'lb' || p === 'rb') return 'defender';
  if (p.includes('strik') || p.includes('forward') || p.includes('wing') || p === 'cf' || p === 'st' || p === 'lw' || p === 'rw') {
    return 'forward';
  }
  return 'midfielder';
}

function sanitizePlayerForPublic(row: Record<string, unknown>, isAdmin: boolean) {
  if (isAdmin) return row;
  const copy = { ...row };
  delete copy.admin_notes;
  if (!copy.show_contact_public) {
    delete copy.email;
    delete copy.phone;
    delete copy.address;
  }
  return copy;
}

async function generateUniqueSlug(fullName: string, requestedSlug?: string): Promise<string> {
  const base = slugify(requestedSlug?.trim() || fullName) || 'player';
  let candidate = base;
  let counter = 1;
  while (true) {
    const existing = await pool.query('SELECT id FROM players WHERE slug = $1', [candidate]);
    if (existing.rows.length === 0) return candidate;
    counter += 1;
    candidate = `${base}-${counter}`;
  }
}

function normalizeCareerPath(raw: unknown) {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((item) => item && typeof item === 'object' && String((item as Record<string, unknown>).club || '').trim())
    .map((item) => {
      const r = item as Record<string, unknown>;
      return {
        club: String(r.club || '').trim(),
        years: String(r.years || '').trim(),
        league: String(r.league || '').trim(),
        role: String(r.role || '').trim(),
      };
    });
}

function normalizeVideos(raw: unknown) {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((item) => item && typeof item === 'object' && String((item as Record<string, unknown>).url || '').trim())
    .map((item) => {
      const r = item as Record<string, unknown>;
      return {
        title: String(r.title || 'Highlight Reel').trim(),
        url: String(r.url || '').trim(),
      };
    });
}

function normalizeStats(raw: unknown) {
  if (!raw || typeof raw !== 'object') return {};
  const r = raw as Record<string, unknown>;
  const num = (v: unknown) => {
    if (v === '' || v === null || v === undefined) return undefined;
    const n = Number(v);
    return Number.isFinite(n) && n >= 0 ? Math.floor(n) : undefined;
  };
  return {
    ...(r.season ? { season: String(r.season).trim() } : {}),
    ...(num(r.matches) !== undefined ? { matches: num(r.matches) } : {}),
    ...(num(r.goals) !== undefined ? { goals: num(r.goals) } : {}),
    ...(num(r.assists) !== undefined ? { assists: num(r.assists) } : {}),
    ...(num(r.clean_sheets) !== undefined ? { clean_sheets: num(r.clean_sheets) } : {}),
  };
}

function normalizeSocialLinks(raw: unknown) {
  if (!raw || typeof raw !== 'object') return {};
  const r = raw as Record<string, unknown>;
  const out: Record<string, string> = {};
  for (const key of ['instagram', 'twitter', 'youtube', 'tiktok', 'transfermarkt', 'facebook']) {
    const val = typeof r[key] === 'string' ? r[key].trim() : '';
    if (val) out[key] = val;
  }
  return out;
}

// GET /api/players/stats — live stats for admin
router.get('/stats', authenticateToken, async (_req: Request, res: Response, next: NextFunction) => {
  try {
    const [summaryRes, posRes] = await Promise.all([
      pool.query(`
        SELECT
          COUNT(*)::int AS total,
          COUNT(*) FILTER (WHERE status = 'approved')::int AS approved,
          COUNT(*) FILTER (WHERE status = 'pending')::int AS pending,
          COUNT(*) FILTER (WHERE status = 'rejected')::int AS rejected,
          COUNT(*) FILTER (WHERE is_featured = true)::int AS featured
        FROM players
      `),
      pool.query(`
        SELECT position_group, COUNT(*)::int AS count
        FROM players
        GROUP BY position_group
      `),
    ]);

    const s = summaryRes.rows[0];
    const positions: Record<string, number> = Object.fromEntries(POSITION_GROUPS.map((p) => [p, 0]));
    for (const row of posRes.rows) {
      positions[row.position_group] = row.count;
    }

    res.json({
      total: s.total,
      approved: s.approved,
      pending: s.pending,
      rejected: s.rejected,
      featured: s.featured,
      positions,
    });
  } catch (err) {
    next(err);
  }
});

// GET /api/players — public gets only approved; admin gets filtered status
router.get(
  '/',
  [
    query('status').optional().isIn(['pending', 'approved', 'rejected', 'all']),
    query('position_group').optional().isString(),
    query('foot').optional().isIn(['right', 'left', 'both', 'all']),
    query('featured').optional().isIn(['true', 'false']),
    query('search').optional().isString(),
    query('sort').optional().isIn(['newest', 'oldest', 'name', 'featured']),
    query('page').optional().isInt({ min: 1 }),
    query('limit').optional().isInt({ min: 1, max: 100 }),
  ],
  handleValidationErrors,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { page, limit, offset } = getPagination(req);
      const isAdmin = isRequestAuthenticated(req);
      const requestedStatus = req.query.status as string | undefined;
      const effectiveStatus = isAdmin ? (requestedStatus || 'all') : 'approved';
      const posGroup = (req.query.position_group as string | undefined)?.trim().toLowerCase();
      const foot = (req.query.foot as string | undefined)?.trim().toLowerCase();
      const featured = req.query.featured as string | undefined;
      const search = (req.query.search as string | undefined)?.trim();
      const sort = (req.query.sort as string | undefined) || (isAdmin ? 'newest' : 'featured');

      const conditions: string[] = [];
      const params: unknown[] = [];
      let idx = 1;

      if (effectiveStatus !== 'all') {
        conditions.push(`status = $${idx++}`);
        params.push(effectiveStatus);
      }

      if (posGroup && posGroup !== 'all') {
        conditions.push(`position_group = $${idx++}`);
        params.push(posGroup);
      }

      if (foot && foot !== 'all') {
        conditions.push(`preferred_foot = $${idx++}`);
        params.push(foot);
      }

      if (featured !== undefined) {
        conditions.push(`is_featured = $${idx++}`);
        params.push(featured === 'true');
      }

      if (search) {
        conditions.push(
          `(full_name ILIKE $${idx} OR current_club ILIKE $${idx} OR position ILIKE $${idx} OR COALESCE(nationality, '') ILIKE $${idx} OR COALESCE(city, '') ILIKE $${idx})`
        );
        params.push(`%${search}%`);
        idx++;
      }

      const whereClause = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';

      const orderByMap: Record<string, string> = {
        featured: 'is_featured DESC, created_at DESC',
        newest: 'created_at DESC',
        oldest: 'created_at ASC',
        name: 'full_name ASC',
      };
      const orderBy = orderByMap[sort] || 'created_at DESC';

      const countResult = await pool.query(`SELECT COUNT(*) FROM players ${whereClause}`, params);
      const total = parseInt(countResult.rows[0].count, 10);

      const dataResult = await pool.query(
        `SELECT * FROM players ${whereClause} ORDER BY ${orderBy} LIMIT $${idx++} OFFSET $${idx}`,
        [...params, limit, offset]
      );

      res.json(
        buildPaginatedResponse(
          dataResult.rows.map((r) => sanitizePlayerForPublic(r, isAdmin)),
          total,
          page,
          limit
        )
      );
    } catch (err) {
      next(err);
    }
  }
);

// POST /api/players/register — public self-registration (always starts as 'pending')
router.post(
  '/register',
  [
    body('full_name').isString().trim().notEmpty().isLength({ max: 255 }),
    body('email').isEmail().normalizeEmail(),
    body('position').isString().trim().notEmpty().isLength({ max: 100 }),
    body('current_club').isString().trim().notEmpty().isLength({ max: 255 }),
    body('phone').optional({ values: 'falsy' }).isString().trim().isLength({ max: 60 }),
    body('date_of_birth').optional({ values: 'falsy' }).isISO8601(),
    body('nationality').optional({ values: 'falsy' }).isString().trim().isLength({ max: 100 }),
    body('city').optional({ values: 'falsy' }).isString().trim().isLength({ max: 150 }),
    body('country').optional({ values: 'falsy' }).isString().trim().isLength({ max: 150 }),
    body('address').optional({ values: 'falsy' }).isString().trim().isLength({ max: 500 }),
    body('photo_url').optional({ values: 'falsy' }).isString().trim(),
    body('position_group').optional({ values: 'falsy' }).isIn(POSITION_GROUPS as unknown as string[]),
    body('secondary_position').optional({ values: 'falsy' }).isString().trim().isLength({ max: 100 }),
    body('league_level').optional({ values: 'falsy' }).isString().trim().isLength({ max: 150 }),
    body('preferred_foot').optional({ values: 'falsy' }).isIn(PREFERRED_FEET as unknown as string[]),
    body('jersey_number').optional({ values: 'falsy' }).isInt({ min: 1, max: 99 }),
    body('height_cm').optional({ values: 'falsy' }).isInt({ min: 100, max: 240 }),
    body('weight_kg').optional({ values: 'falsy' }).isInt({ min: 30, max: 160 }),
    body('bio').optional({ values: 'falsy' }).isString().trim().isLength({ max: 3000 }),
    body('show_contact_public').optional().isBoolean(),
  ],
  handleValidationErrors,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const b = req.body;
      const slug = await generateUniqueSlug(b.full_name);
      const posGroup = inferPositionGroup(b.position, b.position_group);

      const result = await pool.query(
        `INSERT INTO players (
          full_name, slug, email, phone, date_of_birth, nationality, city, country, address,
          photo_url, cover_image, position, position_group, secondary_position,
          current_club, league_level, jersey_number, preferred_foot, height_cm, weight_kg,
          bio, stats, career_path, highlight_videos, social_links, show_contact_public, status
        ) VALUES (
          $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26,'pending'
        ) RETURNING id, full_name, slug, position, current_club, status, created_at`,
        [
          b.full_name.trim(),
          slug,
          b.email.trim(),
          b.phone?.trim() || null,
          b.date_of_birth || null,
          b.nationality?.trim() || 'Haiti',
          b.city?.trim() || null,
          b.country?.trim() || null,
          b.address?.trim() || null,
          b.photo_url?.trim() || null,
          b.cover_image?.trim() || null,
          b.position.trim(),
          posGroup,
          b.secondary_position?.trim() || null,
          b.current_club.trim(),
          b.league_level?.trim() || null,
          b.jersey_number ? parseInt(String(b.jersey_number), 10) : null,
          b.preferred_foot || 'right',
          b.height_cm ? parseInt(String(b.height_cm), 10) : null,
          b.weight_kg ? parseInt(String(b.weight_kg), 10) : null,
          b.bio?.trim() || null,
          JSON.stringify(normalizeStats(b.stats)),
          JSON.stringify(normalizeCareerPath(b.career_path)),
          JSON.stringify(normalizeVideos(b.highlight_videos)),
          JSON.stringify(normalizeSocialLinks(b.social_links)),
          !!b.show_contact_public,
        ]
      );

      res.status(201).json({
        message: 'Registration received! Our editorial team will review and approve your player profile shortly.',
        player: result.rows[0],
      });
    } catch (err) {
      next(err);
    }
  }
);

// POST /api/players/bulk — bulk admin actions
router.post(
  '/bulk',
  authenticateToken,
  [
    body('ids').isArray({ min: 1 }),
    body('ids.*').isUUID(),
    body('action').isIn(['approve', 'pending', 'reject', 'feature', 'unfeature', 'delete']),
  ],
  handleValidationErrors,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { ids, action } = req.body as { ids: string[]; action: string };

      if (action === 'delete') {
        const r = await pool.query('DELETE FROM players WHERE id = ANY($1::uuid[]) RETURNING id', [ids]);
        res.json({ message: `Deleted ${r.rowCount} player(s)`, affected: r.rowCount });
        return;
      }

      const queryMap: Record<string, string> = {
        approve: `UPDATE players SET status = 'approved', updated_at = NOW() WHERE id = ANY($1::uuid[]) RETURNING id`,
        pending: `UPDATE players SET status = 'pending', updated_at = NOW() WHERE id = ANY($1::uuid[]) RETURNING id`,
        reject: `UPDATE players SET status = 'rejected', updated_at = NOW() WHERE id = ANY($1::uuid[]) RETURNING id`,
        feature: `UPDATE players SET is_featured = true, updated_at = NOW() WHERE id = ANY($1::uuid[]) RETURNING id`,
        unfeature: `UPDATE players SET is_featured = false, updated_at = NOW() WHERE id = ANY($1::uuid[]) RETURNING id`,
      };

      const r = await pool.query(queryMap[action], [ids]);
      res.json({ message: `Updated ${r.rowCount} player(s)`, affected: r.rowCount });
    } catch (err) {
      next(err);
    }
  }
);

// GET /api/players/:identifier — UUID or slug
router.get(
  '/:identifier',
  [param('identifier').isString().trim().notEmpty()],
  handleValidationErrors,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const identifier = String(req.params.identifier);
      const isUuid = isValidUUID(identifier);
      const isAdmin = isRequestAuthenticated(req);
      const whereField = isUuid ? 'id = $1' : 'slug = $1';
      const statusGuard = isAdmin ? '' : ` AND status = 'approved'`;

      const result = await pool.query(`SELECT * FROM players WHERE ${whereField}${statusGuard}`, [identifier]);
      if (result.rows.length === 0) {
        return next(createError('Player not found', 404));
      }

      res.json(sanitizePlayerForPublic(result.rows[0], isAdmin));
    } catch (err) {
      next(err);
    }
  }
);

// POST /api/players — admin create player directly
router.post(
  '/',
  authenticateToken,
  [
    body('full_name').isString().trim().notEmpty().isLength({ max: 255 }),
    body('email').isEmail().normalizeEmail(),
    body('position').isString().trim().notEmpty().isLength({ max: 100 }),
    body('current_club').isString().trim().notEmpty().isLength({ max: 255 }),
    body('status').optional().isIn(PLAYER_STATUSES as unknown as string[]),
  ],
  handleValidationErrors,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const b = req.body;
      const slug = await generateUniqueSlug(b.full_name, b.slug);
      const posGroup = inferPositionGroup(b.position, b.position_group);

      const result = await pool.query(
        `INSERT INTO players (
          full_name, slug, email, phone, date_of_birth, nationality, city, country, address,
          photo_url, cover_image, position, position_group, secondary_position,
          current_club, league_level, jersey_number, preferred_foot, height_cm, weight_kg,
          bio, stats, career_path, highlight_videos, social_links,
          show_contact_public, status, is_featured, admin_notes
        ) VALUES (
          $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26,$27,$28,$29
        ) RETURNING *`,
        [
          b.full_name.trim(),
          slug,
          b.email.trim(),
          b.phone?.trim() || null,
          b.date_of_birth || null,
          b.nationality?.trim() || 'Haiti',
          b.city?.trim() || null,
          b.country?.trim() || null,
          b.address?.trim() || null,
          b.photo_url?.trim() || null,
          b.cover_image?.trim() || null,
          b.position.trim(),
          posGroup,
          b.secondary_position?.trim() || null,
          b.current_club.trim(),
          b.league_level?.trim() || null,
          b.jersey_number ? parseInt(String(b.jersey_number), 10) : null,
          b.preferred_foot || 'right',
          b.height_cm ? parseInt(String(b.height_cm), 10) : null,
          b.weight_kg ? parseInt(String(b.weight_kg), 10) : null,
          b.bio?.trim() || null,
          JSON.stringify(normalizeStats(b.stats)),
          JSON.stringify(normalizeCareerPath(b.career_path)),
          JSON.stringify(normalizeVideos(b.highlight_videos)),
          JSON.stringify(normalizeSocialLinks(b.social_links)),
          !!b.show_contact_public,
          b.status || 'approved',
          !!b.is_featured,
          b.admin_notes?.trim() || null,
        ]
      );

      res.status(201).json(result.rows[0]);
    } catch (err: unknown) {
      if ((err as { code?: string }).code === '23505') {
        return next(createError('A player with this slug already exists', 409));
      }
      next(err);
    }
  }
);

// PATCH /api/players/:id — admin update / approve / reject
router.patch(
  '/:id',
  authenticateToken,
  [
    param('id').isUUID(),
    body('status').optional().isIn(PLAYER_STATUSES as unknown as string[]),
    body('position_group').optional().isIn(POSITION_GROUPS as unknown as string[]),
    body('preferred_foot').optional().isIn(PREFERRED_FEET as unknown as string[]),
    body('is_featured').optional().isBoolean(),
    body('show_contact_public').optional().isBoolean(),
  ],
  handleValidationErrors,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const b: Record<string, unknown> = { ...req.body };

      if (b.position && !b.position_group) {
        b.position_group = inferPositionGroup(String(b.position));
      }
      if (b.stats !== undefined) b.stats = JSON.stringify(normalizeStats(b.stats));
      if (b.career_path !== undefined) b.career_path = JSON.stringify(normalizeCareerPath(b.career_path));
      if (b.highlight_videos !== undefined) b.highlight_videos = JSON.stringify(normalizeVideos(b.highlight_videos));
      if (b.social_links !== undefined) b.social_links = JSON.stringify(normalizeSocialLinks(b.social_links));

      const allowedFields = [
        'full_name', 'slug', 'email', 'phone', 'date_of_birth', 'nationality',
        'city', 'country', 'address', 'photo_url', 'cover_image', 'position',
        'position_group', 'secondary_position', 'current_club', 'league_level',
        'jersey_number', 'preferred_foot', 'height_cm', 'weight_kg', 'bio',
        'stats', 'career_path', 'highlight_videos', 'social_links',
        'show_contact_public', 'status', 'is_featured', 'admin_notes',
      ];

      const nullableStrFields = new Set([
        'phone', 'date_of_birth', 'city', 'country', 'address', 'photo_url',
        'cover_image', 'secondary_position', 'league_level', 'bio', 'admin_notes',
      ]);
      const nullableIntFields = new Set(['jersey_number', 'height_cm', 'weight_kg']);

      const updates: string[] = [];
      const values: unknown[] = [];
      let idx = 1;

      for (const field of allowedFields) {
        if (b[field] !== undefined) {
          updates.push(`${field} = $${idx++}`);
          if (nullableStrFields.has(field) && b[field] === '') {
            values.push(null);
          } else if (nullableIntFields.has(field)) {
            values.push(b[field] === '' || b[field] === null ? null : parseInt(String(b[field]), 10));
          } else {
            values.push(b[field]);
          }
        }
      }

      if (updates.length === 0) {
        return next(createError('No valid fields to update', 400));
      }

      updates.push('updated_at = NOW()');
      values.push(req.params.id);

      const result = await pool.query(
        `UPDATE players SET ${updates.join(', ')} WHERE id = $${idx} RETURNING *`,
        values
      );

      if (result.rows.length === 0) {
        return next(createError('Player not found', 404));
      }

      res.json(result.rows[0]);
    } catch (err: unknown) {
      if ((err as { code?: string }).code === '23505') {
        return next(createError('A player with this slug already exists', 409));
      }
      next(err);
    }
  }
);

// DELETE /api/players/:id
router.delete(
  '/:id',
  authenticateToken,
  [param('id').isUUID()],
  handleValidationErrors,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const result = await pool.query('DELETE FROM players WHERE id = $1 RETURNING id', [req.params.id]);
      if (result.rows.length === 0) {
        return next(createError('Player not found', 404));
      }
      res.json({ message: 'Player deleted', id: result.rows[0].id });
    } catch (err) {
      next(err);
    }
  }
);

export default router;

