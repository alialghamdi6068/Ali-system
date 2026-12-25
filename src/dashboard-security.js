'use strict';

function createRateLimiter({ limit, windowMs, maxEntries = 10000 }) {
  if (!Number.isInteger(limit) || limit < 1) throw new TypeError('limit must be a positive integer');
  if (!Number.isFinite(windowMs) || windowMs < 1) throw new TypeError('windowMs must be positive');
  const buckets = new Map();

  function prune(now) {
    for (const [key, bucket] of buckets) {
      if (bucket.resetAt <= now) buckets.delete(key);
    }
    while (buckets.size >= maxEntries) buckets.delete(buckets.keys().next().value);
  }

  return {
    check(key, now = Date.now()) {
      const normalizedKey = String(key || 'unknown');
      let bucket = buckets.get(normalizedKey);
      if (!bucket || bucket.resetAt <= now) {
        if (buckets.size >= maxEntries) prune(now);
        bucket = { count: 0, resetAt: now + windowMs };
        buckets.set(normalizedKey, bucket);
      }
      if (bucket.count >= limit) return { allowed: false, remaining: 0, resetAt: bucket.resetAt };
      bucket.count += 1;
      return { allowed: true, remaining: Math.max(0, limit - bucket.count), resetAt: bucket.resetAt };
    }
  };
}

function isSameOriginMutation(req) {
  const headers = req?.headers || {};
  const fetchSite = String(headers['sec-fetch-site'] || '').toLowerCase();
  if (fetchSite && fetchSite !== 'same-origin' && fetchSite !== 'none') return false;

  const origin = headers.origin;
  if (!origin) return true;
  const host = String(headers.host || '').trim().toLowerCase();
  if (!host) return false;
  const forwardedProto = String(headers['x-forwarded-proto'] || '').split(',')[0].trim().toLowerCase();
  const protocol = forwardedProto || (req.socket?.encrypted ? 'https' : 'http');
  if (protocol !== 'http' && protocol !== 'https') return false;
  try {
    const parsed = new URL(origin);
    return parsed.protocol === protocol + ':' && parsed.host.toLowerCase() === host;
  } catch {
    return false;
  }
}

module.exports = { createRateLimiter, isSameOriginMutation };
