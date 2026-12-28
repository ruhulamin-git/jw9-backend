import { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import { JWTPayload } from '../types';

export interface FanJWTPayload {
  fanId: string;
  email: string;
  name: string;
  type: 'fan';
}

declare global {
  namespace Express {
    interface Request {
      user?: JWTPayload;
      fan?: FanJWTPayload;
    }
  }
}

export function getFanJwtSecret(): string {
  const base = process.env.FAN_JWT_SECRET || process.env.JWT_SECRET;
  if (!base) throw new Error('JWT_SECRET not configured');
  return `${base}:fan`;
}

export function authenticateToken(req: Request, res: Response, next: NextFunction): void {
  const token = req.cookies?.jw9_token || req.headers.authorization?.replace('Bearer ', '');

  if (!token) {
    res.status(401).json({ error: 'Authentication required' });
    return;
  }

  const secret = process.env.JWT_SECRET;
  if (!secret) {
    res.status(500).json({ error: 'Server configuration error' });
    return;
  }

  try {
    const payload = jwt.verify(token, secret) as JWTPayload & { type?: string };
    if (payload.type === 'fan' || payload.role === 'fan') {
      res.status(403).json({ error: 'Admin access required' });
      return;
    }
    req.user = payload;
    next();
  } catch {
    res.status(401).json({ error: 'Invalid or expired token' });
  }
}

export function authenticateFan(req: Request, res: Response, next: NextFunction): void {
  const token = req.headers.authorization?.replace('Bearer ', '');

  if (!token) {
    res.status(401).json({ error: 'Please register or sign in as a JW9 Fan to vote.' });
    return;
  }

  try {
    const payload = jwt.verify(token, getFanJwtSecret()) as FanJWTPayload;
    if (payload.type !== 'fan' || !payload.fanId) {
      res.status(401).json({ error: 'Invalid fan session. Please sign in again.' });
      return;
    }
    req.fan = payload;
    next();
  } catch {
    res.status(401).json({ error: 'Fan session expired. Please sign in again to vote.' });
  }
}

export function requireAdmin(req: Request, res: Response, next: NextFunction): void {
  if (!req.user || req.user.role !== 'admin') {
    res.status(403).json({ error: 'Admin access required' });
    return;
  }
  next();
}
