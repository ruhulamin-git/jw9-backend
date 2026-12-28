import { Router, Request, Response, NextFunction } from 'express';
import { body, param, query, validationResult } from 'express-validator';
import jwt from 'jsonwebtoken';
import pool from '../db/pool';
import { authenticateToken, authenticateFan } from '../middleware/auth';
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

function slugify(str: string): string {
  return str
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '');
}

async function hydratePolls(polls: Record<string, unknown>[]) {
  if (polls.length === 0) return [];
  const pollIds = polls.map((p) => p.id);
  const nomRes = await pool.query(
    `SELECT * FROM award_nominees
     WHERE poll_id = ANY($1::uuid[])
     ORDER BY votes_count DESC, display_order ASC, name ASC`,
    [pollIds]
  );

  const byPoll = new Map<string, Record<string, unknown>[]>();
  for (const n of nomRes.rows) {
    const pid = String(n.poll_id);
    if (!byPoll.has(pid)) byPoll.set(pid, []);
    byPoll.get(pid)!.push(n);
  }

  return polls.map((p) => {
    const nominees = byPoll.get(String(p.id)) || [];
    const totalVotes = nominees.reduce((sum, n) => sum + Number(n.votes_count || 0), 0);
    const enriched = nominees.map((n) => ({
      ...n,
      percentage: totalVotes > 0 ? Math.round((Number(n.votes_count || 0) / totalVotes) * 100) : 0,
    }));
    return {
      ...p,
      total_votes: totalVotes,
      nominees: enriched,
    };
  });
}

// GET /api/awards — list polls with nominees & percentages
router.get(
  '/',
  [
    query('scope').optional().isIn(['haiti', 'international', 'all']),
    query('status').optional().isIn(['active', 'closed', 'draft', 'all']),
  ],
  handleValidationErrors,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const isAdmin = isRequestAuthenticated(req);
      const scope = req.query.scope as string | undefined;
      const requestedStatus = req.query.status as string | undefined;

      const conditions: string[] = [];
      const params: unknown[] = [];
      let idx = 1;

      if (!isAdmin) {
        if (requestedStatus === 'active' || requestedStatus === 'closed') {
          conditions.push(`status = $${idx++}`);
          params.push(requestedStatus);
        } else {
          conditions.push(`status IN ('active', 'closed')`);
        }
      } else if (requestedStatus && requestedStatus !== 'all') {
        conditions.push(`status = $${idx++}`);
        params.push(requestedStatus);
      }

      if (scope && scope !== 'all') {
        conditions.push(`scope = $${idx++}`);
        params.push(scope);
      }

      const whereClause = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
      const pollsRes = await pool.query(
        `SELECT * FROM award_polls ${whereClause}
         ORDER BY CASE status WHEN 'active' THEN 0 WHEN 'closed' THEN 1 ELSE 2 END, created_at DESC`,
        params
      );

      const hydrated = await hydratePolls(pollsRes.rows);
      res.json(hydrated);
    } catch (err) {
      next(err);
    }
  }
);

// GET /api/awards/:identifier
router.get('/:identifier', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const id = String(req.params.identifier);
    const field = isValidUUID(id) ? 'id = $1' : 'slug = $1';
    const r = await pool.query(`SELECT * FROM award_polls WHERE ${field}`, [id]);
    if (r.rows.length === 0) return next(createError('Award poll not found', 404));
    const hydrated = await hydratePolls(r.rows);
    res.json(hydrated[0]);
  } catch (err) {
    next(err);
  }
});

