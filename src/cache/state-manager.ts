// Process-singleton StateManager.
//
// Responsibilities:
//   - Cache store (Map<key, CacheEntry>)
//   - Inflight dedupe (Map<key, Promise>) — multiple sessions requesting the
//     same key concurrently share one SDK call
//   - Stale-while-revalidate (SWR) per TTL policy
//   - Structured invalidation via invalidate() / onExecution()
//   - Hit/miss stats exposed via stats()

import { getPolicy }           from "./policies.ts";
import { evictTarget, evictForExecution } from "./invalidation.ts";
import { estimateEntryBytes }  from "./size.ts";
import {
  DEFAULT_CACHE_MAX_MB,
  PINNED_KEYS,
  SWR_BACKOFF_MS,
  SWR_ERROR_THRESHOLD,
} from "./constants.ts";
import type {
  CacheKey,
  CacheEntry,
  CacheStats,
  InvalidationTarget,
  ExecutionEvent,
} from "./types.ts";

class StateManagerImpl {
  private readonly store    = new Map<string, CacheEntry<unknown>>();
  private readonly inflight = new Map<string, Promise<unknown>>();
  private readonly swrFailures  = new Map<string, number>();
  private readonly swrBackedOff = new Map<string, number>();
  private readonly maxBytes: number;
  private totalBytes = 0;
  private evictions  = 0;
  private hits   = 0;
  private misses = 0;

  constructor(maxBytes = DEFAULT_CACHE_MAX_MB * 1024 * 1024) {
    this.maxBytes = maxBytes;
  }

  /**
   * Core read path.
   *
   * fresh   (age < ttl)             → return cached immediately, no fetch
   * stale   (ttl <= age < ttl × n)  → return cached immediately, refresh in background
   * expired (age >= ttl × n)        → block on fresh fetch (still deduped)
   * miss    (no entry)              → block on fresh fetch (still deduped)
   */
  async get<T>(key: CacheKey, fetcher: () => Promise<T>): Promise<T> {
    const now    = Date.now();
    const entry  = this.store.get(key) as CacheEntry<T> | undefined;
    const policy = getPolicy(key);

    if (entry) {
      if (now < entry.staleAt) {
        // FRESH
        this.hits++;
        this.touch(key, entry);
        return entry.value;
      }
      if (now < entry.expiresAt) {
        // STALE — serve immediately, kick a background refresh
        this.hits++;
        this.touch(key, entry);
        if (policy.swr && !this.inflight.has(key)) {
          this.scheduleRefresh(key, fetcher);
        }
        return entry.value;
      }
    }

    // MISS or EXPIRED — block (but dedupe concurrent callers)
    this.misses++;
    return this.fetchAndStore<T>(key, fetcher);
  }

  /** Hard-delete entries matching the structured target. */
  invalidate(target: InvalidationTarget): void {
    evictTarget(this.store, target, (entry) => this.removeBytes(entry));
  }

  /**
   * Call after a successful write action.
   * Invalidates account + affected market keys per the plan's invalidation matrix,
   * then logs at debug level.
   */
  onExecution(event: ExecutionEvent): void {
    evictForExecution(this.store, event, (entry) => this.removeBytes(entry));
    console.debug(
      `[state-manager] invalidated after ${event.action}` +
      ` | account: ${event.accountAddress}` +
      (event.symbols?.length ? ` | symbols: ${event.symbols.join(",")}` : ""),
    );
  }

  stats(): CacheStats {
    return {
      hits:     this.hits,
      misses:   this.misses,
      inflight: this.inflight.size,
      entries:  this.store.size,
      memoryBytes: this.totalBytes,
      memoryMaxMb: Math.round(this.maxBytes / 1024 / 1024),
      evictions: this.evictions,
    };
  }

  /** Wipe everything — useful for testing. */
  clear(): void {
    this.store.clear();
    this.inflight.clear();
    this.swrFailures.clear();
    this.swrBackedOff.clear();
    this.totalBytes = 0;
    this.evictions  = 0;
    this.hits   = 0;
    this.misses = 0;
  }

  // ── Internals ─────────────────────────────────────────────────────────────

