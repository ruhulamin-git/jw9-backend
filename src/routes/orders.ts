import { Router, Request, Response, NextFunction } from 'express';
import { body, validationResult } from 'express-validator';
import pool from '../db/pool';
import { authenticateToken } from '../middleware/auth';
import { getPagination, buildPaginatedResponse } from '../utils/pagination';

const router = Router();

function handleValidationErrors(req: Request, res: Response, next: NextFunction): void {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    res.status(400).json({ errors: errors.array() });
    return;
  }
  next();
}

function generateOrderNumber(): string {
  const prefix = 'JW9';
  const timestamp = Date.now().toString(36).toUpperCase();
  const random = Math.random().toString(36).substring(2, 6).toUpperCase();
  return `${prefix}-${timestamp}-${random}`;
}

// POST /api/orders — create new order (public)
router.post(
  '/',
  [
    body('customer_name').isString().trim().notEmpty().isLength({ max: 255 }),
    body('customer_email').isEmail().normalizeEmail(),
    body('customer_phone').optional().isString().trim().isLength({ max: 50 }),
    body('shipping_address').isObject(),
    body('shipping_address.street').isString().trim().notEmpty(),
    body('shipping_address.city').isString().trim().notEmpty(),
    body('shipping_address.state').optional().isString().trim(),
    body('shipping_address.postal_code').isString().trim().notEmpty(),
    body('shipping_address.country').isString().trim().notEmpty(),
    body('items').isArray({ min: 1 }),
    body('subtotal').isFloat({ min: 0 }),
    body('shipping_cost').isFloat({ min: 0 }),
    body('total').isFloat({ min: 0 }),
    body('notes').optional().isString().trim().isLength({ max: 1000 }),
  ],
  handleValidationErrors,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const {
        customer_name,
        customer_email,
        customer_phone,
        shipping_address,
        items,
        subtotal,
        shipping_cost,
        total,
        notes,
      } = req.body;

      const orderNumber = generateOrderNumber();

      const result = await pool.query(
        `INSERT INTO orders (
          order_number, customer_name, customer_email, customer_phone,
          shipping_address, items, subtotal, shipping_cost, total, status, notes
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,'pending',$10)
        RETURNING *`,
        [
          orderNumber,
          customer_name,
          customer_email,
          customer_phone || null,
          JSON.stringify(shipping_address),
          JSON.stringify(items),
          subtotal,
          shipping_cost,
          total,
          notes || null,
        ]
      );

      res.status(201).json({
        message: 'Order placed successfully',
        order: result.rows[0],
      });
    } catch (err) {
      next(err);
    }
  }
);

// GET /api/orders — list all orders (auth required)
router.get('/', authenticateToken, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { page, limit, offset } = getPagination(req);
    const status = (req.query.status as string | undefined)?.trim();
    const search = (req.query.search as string | undefined)?.trim();
    const sort = (req.query.sort as string | undefined) || 'newest';

    const conditions: string[] = [];
    const params: unknown[] = [];
    let idx = 1;

    if (status && status !== 'all') {
      conditions.push(`status = $${idx++}`);
      params.push(status);
    }

    if (search) {
      conditions.push(
        `(order_number ILIKE $${idx} OR customer_name ILIKE $${idx} OR customer_email ILIKE $${idx})`
      );
      params.push(`%${search}%`);
      idx++;
    }

    const whereClause = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';

    const orderByMap: Record<string, string> = {
      newest: 'created_at DESC',
      oldest: 'created_at ASC',
      total_desc: 'total DESC',
      total_asc: 'total ASC',
    };
    const orderBy = orderByMap[sort] || 'created_at DESC';

    const countResult = await pool.query(`SELECT COUNT(*) FROM orders ${whereClause}`, params);
    const total = parseInt(countResult.rows[0].count, 10);

    const result = await pool.query(
      `SELECT * FROM orders ${whereClause}
       ORDER BY ${orderBy} LIMIT $${idx++} OFFSET $${idx}`,
      [...params, limit, offset]
    );

    res.json(buildPaginatedResponse(result.rows, total, page, limit));
  } catch (err) {
    next(err);
  }
});

// GET /api/orders/:id — get single order (auth required OR by order_number + email)
router.get('/:id', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { id } = req.params;
    const email = req.query.email as string | undefined;

    let result;
    if (email) {
      // Public access with order number + email
      result = await pool.query(
        `SELECT * FROM orders WHERE order_number = $1 AND customer_email = $2`,
        [id, email]
      );
    } else {
      // Admin access with auth
      if (!req.user) {
        res.status(401).json({ error: 'Unauthorized' });
        return;
      }
      result = await pool.query(`SELECT * FROM orders WHERE id = $1 OR order_number = $1`, [id]);
    }

    if (result.rows.length === 0) {
      res.status(404).json({ error: 'Order not found' });
      return;
    }

    res.json(result.rows[0]);
  } catch (err) {
    next(err);
  }
});

// PATCH /api/orders/:id — update order status (auth required)
router.patch(
  '/:id',
  authenticateToken,
  [body('status').isIn(['pending', 'processing', 'shipped', 'delivered', 'cancelled'])],
  handleValidationErrors,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { id } = req.params;
      const { status } = req.body;

      const result = await pool.query(
        `UPDATE orders SET status = $1, updated_at = NOW() WHERE id = $2 OR order_number = $2 RETURNING *`,
        [status, id]
      );

      if (result.rows.length === 0) {
        res.status(404).json({ error: 'Order not found' });
        return;
      }

      res.json(result.rows[0]);
    } catch (err) {
      next(err);
    }
  }
);

export default router;
