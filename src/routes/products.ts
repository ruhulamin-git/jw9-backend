import { Router, Request, Response, NextFunction } from 'express';
import { body, param, query, validationResult } from 'express-validator';
import jwt from 'jsonwebtoken';
import pool from '../db/pool';
import { authenticateToken } from '../middleware/auth';
import { getPagination, buildPaginatedResponse } from '../utils/pagination';
import { createError } from '../middleware/errorHandler';
import { isValidUUID, PRODUCT_CATEGORIES } from '../utils/sections';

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

// GET /api/products/stats — live stats for admin
router.get('/stats', authenticateToken, async (_req: Request, res: Response, next: NextFunction) => {
  try {
    const [summaryRes, catRes, ordersRes] = await Promise.all([
      pool.query(`
        SELECT
          COUNT(*)::int AS total,
          COUNT(*) FILTER (WHERE COALESCE(status, 'published') = 'published')::int AS published,
          COUNT(*) FILTER (WHERE status = 'draft')::int AS draft,
          COUNT(*) FILTER (WHERE stock = 0)::int AS out_of_stock,
          COUNT(*) FILTER (WHERE stock > 0 AND stock <= 5)::int AS low_stock,
          COUNT(*) FILTER (WHERE is_featured = true)::int AS featured
        FROM products
      `),
      pool.query(`
        SELECT LOWER(category) AS category, COUNT(*)::int AS count
        FROM products
        GROUP BY LOWER(category)
      `),
      pool.query(`
        SELECT
          COUNT(*)::int AS total,
          COUNT(*) FILTER (WHERE status = 'pending')::int AS pending,
          COALESCE(SUM(total) FILTER (WHERE status != 'cancelled'), 0)::float AS revenue
        FROM orders
      `),
    ]);

    const s = summaryRes.rows[0];
    const categories: Record<string, number> = Object.fromEntries(PRODUCT_CATEGORIES.map((c) => [c, 0]));
    for (const row of catRes.rows) {
      categories[row.category] = row.count;
    }
    const o = ordersRes.rows[0];

    res.json({
      total: s.total,
      published: s.published,
      draft: s.draft,
      outOfStock: s.out_of_stock,
      lowStock: s.low_stock,
      featured: s.featured,
      categories,
      ordersTotal: o.total,
      ordersPending: o.pending,
      revenue: o.revenue,
    });
  } catch (err) {
    next(err);
  }
});

// GET /api/products
router.get(
  '/',
  [
    query('category').optional().isString(),
    query('status').optional().isIn(['published', 'draft', 'all']),
    query('stock').optional().isIn(['all', 'in_stock', 'low_stock', 'out_of_stock']),
    query('featured').optional().isIn(['true', 'false']),
    query('search').optional().isString(),
    query('sort').optional().isIn(['newest', 'oldest', 'price_asc', 'price_desc', 'stock_asc', 'name']),
    query('page').optional().isInt({ min: 1 }),
    query('limit').optional().isInt({ min: 1, max: 100 }),
  ],
  handleValidationErrors,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { page, limit, offset } = getPagination(req);
      const category = (req.query.category as string | undefined)?.trim().toLowerCase();
      const requestedStatus = req.query.status as string | undefined;
      const stockFilter = req.query.stock as string | undefined;
      const featured = req.query.featured as string | undefined;
      const search = (req.query.search as string | undefined)?.trim();
      const sort = (req.query.sort as string | undefined) || 'newest';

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

      if (category && category !== 'all') {
        conditions.push(`LOWER(category) = $${idx++}`);
        params.push(category);
      }

      if (stockFilter === 'in_stock') {
        conditions.push(`stock > 0`);
      } else if (stockFilter === 'low_stock') {
        conditions.push(`stock > 0 AND stock <= 5`);
      } else if (stockFilter === 'out_of_stock') {
        conditions.push(`stock = 0`);
      }

      if (featured !== undefined) {
        conditions.push(`COALESCE(is_featured, false) = $${idx++}`);
        params.push(featured === 'true');
      }

      if (search) {
        conditions.push(
          `(name ILIKE $${idx} OR slug ILIKE $${idx} OR COALESCE(description, '') ILIKE $${idx})`
        );
        params.push(`%${search}%`);
        idx++;
      }

      const whereClause = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';

      const orderByMap: Record<string, string> = {
        newest: 'created_at DESC',
        oldest: 'created_at ASC',
        price_asc: 'price ASC',
        price_desc: 'price DESC',
        stock_asc: 'stock ASC',
        name: 'name ASC',
      };
      const orderBy = orderByMap[sort] || 'created_at DESC';

      const countResult = await pool.query(`SELECT COUNT(*) FROM products ${whereClause}`, params);
      const total = parseInt(countResult.rows[0].count, 10);

      const result = await pool.query(
        `SELECT * FROM products ${whereClause} ORDER BY ${orderBy} LIMIT $${idx++} OFFSET $${idx}`,
        [...params, limit, offset]
      );

      res.json(buildPaginatedResponse(result.rows, total, page, limit));
    } catch (err) {
      next(err);
    }
  }
);

