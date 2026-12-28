import { Router, Request, Response, NextFunction } from 'express';
import { body, param, query, validationResult } from 'express-validator';
import jwt from 'jsonwebtoken';
import pool from '../db/pool';
import { authenticateToken } from '../middleware/auth';
import { getPagination, buildPaginatedResponse } from '../utils/pagination';
import { createError } from '../middleware/errorHandler';
import { EVENT_CATEGORIES } from '../utils/sections';

const router = Router();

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

// GET /api/events/stats — live stats for admin
router.get('/stats', authenticateToken, async (_req: Request, res: Response, next: NextFunction) => {
  try {
    const [summaryRes, subRes] = await Promise.all([
      pool.query(`
        SELECT
          COUNT(*)::int AS total,
          COUNT(*) FILTER (WHERE COALESCE(status, 'published') = 'published')::int AS published,
          COUNT(*) FILTER (WHERE status = 'draft')::int AS draft,
          COUNT(*) FILTER (WHERE event_date >= NOW() AND COALESCE(status, 'published') = 'published')::int AS upcoming,
          COUNT(*) FILTER (WHERE event_date < NOW())::int AS past
        FROM events
      `),
      pool.query(`
        SELECT COALESCE(category, 'general') AS category, COUNT(*)::int AS count
        FROM events
        GROUP BY COALESCE(category, 'general')
      `),
    ]);

    const s = summaryRes.rows[0];
    const subsections: Record<string, number> = Object.fromEntries(EVENT_CATEGORIES.map((c) => [c, 0]));
    for (const row of subRes.rows) {
      subsections[row.category] = row.count;
    }

    res.json({
      total: s.total,
      published: s.published,
      draft: s.draft,
      upcoming: s.upcoming,
      past: s.past,
      subsections,
    });
  } catch (err) {
    next(err);
  }
});

// GET /api/events
router.get(
  '/',
  [
    query('upcoming').optional().isIn(['true', 'false']),
    query('timeframe').optional().isIn(['all', 'upcoming', 'past']),
    query('category').optional().isString(),
    query('subsection').optional().isString(),
    query('status').optional().isIn(['published', 'draft', 'all']),
    query('search').optional().isString(),
    query('sort').optional().isIn(['upcoming', 'newest', 'oldest', 'title']),
    query('page').optional().isInt({ min: 1 }),
    query('limit').optional().isInt({ min: 1, max: 100 }),
  ],
  handleValidationErrors,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { page, limit, offset } = getPagination(req);
      const upcoming = req.query.upcoming === 'true';
      const timeframe = req.query.timeframe as string | undefined;
      const rawCat = ((req.query.category || req.query.subsection) as string | undefined)?.trim().toLowerCase();
      const requestedStatus = req.query.status as string | undefined;
      const search = (req.query.search as string | undefined)?.trim();
      const sort = (req.query.sort as string | undefined) || 'upcoming';

      const isAdmin = isRequestAuthenticated(req);
      const effectiveStatus = isAdmin ? (requestedStatus || 'published') : 'published';

      const conditions: string[] = [];
      const params: unknown[] = [];
      let idx = 1;

      if (effectiveStatus !== 'all') {
        if (effectiveStatus === 'published') {
          conditions.push(`COALESCE(status, 'published') = 'published'`);
        } else {
          conditions.push(`status = $${idx++}`);
          params.push(effectiveStatus);
        }
      }

      if (upcoming || timeframe === 'upcoming') {
        conditions.push(`event_date >= NOW()`);
      } else if (timeframe === 'past') {
        conditions.push(`event_date < NOW()`);
      }

      if (rawCat && rawCat !== 'all') {
        conditions.push(`COALESCE(category, 'general') = $${idx++}`);
        params.push(rawCat);
      }

      if (search) {
        conditions.push(
          `(title ILIKE $${idx} OR city ILIKE $${idx} OR venue ILIKE $${idx} OR COALESCE(description, '') ILIKE $${idx})`
        );
        params.push(`%${search}%`);
        idx++;
      }

      const whereClause = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';

      const orderByMap: Record<string, string> = {
        upcoming: 'event_date ASC',
        newest: 'event_date DESC',
        oldest: 'event_date ASC',
        title: 'title ASC',
      };
      const orderBy = orderByMap[sort] || 'event_date ASC';

      const countResult = await pool.query(`SELECT COUNT(*) FROM events ${whereClause}`, params);
      const total = parseInt(countResult.rows[0].count, 10);

      const result = await pool.query(
        `SELECT * FROM events ${whereClause} ORDER BY ${orderBy} LIMIT $${idx++} OFFSET $${idx}`,
        [...params, limit, offset]
      );

      res.json(buildPaginatedResponse(result.rows, total, page, limit));
    } catch (err) {
      next(err);
    }
  }
);

