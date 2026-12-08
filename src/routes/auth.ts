import { Router, Request, Response, NextFunction } from 'express';
import { body, validationResult } from 'express-validator';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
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

// POST /api/auth/login
router.post(
  '/login',
  [
    body('email').isEmail().normalizeEmail(),
    body('password').isString().notEmpty(),
  ],
  handleValidationErrors,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { email, password } = req.body;

      const result = await pool.query(
        'SELECT * FROM admin_users WHERE email = $1',
        [email]
      );

      if (result.rows.length === 0) {
        return next(createError('Invalid credentials', 401));
      }

      const user = result.rows[0];
      const passwordValid = await bcrypt.compare(password, user.password_hash);

      if (!passwordValid) {
        return next(createError('Invalid credentials', 401));
      }

      const secret = process.env.JWT_SECRET;
      if (!secret) {
        return next(createError('Server configuration error', 500));
      }

      const token = jwt.sign(
        { userId: user.id, email: user.email, role: user.role },
        secret,
        { expiresIn: '7d' }
      );

      res.cookie('jw9_token', token, {
        httpOnly: true,
        secure: process.env.NODE_ENV === 'production',
        sameSite: 'strict',
        maxAge: 7 * 24 * 60 * 60 * 1000,
      });

      res.json({
        message: 'Login successful',
        token,
        user: {
          id: user.id,
          email: user.email,
          name: user.name,
          role: user.role,
        },
      });
    } catch (err) {
      next(err);
    }
  }
);

// POST /api/auth/logout
router.post('/logout', authenticateToken, (_req: Request, res: Response) => {
  res.clearCookie('jw9_token');
  res.json({ message: 'Logged out successfully' });
});

// GET /api/auth/me
router.get('/me', authenticateToken, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const result = await pool.query(
      'SELECT id, email, name, role, created_at FROM admin_users WHERE id = $1',
      [req.user!.userId]
    );

    if (result.rows.length === 0) {
      return next(createError('User not found', 404));
    }

    res.json(result.rows[0]);
  } catch (err) {
    next(err);
  }
});

// POST /api/auth/register — first-time setup only (checks no admins exist)
router.post(
  '/register',
  [
    body('email').isEmail().normalizeEmail(),
    body('password').isString().isLength({ min: 8 }),
    body('name').isString().trim().notEmpty(),
  ],
  handleValidationErrors,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const countResult = await pool.query('SELECT COUNT(*) FROM admin_users');
      if (parseInt(countResult.rows[0].count) > 0) {
        return next(createError('Registration is closed', 403));
      }

      const { email, password, name } = req.body;
      const passwordHash = await bcrypt.hash(password, 12);

      const result = await pool.query(
        `INSERT INTO admin_users (email, password_hash, name, role)
         VALUES ($1,$2,$3,'admin')
         RETURNING id, email, name, role`,
        [email, passwordHash, name]
      );

      res.status(201).json({ message: 'Admin created', user: result.rows[0] });
    } catch (err) {
      next(err);
    }
  }
);

export default router;