// POST /api/products/bulk — bulk admin actions
router.post(
  '/bulk',
  authenticateToken,
  [
    body('ids').isArray({ min: 1 }),
    body('ids.*').isUUID(),
    body('action').isIn(['publish', 'draft', 'feature', 'unfeature', 'delete']),
  ],
  handleValidationErrors,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { ids, action } = req.body as { ids: string[]; action: string };

      if (action === 'delete') {
        const r = await pool.query('DELETE FROM products WHERE id = ANY($1::uuid[]) RETURNING id', [ids]);
        res.json({ message: `Deleted ${r.rowCount} product(s)`, affected: r.rowCount });
        return;
      }

      const queryMap: Record<string, string> = {
        publish: `UPDATE products SET status = 'published', updated_at = NOW() WHERE id = ANY($1::uuid[]) RETURNING id`,
        draft: `UPDATE products SET status = 'draft', updated_at = NOW() WHERE id = ANY($1::uuid[]) RETURNING id`,
        feature: `UPDATE products SET is_featured = true, updated_at = NOW() WHERE id = ANY($1::uuid[]) RETURNING id`,
        unfeature: `UPDATE products SET is_featured = false, updated_at = NOW() WHERE id = ANY($1::uuid[]) RETURNING id`,
      };

      const r = await pool.query(queryMap[action], [ids]);
      res.json({ message: `Updated ${r.rowCount} product(s)`, affected: r.rowCount });
    } catch (err) {
      next(err);
    }
  }
);

// GET /api/products/:identifier (supports UUID or slug)
router.get(
  '/:identifier',
  [param('identifier').isString().trim().notEmpty()],
  handleValidationErrors,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const identifier = String(req.params.identifier);
      const whereField = isValidUUID(identifier) ? 'id = $1' : 'slug = $1';
      const isAdmin = isRequestAuthenticated(req);
      const statusGuard = isAdmin ? '' : ` AND COALESCE(status, 'published') = 'published'`;
      const result = await pool.query(`SELECT * FROM products WHERE ${whereField}${statusGuard}`, [identifier]);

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
    body('status').optional().isIn(['published', 'draft']),
    body('is_featured').optional().isBoolean(),
    body('description').optional({ nullable: true }).isString(),
  ],
  handleValidationErrors,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { name, slug, price, stock, images, category, status, is_featured, description } = req.body;

      const result = await pool.query(
        `INSERT INTO products (name, slug, price, stock, images, category, status, is_featured, description)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
         RETURNING *`,
        [
          name,
          slug,
          price,
          stock,
          images,
          category.toLowerCase(),
          status === 'draft' ? 'draft' : 'published',
          !!is_featured,
          description || null,
        ]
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
  [
    param('id').isUUID(),
    body('status').optional().isIn(['published', 'draft']),
    body('is_featured').optional().isBoolean(),
  ],
  handleValidationErrors,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const allowedFields = [
        'name',
        'slug',
        'price',
        'stock',
        'images',
        'category',
        'status',
        'is_featured',
        'description',
      ];
      const updates: string[] = [];
      const values: unknown[] = [];
      let idx = 1;

      for (const field of allowedFields) {
        if (req.body[field] !== undefined) {
          updates.push(`${field} = $${idx++}`);
          if (field === 'category' && typeof req.body[field] === 'string') {
            values.push(req.body[field].toLowerCase());
          } else if (field === 'description' && req.body[field] === '') {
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
        `UPDATE products SET ${updates.join(', ')} WHERE id = $${idx} RETURNING *`,
        values
      );

      if (result.rows.length === 0) {
        return next(createError('Product not found', 404));
      }

      res.json(result.rows[0]);
    } catch (err: unknown) {
      if ((err as { code?: string }).code === '23505') {
        return next(createError('A product with this slug already exists', 409));
      }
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