// POST /api/awards/:id/vote — registered fan vote (1 verified vote per fan/email per poll)
router.post(
  '/:id/vote',
  authenticateFan,
  [
    param('id').isUUID(),
    body('nominee_id').isUUID(),
  ],
  handleValidationErrors,
  async (req: Request, res: Response, next: NextFunction) => {
    const client = await pool.connect();
    try {
      const pollId = String(req.params.id);
      const { nominee_id } = req.body as { nominee_id: string };
      const fan = req.fan!;

      const fanRes = await client.query('SELECT id, name, email FROM fan_users WHERE id = $1', [fan.fanId]);
      if (fanRes.rows.length === 0) {
        return next(createError('Fan account not found. Please register again.', 401));
      }
      const fanRow = fanRes.rows[0];

      const pollRes = await client.query('SELECT * FROM award_polls WHERE id = $1', [pollId]);
      if (pollRes.rows.length === 0) return next(createError('Poll not found', 404));
      if (pollRes.rows[0].status !== 'active') {
        return next(createError('Voting for this award is closed', 400));
      }
      if (pollRes.rows[0].ends_at && new Date(pollRes.rows[0].ends_at) < new Date()) {
        return next(createError('The voting deadline for this award has passed', 400));
      }

      const nomRes = await client.query(
        'SELECT id FROM award_nominees WHERE id = $1 AND poll_id = $2',
        [nominee_id, pollId]
      );
      if (nomRes.rows.length === 0) {
        return next(createError('Invalid nominee for this poll', 400));
      }

      const voterKey = `fan:${fanRow.id}`;

      await client.query('BEGIN');
      const existingVote = await client.query(
        `SELECT nominee_id FROM award_votes
         WHERE poll_id = $1 AND (voter_key = $2 OR fan_user_id = $3 OR LOWER(voter_email) = LOWER($4))
         LIMIT 1`,
        [pollId, voterKey, fanRow.id, fanRow.email]
      );

      if (existingVote.rows.length > 0) {
        await client.query('ROLLBACK');
        const hydrated = await hydratePolls(pollRes.rows);
        res.status(409).json({
          error: 'You have already voted in this monthly award poll.',
          voted_nominee_id: existingVote.rows[0].nominee_id,
          poll: hydrated[0],
        });
        return;
      }

      const insertVote = await client.query(
        `INSERT INTO award_votes (poll_id, nominee_id, voter_key, fan_user_id, voter_name, voter_email)
         VALUES ($1, $2, $3, $4, $5, $6)
         ON CONFLICT DO NOTHING
         RETURNING id`,
        [pollId, nominee_id, voterKey, fanRow.id, fanRow.name, fanRow.email]
      );

      if (insertVote.rows.length === 0) {
        await client.query('ROLLBACK');
        const hydrated = await hydratePolls(pollRes.rows);
        res.status(409).json({
          error: 'You have already voted in this monthly award poll.',
          poll: hydrated[0],
        });
        return;
      }

      await client.query(
        'UPDATE award_nominees SET votes_count = votes_count + 1 WHERE id = $1',
        [nominee_id]
      );
      await client.query('COMMIT');

      const hydrated = await hydratePolls(pollRes.rows);
      res.status(201).json({
        message: 'Thank you! Your verified fan vote has been counted.',
        voted_nominee_id: nominee_id,
        poll: hydrated[0],
      });
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {});
      next(err);
    } finally {
      client.release();
    }
  }
);

// GET /api/awards/:id/votes — admin view verified fan voters for a poll
router.get(
  '/:id/votes',
  authenticateToken,
  [param('id').isUUID()],
  handleValidationErrors,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const result = await pool.query(
        `SELECT v.id, v.voter_name, v.voter_email, v.created_at, n.name AS nominee_name
         FROM award_votes v
         JOIN award_nominees n ON v.nominee_id = n.id
         WHERE v.poll_id = $1
         ORDER BY v.created_at DESC
         LIMIT 200`,
        [req.params.id]
      );
      res.json(result.rows);
    } catch (err) {
      next(err);
    }
  }
);

// POST /api/awards — admin create poll + nominees
router.post(
  '/',
  authenticateToken,
  [
    body('title').isString().trim().notEmpty().isLength({ max: 255 }),
    body('month_label').isString().trim().notEmpty().isLength({ max: 100 }),
    body('scope').isIn(['haiti', 'international']),
    body('status').optional().isIn(['active', 'closed', 'draft']),
    body('nominees').isArray({ min: 2 }),
  ],
  handleValidationErrors,
  async (req: Request, res: Response, next: NextFunction) => {
    const client = await pool.connect();
    try {
      const b = req.body;
      const baseSlug = slugify(b.slug || `${b.scope}-${b.month_label}-${b.title}`);
      const slug = `${baseSlug}-${Date.now().toString(36).slice(-4)}`;

      await client.query('BEGIN');
      const pollRes = await client.query(
        `INSERT INTO award_polls (title, slug, month_label, scope, description, status, ends_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7)
         RETURNING *`,
        [
          b.title.trim(),
          slug,
          b.month_label.trim(),
          b.scope,
          b.description?.trim() || null,
          b.status || 'active',
          b.ends_at || null,
        ]
      );
      const poll = pollRes.rows[0];

      const nominees = (b.nominees as Record<string, unknown>[]).filter((n) => String(n.name || '').trim());
      for (let i = 0; i < nominees.length; i++) {
        const n = nominees[i];
        await client.query(
          `INSERT INTO award_nominees (poll_id, name, club, position, photo_url, votes_count, display_order)
           VALUES ($1,$2,$3,$4,$5,$6,$7)`,
          [
            poll.id,
            String(n.name).trim(),
            n.club ? String(n.club).trim() : null,
            n.position ? String(n.position).trim() : null,
            n.photo_url ? String(n.photo_url).trim() : null,
            Math.max(0, parseInt(String(n.votes_count ?? 0), 10) || 0),
            i + 1,
          ]
        );
      }

      await client.query('COMMIT');
      const hydrated = await hydratePolls([poll]);
      res.status(201).json(hydrated[0]);
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {});
      next(err);
    } finally {
      client.release();
    }
  }
);

