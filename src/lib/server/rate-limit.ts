/**
 * A small fixed-window limiter kept in the server instance's memory. Instances are reused across
 * requests (Fluid Compute), so this blunts a flood from one client and caps the total per instance;
 * it is not a global quota across every instance.
 */
export type RateLimiter = { take: (key: string) => boolean };

export function createRateLimiter({ perKey, total, windowMs, maxKeys = 5000, now = Date.now }: {
  /** Requests one client may make per window. */
  perKey: number;
  /** Requests the instance accepts per window from all clients together. */
  total: number;
  windowMs: number;
  /** Clients remembered at once; beyond it, finished windows are dropped first, then the oldest. */
  maxKeys?: number;
  now?: () => number;
}): RateLimiter {
  const windows = new Map<string, { start: number; count: number }>();
  let all = { start: -Infinity, count: 0 };
  return {
    take(key) {
      const t = now();
      if (t - all.start >= windowMs) all = { start: t, count: 0 };
      let w = windows.get(key);
      if (!w || t - w.start >= windowMs) {
        if (!w && windows.size >= maxKeys) {
          for (const [k, v] of windows) if (t - v.start >= windowMs) windows.delete(k);
          if (windows.size >= maxKeys) windows.delete(windows.keys().next().value!);
        }
        w = { start: t, count: 0 };
        windows.set(key, w);
      }
      if (w.count >= perKey || all.count >= total) return false;
      w.count++; all.count++;
      return true;
    },
  };
}

/** The client's address as the platform's proxy reports it (first x-forwarded-for entry), or "unknown". */
export function clientKey(request: Request) {
  const forwarded = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  return forwarded || request.headers.get("x-real-ip")?.trim() || "unknown";
}
