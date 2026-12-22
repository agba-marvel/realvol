// Builds the realness leaderboard: reads every trending Solana pool, finds the wallets that
// round-trip in many of them at once, and ranks the pools by how much of their volume is real.
import { getTrendingPools } from "./coingecko.js";
import { ATTRIBUTION, RULES, SAMPLING } from "./config.js";
import { groupByWallet, measureVolume, percent, roundTripUsd, sum } from "./metrics.js";
import { TradeReader } from "./trades.js";

export async function buildLeaderboard() {
  const startedAt = Date.now();
  const trending = await getTrendingPools();
  const reads = await mapLimit(trending, SAMPLING.poolsAtOnce, readPool);
  await readSuspiciousPoolsDeeper(reads);

  const crossPoolWallets = findCrossPoolWallets(reads);
  const arbitrageWallets = crossPoolWallets.filter((wallet) => wallet.arbitrageLike);
  const arbitragePools = new Map(arbitrageWallets.map(({ address, pools }) => [address, pools]));
  const multiPoolWallets = crossPoolWallets
    .filter((wallet) => wallet.pools >= RULES.multiPoolMinPools)
    .sort((a, b) => b.pools - a.pools || b.roundTripUsd - a.roundTripUsd);

  const ranked = rankByRealness(
    reads.filter((read) => !read.error).map((read) => scorePool(read, arbitragePools)),
  );
  const unread = reads.filter((read) => read.error).map(describeUnreadPool);

  return {
    pools: [...ranked, ...unread],
    summary: summarise(ranked),
    multiPoolWallets: multiPoolWallets
      .filter((wallet) => wallet.roundTripUsd >= RULES.multiPoolMinUsd)
      .slice(0, RULES.multiPoolMaxListed),
    multiPoolWalletCount: multiPoolWallets.length,
    rules: {
      minSide: RULES.minSide,
      pageBudgetPerPool: SAMPLING.leaderboardPages,
      deepBudget: SAMPLING.xrayPages,
      deepPools: SAMPLING.deepReadPools,
      multiPoolMinPools: RULES.multiPoolMinPools,
      arbitrageMinPools: RULES.arbitrageMinPools,
    },
    arbitrageWallets: arbitrageWallets.map(({ address, pools }) => ({ address, pools })),
    apiCalls: 1 + sum(reads, (read) => read.sample?.pagesRead ?? 0),
    ms: Date.now() - startedAt,
    generatedAt: new Date().toISOString(),
    attribution: ATTRIBUTION,
  };
}

/** Like Promise.all(items.map(work)), but with at most `limit` of them running at a time. */
async function mapLimit(items, limit, work) {
  const results = new Array(items.length);
  let next = 0;
  async function worker() {
    while (next < items.length) {
      const index = next++;
      results[index] = await work(items[index]);
    }
  }
  await Promise.all(Array.from({ length: limit }, worker));
  return results;
}

/** One pool that can't be read mustn't take the whole leaderboard down, so it's noted instead. */
async function readPool(pool) {
  try {
    const reader = new TradeReader(pool.address);
    const sample = await reader.readUpTo(SAMPLING.leaderboardPages);
    if (!sample.trades.length) throw new Error("CoinGecko has no trades for this pool.");
    return { pool, reader, sample, ledger: groupByWallet(sample.trades), deepRead: false };
  } catch (error) {
    return { pool, error: error.message };
  }
}

/**
 * A short sample misses many of the smaller bots' trades, which makes a pool look more real than it
 * is. So the pools that look most round-trip are read on, as deeply as an X-ray. Without this the
 * leaderboard and the X-ray would disagree on exactly the pools people share.
 */
