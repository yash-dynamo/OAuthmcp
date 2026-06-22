// Eviction helpers and execution-triggered invalidation logic.
// Operates directly on the cache store Map — no StateManager import to avoid cycles.

import type { CacheEntry, InvalidationTarget, ExecutionEvent } from "./types.ts";

/** Delete all keys that start with `prefix`. O(n) over current store size. */
export function evictByPrefix(
  store: Map<string, CacheEntry<unknown>>,
  prefix: string,
  onRemove?: (entry: CacheEntry<unknown>) => void,
): void {
  for (const [key, entry] of store) {
    if (key.startsWith(prefix)) {
      store.delete(key);
      onRemove?.(entry);
    }
  }
}

/** Evict based on a structured invalidation target (layer + optional filters). */
export function evictTarget(
  store: Map<string, CacheEntry<unknown>>,
  target: InvalidationTarget,
  onRemove?: (entry: CacheEntry<unknown>) => void,
): void {
  const { layer, accountAddress, symbol, keys } = target;

  if (layer === "reference") {
    if (!keys || keys.includes("instruments")) {
      evictByPrefix(store, "ref:instruments", onRemove);
      evictByPrefix(store, "ref:symbol", onRemove);
    }
    return;
  }

  if (layer === "account" && accountAddress) {
    const addr = accountAddress.toLowerCase();
    const subs = keys ?? ["summary", "positions", "orders"];
    if (subs.includes("summary"))   evictByPrefix(store, `acct:summary:${addr}`, onRemove);
    if (subs.includes("positions")) evictByPrefix(store, `acct:positions:${addr}`, onRemove);
    if (subs.includes("orders"))    evictByPrefix(store, `acct:orders:${addr}`, onRemove);
    return;
  }

  if (layer === "market") {
    if (symbol) {
      const sym = symbol.toLowerCase();
      const subs = keys ?? ["ticker", "bbo", "orderbook", "funding", "oi"];
      if (subs.includes("ticker"))    evictByPrefix(store, `mkt:ticker:${sym}`, onRemove);
      if (subs.includes("bbo"))       evictByPrefix(store, `mkt:bbo:${sym}`, onRemove);
      if (subs.includes("orderbook")) evictByPrefix(store, `mkt:orderbook:${sym}`, onRemove);
      if (subs.includes("funding"))   evictByPrefix(store, `mkt:funding:${sym}`, onRemove);
      if (subs.includes("oi"))        evictByPrefix(store, `mkt:oi:${sym}`, onRemove);
    } else {
      // No symbol — bust the entire market layer
      evictByPrefix(store, "mkt:", onRemove);
    }
  }
}

/**
 * Invalidation rules for write actions (per plan invalidation matrix):
 *
 * execute_order / cancel_order:
 *   - bust all acct:summary, acct:positions, acct:orders for the account
 *   - bust mkt:ticker, mkt:bbo, mkt:orderbook for each affected symbol
 *
 * update_leverage:
 *   - bust acct:summary, acct:positions for the account
 *   - no market keys
 */
export function evictForExecution(
  store: Map<string, CacheEntry<unknown>>,
  event: ExecutionEvent,
  onRemove?: (entry: CacheEntry<unknown>) => void,
): void {
  const { action, accountAddress, symbols } = event;
  const addr = accountAddress.toLowerCase();

  // All write actions bust account state
  evictByPrefix(store, `acct:summary:${addr}`, onRemove);
  evictByPrefix(store, `acct:positions:${addr}`, onRemove);
  evictByPrefix(store, `acct:orders:${addr}`, onRemove);

  // execute_order and cancel_order also bust affected market keys
  if (action !== "update_leverage" && symbols?.length) {
    for (const symbol of symbols) {
      const sym = symbol.toLowerCase();
      evictByPrefix(store, `mkt:ticker:${sym}`, onRemove);
      evictByPrefix(store, `mkt:bbo:${sym}`, onRemove);
      evictByPrefix(store, `mkt:orderbook:${sym}`, onRemove);
    }
  }
}
