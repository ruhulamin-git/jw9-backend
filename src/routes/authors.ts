import { Router, Request, Response, NextFunction } from 'express';
import { body, param, validationResult } from 'express-validator';
import pool from '../db/pool';
import { authenticateToken } from '../middleware/auth';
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

// GET /api/authors
router.get('/', async (_req: Request, res: Response, next: NextFunction) => {
  try {
    const result = await pool.query(`
      SELECT
        au.id, au.name, au.slug, au.role, au.bio, au.avatar_url,
        au.social_links, au.credentials, au.created_at,
        COUNT(a.id)::int AS article_count
      FROM authors au
      LEFT JOIN articles a ON a.author_id = au.id
      GROUP BY au.id
      ORDER BY au.name ASC
    `);
    res.json(result.rows);
  } catch (err) {
    next(err);
  }
});

// GET /api/authors/:identifier (supports both UUID and slug)
router.get(
  '/:identifier',
  [param('identifier').isString().trim().notEmpty()],
  handleValidationErrors,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const identifier = String(req.params.identifier);
      const whereField = isValidUUID(identifier) ? 'id = $1' : 'slug = $1';

      const authorResult = await pool.query(
        `SELECT id, name, slug, role, bio, avatar_url, social_links, credentials, created_at FROM authors WHERE ${whereField}`,
        [identifier]
      );

      if (authorResult.rows.length === 0) {
        return next(createError('Author not found', 404));
      }

      const author = authorResult.rows[0];

      const articlesResult = await pool.query(
        `SELECT id, title, slug, excerpt, category, section, subsection, cover_image, is_featured, published_at
         FROM articles
         WHERE author_id = $1 AND COALESCE(status, 'published') = 'published'
         ORDER BY published_at DESC LIMIT 10`,
        [author.id]
      );

      res.json({ ...author, recent_articles: articlesResult.rows });
    } catch (err) {
      next(err);
    }
  }
);

// POST /api/authors — create (auth required)
router.post(
  '/',
  authenticateToken,
  [
    body('name').isString().trim().notEmpty().isLength({ max: 255 }),
    body('slug').isString().trim().notEmpty().isLength({ max: 255 }),
    body('role').isString().trim().notEmpty().isLength({ max: 255 }),
    body('bio').optional().isString(),
    body('avatar_url').optional().isString(),
    body('social_links').optional().isObject(),
    body('credentials').optional().isString(),
  ],
  handleValidationErrors,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { name, slug, role, bio, avatar_url, social_links, credentials } = req.body;

      const result = await pool.query(
        `INSERT INTO authors (name, slug, role, bio, avatar_url, social_links, credentials)
         VALUES ($1,$2,$3,$4,$5,$6,$7)
         RETURNING *`,
        [
          name, slug, role, bio || null, avatar_url || null,
          JSON.stringify(social_links || {}), credentials || null,
        ]
      );

      res.status(201).json(result.rows[0]);
    } catch (err: unknown) {
      if ((err as { code?: string }).code === '23505') {
        return next(createError('An author with this slug already exists', 409));
      }
      next(err);
    }
  }
);

// PATCH /api/authors/:id — update (auth required)
router.patch(
  '/:id',
  authenticateToken,
  [param('id').isUUID()],
  handleValidationErrors,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const allowedFields = ['name', 'slug', 'role', 'bio', 'avatar_url', 'social_links', 'credentials'];
      const updates: string[] = [];
      const values: unknown[] = [];
      let idx = 1;

      for (const field of allowedFields) {
        if (req.body[field] !== undefined) {
          updates.push(`${field} = $${idx++}`);
          values.push(field === 'social_links' ? JSON.stringify(req.body[field]) : req.body[field]);
        }
      }

      if (updates.length === 0) {
        return next(createError('No valid fields to update', 400));
      }

      updates.push(`updated_at = NOW()`);
      values.push(req.params.id);

      const result = await pool.query(
        `UPDATE authors SET ${updates.join(', ')} WHERE id = $${idx} RETURNING *`,
        values
      );

      if (result.rows.length === 0) {
        return next(createError('Author not found', 404));
      }

      res.json(result.rows[0]);
    } catch (err: unknown) {
      if ((err as { code?: string }).code === '23505') {
        return next(createError('An author with this slug already exists', 409));
      }
      next(err);
    }
  }
);

// DELETE /api/authors/:id — delete (auth required)
router.delete(
  '/:id',
  authenticateToken,
  [param('id').isUUID()],
  handleValidationErrors,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const result = await pool.query('DELETE FROM authors WHERE id = $1 RETURNING id', [req.params.id]);
      if (result.rows.length === 0) {
        return next(createError('Author not found', 404));
      }
      res.json({ message: 'Author deleted', id: result.rows[0].id });
    } catch (err: unknown) {
      if ((err as { code?: string }).code === '23503') {
        return next(createError('Cannot delete author with existing articles. Reassign or delete their articles first.', 409));
      }
      next(err);
    }
  }
);

export default router;
