// Reads a pool's last 24 hours of trades evenly. The day is cut into two-hour windows that are read
// side by side, one page each per round. A quiet pool is read in full. A busy one gives up the same
// number of trades from every part of the day, instead of only its last hour.
import { getTradesInRange } from "./coingecko.js";
import { SAMPLING } from "./config.js";

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;

export class TradeReader {
  #poolAddress;
  #startMs;
  #endMs;
  #windows;
  #rounds = 0;
  #pagesRead = 0;

  constructor(poolAddress) {
    this.#poolAddress = poolAddress;
    this.#endMs = Date.now() - MINUTE_MS;
    this.#startMs = this.#endMs - SAMPLING.hours * HOUR_MS;
    const windowMs = (this.#endMs - this.#startMs) / SAMPLING.windows;
    this.#windows = Array.from({ length: SAMPLING.windows }, (_, index) => ({
      fromMs: this.#startMs + index * windowMs,
      toMs: this.#startMs + (index + 1) * windowMs,
      cursor: null,
      complete: false,
      trades: [],
    }));
  }

  /**
   * Reads until `pageBudget` pages have been used in total, and returns everything read so far.
   * Windows that finish early leave their share of the budget to the busy ones. Calling this again
   * with a bigger budget carries on from the same place, so no page is fetched twice.
   */
  async readUpTo(pageBudget) {
    while (this.#rounds < SAMPLING.maxRounds && this.#pagesRead < pageBudget) {
      const unfinished = this.#windows.filter((window) => !window.complete);
      if (!unfinished.length) break;
      const batch = unfinished.slice(0, pageBudget - this.#pagesRead);
      await Promise.all(batch.map((window) => this.#readNextPage(window)));
      this.#pagesRead += batch.length;
      this.#rounds++;
    }
    return this.#sample();
  }

  async #readNextPage(window) {
    const { trades, nextCursor } = await getTradesInRange(this.#poolAddress, window);
    window.trades.push(...trades);
    window.cursor = nextCursor;
    window.complete = !nextCursor || !trades.length;
  }

  #sample() {
    const windowsComplete = this.#windows.filter((window) => window.complete).length;
    return {
      trades: this.#uniqueTrades(),
      pagesRead: this.#pagesRead,
      windows: this.#windows.length,
      windowsComplete,
      complete: windowsComplete === this.#windows.length,
    };
  }

  // CoinGecko's ranges are in whole minutes, so neighbouring windows can both return a trade from
  // the minute they share, and the outer ones can reach slightly past the 24 hours.
  #uniqueTrades() {
    const byId = new Map();
    for (const trade of this.#windows.flatMap((window) => window.trades)) {
      const time = Date.parse(trade.timestamp);
      const isOutside = time < this.#startMs - MINUTE_MS || time > this.#endMs + MINUTE_MS;
      if (!isOutside) byId.set(trade.id, trade);
    }
    return [...byId.values()];
  }
}

/**
 * Follows CoinGecko's cursor through up to `maxPages` pages, stopping early if `isEnough(page)`.
 * `complete` is false when the page limit was what ended it.
 */
export async function readPages(getPage, { maxPages, isEnough = () => false }) {
  const trades = [];
  let cursor;
  for (let pages = 1; ; pages++) {
    const page = await getPage(cursor);
    trades.push(...page.trades);
    cursor = page.nextCursor;
    const isLastPage = !cursor || !page.trades.length;
    if (isLastPage || isEnough(page)) return { trades, pages, complete: true };
    if (pages === maxPages) return { trades, pages, complete: false };
  }
}
