// ── Cache types shared across state-manager, policies, keys, invalidation ──

export type CacheLayer = "reference" | "account" | "market";

// All valid cache keys — namespace prefix encodes layer + policy lookup.
// Template literal members enforce correct key shapes at call sites.
export type CacheKey =
  | "ref:instruments:all"
  | `ref:symbol:${string}`
  | `acct:summary:${string}`
  | `acct:positions:${string}`
  | `acct:orders:${string}:p${number}:l${number}`
  | `mkt:ticker:${string}`
  | `mkt:bbo:${string}`
  | `mkt:orderbook:${string}:d${number}`
  | `mkt:chart:${number}:${string}:${string}:${number}:${number}`
  | `mkt:funding:${string}`
  | `mkt:oi:${string}`;

export interface CacheEntry<T> {
  value: T;
  sizeBytes: number;
  fetchedAt: number;
  staleAt: number;   // age >= staleAt → serve stale + background refresh
  expiresAt: number; // age >= expiresAt → block on fresh fetch
}

export interface CachePolicy {
  ttlMs: number;
  staleMultiplier: number; // expiresAt = staleAt + ttlMs * (staleMultiplier - 1)
  swr: boolean;            // serve stale while revalidating in background
}

export interface InvalidationTarget {
  layer: CacheLayer;
  accountAddress?: string;
  symbol?: string;
  keys?: string[]; // sub-key filter e.g. ["summary", "positions"]
}

export interface ExecutionEvent {
  action: "execute_order" | "cancel_order" | "update_leverage";
  accountAddress: string;
  symbols?: string[];      // affected market symbols (for orderbook/bbo/ticker bust)
  instrumentIds?: number[];
}

export interface CacheStats {
  hits: number;
  misses: number;
  inflight: number;
  entries: number;
  memoryBytes: number;
  memoryMaxMb: number;
  evictions: number;
}
