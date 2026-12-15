import { Router, Request, Response, NextFunction } from 'express';
import { body, validationResult } from 'express-validator';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import pool from '../db/pool';
import { authenticateToken } from '../middleware/auth';
import { createError } from '../middleware/errorHandler';

const router = Router();

const isProd = process.env.NODE_ENV === 'production';
const AUTH_COOKIE_OPTIONS = {
  httpOnly: true,
  secure: isProd,
  sameSite: (isProd ? 'none' : 'lax') as 'none' | 'lax',
  maxAge: 7 * 24 * 60 * 60 * 1000,
};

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
    body('email').isEmail().normalizeEmail({ gmail_remove_dots: false }),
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

      res.cookie('jw9_token', token, AUTH_COOKIE_OPTIONS);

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
  res.clearCookie('jw9_token', {
    httpOnly: true,
    secure: isProd,
    sameSite: isProd ? 'none' : 'lax',
  });
  res.json({ message: 'Logged out successfully' });
});

// GET /api/auth/me
router.get('/me', authenticateToken, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const result = await pool.query(
      'SELECT id, email, name, role, created_at, updated_at FROM admin_users WHERE id = $1',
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

// PATCH /api/auth/profile — update current admin's name and/or email
router.patch(
  '/profile',
  authenticateToken,
  [
    body('name').optional().isString().trim().notEmpty().isLength({ max: 255 }),
    body('email').optional().isEmail().normalizeEmail({ gmail_remove_dots: false }),
  ],
  handleValidationErrors,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { name, email } = req.body as { name?: string; email?: string };
      const updates: string[] = [];
      const values: unknown[] = [];
      let idx = 1;

      if (name !== undefined) {
        updates.push(`name = $${idx++}`);
        values.push(name);
      }
      if (email !== undefined) {
        updates.push(`email = $${idx++}`);
        values.push(email);
      }

      if (updates.length === 0) {
        return next(createError('No valid fields to update', 400));
      }

      updates.push('updated_at = NOW()');
      values.push(req.user!.userId);

      const result = await pool.query(
        `UPDATE admin_users SET ${updates.join(', ')}
         WHERE id = $${idx}
         RETURNING id, email, name, role, created_at, updated_at`,
        values
      );

      if (result.rows.length === 0) {
        return next(createError('User not found', 404));
      }

      const updated = result.rows[0];
      let newToken: string | undefined;

      if (email !== undefined && process.env.JWT_SECRET) {
        newToken = jwt.sign(
          { userId: updated.id, email: updated.email, role: updated.role },
          process.env.JWT_SECRET,
          { expiresIn: '7d' }
        );
        res.cookie('jw9_token', newToken, AUTH_COOKIE_OPTIONS);
      }

      res.json({
        message: 'Profile updated successfully',
        user: updated,
        ...(newToken ? { token: newToken } : {}),
      });
    } catch (err: unknown) {
      if ((err as { code?: string }).code === '23505') {
        return next(createError('An account with this email already exists', 409));
      }
      next(err);
    }
  }
);

// PATCH /api/auth/password — change current admin's password
router.patch(
  '/password',
  authenticateToken,
  [
    body('current_password').isString().notEmpty().withMessage('Current password is required'),
    body('new_password')
      .isString()
      .isLength({ min: 8 })
      .withMessage('New password must be at least 8 characters long'),
  ],
  handleValidationErrors,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { current_password, new_password } = req.body as {
        current_password: string;
        new_password: string;
      };

      if (current_password === new_password) {
        return next(createError('New password must be different from your current password', 400));
      }

      const userRes = await pool.query(
        'SELECT id, password_hash FROM admin_users WHERE id = $1',
        [req.user!.userId]
      );

      if (userRes.rows.length === 0) {
        return next(createError('User not found', 404));
      }

      const valid = await bcrypt.compare(current_password, userRes.rows[0].password_hash);
      if (!valid) {
        return next(createError('Current password is incorrect', 400));
      }

      const newHash = await bcrypt.hash(new_password, 12);
      await pool.query(
        'UPDATE admin_users SET password_hash = $1, updated_at = NOW() WHERE id = $2',
        [newHash, req.user!.userId]
      );

      res.json({ message: 'Password updated successfully' });
    } catch (err) {
      next(err);
    }
  }
);

// POST /api/auth/register — first-time setup only (checks no admins exist)
router.post(
  '/register',
  [
    body('email').isEmail().normalizeEmail({ gmail_remove_dots: false }),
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
