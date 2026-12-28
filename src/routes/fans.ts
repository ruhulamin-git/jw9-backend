import { Router, Request, Response, NextFunction } from 'express';
import { body, validationResult } from 'express-validator';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import pool from '../db/pool';
import { authenticateFan, getFanJwtSecret } from '../middleware/auth';
import { createError } from '../middleware/errorHandler';

const router = Router();

function handleValidationErrors(req: Request, res: Response, next: NextFunction): void {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    const first = errors.array()[0];
    res.status(400).json({ error: first?.msg || 'Validation failed', errors: errors.array() });
    return;
  }
  next();
}

async function getVotedPollsMap(fanId: string, email: string): Promise<Record<string, string>> {
  const res = await pool.query(
    `SELECT poll_id, nominee_id
     FROM award_votes
     WHERE fan_user_id = $1 OR LOWER(voter_email) = LOWER($2)`,
    [fanId, email]
  );
  const map: Record<string, string> = {};
  for (const row of res.rows) {
    map[String(row.poll_id)] = String(row.nominee_id);
  }
  return map;
}

function signFanToken(fan: { id: string; email: string; name: string }): string {
  return jwt.sign(
    { fanId: fan.id, email: fan.email, name: fan.name, type: 'fan' },
    getFanJwtSecret(),
    { expiresIn: '30d' }
  );
}

// POST /api/fans/register — fan account signup for verified award voting
router.post(
  '/register',
  [
    body('name').isString().trim().notEmpty().withMessage('Full name is required').isLength({ max: 255 }),
    body('email')
      .isEmail()
      .withMessage('Valid email address is required')
      .normalizeEmail({ gmail_remove_dots: false }),
    body('password')
      .isString()
      .isLength({ min: 6 })
      .withMessage('Password must be at least 6 characters'),
    body('country').optional().isString().trim().isLength({ max: 100 }),
  ],
  handleValidationErrors,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { name, email, password, country } = req.body as {
        name: string;
        email: string;
        password: string;
        country?: string;
      };
      const normalizedEmail = email.trim().toLowerCase();

      const existing = await pool.query(
        'SELECT id FROM fan_users WHERE LOWER(email) = LOWER($1)',
        [normalizedEmail]
      );
      if (existing.rows.length > 0) {
        return next(createError('An account with this email already exists. Please sign in instead.', 409));
      }

      const passwordHash = await bcrypt.hash(password, 10);
      const inserted = await pool.query(
        `INSERT INTO fan_users (name, email, password_hash, country)
         VALUES ($1, $2, $3, $4)
         RETURNING id, name, email, country, created_at`,
        [name.trim(), normalizedEmail, passwordHash, country?.trim() || null]
      );

      const fan = inserted.rows[0];
      const token = signFanToken(fan);
      const voted_polls = await getVotedPollsMap(fan.id, fan.email);

      res.status(201).json({
        message: 'Fan account created successfully!',
        token,
        fan,
        voted_polls,
      });
    } catch (err: unknown) {
      if ((err as { code?: string }).code === '23505') {
        return next(createError('An account with this email already exists. Please sign in instead.', 409));
      }
      next(err);
    }
  }
);

// POST /api/fans/login — fan account sign in
router.post(
  '/login',
  [
    body('email')
      .isEmail()
      .withMessage('Valid email address is required')
      .normalizeEmail({ gmail_remove_dots: false }),
    body('password').isString().notEmpty().withMessage('Password is required'),
  ],
  handleValidationErrors,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { email, password } = req.body as { email: string; password: string };
      const normalizedEmail = email.trim().toLowerCase();

      const result = await pool.query(
        'SELECT id, name, email, country, password_hash, created_at FROM fan_users WHERE LOWER(email) = LOWER($1)',
        [normalizedEmail]
      );

      if (result.rows.length === 0) {
        return next(createError('Invalid email or password.', 401));
      }

      const row = result.rows[0];
      const valid = await bcrypt.compare(password, row.password_hash);
      if (!valid) {
        return next(createError('Invalid email or password.', 401));
      }

      const fan = {
        id: row.id,
        name: row.name,
        email: row.email,
        country: row.country,
        created_at: row.created_at,
      };
      const token = signFanToken(fan);
      const voted_polls = await getVotedPollsMap(fan.id, fan.email);

      res.json({
        message: 'Signed in successfully',
        token,
        fan,
        voted_polls,
      });
    } catch (err) {
      next(err);
    }
  }
);

// GET /api/fans/me — get current signed-in fan & their vote history
router.get('/me', authenticateFan, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const result = await pool.query(
      'SELECT id, name, email, country, created_at FROM fan_users WHERE id = $1',
      [req.fan!.fanId]
    );
    if (result.rows.length === 0) {
      return next(createError('Fan account not found', 404));
    }
    const fan = result.rows[0];
    const voted_polls = await getVotedPollsMap(fan.id, fan.email);
    res.json({ fan, voted_polls });
  } catch (err) {
    next(err);
  }
});

export default router;

