import crypto from 'crypto';
import path from 'path';
import type { NextFunction, Request, Response } from 'express';
import { sanitizeFilename } from '../shared/studioLogic';

export function generateSessionToken(): string {
  return crypto.randomBytes(24).toString('base64url');
}

export function generateId(prefix: string): string {
  return `${prefix}-${crypto.randomBytes(6).toString('hex')}`;
}

export function safeResolveInDir(baseDir: string, userFilename: string): string | null {
  if (!userFilename || typeof userFilename !== 'string') return null;
  const cleaned = path.basename(userFilename);
  if (cleaned !== userFilename || cleaned.includes('..') || cleaned.includes('\0')) {
    return null;
  }
  const resolvedBase = path.resolve(baseDir);
  const resolvedTarget = path.resolve(resolvedBase, cleaned);
  if (!resolvedTarget.startsWith(resolvedBase + path.sep)) {
    return null;
  }
  return resolvedTarget;
}

export function buildSafeUploadFilename(originalName: string, allowedExts: string[]): string | null {
  const ext = path.extname(originalName).toLowerCase();
  if (!allowedExts.includes(ext)) return null;
  const base = sanitizeFilename(path.basename(originalName, ext));
  const nonce = crypto.randomBytes(5).toString('hex');
  return `${base}-${Date.now()}-${nonce}${ext}`;
}

interface RateEntry {
  count: number;
  resetAt: number;
}

const rateBuckets = new Map<string, RateEntry>();

export function createRateLimiter(maxRequests: number, windowMs: number) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const ip = req.ip || req.socket.remoteAddress || 'unknown';
    const key = `${ip}:${req.baseUrl || ''}:${maxRequests}`;
    const now = Date.now();
    const existing = rateBuckets.get(key);

    if (!existing || existing.resetAt <= now) {
      rateBuckets.set(key, { count: 1, resetAt: now + windowMs });
      next();
      return;
    }

    if (existing.count >= maxRequests) {
      res.setHeader('Retry-After', String(Math.ceil((existing.resetAt - now) / 1000)));
      res.status(429).json({
        error: 'Too many requests. Please wait a moment and try again.',
        errorBn: 'অনেক বেশি অনুরোধ পাঠানো হয়েছে। কিছুক্ষণ পর আবার চেষ্টা করুন।',
      });
      return;
    }

    existing.count += 1;
    next();
  };
}

// Periodically prune expired buckets to avoid memory growth during long broadcasts
setInterval(() => {
  const now = Date.now();
  for (const [key, entry] of rateBuckets.entries()) {
    if (entry.resetAt <= now) {
      rateBuckets.delete(key);
    }
  }
}, 60_000).unref();

/**
 * Light Origin check for browser-initiated state mutations.
 * Allows same-host, forwarded-host, and non-Origin requests (e.g., local curl/scripts).
 */
export function verifySameOriginMutation(
  req: Request,
  res: Response,
  next: NextFunction,
): void {
  if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') {
    next();
    return;
  }
  const origin = req.headers.origin;
  if (!origin) {
    next();
    return;
  }
  try {
    const originHost = new URL(origin).host.toLowerCase();
    const forwardedHost = String(req.headers['x-forwarded-host'] || '')
      .split(',')[0]
      .trim()
      .toLowerCase();
    const host = String(req.headers.host || '').toLowerCase();
    const customHeader = req.headers['x-studio-request'];

    if (
      originHost === host ||
      (forwardedHost && originHost === forwardedHost) ||
      customHeader === '1'
    ) {
      next();
      return;
    }
    res.status(403).json({
      error: 'Blocked cross-origin state mutation.',
      errorBn: 'অননুমোদিত ক্রস-অরিজিন অনুরোধ ব্লক করা হয়েছে।',
    });
  } catch {
    res.status(403).json({ error: 'Invalid Origin header.' });
  }
}

export function isValidImageMime(mime: string): boolean {
  return ['image/png', 'image/jpeg', 'image/jpg', 'image/webp'].includes(mime.toLowerCase());
}

export function isValidVideoMime(mime: string): boolean {
  return ['video/mp4', 'video/x-m4v', 'application/octet-stream'].includes(mime.toLowerCase());
}
