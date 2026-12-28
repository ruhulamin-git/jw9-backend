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

const VALID_CATEGORIES = ['editorial', 'press', 'general'] as const;

// POST /api/contact — submit contact form (public)
router.post(
  '/',
  [
    body('name').isString().trim().notEmpty().isLength({ max: 255 }),
    body('email').isEmail().normalizeEmail(),
    body('subject').isString().trim().notEmpty().isLength({ max: 500 }),
    body('message').isString().trim().notEmpty().isLength({ max: 5000 }),
    body('category').isIn(VALID_CATEGORIES),
  ],
  handleValidationErrors,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { name, email, subject, message, category } = req.body;

      await pool.query(
        `INSERT INTO contact_submissions (name, email, subject, message, category)
         VALUES ($1,$2,$3,$4,$5)`,
        [name, email, subject, message, category]
      );

      res.status(201).json({ message: 'Your message has been received. We will be in touch shortly.' });
    } catch (err) {
      next(err);
    }
  }
);

// GET /api/contact — list submissions (auth required)
router.get('/', authenticateToken, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { page, limit, offset } = getPagination(req);
    const category = req.query.category as string | undefined;
    const search = (req.query.search as string | undefined)?.trim();

    const conditions: string[] = [];
    const params: unknown[] = [];
    let idx = 1;

    if (category && VALID_CATEGORIES.includes(category as typeof VALID_CATEGORIES[number])) {
      conditions.push(`category = $${idx++}`);
      params.push(category);
    }

    if (search) {
      conditions.push(`(name ILIKE $${idx} OR email ILIKE $${idx} OR subject ILIKE $${idx} OR message ILIKE $${idx})`);
      params.push(`%${search}%`);
      idx++;
    }

    const whereClause = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';

    const countResult = await pool.query(
      `SELECT COUNT(*) FROM contact_submissions ${whereClause}`,
      params
    );
    const total = parseInt(countResult.rows[0].count, 10);

    const result = await pool.query(
      `SELECT * FROM contact_submissions ${whereClause}
       ORDER BY created_at DESC LIMIT $${idx++} OFFSET $${idx}`,
      [...params, limit, offset]
    );

    res.json(buildPaginatedResponse(result.rows, total, page, limit));
  } catch (err) {
    next(err);
  }
});

// DELETE /api/contact/:id — remove submission (auth required)
router.delete(
  '/:id',
  authenticateToken,
  [param('id').isUUID()],
  handleValidationErrors,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const result = await pool.query(
        'DELETE FROM contact_submissions WHERE id = $1 RETURNING id',
        [req.params.id]
      );
      if (result.rows.length === 0) {
        return next(createError('Message not found', 404));
      }
      res.json({ message: 'Message deleted', id: result.rows[0].id });
    } catch (err) {
      next(err);
    }
  }
);

export default router;
