import { Router, Request, Response, NextFunction } from 'express';
import { body, param, query, validationResult } from 'express-validator';
import pool from '../db/pool';
import { authenticateToken } from '../middleware/auth';
import { getPagination, buildPaginatedResponse } from '../utils/pagination';
import { createError } from '../middleware/errorHandler';
import { ArticleCategory } from '../types';

const router = Router();

function handleValidationErrors(req: Request, res: Response, next: NextFunction): void {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    res.status(400).json({ errors: errors.array() });
    return;
  }
  next();
}

function mapArticleRow(row: Record<string, unknown>) {
  return {
    id: row.id,
    title: row.title,
    slug: row.slug,
    excerpt: row.excerpt,
    category: row.category,
    cover_image: row.cover_image,
    image_caption: row.image_caption,
    image_credit: row.image_credit,
    is_featured: row.is_featured,
    tags: row.tags || [],
    language: row.language || 'en',
    published_at: row.published_at,
    author: {
      id: row.author_id,
      name: row.author_name,
      slug: row.author_slug,
      role: row.author_role,
      avatar_url: row.author_avatar_url,
      credentials: row.author_credentials,
    },
  };
}

// GET /api/articles
router.get(
  '/',
  [
    query('category').optional().isIn(['NEWS', 'INTERVIEWS', 'ANALYSIS']),
    query('featured').optional().isBoolean(),
    query('tag').optional().isString(),
    query('language').optional().isString(),
    query('page').optional().isInt({ min: 1 }),
    query('limit').optional().isInt({ min: 1, max: 100 }),
  ],
  handleValidationErrors,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { page, limit, offset } = getPagination(req);
      const category = req.query.category as ArticleCategory | undefined;
      const featured  = req.query.featured as string | undefined;
      const tag       = req.query.tag as string | undefined;
      const language  = req.query.language as string | undefined;

      const conditions: string[] = [];
      const params: unknown[] = [];
      let idx = 1;

      if (category)  { conditions.push(`a.category = $${idx++}`);    params.push(category); }
      if (featured !== undefined) { conditions.push(`a.is_featured = $${idx++}`); params.push(featured === 'true'); }
      if (tag)       { conditions.push(`$${idx++} = ANY(a.tags)`);   params.push(tag); }
      if (language)  { conditions.push(`a.language = $${idx++}`);    params.push(language); }

      const whereClause = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';

      const countResult = await pool.query(`SELECT COUNT(*) FROM articles a ${whereClause}`, params);
      const total = parseInt(countResult.rows[0].count);

      const dataResult = await pool.query(
        `SELECT a.*,
          au.id as author_id, au.name as author_name, au.slug as author_slug,
          au.role as author_role, au.avatar_url as author_avatar_url,
          au.credentials as author_credentials
         FROM articles a
         LEFT JOIN authors au ON a.author_id = au.id
         ${whereClause}
         ORDER BY a.published_at DESC
         LIMIT $${idx++} OFFSET $${idx++}`,
        [...params, limit, offset]
      );

      res.json(buildPaginatedResponse(dataResult.rows.map(mapArticleRow), total, page, limit));
    } catch (err) { next(err); }
  }
);

// GET /api/articles/:slug
router.get(
  '/:slug',
  [param('slug').isString().trim().notEmpty()],
  handleValidationErrors,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const result = await pool.query(
        `SELECT a.*,
          au.id as au_id, au.name as au_name, au.slug as au_slug,
          au.role as au_role, au.bio as au_bio, au.avatar_url as au_avatar_url,
          au.social_links as au_social_links, au.credentials as au_credentials
         FROM articles a
         LEFT JOIN authors au ON a.author_id = au.id
         WHERE a.slug = $1`,
        [req.params.slug]
      );
      if (result.rows.length === 0) return next(createError('Article not found', 404));

      const row = result.rows[0];
      res.json({
        id: row.id, title: row.title, slug: row.slug, excerpt: row.excerpt,
        content: row.content, category: row.category,
        cover_image: row.cover_image, image_caption: row.image_caption,
        image_credit: row.image_credit, sources: row.sources,
        is_featured: row.is_featured, tags: row.tags || [],
        language: row.language || 'en',
        published_at: row.published_at, updated_at: row.updated_at,
        author: {
          id: row.au_id, name: row.au_name, slug: row.au_slug,
          role: row.au_role, bio: row.au_bio, avatar_url: row.au_avatar_url,
          social_links: row.au_social_links, credentials: row.au_credentials,
        },
      });
    } catch (err) { next(err); }
  }
);