  private async fetchAndStore<T>(
    key: string,
    fetcher: () => Promise<T>,
  ): Promise<T> {
    // Return the already-running promise if another caller beat us here
    const existing = this.inflight.get(key);
    if (existing) return existing as Promise<T>;

    const policy = getPolicy(key);
    const now    = Date.now();
    const staleEntry = this.store.get(key) as CacheEntry<T> | undefined;

    const p = fetcher()
      .then((value) => {
        this.onSWRSuccess(key);
        this.storeEntry(key, {
          value,
          sizeBytes: estimateEntryBytes(value),
          fetchedAt: now,
          staleAt:   now + policy.ttlMs,
          expiresAt: now + policy.ttlMs * policy.staleMultiplier,
        });
        return value;
      })
      .catch((err) => {
        this.onSWRFailure(key);
        if (staleEntry) {
          console.warn(`[state-manager] fetch failed for "${key}", serving stale:`, err);
          return staleEntry.value;
        }
        throw err;
      })
      .finally(() => {
        this.inflight.delete(key);
      });

    this.inflight.set(key, p);
    return p;
  }

  private scheduleRefresh<T>(key: string, fetcher: () => Promise<T>): void {
    if (this.isSWRBacked(key)) return;
    this.fetchAndStore(key, fetcher).catch((err) => {
      console.debug(`[state-manager] background refresh failed for "${key}":`, err);
    });
  }

  private storeEntry(key: string, entry: CacheEntry<unknown>): void {
    const old = this.store.get(key);
    if (old) {
      this.store.delete(key);
      this.removeBytes(old);
    }

    if (!PINNED_KEYS.has(key)) {
      this.evictOldestUntilFits(entry.sizeBytes);
      if (entry.sizeBytes > this.maxBytes - this.totalBytes) {
        console.warn(`[state-manager] skipping oversized cache entry "${key}" (${entry.sizeBytes} bytes)`);
        return;
      }
    }

    this.store.set(key, entry);
    this.totalBytes += entry.sizeBytes;
    this.evictOldestUntilUnderBudget();
  }

  private touch(key: string, entry: CacheEntry<unknown>): void {
    this.store.delete(key);
    this.store.set(key, entry);
  }

  private evictOldestUntilFits(sizeBytes: number): void {
    while (this.totalBytes + sizeBytes > this.maxBytes) {
      const evicted = this.evictOneOldest();
      if (!evicted) break;
    }
  }

  private evictOldestUntilUnderBudget(): void {
    while (this.totalBytes > this.maxBytes) {
      const evicted = this.evictOneOldest();
      if (!evicted) break;
    }
  }

  private evictOneOldest(): boolean {
    for (const [key, entry] of this.store) {
      if (PINNED_KEYS.has(key)) continue;
      this.store.delete(key);
      this.removeBytes(entry);
      this.evictions++;
      return true;
    }
    return false;
  }

  private removeBytes(entry: CacheEntry<unknown>): void {
    this.totalBytes = Math.max(0, this.totalBytes - (entry.sizeBytes ?? 0));
  }

  private getPrefix(key: string): string {
    return key.split(":").slice(0, 2).join(":");
  }

  private isSWRBacked(key: string): boolean {
    const until = this.swrBackedOff.get(this.getPrefix(key)) ?? 0;
    return Date.now() < until;
  }

  private onSWRSuccess(key: string): void {
    const prefix = this.getPrefix(key);
    this.swrFailures.delete(prefix);
    this.swrBackedOff.delete(prefix);
  }

  private onSWRFailure(key: string): void {
    const prefix = this.getPrefix(key);
    const count  = (this.swrFailures.get(prefix) ?? 0) + 1;
    this.swrFailures.set(prefix, count);
    if (count >= SWR_ERROR_THRESHOLD) {
      this.swrBackedOff.set(prefix, Date.now() + SWR_BACKOFF_MS);
      console.warn(`[state-manager] SWR backed off for "${prefix}" (${count} failures)`);
    }
  }
}

// ── Process singleton ──────────────────────────────────────────────────────

let _instance: StateManagerImpl | undefined;

export function getStateManager(): StateManagerImpl {
  if (!_instance) _instance = new StateManagerImpl();
  return _instance;
}

export function initStateManager(opts: { maxMb: number }): void {
  _instance = new StateManagerImpl(opts.maxMb * 1024 * 1024);
}

export type { CacheKey, InvalidationTarget, ExecutionEvent, CacheStats };
