// In-memory cache for one running server instance. Vercel's CDN does most of the caching; this
// covers the requests that get past it.

export class LoadingCache {
  #entries = new Map();
  #ttlMs;
  #maxEntries;

  constructor({ ttlSeconds, maxEntries = 100 }) {
    this.#ttlMs = ttlSeconds * 1000;
    this.#maxEntries = maxEntries;
  }

  /**
   * Returns the cached value for `key`, or runs `load` to make it. Requests that arrive while a load
   * is running share it, so two visitors at once don't cost hundreds of API calls each.
   */
  async get(key, load) {
    const cached = this.#entries.get(key);
    if (cached && Date.now() < cached.expiresAt) return cached.value;

    const entry = { value: load(), expiresAt: Infinity };
    this.#entries.delete(key); // so that a renewed entry also counts as the newest
    this.#entries.set(key, entry);
    if (this.#entries.size > this.#maxEntries) {
      const [oldestKey] = this.#entries.keys();
      this.#entries.delete(oldestKey);
    }
    try {
      await entry.value;
      entry.expiresAt = Date.now() + this.#ttlMs;
    } catch {
      if (this.#entries.get(key) === entry) this.delete(key); // never cache a failure
    }
    return entry.value;
  }

  delete(key) {
    this.#entries.delete(key);
  }
}