// POST /api/articles
router.post(
  '/',
  authenticateToken,
  [
    body('title').isString().trim().notEmpty().isLength({ max: 500 }),
    body('slug').isString().trim().notEmpty().isLength({ max: 500 }),
    body('content').isString().notEmpty(),
    body('category').isIn(['NEWS', 'INTERVIEWS', 'ANALYSIS']),
    body('author_id').isUUID(),
    body('excerpt').optional().isString(),
    body('cover_image').optional().isString(),
    body('image_caption').optional().isString(),
    body('image_credit').optional().isString(),
    body('sources').optional().isArray(),
    body('is_featured').optional().isBoolean(),
    body('tags').optional().isArray(),
    body('language').optional().isString().isLength({ max: 10 }),
  ],
  handleValidationErrors,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const {
        title, slug, excerpt, content, category, cover_image,
        image_caption, image_credit, sources, author_id,
        is_featured, tags, language,
      } = req.body;

      const result = await pool.query(
        `INSERT INTO articles
          (title, slug, excerpt, content, category, cover_image, image_caption,
           image_credit, sources, author_id, is_featured, tags, language)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)
         RETURNING *`,
        [
          title, slug, excerpt || null, content, category,
          cover_image || null, image_caption || null, image_credit || null,
          JSON.stringify(sources || []), author_id, is_featured || false,
          tags || [], language || 'en',
        ]
      );
      res.status(201).json(result.rows[0]);
    } catch (err: unknown) {
      if ((err as { code?: string }).code === '23505') {
        return next(createError('An article with this slug already exists', 409));
      }
      next(err);
    }
  }
);

// PATCH /api/articles/:id
router.patch(
  '/:id',
  authenticateToken,
  [param('id').isUUID()],
  handleValidationErrors,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const allowedFields = [
        'title', 'slug', 'excerpt', 'content', 'category',
        'cover_image', 'image_caption', 'image_credit',
        'sources', 'is_featured', 'published_at', 'tags', 'language',
      ];

      const updates: string[] = [];
      const values: unknown[] = [];
      let idx = 1;

      for (const field of allowedFields) {
        if (req.body[field] !== undefined) {
          updates.push(`${field} = $${idx++}`);
          values.push(field === 'sources' ? JSON.stringify(req.body[field]) : req.body[field]);
        }
      }

      if (updates.length === 0) return next(createError('No valid fields to update', 400));

      updates.push(`updated_at = NOW()`);
      values.push(req.params.id);

      const result = await pool.query(
        `UPDATE articles SET ${updates.join(', ')} WHERE id = $${idx} RETURNING *`,
        values
      );

      if (result.rows.length === 0) return next(createError('Article not found', 404));
      res.json(result.rows[0]);
    } catch (err) { next(err); }
  }
);

// DELETE /api/articles/:id
router.delete(
  '/:id',
  authenticateToken,
  [param('id').isUUID()],
  handleValidationErrors,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const result = await pool.query('DELETE FROM articles WHERE id = $1 RETURNING id', [req.params.id]);
      if (result.rows.length === 0) return next(createError('Article not found', 404));
      res.json({ message: 'Article deleted', id: result.rows[0].id });
    } catch (err) { next(err); }
  }
);

export default router;
