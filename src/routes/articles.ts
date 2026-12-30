import { Router, Request, Response, NextFunction } from 'express';
import { body, param, query, validationResult } from 'express-validator';
import jwt from 'jsonwebtoken';
import pool from '../db/pool';
import { authenticateToken } from '../middleware/auth';
import { getPagination, buildPaginatedResponse } from '../utils/pagination';
import { createError } from '../middleware/errorHandler';
import { ArticleCategory } from '../types';
import {
  ALL_HAITI_SUBSECTIONS,
  ALL_HAITI_TAGS,
  ALL_WORLD_SUBSECTIONS,
  ALL_WORLD_TAGS,
  ALL_ANALYSIS_SUBSECTIONS,
  ALL_ANALYSIS_TAGS,
  ALL_HISTORY_SUBSECTIONS,
  ALL_HISTORY_TAGS,
  EVENT_CATEGORIES,
  PRODUCT_CATEGORIES,
  VALID_SECTIONS,
  getTagsForSubsection,
  inferSectionAndSubsection,
  isValidUUID,
  normalizeTags,
} from '../utils/sections';
import { broadcastBreakingNews } from '../utils/ticker';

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

function mapArticleRow(row: Record<string, unknown>) {
  return {
    id: row.id,
    title: row.title,
    slug: row.slug,
    excerpt: row.excerpt,
    category: row.category,
    section: row.section || 'general',
    subsection: row.subsection || null,
    status: row.status || 'published',
    cover_image: row.cover_image,
    video_url: row.video_url || null,
    image_caption: row.image_caption,
    image_credit: row.image_credit,
    is_featured: row.is_featured,
    tags: row.tags || [],
    language: row.language || 'en',
    published_at: row.published_at,
    updated_at: row.updated_at,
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

// GET /api/articles/stats — live section & subsection breakdown for admin
router.get('/stats', authenticateToken, async (_req: Request, res: Response, next: NextFunction) => {
  try {
    const [
      summaryRes,
      haitiSubRes,
      worldSubRes,
      analysisSubRes,
      historySubRes,
      categoryRes,
      eventsSummaryRes,
      eventsSubRes,
      productsSummaryRes,
      productsCatRes,
      ordersSummaryRes,
      playersSummaryRes,
      playersPosRes,
      pressStatsRes,
      contactRes,
      champClubsRes,
      champMatchesRes,
      awardsRes,
    ] = await Promise.all([
      pool.query(`
        SELECT
          COUNT(*)::int AS total,
          COUNT(*) FILTER (WHERE COALESCE(status, 'published') = 'published')::int AS published,
          COUNT(*) FILTER (WHERE status = 'draft')::int AS draft,
          COUNT(*) FILTER (WHERE is_featured = true)::int AS featured,
          COUNT(*) FILTER (WHERE published_at >= NOW() - INTERVAL '7 days')::int AS this_week,

          COUNT(*) FILTER (WHERE section = 'haiti' OR (COALESCE(section, 'general') = 'general' AND tags && $1::text[]))::int AS haiti_total,
          COUNT(*) FILTER (WHERE (section = 'haiti' OR (COALESCE(section, 'general') = 'general' AND tags && $1::text[])) AND COALESCE(status, 'published') = 'published')::int AS haiti_published,
          COUNT(*) FILTER (WHERE (section = 'haiti' OR (COALESCE(section, 'general') = 'general' AND tags && $1::text[])) AND status = 'draft')::int AS haiti_draft,

          COUNT(*) FILTER (WHERE section = 'world' OR (COALESCE(section, 'general') = 'general' AND tags && $2::text[]))::int AS world_total,
          COUNT(*) FILTER (WHERE (section = 'world' OR (COALESCE(section, 'general') = 'general' AND tags && $2::text[])) AND COALESCE(status, 'published') = 'published')::int AS world_published,
          COUNT(*) FILTER (WHERE (section = 'world' OR (COALESCE(section, 'general') = 'general' AND tags && $2::text[])) AND status = 'draft')::int AS world_draft,

          COUNT(*) FILTER (WHERE section = 'interviews' OR (COALESCE(section, 'general') = 'general' AND category = 'INTERVIEWS'))::int AS interviews_total,
          COUNT(*) FILTER (WHERE (section = 'interviews' OR (COALESCE(section, 'general') = 'general' AND category = 'INTERVIEWS')) AND COALESCE(status, 'published') = 'published')::int AS interviews_published,
          COUNT(*) FILTER (WHERE (section = 'interviews' OR (COALESCE(section, 'general') = 'general' AND category = 'INTERVIEWS')) AND status = 'draft')::int AS interviews_draft,

          COUNT(*) FILTER (WHERE section = 'analysis' OR (COALESCE(section, 'general') = 'general' AND (category = 'ANALYSIS' OR tags && $3::text[])))::int AS analysis_total,
          COUNT(*) FILTER (WHERE (section = 'analysis' OR (COALESCE(section, 'general') = 'general' AND (category = 'ANALYSIS' OR tags && $3::text[]))) AND COALESCE(status, 'published') = 'published')::int AS analysis_published,
          COUNT(*) FILTER (WHERE (section = 'analysis' OR (COALESCE(section, 'general') = 'general' AND (category = 'ANALYSIS' OR tags && $3::text[]))) AND status = 'draft')::int AS analysis_draft,

          COUNT(*) FILTER (WHERE section = 'history' OR (COALESCE(section, 'general') = 'general' AND tags && $4::text[]))::int AS history_total,
          COUNT(*) FILTER (WHERE (section = 'history' OR (COALESCE(section, 'general') = 'general' AND tags && $4::text[])) AND COALESCE(status, 'published') = 'published')::int AS history_published,
          COUNT(*) FILTER (WHERE (section = 'history' OR (COALESCE(section, 'general') = 'general' AND tags && $4::text[])) AND status = 'draft')::int AS history_draft
        FROM articles
      `, [ALL_HAITI_TAGS, ALL_WORLD_TAGS, ALL_ANALYSIS_TAGS, ALL_HISTORY_TAGS]),
      Promise.all(
        ALL_HAITI_SUBSECTIONS.map(async (sub) => {
          const tags = getTagsForSubsection(sub);
          const r = await pool.query(
            `SELECT COUNT(*)::int AS count FROM articles WHERE subsection = $1 OR (subsection IS NULL AND tags && $2::text[])`,
            [sub, tags]
          );
          return [sub, r.rows[0].count] as const;
        })
      ),
      Promise.all(
        ALL_WORLD_SUBSECTIONS.map(async (sub) => {
          const tags = getTagsForSubsection(sub);
          const r = await pool.query(
            `SELECT COUNT(*)::int AS count FROM articles WHERE subsection = $1 OR (subsection IS NULL AND tags && $2::text[])`,
            [sub, tags]
          );
          return [sub, r.rows[0].count] as const;
        })
      ),
      Promise.all(
        ALL_ANALYSIS_SUBSECTIONS.map(async (sub) => {
          const tags = getTagsForSubsection(sub);
          const r = await pool.query(
            `SELECT COUNT(*)::int AS count FROM articles WHERE subsection = $1 OR (subsection IS NULL AND tags && $2::text[])`,
            [sub, tags]
          );
          return [sub, r.rows[0].count] as const;
        })
      ),
      Promise.all(
        ALL_HISTORY_SUBSECTIONS.map(async (sub) => {
          const tags = getTagsForSubsection(sub);
          const r = await pool.query(
            `SELECT COUNT(*)::int AS count FROM articles WHERE subsection = $1 OR (subsection IS NULL AND tags && $2::text[])`,
            [sub, tags]
          );
          return [sub, r.rows[0].count] as const;
        })
      ),
      pool.query(`
        SELECT category, COUNT(*)::int AS count
        FROM articles
        GROUP BY category
      `),
      pool.query(`
        SELECT
          COUNT(*)::int AS total,
          COUNT(*) FILTER (WHERE COALESCE(status, 'published') = 'published')::int AS published,
          COUNT(*) FILTER (WHERE status = 'draft')::int AS draft,
          COUNT(*) FILTER (WHERE event_date >= NOW() AND COALESCE(status, 'published') = 'published')::int AS upcoming,
          COUNT(*) FILTER (WHERE event_date < NOW())::int AS past
        FROM events
      `),
      pool.query(`
        SELECT COALESCE(category, 'general') AS category, COUNT(*)::int AS count
        FROM events
        GROUP BY COALESCE(category, 'general')
      `),
      pool.query(`
        SELECT
          COUNT(*)::int AS total,
          COUNT(*) FILTER (WHERE COALESCE(status, 'published') = 'published')::int AS published,
          COUNT(*) FILTER (WHERE status = 'draft')::int AS draft,
          COUNT(*) FILTER (WHERE stock = 0)::int AS out_of_stock,
          COUNT(*) FILTER (WHERE stock > 0 AND stock <= 5)::int AS low_stock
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
      pool.query(`
        SELECT
          COUNT(*)::int AS total,
          COUNT(*) FILTER (WHERE status = 'approved')::int AS approved,
          COUNT(*) FILTER (WHERE status = 'pending')::int AS pending,
          COUNT(*) FILTER (WHERE status = 'rejected')::int AS rejected,
          COUNT(*) FILTER (WHERE is_featured = true)::int AS featured
        FROM players
      `),
      pool.query(`
        SELECT position_group, COUNT(*)::int AS count
        FROM players
        GROUP BY position_group
      `),
      pool.query(`SELECT COUNT(*)::int AS total FROM press_stats`),
      pool.query(`SELECT COUNT(*)::int AS total FROM contact_submissions`),
      pool.query(`SELECT COUNT(*)::int AS total FROM championship_clubs`),
      pool.query(`
        SELECT
          COUNT(*)::int AS total,
          COUNT(*) FILTER (WHERE status = 'scheduled')::int AS scheduled,
          COUNT(*) FILTER (WHERE status = 'finished')::int AS finished
        FROM championship_matches
      `),
      pool.query(`
        SELECT
          COUNT(*)::int AS total,
          COUNT(*) FILTER (WHERE status = 'active')::int AS active,
          COUNT(*) FILTER (WHERE status = 'closed')::int AS closed
        FROM award_polls
      `),
    ]);

    const s = summaryRes.rows[0];
    const categories: Record<string, number> = { NEWS: 0, INTERVIEWS: 0, ANALYSIS: 0 };
    for (const row of categoryRes.rows) {
      categories[row.category] = row.count;
    }

    const evSummary = eventsSummaryRes.rows[0];
    const eventSubCounts: Record<string, number> = Object.fromEntries(EVENT_CATEGORIES.map((c) => [c, 0]));
    for (const row of eventsSubRes.rows) {
      eventSubCounts[row.category] = row.count;
    }

    const prodSummary = productsSummaryRes.rows[0];
    const prodCatCounts: Record<string, number> = Object.fromEntries(PRODUCT_CATEGORIES.map((c) => [c, 0]));
    for (const row of productsCatRes.rows) {
      prodCatCounts[row.category] = row.count;
    }
    const ordSummary = ordersSummaryRes.rows[0];
    const plSummary = playersSummaryRes.rows[0];
    const playerPosCounts: Record<string, number> = {
      forward: 0,
      midfielder: 0,
      defender: 0,
      goalkeeper: 0,
    };
    for (const row of playersPosRes.rows) {
      playerPosCounts[row.position_group] = row.count;
    }

    res.json({
      total: s.total,
      published: s.published,
      draft: s.draft,
      featured: s.featured,
      thisWeek: s.this_week,
      haiti: {
        total: s.haiti_total,
        published: s.haiti_published,
        draft: s.haiti_draft,
        subsections: Object.fromEntries(haitiSubRes),
      },
      world: {
        total: s.world_total,
        published: s.world_published,
        draft: s.world_draft,
        subsections: Object.fromEntries(worldSubRes),
      },
      interviews: {
        total: s.interviews_total,
        published: s.interviews_published,
        draft: s.interviews_draft,
        subsections: {},
      },
      analysis: {
        total: s.analysis_total,
        published: s.analysis_published,
        draft: s.analysis_draft,
        subsections: Object.fromEntries(analysisSubRes),
      },
      history: {
        total: s.history_total,
        published: s.history_published,
        draft: s.history_draft,
        subsections: Object.fromEntries(historySubRes),
      },
      events: {
        total: evSummary.total,
        published: evSummary.published,
        draft: evSummary.draft,
        upcoming: evSummary.upcoming,
        past: evSummary.past,
        subsections: eventSubCounts,
      },
      shop: {
        total: prodSummary.total,
        published: prodSummary.published,
        draft: prodSummary.draft,
        outOfStock: prodSummary.out_of_stock,
        lowStock: prodSummary.low_stock,
        categories: prodCatCounts,
        ordersTotal: ordSummary.total,
        ordersPending: ordSummary.pending,
        revenue: ordSummary.revenue,
      },
      players: {
        total: plSummary.total,
        approved: plSummary.approved,
        pending: plSummary.pending,
        rejected: plSummary.rejected,
        featured: plSummary.featured,
        positions: playerPosCounts,
      },
      pressStatsTotal: pressStatsRes.rows[0].total,
      contactTotal: contactRes.rows[0].total,
      championship: {
        clubs: champClubsRes.rows[0].total,
        matches: champMatchesRes.rows[0].total,
        scheduled: champMatchesRes.rows[0].scheduled,
        finished: champMatchesRes.rows[0].finished,
      },
      awards: {
        total: awardsRes.rows[0].total,
        active: awardsRes.rows[0].active,
        closed: awardsRes.rows[0].closed,
      },
      categories,
    });
  } catch (err) {
    next(err);
  }
});

// GET /api/articles
router.get(
  '/',
  [
    query('category').optional().isIn(['NEWS', 'INTERVIEWS', 'ANALYSIS']),
    query('section').optional().isIn(VALID_SECTIONS),
    query('subsection').optional().isString(),
    query('status').optional().isIn(['published', 'draft', 'all']),
    query('featured').optional().isBoolean(),
    query('tag').optional().isString(),
    query('tags').optional().isString(),
    query('language').optional().isString(),
    query('search').optional().isString(),
    query('sort').optional().isIn(['newest', 'oldest', 'updated', 'title']),
    query('page').optional().isInt({ min: 1 }),
    query('limit').optional().isInt({ min: 1, max: 100 }),
  ],
  handleValidationErrors,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { page, limit, offset } = getPagination(req);
      const category = req.query.category as ArticleCategory | undefined;
      const section = req.query.section as string | undefined;
      const subsection = req.query.subsection as string | undefined;
      const requestedStatus = req.query.status as string | undefined;
      const featured = req.query.featured as string | undefined;
      const tag = req.query.tag as string | undefined;
      const tagsParam = req.query.tags as string | undefined;
      const language = req.query.language as string | undefined;
      const search = (req.query.search as string | undefined)?.trim();
      const sort = (req.query.sort as string | undefined) || 'newest';

      const isAdmin = isRequestAuthenticated(req);
      const effectiveStatus = isAdmin ? (requestedStatus || 'published') : 'published';

      const conditions: string[] = [];
      const params: unknown[] = [];
      let idx = 1;

      if (effectiveStatus !== 'all') {
        if (effectiveStatus === 'published') {
          conditions.push(`COALESCE(a.status, 'published') = 'published'`);
        } else {
          conditions.push(`a.status = $${idx++}`);
          params.push(effectiveStatus);
        }
      }

      if (category) {
        conditions.push(`a.category = $${idx++}`);
        params.push(category);
      }

      if (section === 'haiti') {
        conditions.push(`(a.section = 'haiti' OR (COALESCE(a.section, 'general') = 'general' AND a.tags && $${idx++}::text[]))`);
        params.push(ALL_HAITI_TAGS);
      } else if (section === 'world') {
        conditions.push(`(a.section = 'world' OR (COALESCE(a.section, 'general') = 'general' AND a.tags && $${idx++}::text[]))`);
        params.push(ALL_WORLD_TAGS);
      } else if (section === 'interviews') {
        conditions.push(`(a.section = 'interviews' OR (COALESCE(a.section, 'general') = 'general' AND a.category = 'INTERVIEWS'))`);
      } else if (section === 'analysis') {
        conditions.push(`(a.section = 'analysis' OR (COALESCE(a.section, 'general') = 'general' AND (a.category = 'ANALYSIS' OR a.tags && $${idx++}::text[])))`);
        params.push(ALL_ANALYSIS_TAGS);
      } else if (section === 'history') {
        conditions.push(`(a.section = 'history' OR (COALESCE(a.section, 'general') = 'general' AND a.tags && $${idx++}::text[]))`);
        params.push(ALL_HISTORY_TAGS);
      } else if (section === 'general') {
        conditions.push(`COALESCE(a.section, 'general') = 'general'`);
      }

      if (subsection) {
        const subKey = subsection.trim().toLowerCase();
        const subTags = getTagsForSubsection(subKey);
        conditions.push(`(a.subsection = $${idx++} OR (a.subsection IS NULL AND a.tags && $${idx++}::text[]))`);
        params.push(subKey, subTags);
      }

      if (featured !== undefined) {
        conditions.push(`a.is_featured = $${idx++}`);
        params.push(featured === 'true');
      }

      if (tag) {
        const tagKey = tag.trim().toLowerCase();
        conditions.push(`($${idx++} = ANY(a.tags) OR a.subsection = $${idx++})`);
        params.push(tagKey, tagKey);
      }

      if (tagsParam) {
        const list = tagsParam
          .split(',')
          .map((t) => t.trim().toLowerCase())
          .filter(Boolean);
        if (list.length > 0) {
          conditions.push(`(a.tags && $${idx++}::text[] OR a.subsection = ANY($${idx++}::text[]))`);
          params.push(list, list);
        }
      }

      if (language) {
        conditions.push(`a.language = $${idx++}`);
        params.push(language);
      }

      if (search) {
        conditions.push(`(a.title ILIKE $${idx} OR COALESCE(a.excerpt, '') ILIKE $${idx} OR a.slug ILIKE $${idx})`);
        params.push(`%${search}%`);
        idx++;
      }

      const whereClause = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';

      const orderByMap: Record<string, string> = {
        newest: 'a.published_at DESC',
        oldest: 'a.published_at ASC',
        updated: 'a.updated_at DESC',
        title: 'a.title ASC',
      };
      const orderBy = orderByMap[sort] || 'a.published_at DESC';

      const countResult = await pool.query(`SELECT COUNT(*) FROM articles a ${whereClause}`, params);
      const total = parseInt(countResult.rows[0].count, 10);

      const dataResult = await pool.query(
        `SELECT a.*,
          au.id as author_id, au.name as author_name, au.slug as author_slug,
          au.role as author_role, au.avatar_url as author_avatar_url,
          au.credentials as author_credentials
         FROM articles a
         LEFT JOIN authors au ON a.author_id = au.id
         ${whereClause}
         ORDER BY ${orderBy}
         LIMIT $${idx++} OFFSET $${idx++}`,
        [...params, limit, offset]
      );

      res.json(buildPaginatedResponse(dataResult.rows.map(mapArticleRow), total, page, limit));
    } catch (err) {
      next(err);
    }
  }
);

// POST /api/articles/bulk — bulk admin actions (publish, draft, feature, unfeature, delete)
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
        const r = await pool.query('DELETE FROM articles WHERE id = ANY($1::uuid[]) RETURNING id', [ids]);
        res.json({ message: `Deleted ${r.rowCount} article(s)`, affected: r.rowCount });
        return;
      }

      const queryMap: Record<string, string> = {
        publish: `UPDATE articles SET status = 'published', updated_at = NOW() WHERE id = ANY($1::uuid[]) RETURNING id`,
        draft: `UPDATE articles SET status = 'draft', updated_at = NOW() WHERE id = ANY($1::uuid[]) RETURNING id`,
        feature: `UPDATE articles SET is_featured = true, updated_at = NOW() WHERE id = ANY($1::uuid[]) RETURNING id`,
        unfeature: `UPDATE articles SET is_featured = false, updated_at = NOW() WHERE id = ANY($1::uuid[]) RETURNING id`,
      };

      const r = await pool.query(queryMap[action], [ids]);
      res.json({ message: `Updated ${r.rowCount} article(s)`, affected: r.rowCount });
    } catch (err) {
      next(err);
    }
  }
);

// GET /api/articles/:identifier — supports both UUID (for admin edit) and slug (for public pages)
router.get(
  '/:identifier',
  [param('identifier').isString().trim().notEmpty()],
  handleValidationErrors,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const identifier = String(req.params.identifier);
      const isUuid = isValidUUID(identifier);
      const isAdmin = isRequestAuthenticated(req);

      const whereField = isUuid ? 'a.id = $1' : 'a.slug = $1';
      const statusGuard = isAdmin ? '' : ` AND COALESCE(a.status, 'published') = 'published'`;

      const result = await pool.query(
        `SELECT a.*,
          au.id as au_id, au.name as au_name, au.slug as au_slug,
          au.role as au_role, au.bio as au_bio, au.avatar_url as au_avatar_url,
          au.social_links as au_social_links, au.credentials as au_credentials
         FROM articles a
         LEFT JOIN authors au ON a.author_id = au.id
         WHERE ${whereField}${statusGuard}`,
        [identifier]
      );
      if (result.rows.length === 0) return next(createError('Article not found', 404));

      const row = result.rows[0];
      res.json({
        id: row.id,
        title: row.title,
        slug: row.slug,
        excerpt: row.excerpt,
        content: row.content,
        category: row.category,
        section: row.section || 'general',
        subsection: row.subsection || null,
        status: row.status || 'published',
        cover_image: row.cover_image,
        video_url: row.video_url || null,
        image_caption: row.image_caption,
        image_credit: row.image_credit,
        sources: row.sources || [],
        is_featured: row.is_featured,
        tags: row.tags || [],
        language: row.language || 'en',
        published_at: row.published_at,
        updated_at: row.updated_at,
        author: {
          id: row.au_id,
          name: row.au_name,
          slug: row.au_slug,
          role: row.au_role,
          bio: row.au_bio,
          avatar_url: row.au_avatar_url,
          social_links: row.au_social_links,
          credentials: row.au_credentials,
        },
      });
    } catch (err) {
      next(err);
    }
  }
);

// POST /api/articles
router.post(
  '/',
  authenticateToken,
  [
    body('title').isString().trim().notEmpty().isLength({ max: 500 }),
    body('slug').isString().trim().notEmpty().isLength({ max: 500 }),
    body('content').optional({ nullable: true }).isString(),
    body('category').isIn(['NEWS', 'INTERVIEWS', 'ANALYSIS']),
    body('author_id').isUUID().withMessage('Please select a valid author'),
    body('section').optional({ nullable: true }).isIn(VALID_SECTIONS),
    body('subsection').optional({ nullable: true }).isString().isLength({ max: 100 }),
    body('status').optional().isIn(['published', 'draft']),
    body('excerpt').optional({ nullable: true }).isString(),
    body('cover_image').optional({ nullable: true }).isString(),
    body('video_url').optional({ nullable: true }).isString(),
    body('image_caption').optional({ nullable: true }).isString(),
    body('image_credit').optional({ nullable: true }).isString(),
    body('sources').optional().isArray(),
    body('is_featured').optional().isBoolean(),
    body('tags').optional().isArray(),
    body('language').optional().isString().isLength({ max: 10 }),
    body('published_at').optional({ nullable: true }).isISO8601(),
    body('broadcast_ticker').optional().isBoolean(),
  ],
  handleValidationErrors,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const {
        title, slug, excerpt, content, category, cover_image, video_url,
        image_caption, image_credit, sources, author_id,
        is_featured, tags, language, published_at,
        section: rawSection, subsection: rawSubsection, status: rawStatus,
        broadcast_ticker,
      } = req.body;

      const finalContent = String(content || excerpt || '').trim();
      if (!finalContent) {
        return next(createError('Content or description is required', 400));
      }

      // Verify author exists
      const authorCheck = await pool.query('SELECT id FROM authors WHERE id = $1', [author_id]);
      if (authorCheck.rows.length === 0) {
        return next(createError('Selected author does not exist', 400));
      }

      const { section, subsection, syncedTags } = inferSectionAndSubsection(
        rawSection,
        rawSubsection,
        normalizeTags(tags)
      );
      const status = rawStatus === 'draft' ? 'draft' : 'published';

      // Normalize sources so both title and label map cleanly to title
      const normalizedSources = Array.isArray(sources)
        ? sources
            .filter((s) => s && (s.title || s.label || s.url))
            .map((s) => ({
              title: (s.title || s.label || s.url || '').trim(),
              url: (s.url || '').trim(),
              ...(s.publisher ? { publisher: String(s.publisher).trim() } : {}),
            }))
        : [];

      const result = await pool.query(
        `INSERT INTO articles
          (title, slug, excerpt, content, category, section, subsection, status,
           cover_image, video_url, image_caption, image_credit, sources, author_id,
           is_featured, tags, language, published_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,COALESCE($18::timestamptz, NOW()))
         RETURNING *`,
        [
          title,
          slug,
          excerpt || null,
          finalContent,
          category,
          section,
          subsection,
          status,
          section === 'interviews' ? null : (cover_image || null),
          video_url ? String(video_url).trim() : null,
          image_caption || null,
          image_credit || null,
          JSON.stringify(normalizedSources),
          author_id,
          !!is_featured,
          syncedTags,
          language || 'en',
          published_at || null,
        ]
      );

      if (broadcast_ticker && status === 'published') {
        broadcastBreakingNews(title);
      }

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
  [
    param('id').isUUID(),
    body('category').optional().isIn(['NEWS', 'INTERVIEWS', 'ANALYSIS']),
    body('section').optional({ nullable: true }).isIn(VALID_SECTIONS),
    body('subsection').optional({ nullable: true }).isString().isLength({ max: 100 }),
    body('status').optional().isIn(['published', 'draft']),
    body('author_id').optional().isUUID(),
    body('is_featured').optional().isBoolean(),
    body('tags').optional().isArray(),
    body('sources').optional().isArray(),
  ],
  handleValidationErrors,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const existingRes = await pool.query('SELECT * FROM articles WHERE id = $1', [req.params.id]);
      if (existingRes.rows.length === 0) return next(createError('Article not found', 404));
      const existing = existingRes.rows[0];

      const bodyData: Record<string, unknown> = { ...req.body };

      // Recompute section/subsection/tags cleanly if any of them are provided
      if (
        bodyData.section !== undefined ||
        bodyData.subsection !== undefined ||
        bodyData.tags !== undefined
      ) {
        const nextSection = bodyData.section !== undefined ? (bodyData.section as string | null) : existing.section;
        const nextSubsection = bodyData.subsection !== undefined ? (bodyData.subsection as string | null) : existing.subsection;
        const nextTags = bodyData.tags !== undefined ? normalizeTags(bodyData.tags) : (existing.tags || []);

        const inferred = inferSectionAndSubsection(nextSection, nextSubsection, nextTags);
        bodyData.section = inferred.section;
        bodyData.subsection = inferred.subsection;
        bodyData.tags = inferred.syncedTags;
      }

      if (bodyData.sources !== undefined && Array.isArray(bodyData.sources)) {
        bodyData.sources = (bodyData.sources as Record<string, unknown>[])
          .filter((s) => s && (s.title || s.label || s.url))
          .map((s) => ({
            title: String(s.title || s.label || s.url || '').trim(),
            url: String(s.url || '').trim(),
            ...(s.publisher ? { publisher: String(s.publisher).trim() } : {}),
          }));
      }

      const allowedFields = [
        'title', 'slug', 'excerpt', 'content', 'category',
        'section', 'subsection', 'status', 'author_id',
        'cover_image', 'video_url', 'image_caption', 'image_credit',
        'sources', 'is_featured', 'published_at', 'tags', 'language',
      ];

      const updates: string[] = [];
      const values: unknown[] = [];
      let idx = 1;

      for (const field of allowedFields) {
        if (bodyData[field] !== undefined) {
          updates.push(`${field} = $${idx++}`);
          if (field === 'sources') {
            values.push(JSON.stringify(bodyData[field]));
          } else if (
            ['excerpt', 'cover_image', 'video_url', 'image_caption', 'image_credit', 'subsection'].includes(field) &&
            bodyData[field] === ''
          ) {
            values.push(null);
          } else {
            values.push(bodyData[field]);
          }
        }
      }

      if (updates.length === 0) return next(createError('No valid fields to update', 400));

      updates.push(`updated_at = NOW()`);
      values.push(req.params.id);

      const result = await pool.query(
        `UPDATE articles SET ${updates.join(', ')} WHERE id = $${idx} RETURNING *`,
        values
      );

      if (req.body.broadcast_ticker && (result.rows[0].status || 'published') === 'published') {
        broadcastBreakingNews(result.rows[0].title);
      }

      res.json(result.rows[0]);
    } catch (err: unknown) {
      if ((err as { code?: string }).code === '23505') {
        return next(createError('An article with this slug already exists', 409));
      }
      next(err);
    }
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
    } catch (err) {
      next(err);
    }
  }
);

export default router;
