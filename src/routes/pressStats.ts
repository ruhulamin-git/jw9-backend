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

// GET /api/press-stats
router.get('/', async (_req: Request, res: Response, next: NextFunction) => {
  try {
    const result = await pool.query(
      'SELECT * FROM press_stats ORDER BY display_order ASC'
    );
    res.json(result.rows);
  } catch (err) {
    next(err);
  }
});

// POST /api/press-stats — create (auth required)
router.post(
  '/',
  authenticateToken,
  [
    body('label').isString().trim().notEmpty().isLength({ max: 255 }),
    body('value').isString().trim().notEmpty().isLength({ max: 255 }),
    body('subtext').optional().isString().isLength({ max: 255 }),
    body('display_order').isInt({ min: 0 }),
  ],
  handleValidationErrors,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { label, value, subtext, display_order } = req.body;

      const result = await pool.query(
        `INSERT INTO press_stats (label, value, subtext, display_order)
         VALUES ($1,$2,$3,$4)
         RETURNING *`,
        [label, value, subtext || null, display_order]
      );

      res.status(201).json(result.rows[0]);
    } catch (err) {
      next(err);
    }
  }
);

// PATCH /api/press-stats/:id — update (auth required)
router.patch(
  '/:id',
  authenticateToken,
  [param('id').isUUID()],
  handleValidationErrors,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const allowedFields = ['label', 'value', 'subtext', 'display_order'];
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
        `UPDATE press_stats SET ${updates.join(', ')} WHERE id = $${idx} RETURNING *`,
        values
      );

      if (result.rows.length === 0) {
        return next(createError('Press stat not found', 404));
      }

      res.json(result.rows[0]);
    } catch (err) {
      next(err);
    }
  }
);

// DELETE /api/press-stats/:id — delete (auth required)
router.delete(
  '/:id',
  authenticateToken,
  [param('id').isUUID()],
  handleValidationErrors,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const result = await pool.query(
        'DELETE FROM press_stats WHERE id = $1 RETURNING id',
        [req.params.id]
      );

      if (result.rows.length === 0) {
        return next(createError('Press stat not found', 404));
      }

      res.json({ message: 'Press stat deleted', id: result.rows[0].id });
    } catch (err) {
      next(err);
    }
  }
);

export default router;