// POST /api/events/bulk — bulk admin actions
router.post(
  '/bulk',
  authenticateToken,
  [
    body('ids').isArray({ min: 1 }),
    body('ids.*').isUUID(),
    body('action').isIn(['publish', 'draft', 'delete']),
  ],
  handleValidationErrors,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { ids, action } = req.body as { ids: string[]; action: string };

      if (action === 'delete') {
        const r = await pool.query('DELETE FROM events WHERE id = ANY($1::uuid[]) RETURNING id', [ids]);
        res.json({ message: `Deleted ${r.rowCount} event(s)`, affected: r.rowCount });
        return;
      }

      const nextStatus = action === 'publish' ? 'published' : 'draft';
      const r = await pool.query(
        `UPDATE events SET status = $1, updated_at = NOW() WHERE id = ANY($2::uuid[]) RETURNING id`,
        [nextStatus, ids]
      );
      res.json({ message: `Updated ${r.rowCount} event(s)`, affected: r.rowCount });
    } catch (err) {
      next(err);
    }
  }
);

// GET /api/events/:id
router.get(
  '/:id',
  [param('id').isUUID()],
  handleValidationErrors,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const isAdmin = isRequestAuthenticated(req);
      const statusGuard = isAdmin ? '' : ` AND COALESCE(status, 'published') = 'published'`;
      const result = await pool.query(`SELECT * FROM events WHERE id = $1${statusGuard}`, [req.params.id]);

      if (result.rows.length === 0) {
        return next(createError('Event not found', 404));
      }

      res.json(result.rows[0]);
    } catch (err) {
      next(err);
    }
  }
);

// POST /api/events — create (auth required)
router.post(
  '/',
  authenticateToken,
  [
    body('title').isString().trim().notEmpty().isLength({ max: 500 }),
    body('city').isString().trim().notEmpty().isLength({ max: 255 }),
    body('venue').isString().trim().notEmpty().isLength({ max: 255 }),
    body('event_date').isISO8601(),
    body('category').optional({ nullable: true }).isIn(EVENT_CATEGORIES as unknown as string[]),
    body('status').optional().isIn(['published', 'draft']),
    body('description').optional({ nullable: true }).isString(),
    body('cover_image').optional({ nullable: true }).isString(),
    body('external_link').optional({ values: 'falsy' }).isURL(),
  ],
  handleValidationErrors,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const {
        title,
        city,
        venue,
        event_date,
        category,
        status,
        description,
        cover_image,
        external_link,
      } = req.body;

      const result = await pool.query(
        `INSERT INTO events (title, city, venue, event_date, category, status, description, cover_image, external_link)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
         RETURNING *`,
        [
          title,
          city,
          venue,
          event_date,
          category || 'general',
          status === 'draft' ? 'draft' : 'published',
          description || null,
          cover_image || null,
          external_link || null,
        ]
      );

      res.status(201).json(result.rows[0]);
    } catch (err) {
      next(err);
    }
  }
);

// PATCH /api/events/:id — update (auth required)
router.patch(
  '/:id',
  authenticateToken,
  [
    param('id').isUUID(),
    body('category').optional({ nullable: true }).isIn(EVENT_CATEGORIES as unknown as string[]),
    body('status').optional().isIn(['published', 'draft']),
    body('external_link').optional({ values: 'falsy' }).isURL(),
  ],
  handleValidationErrors,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const allowedFields = [
        'title',
        'city',
        'venue',
        'event_date',
        'category',
        'status',
        'description',
        'cover_image',
        'external_link',
      ];
      const updates: string[] = [];
      const values: unknown[] = [];
      let idx = 1;

      for (const field of allowedFields) {
        if (req.body[field] !== undefined) {
          updates.push(`${field} = $${idx++}`);
          if (['description', 'cover_image', 'external_link'].includes(field) && req.body[field] === '') {
            values.push(null);
          } else {
            values.push(req.body[field]);
          }
        }
      }

      if (updates.length === 0) {
        return next(createError('No valid fields to update', 400));
      }

      updates.push(`updated_at = NOW()`);
      values.push(req.params.id);

      const result = await pool.query(
        `UPDATE events SET ${updates.join(', ')} WHERE id = $${idx} RETURNING *`,
        values
      );

      if (result.rows.length === 0) {
        return next(createError('Event not found', 404));
      }

      res.json(result.rows[0]);
    } catch (err) {
      next(err);
    }
  }
);

// DELETE /api/events/:id — delete (auth required)
router.delete(
  '/:id',
  authenticateToken,
  [param('id').isUUID()],
  handleValidationErrors,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const result = await pool.query('DELETE FROM events WHERE id = $1 RETURNING id', [req.params.id]);

      if (result.rows.length === 0) {
        return next(createError('Event not found', 404));
      }

      res.json({ message: 'Event deleted', id: result.rows[0].id });
    } catch (err) {
      next(err);
    }
  }
);

export default router;
