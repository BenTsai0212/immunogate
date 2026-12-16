import { NextRequest, NextResponse } from "next/server";

interface Bucket {
  timestamps: number[];
}

declare global {
  // eslint-disable-next-line no-var
  var _vibeshieldRateBuckets: Map<string, Bucket> | undefined;
}

const buckets: Map<string, Bucket> = global._vibeshieldRateBuckets || new Map<string, Bucket>();
if (!global._vibeshieldRateBuckets) {
  global._vibeshieldRateBuckets = buckets;
}

export interface RateLimitRule {
  /** Logical route bucket name (e.g. "evaluate", "audit"). */
  route: string;
  /** Maximum allowed requests per window per IP. */
  limit: number;
  /** Sliding window duration in milliseconds. */
  windowMs: number;
}

function getClientIp(req: NextRequest): string {
  const xff = req.headers.get("x-forwarded-for");
  if (xff) {
    const first = xff.split(",")[0]?.trim();
    if (first) return first;
  }
  const realIp = req.headers.get("x-real-ip")?.trim();
  if (realIp) return realIp;
  return "local";
}

/**
 * Lightweight sliding-window per-IP rate limiter for public Vercel Playground routes.
 * Automatically bypassed when VIBESHIELD_STUDIO=1 (local developer mode).
 */
export function enforceRateLimit(
  req: NextRequest,
  rule: RateLimitRule
): NextResponse | null {
  if (process.env.VIBESHIELD_STUDIO === "1") return null;

  const now = Date.now();
  const ip = getClientIp(req);
  const key = `${rule.route}:${ip}`;
  const cutoff = now - rule.windowMs;

  if (buckets.size > 2000) {
    for (const [k, b] of buckets.entries()) {
      b.timestamps = b.timestamps.filter((t) => t > cutoff);
      if (b.timestamps.length === 0) buckets.delete(k);
    }
  }

  let bucket = buckets.get(key);
  if (!bucket) {
    bucket = { timestamps: [] };
    buckets.set(key, bucket);
  }

  bucket.timestamps = bucket.timestamps.filter((t) => t > cutoff);

  if (bucket.timestamps.length >= rule.limit) {
    const oldest = bucket.timestamps[0] || now;
    const retryAfterSec = Math.max(1, Math.ceil((oldest + rule.windowMs - now) / 1000));
    return NextResponse.json(
      {
        error: `Playground rate limit reached (${rule.limit}/${Math.round(rule.windowMs / 1000)}s). Please wait ${retryAfterSec}s — or run \`npx vibeshield studio\` locally with your own MongoDB Atlas cluster!`,
        rateLimited: true,
        retryAfterSec,
      },
      {
        status: 429,
        headers: {
          "Retry-After": String(retryAfterSec),
          "X-RateLimit-Limit": String(rule.limit),
          "X-RateLimit-Remaining": "0",
        },
      }
    );
  }

  bucket.timestamps.push(now);
  return null;
}