// PATCH /api/awards/:id — admin update poll & nominees
router.patch(
  '/:id',
  authenticateToken,
  [param('id').isUUID()],
  handleValidationErrors,
  async (req: Request, res: Response, next: NextFunction) => {
    const client = await pool.connect();
    try {
      const pollId = String(req.params.id);
      const b = req.body;

      await client.query('BEGIN');
      const allowed = ['title', 'month_label', 'scope', 'description', 'status', 'ends_at'];
      const updates: string[] = [];
      const values: unknown[] = [];
      let idx = 1;
      for (const f of allowed) {
        if (b[f] !== undefined) {
          updates.push(`${f} = $${idx++}`);
          values.push(b[f] === '' ? null : b[f]);
        }
      }

      if (updates.length > 0) {
        updates.push('updated_at = NOW()');
        values.push(pollId);
        const r = await client.query(
          `UPDATE award_polls SET ${updates.join(', ')} WHERE id = $${idx} RETURNING *`,
          values
        );
        if (r.rows.length === 0) {
          await client.query('ROLLBACK');
          return next(createError('Poll not found', 404));
        }
      }

      // Optional nominees sync
      if (Array.isArray(b.nominees)) {
        const incoming = (b.nominees as Record<string, unknown>[]).filter((n) => String(n.name || '').trim());
        const keepIds = incoming.map((n) => n.id).filter((id): id is string => typeof id === 'string' && isValidUUID(id));

        if (keepIds.length > 0) {
          await client.query(
            `DELETE FROM award_nominees WHERE poll_id = $1 AND id != ALL($2::uuid[])`,
            [pollId, keepIds]
          );
        } else {
          await client.query(`DELETE FROM award_nominees WHERE poll_id = $1`, [pollId]);
        }

        for (let i = 0; i < incoming.length; i++) {
          const n = incoming[i];
          const votes = Math.max(0, parseInt(String(n.votes_count ?? 0), 10) || 0);
          if (typeof n.id === 'string' && isValidUUID(n.id)) {
            await client.query(
              `UPDATE award_nominees
               SET name = $1, club = $2, position = $3, photo_url = $4, votes_count = $5, display_order = $6
               WHERE id = $7 AND poll_id = $8`,
              [
                String(n.name).trim(),
                n.club ? String(n.club).trim() : null,
                n.position ? String(n.position).trim() : null,
                n.photo_url ? String(n.photo_url).trim() : null,
                votes,
                i + 1,
                n.id,
                pollId,
              ]
            );
          } else {
            await client.query(
              `INSERT INTO award_nominees (poll_id, name, club, position, photo_url, votes_count, display_order)
               VALUES ($1,$2,$3,$4,$5,$6,$7)`,
              [
                pollId,
                String(n.name).trim(),
                n.club ? String(n.club).trim() : null,
                n.position ? String(n.position).trim() : null,
                n.photo_url ? String(n.photo_url).trim() : null,
                votes,
                i + 1,
              ]
            );
          }
        }
      }

      await client.query('COMMIT');
      const finalRes = await pool.query('SELECT * FROM award_polls WHERE id = $1', [pollId]);
      const hydrated = await hydratePolls(finalRes.rows);
      res.json(hydrated[0]);
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {});
      next(err);
    } finally {
      client.release();
    }
  }
);

// DELETE /api/awards/:id
router.delete(
  '/:id',
  authenticateToken,
  [param('id').isUUID()],
  handleValidationErrors,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const r = await pool.query('DELETE FROM award_polls WHERE id = $1 RETURNING id', [req.params.id]);
      if (r.rows.length === 0) return next(createError('Poll not found', 404));
      res.json({ message: 'Award poll deleted', id: r.rows[0].id });
    } catch (err) {
      next(err);
    }
  }
);

export default router;

