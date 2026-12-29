/**
 * Every authenticated cargoimg call counts against your quota, so the client
 * caches responses by default. Plug in your own store (Redis, KV, Next.js
 * data cache...) by implementing {@link CacheStore}.
 */

export interface CacheStore {
  get(key: string): unknown | undefined | Promise<unknown | undefined>;
  set(key: string, value: unknown, ttlMs: number): void | Promise<void>;
  delete?(key: string): void | Promise<void>;
  clear?(): void | Promise<void>;
}

export interface CacheOptions {
  /** Storage backend. Defaults to an in-memory LRU. */
  store?: CacheStore;
  /** TTL for catalog responses (makes, models, years, views, search). Default 5 minutes. */
  catalogTtl?: number;
  /** TTL for `me()`. Default 0 (not cached), since usage changes on every call. */
  meTtl?: number;
  /**
   * Maximum TTL for image results. The effective TTL is also capped by the signed
   * URL expiry minus {@link imageExpiryMargin}. Default 6 hours.
   */
  imageTtl?: number;
  /** Stop serving a cached image URL this long before it expires. Default 1 hour. */
  imageExpiryMargin?: number;
  /** Max entries for the default in-memory store. Default 1000. */
  maxEntries?: number;
}

export const DEFAULT_CACHE = {
  catalogTtl: 5 * 60_000,
  meTtl: 0,
  imageTtl: 6 * 60 * 60_000,
  imageExpiryMargin: 60 * 60_000,
  maxEntries: 1000,
} as const;

/** Small TTL + LRU map. Good enough for a single server process. */
export class MemoryCache implements CacheStore {
  #entries = new Map<string, { value: unknown; expires: number }>();
  #max: number;

  constructor(maxEntries: number = DEFAULT_CACHE.maxEntries) {
    this.#max = Math.max(1, maxEntries);
  }

  get(key: string): unknown | undefined {
    const entry = this.#entries.get(key);
    if (!entry) return undefined;
    if (entry.expires <= Date.now()) {
      this.#entries.delete(key);
      return undefined;
    }
    // Refresh recency.
    this.#entries.delete(key);
    this.#entries.set(key, entry);
    return entry.value;
  }

  set(key: string, value: unknown, ttlMs: number): void {
    if (ttlMs <= 0) return;
    this.#entries.delete(key);
    this.#entries.set(key, { value, expires: Date.now() + ttlMs });
    while (this.#entries.size > this.#max) {
      const oldest = this.#entries.keys().next().value;
      if (oldest === undefined) break;
      this.#entries.delete(oldest);
    }
  }

  delete(key: string): void {
    this.#entries.delete(key);
  }

  clear(): void {
    this.#entries.clear();
  }

  get size(): number {
    return this.#entries.size;
  }
}
