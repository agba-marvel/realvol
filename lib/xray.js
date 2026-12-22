// Builds a Volume X-ray: finds the pool, reads its last 24 hours of trades and splits the volume.
import { getPool, getTokenPools } from "./coingecko.js";
import { ATTRIBUTION, SAMPLING } from "./config.js";
import { HttpError } from "./http.js";
import { groupByWallet, measureVolume, percent } from "./metrics.js";
import { TradeReader } from "./trades.js";

/**
 * `arbitrageLookup` is a promise for the leaderboard's arbitrage-like wallets, or for null when the
 * leaderboard isn't ready. The X-ray then goes ahead without that check, and says so.
 */
export async function buildXray(address, { minSide, pageBudget, arbitrageLookup }) {
  const startedAt = Date.now();
  const { pool, type, otherPools, lookupCalls } = await findPool(address);
  const sample = await new TradeReader(pool.address).readUpTo(pageBudget);
  if (!sample.trades.length) {
    throw new HttpError(404, `${pool.name || "This pool"} has had no trades in the last 24 hours.`);
  }
  const arbitragePools = await arbitrageLookup;
  const metrics = measureVolume(groupByWallet(sample.trades), { minSide, arbitragePools });

  return {
    input: { address, type, otherPools },
    pool,
    sample: {
      hours: SAMPLING.hours,
      windows: sample.windows,
      windowsComplete: sample.windowsComplete,
      allWindowsComplete: sample.complete,
      coveragePct: percent(metrics.totalUsd, pool.reportedVolume24hUsd),
      apiCalls: sample.pagesRead + lookupCalls,
      ms: Date.now() - startedAt,
    },
    metrics,
    arbitrageCheck: arbitragePools ? "applied" : "unavailable",
    generatedAt: new Date().toISOString(),
    attribution: ATTRIBUTION,
  };
}

/** Accepts a pool or a token. A token usually trades in several pools; the busiest one is used. */
async function findPool(address) {
  const pool = await getPool(address);
  if (pool) return { pool, type: "pool", otherPools: 0, lookupCalls: 1 };

  const pools = await getTokenPools(address);
  if (!pools.length) throw new HttpError(404, "No Solana pool or token found for that address.");
  const [busiest] = pools.sort((a, b) => b.reportedVolume24hUsd - a.reportedVolume24hUsd);
  return { pool: busiest, type: "token", otherPools: pools.length - 1, lookupCalls: 2 };
}
