import { Router, Request, Response, NextFunction } from 'express';
import { body, param, validationResult } from 'express-validator';
import pool from '../db/pool';
import { authenticateToken } from '../middleware/auth';
import { getPagination, buildPaginatedResponse } from '../utils/pagination';
import { createError } from '../middleware/errorHandler';
import { isValidUUID } from '../utils/sections';

const router = Router();

function handleValidationErrors(req: Request, res: Response, next: NextFunction): void {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    res.status(400).json({ errors: errors.array() });
    return;
  }
  next();
}

// GET /api/products
router.get('/', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { page, limit, offset } = getPagination(req);
    const category = req.query.category as string | undefined;

    const conditions: string[] = [];
    const params: unknown[] = [];
    let idx = 1;

    if (category) {
      conditions.push(`category = $${idx++}`);
      params.push(category);
    }

    const whereClause = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';

    const countResult = await pool.query(`SELECT COUNT(*) FROM products ${whereClause}`, params);
    const total = parseInt(countResult.rows[0].count);

    const result = await pool.query(
      `SELECT * FROM products ${whereClause} ORDER BY created_at DESC LIMIT $${idx++} OFFSET $${idx}`,
      [...params, limit, offset]
    );

    res.json(buildPaginatedResponse(result.rows, total, page, limit));
  } catch (err) {
    next(err);
  }
});

// GET /api/products/:identifier (supports UUID or slug)
router.get(
  '/:identifier',
  [param('identifier').isString().trim().notEmpty()],
  handleValidationErrors,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const identifier = String(req.params.identifier);
      const whereField = isValidUUID(identifier) ? 'id = $1' : 'slug = $1';
      const result = await pool.query(`SELECT * FROM products WHERE ${whereField}`, [identifier]);

      if (result.rows.length === 0) {
        return next(createError('Product not found', 404));
      }

      res.json(result.rows[0]);
    } catch (err) {
      next(err);
    }
  }
);

// POST /api/products — create (auth required)
router.post(
  '/',
  authenticateToken,
  [
    body('name').isString().trim().notEmpty().isLength({ max: 255 }),
    body('slug').isString().trim().notEmpty().isLength({ max: 255 }),
    body('price').isFloat({ min: 0 }),
    body('stock').isInt({ min: 0 }),
    body('images').isArray(),
    body('category').isString().trim().notEmpty(),
    body('description').optional().isString(),
  ],
  handleValidationErrors,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { name, slug, price, stock, images, category, description } = req.body;

      const result = await pool.query(
        `INSERT INTO products (name, slug, price, stock, images, category, description)
         VALUES ($1,$2,$3,$4,$5,$6,$7)
         RETURNING *`,
        [name, slug, price, stock, images, category, description || null]
      );

      res.status(201).json(result.rows[0]);
    } catch (err: unknown) {
      if ((err as { code?: string }).code === '23505') {
        return next(createError('A product with this slug already exists', 409));
      }
      next(err);
    }
  }
);

// PATCH /api/products/:id — update (auth required)
router.patch(
  '/:id',
  authenticateToken,
  [param('id').isUUID()],
  handleValidationErrors,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const allowedFields = ['name', 'slug', 'price', 'stock', 'images', 'category', 'description'];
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
        `UPDATE products SET ${updates.join(', ')} WHERE id = $${idx} RETURNING *`,
        values
      );

      if (result.rows.length === 0) {
        return next(createError('Product not found', 404));
      }

      res.json(result.rows[0]);
    } catch (err) {
      next(err);
    }
  }
);

// DELETE /api/products/:id — delete (auth required)
router.delete(
  '/:id',
  authenticateToken,
  [param('id').isUUID()],
  handleValidationErrors,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const result = await pool.query(
        'DELETE FROM products WHERE id = $1 RETURNING id',
        [req.params.id]
      );
      if (result.rows.length === 0) {
        return next(createError('Product not found', 404));
      }
      res.json({ message: 'Product deleted', id: result.rows[0].id });
    } catch (err) {
      next(err);
    }
  }
);

export default router;
