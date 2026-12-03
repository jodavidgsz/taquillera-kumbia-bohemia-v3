interface RateLimitEntry {
  count: number;
  resetAt: number;
}

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  retryAfterSeconds: number;
}

const store = new Map<string, RateLimitEntry>();
let lastPrune = Date.now();

function pruneExpired(now: number): void {
  if (now - lastPrune < 60_000) return;
  lastPrune = now;
  for (const [k, entry] of store.entries()) {
    if (entry.resetAt <= now) {
      store.delete(k);
    }
  }
}

/**
 * In-memory sliding/fixed-window rate limiter keyed by caller identifier.
 * Suitable for single-instance or per-worker serverless throttling without external Redis.
 */
export function checkRateLimit(
  key: string,
  options: { max: number; windowMs: number; increment?: boolean }
): RateLimitResult {
  const now = Date.now();
  pruneExpired(now);

  const existing = store.get(key);
  const active = existing && existing.resetAt > now ? existing : null;

  if (!active) {
    const resetAt = now + options.windowMs;
    const count = options.increment === false ? 0 : 1;
    if (count > 0) {
      store.set(key, { count, resetAt });
    }
    return {
      allowed: true,
      remaining: Math.max(0, options.max - count),
      retryAfterSeconds: Math.ceil(options.windowMs / 1000),
    };
  }

  if (active.count >= options.max) {
    return {
      allowed: false,
      remaining: 0,
      retryAfterSeconds: Math.max(1, Math.ceil((active.resetAt - now) / 1000)),
    };
  }

  if (options.increment !== false) {
    active.count += 1;
    store.set(key, active);
  }

  return {
    allowed: true,
    remaining: Math.max(0, options.max - active.count),
    retryAfterSeconds: Math.max(1, Math.ceil((active.resetAt - now) / 1000)),
  };
}

export function resetRateLimit(key: string): void {
  store.delete(key);
}

export function getClientIp(req: Request): string {
  const forwarded = req.headers.get('x-forwarded-for');
  if (forwarded) {
    const first = forwarded.split(',')[0]?.trim();
    if (first) return first;
  }
  const realIp = req.headers.get('x-real-ip')?.trim();
  if (realIp) return realIp;
  return 'unknown';
}
