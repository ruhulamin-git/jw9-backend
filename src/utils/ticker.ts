import { Server as SocketIOServer } from 'socket.io';
import pool from '../db/pool';

export interface TickerItem {
  id: string;
  text: string;
  timestamp: string;
}

const DEFAULT_TICKER_ITEMS: TickerItem[] = [
  { id: 'default-1', text: 'JW9 — Haiti and World Football Coverage', timestamp: '' },
  { id: 'default-2', text: 'Stay tuned for breaking news and exclusive interviews', timestamp: '' },
];

let ioInstance: SocketIOServer | null = null;

export function initTickerIO(io: SocketIOServer) {
  ioInstance = io;
}

export async function getTickerItems(limit = 10, includeDefaults = true): Promise<TickerItem[]> {
  try {
    const res = await pool.query(
      'SELECT id, text, created_at FROM ticker_items ORDER BY created_at DESC LIMIT $1',
      [limit]
    );
    if (res.rows.length > 0) {
      return res.rows.map((r) => ({
        id: r.id,
        text: r.text,
        timestamp: r.created_at,
      }));
    }
  } catch {
    // Table might not exist yet before migration
  }
  return includeDefaults ? DEFAULT_TICKER_ITEMS : [];
}

export async function broadcastBreakingNews(headline: string): Promise<TickerItem> {
  const cleanText = headline.trim().slice(0, 240);
  let item: TickerItem;
  try {
    const res = await pool.query(
      'INSERT INTO ticker_items (text) VALUES ($1) RETURNING id, text, created_at',
      [cleanText]
    );
    const row = res.rows[0];
    item = { id: row.id, text: row.text, timestamp: row.created_at };
  } catch {
    item = { id: Date.now().toString(), text: cleanText, timestamp: new Date().toISOString() };
  }

  if (ioInstance) {
    ioInstance.emit('ticker:update', item);
    const feed = await getTickerItems(10, true);
    ioInstance.emit('ticker:sync', feed);
  }
  return item;
}

export async function deleteTickerItem(id: string): Promise<boolean> {
  const res = await pool.query('DELETE FROM ticker_items WHERE id = $1 RETURNING id', [id]);
  if (res.rows.length === 0) return false;

  if (ioInstance) {
    const feed = await getTickerItems(10, true);
    ioInstance.emit('ticker:sync', feed);
  }
  return true;
}
