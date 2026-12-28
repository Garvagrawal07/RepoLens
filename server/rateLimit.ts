import type { Request, RequestHandler, Response } from 'express';

// Simple in-memory per-IP sliding-window rate limiter.
export function rateLimit(maxRequests: number, windowMs: number): RequestHandler {
  const hits = new Map<string, number[]>();

  // Periodically drop stale entries so memory stays bounded.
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

    if (recent.length >= maxRequests) {
      res.status(429).json({
        error: 'Too many requests. Please wait a moment and try again.',
      });
      return;
    }

    recent.push(now);
    hits.set(key, recent);
    next();
  };
}
