export const DEFAULT_CACHE_MAX_MB = 64;

// Expensive reference data that should survive normal LRU pressure.
export const PINNED_KEYS = new Set(["ref:instruments:all"]);

export const SWR_ERROR_THRESHOLD = 3;
export const SWR_BACKOFF_MS = 30_000;
