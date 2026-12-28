import type { Request, RequestHandler, Response } from 'express';

// Per-IP sliding-window rate limiter with standard rate-limit response headers.
export function rateLimit(maxRequests: number, windowMs: number): RequestHandler {
  const hits = new Map<string, number[]>();

  const timer = setInterval(() => {
    const cutoff = Date.now() - windowMs;
    for (const [key, timestamps] of hits) {
      const fresh = timestamps.filter((ts) => ts > cutoff);
      if (fresh.length === 0) hits.delete(key);
      else hits.set(key, fresh);
    }
  }, Math.max(windowMs, 60_000));
  timer.unref?.();

  return (req: Request, res: Response, next) => {
    const key = req.ip || req.socket.remoteAddress || 'unknown';
    const now = Date.now();
    const cutoff = now - windowMs;
    const recent = (hits.get(key) ?? []).filter((ts) => ts > cutoff);

    const oldestInWindow = recent[0] ?? now;
    const resetAtSec = Math.ceil((oldestInWindow + windowMs) / 1000);
    const remaining = Math.max(0, maxRequests - recent.length);

    res.setHeader('X-RateLimit-Limit', String(maxRequests));
    res.setHeader('X-RateLimit-Remaining', String(remaining));
    res.setHeader('X-RateLimit-Reset', String(resetAtSec));

    if (recent.length >= maxRequests) {
      const retryAfterSec = Math.max(1, resetAtSec - Math.floor(now / 1000));
      res.setHeader('Retry-After', String(retryAfterSec));
      res.status(429).json({
        error: `Too many requests. Please wait ${retryAfterSec}s and try again.`,
      });
      return;
    }

    recent.push(now);
    hits.set(key, recent);
    res.setHeader('X-RateLimit-Remaining', String(Math.max(0, maxRequests - recent.length)));
    next();
  };
}
