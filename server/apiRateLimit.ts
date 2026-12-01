type RateLimitRequest = {
  ip?: string;
  headers?: Record<string, string | string[] | undefined>;
};

type RateLimitResponse = {
  status: (code: number) => RateLimitResponse;
  setHeader: (name: string, value: string) => void;
  json: (data: unknown) => void;
};

type Bucket = { count: number; resetAt: number };

const WINDOW_MS = 15 * 60 * 1000;
const MAX_REQUESTS = 20;
const MAX_BUCKETS = 5000;
const buckets = new Map<string, Bucket>();

/**
 * Best-effort per-function-instance limit for Vercel AI routes.
 * Use Vercel Firewall or a shared Redis/Upstash limiter for a global quota
 * across serverless instances.
 */
export function allowAiRequest(req: RateLimitRequest, res: RateLimitResponse): boolean {
  const forwarded = req.headers?.['x-forwarded-for'];
  const forwardedIp = Array.isArray(forwarded) ? forwarded[0] : forwarded?.split(',')[0];
  const key = (req.ip || forwardedIp || 'unknown').trim().slice(0, 128);
  const now = Date.now();
  let bucket = buckets.get(key);

  if (bucket && now >= bucket.resetAt) {
    buckets.delete(key);
    bucket = undefined;
  }

  if (!bucket) {
    if (buckets.size >= MAX_BUCKETS) {
      for (const [existingKey, existing] of buckets) {
        if (now >= existing.resetAt) buckets.delete(existingKey);
      }
    }
    if (buckets.size >= MAX_BUCKETS) {
      res.setHeader('RateLimit-Limit', String(MAX_REQUESTS));
      res.setHeader('RateLimit-Remaining', '0');
      res.setHeader('Retry-After', String(Math.ceil(WINDOW_MS / 1000)));
      res.status(429).json({ error: 'Rate limiter capacity reached. Retry after the current window.' });
      return false;
    }
    bucket = { count: 0, resetAt: now + WINDOW_MS };
    buckets.set(key, bucket);
  }

  bucket.count += 1;
  res.setHeader('RateLimit-Limit', String(MAX_REQUESTS));
  res.setHeader('RateLimit-Remaining', String(Math.max(0, MAX_REQUESTS - bucket.count)));
  res.setHeader('RateLimit-Reset', String(Math.ceil(bucket.resetAt / 1000)));

  if (bucket.count > MAX_REQUESTS) {
    res.setHeader('Retry-After', String(Math.max(1, Math.ceil((bucket.resetAt - now) / 1000))));
    res.status(429).json({ error: 'Too many AI requests. Please wait before trying again.' });
    return false;
  }
  return true;
}