async function readSuspiciousPoolsDeeper(reads) {
  const suspicious = reads
    .filter((read) => !read.error && !read.sample.complete)
    .map((read) => ({ read, roundTripPct: measureVolume(read.ledger).buckets.roundTrip.pct }))
    .filter(({ roundTripPct }) => roundTripPct >= SAMPLING.deepReadMinRoundTripPct)
    .sort((a, b) => b.roundTripPct - a.roundTripPct)
    .slice(0, SAMPLING.deepReadPools);

  await mapLimit(suspicious, SAMPLING.poolsAtOnce, async ({ read }) => {
    try {
      read.sample = await read.reader.readUpTo(SAMPLING.xrayPages);
      read.ledger = groupByWallet(read.sample.trades);
      read.deepRead = true;
    } catch (error) {
      // The first sample still stands: a rougher number is better than no number.
      console.error(`Deep read of ${read.pool.name} failed:`, error);
    }
  });
}

/** Every wallet that round-trips in at least one pool, with all the pools it does it in. */
function findCrossPoolWallets(reads) {
  const wallets = new Map();
  for (const { pool, ledger } of reads) {
    for (const wallet of ledger?.wallets ?? []) {
      const usd = Math.round(roundTripUsd(wallet));
      if (!usd) continue;
      const { address } = wallet;
      const found = wallets.get(address) ?? { address, pools: 0, roundTripUsd: 0, poolNames: [] };
      found.pools++;
      found.roundTripUsd += usd;
      found.poolNames.push(pool.name);
      wallets.set(address, found);
    }
  }
  return [...wallets.values()].map((wallet) => ({
    ...wallet,
    arbitrageLike: wallet.pools >= RULES.arbitrageMinPools,
  }));
}

function scorePool({ pool, sample, ledger, deepRead }, arbitragePools) {
  const metrics = measureVolume(ledger, { arbitragePools });
  const { organic, concentrated, roundTrip, flagged } = metrics.buckets;
  const realPct = metrics.realVolume.pct;
  return {
    trendingRank: pool.rank,
    name: pool.name,
    dex: pool.dex,
    address: pool.address,
    reportedVolume24hUsd: pool.reportedVolume24hUsd,
    liquidityUsd: pool.liquidityUsd,
    realPct,
    realUsdEstimate: Math.round((pool.reportedVolume24hUsd * realPct) / 100),
    buckets: {
      organic: organic.pct,
      concentrated: concentrated.pct,
      roundTrip: roundTrip.pct,
      flagged: flagged.pct,
    },
    arbitragePct: metrics.arbitrage.pct,
    roundTripWallets: roundTrip.wallets,
    top5Pct: metrics.concentration.topSharePct,
    tradesAnalysed: metrics.tradesAnalysed,
    coveragePct: percent(metrics.totalUsd, pool.reportedVolume24hUsd),
    complete: sample.complete,
    pagesRead: sample.pagesRead,
    deepRead,
  };
}

const describeUnreadPool = ({ pool, error }) => ({
  trendingRank: pool.rank,
  name: pool.name,
  dex: pool.dex,
  address: pool.address,
  reportedVolume24hUsd: pool.reportedVolume24hUsd,
  error,
});

/** Most real first. Between equally real pools, the one with more real dollars wins. */
function rankByRealness(rows) {
  return [...rows]
    .sort((a, b) => b.realPct - a.realPct || b.realUsdEstimate - a.realUsdEstimate)
    .map((row, index) => {
      const realRank = index + 1;
      return { ...row, realRank, rankChange: row.trendingRank - realRank };
    });
}

function summarise(ranked) {
  const roundTripAtLeast = (pct) => ranked.filter((row) => row.buckets.roundTrip >= pct).length;
  const [biggestDrop = null] = [...ranked].sort(
    (a, b) => a.rankChange - b.rankChange || a.trendingRank - b.trendingRank,
  );
  return {
    pools: ranked.length,
    heavyRoundTrip: roundTripAtLeast(RULES.heavyRoundTripPct),
    mostlyRoundTrip: roundTripAtLeast(RULES.mostlyRoundTripPct),
    medianRealPct: median(ranked.map((row) => row.realPct)),
    biggestDrop,
  };
}

function median(values) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  if (sorted.length % 2) return sorted[middle];
  return Number(((sorted[middle - 1] + sorted[middle]) / 2).toFixed(1));
}
