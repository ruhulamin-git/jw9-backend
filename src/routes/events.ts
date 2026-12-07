import { Router, Request, Response, NextFunction } from 'express';
import { body, param, validationResult } from 'express-validator';
import pool from '../db/pool';
import { authenticateToken } from '../middleware/auth';
import { getPagination, buildPaginatedResponse } from '../utils/pagination';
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

// GET /api/events
router.get('/', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { page, limit, offset } = getPagination(req);
    const upcoming = req.query.upcoming === 'true';

    const whereClause = upcoming ? 'WHERE event_date >= NOW()' : '';

    const countResult = await pool.query(`SELECT COUNT(*) FROM events ${whereClause}`);
    const total = parseInt(countResult.rows[0].count);

    const result = await pool.query(
      `SELECT * FROM events ${whereClause} ORDER BY event_date ASC LIMIT $1 OFFSET $2`,
      [limit, offset]
    );

    res.json(buildPaginatedResponse(result.rows, total, page, limit));
  } catch (err) {
    next(err);
  }
});

// GET /api/events/:id
router.get(
  '/:id',
  [param('id').isUUID()],
  handleValidationErrors,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const result = await pool.query('SELECT * FROM events WHERE id = $1', [req.params.id]);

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
    body('description').optional().isString(),
    body('cover_image').optional().isString(),
    body('external_link').optional().isURL(),
  ],
  handleValidationErrors,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { title, city, venue, event_date, description, cover_image, external_link } = req.body;

      const result = await pool.query(
        `INSERT INTO events (title, city, venue, event_date, description, cover_image, external_link)
         VALUES ($1,$2,$3,$4,$5,$6,$7)
         RETURNING *`,
        [title, city, venue, event_date, description || null, cover_image || null, external_link || null]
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
  [param('id').isUUID()],
  handleValidationErrors,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const allowedFields = ['title', 'city', 'venue', 'event_date', 'description', 'cover_image', 'external_link'];
      const updates: string[] = [];
      const values: unknown[] = [];
      let idx = 1;

      for (const field of allowedFields) {
        if (req.body[field] !== undefined) {
          updates.push(`${field} = $${idx++}`);
          values.push(req.body[field]);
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
