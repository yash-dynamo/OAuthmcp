// TTL policy registry — keyed by cache key prefix.
// getPolicy(key) picks the longest matching prefix so specific policies win.

import type { CachePolicy } from "./types.ts";

// Short chart TTL (1m/5m/15m candles go stale fast)
const SHORT_CHART: CachePolicy  = { ttlMs: 30_000,      staleMultiplier: 3, swr: true };
// Medium chart TTL (1h/4h)
const MEDIUM_CHART: CachePolicy = { ttlMs: 2 * 60_000,  staleMultiplier: 3, swr: true };
// Long chart TTL (1d/1w)
const LONG_CHART: CachePolicy   = { ttlMs: 10 * 60_000, staleMultiplier: 3, swr: true };

// Chart interval → policy
const CHART_INTERVAL_POLICIES: Record<string, CachePolicy> = {
  "1m":  SHORT_CHART,
  "5m":  SHORT_CHART,
  "15m": SHORT_CHART,
  "1h":  MEDIUM_CHART,
  "4h":  MEDIUM_CHART,
  "1d":  LONG_CHART,
  "1w":  LONG_CHART,
};

// Prefix-keyed policy table (longest match wins in getPolicy)
const PREFIX_POLICIES: Record<string, CachePolicy> = {
  "ref:instruments": { ttlMs: 15 * 60_000, staleMultiplier: 3, swr: true },
  "ref:symbol":      { ttlMs: 15 * 60_000, staleMultiplier: 3, swr: true },
  "acct:summary":    { ttlMs: 8_000,        staleMultiplier: 3, swr: true },
  "acct:positions":  { ttlMs: 8_000,        staleMultiplier: 3, swr: true },
  "acct:orders":     { ttlMs: 3_000,        staleMultiplier: 3, swr: true },
  "mkt:ticker":      { ttlMs: 1_000,        staleMultiplier: 3, swr: true },
  "mkt:bbo":         { ttlMs: 250,          staleMultiplier: 3, swr: true },
  // Orderbook: 100 ms fresh, max 200 ms stale (staleMultiplier × 2, not 3)
  "mkt:orderbook":   { ttlMs: 100,          staleMultiplier: 2, swr: true },
  "mkt:funding":     { ttlMs: 60_000,       staleMultiplier: 3, swr: true },
  "mkt:oi":          { ttlMs: 20_000,       staleMultiplier: 3, swr: true },
};

const DEFAULT_POLICY: CachePolicy = { ttlMs: 5_000, staleMultiplier: 3, swr: true };

/**
 * Resolve the TTL policy for a given cache key.
 *
 * Chart keys use the user-facing interval string encoded in position 3 of the
 * key (mkt:chart:{iid}:{interval}:{type}:{from}:{to}) to select a per-interval TTL.
 * All other keys are matched by longest prefix.
 */
export function getPolicy(key: string): CachePolicy {
  // Chart: mkt:chart:{iid}:{interval}:{type}:{from}:{to}
  if (key.startsWith("mkt:chart:")) {
    const interval = key.split(":")[3];
    return (interval ? CHART_INTERVAL_POLICIES[interval] : undefined) ?? MEDIUM_CHART;
  }

  // Longest prefix match
  let best: CachePolicy | undefined;
  let bestLen = -1;
  for (const [prefix, policy] of Object.entries(PREFIX_POLICIES)) {
    if (key.startsWith(prefix) && prefix.length > bestLen) {
      best = policy;
      bestLen = prefix.length;
    }
  }
  return best ?? DEFAULT_POLICY;
}
