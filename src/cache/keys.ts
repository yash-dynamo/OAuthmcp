// Type-safe cache key builders.
// All keys are lowercase so lookups are case-insensitive at the call site.

import type { CacheKey } from "./types.ts";

// Type assertion helper — avoids repetitive "as CacheKey" at each call site
// while keeping the public API strongly typed.
function k(s: string): CacheKey { return s as CacheKey; }

// ── Reference layer ────────────────────────────────────────────────────────
export const refInstruments = (): CacheKey => "ref:instruments:all";
export const refSymbol = (symbol: string): CacheKey =>
  k(`ref:symbol:${symbol.toLowerCase()}`);

// ── Account layer ──────────────────────────────────────────────────────────
export const acctSummary = (addr: string): CacheKey =>
  k(`acct:summary:${addr.toLowerCase()}`);
export const acctPositions = (addr: string): CacheKey =>
  k(`acct:positions:${addr.toLowerCase()}`);
export const acctOrders = (addr: string, page: number, limit: number): CacheKey =>
  k(`acct:orders:${addr.toLowerCase()}:p${page}:l${limit}`);

// ── Market layer ───────────────────────────────────────────────────────────
export const mktTicker = (symbol: string): CacheKey =>
  k(`mkt:ticker:${symbol.toLowerCase()}`);
export const mktBbo = (symbol: string): CacheKey =>
  k(`mkt:bbo:${symbol.toLowerCase()}`);
export const mktOrderbook = (symbol: string, depth: number): CacheKey =>
  k(`mkt:orderbook:${symbol.toLowerCase()}:d${depth}`);

/**
 * Chart key encodes the full window so two different time ranges do not
 * collide in cache. Round `from`/`to` to interval boundaries at the call
 * site when you want a higher hit rate across concurrent requests.
 *
 * Format: mkt:chart:{instrumentId}:{interval}:{chartType}:{from}:{to}
 */
export const mktChart = (
  instrumentId: number,
  interval: string,
  chartType: string,
  from: number,
  to: number,
): CacheKey => k(`mkt:chart:${instrumentId}:${interval}:${chartType}:${from}:${to}`);

export const mktFunding = (symbol: string): CacheKey =>
  k(`mkt:funding:${symbol.toLowerCase()}`);
export const mktOi = (symbol: string): CacheKey =>
  k(`mkt:oi:${symbol.toLowerCase()}`);

// ── Prefix builders (for batch invalidation) ──────────────────────────────
// These return plain strings (not CacheKey) — they are prefixes, not full keys.
export const acctAddrPrefix   = (addr: string)               => `acct:${addr.toLowerCase()}`;
export const mktSymbolPrefix  = (sub: string, symbol: string) => `mkt:${sub}:${symbol.toLowerCase()}`;
