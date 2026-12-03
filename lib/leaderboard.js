// Realness leaderboard: X-rays every Solana trending pool with a lighter page budget,
// re-ranks them by estimated real USD volume, and finds wallets that round-trip in several pools.
const { trendingPools } = require("./coingecko");
const { sampleTrades, topUp } = require("./trades");
const { analyse, pct } = require("./metrics");

async function mapLimit(items, limit, fn) {
  const out = new Array(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) { const i = next++; out[i] = await fn(items[i], i); }
  }));
  return out;
}

async function buildLeaderboard({ pageBudget = 12, deepBudget = 60, deepPools = 4, deepMinRoundTrip = 15, concurrency = 4, minSide = 5, arbMinPools = 5 } = {}) {
  const started = Date.now();
  const pools = await trendingPools();
  let apiCalls = 1;

  // Pass 1: read each pool's trades once.
  const reads = await mapLimit(pools, concurrency, async (p) => {
    try {
      const s = await sampleTrades(p.address, { windows: 12, pageBudget, maxRounds: pageBudget });
      apiCalls += s.apiCalls;
      return { p, s, raw: analyse(s.trades, { minSide, topN: 5 }) };
    } catch (e) { return { p, error: String(e.message || e) }; }
  });

  // Pass 1b: the pools that look most round-trip get read as deeply as an X-ray (same 60-page
  // budget), continuing from where pass 1 stopped. A 12-page sample misses smaller wallets'
  // trades, which pulls round-trip down, so without this the leaderboard and the X-ray
  // disagree on exactly the pools people share.
  const deep = reads.filter((r) => r.raw && !r.s.allWindowsComplete && r.raw.buckets.roundTrip.pct >= deepMinRoundTrip)
    .sort((a, b) => b.raw.buckets.roundTrip.pct - a.raw.buckets.roundTrip.pct).slice(0, deepPools);
  await mapLimit(deep, concurrency, async (r) => {
    try {
      const before = r.s.apiCalls;
      r.s = await topUp(r.s, { pageBudget: deepBudget, maxRounds: 11 }); // 12 rounds in all, like an X-ray
      apiCalls += r.s.apiCalls - before;
      r.raw = analyse(r.s.trades, { minSide, topN: 5 });
      r.deep = true;
    } catch { /* keep the pass-1 sample */ }
  });

  // Wallets that round-trip in several trending pools at once.
  const seen = new Map();
  for (const r of reads) for (const w of (r.raw && r.raw.roundTripList) || []) {
    if (!seen.has(w.address)) seen.set(w.address, []);
    seen.get(w.address).push({ name: r.p.name, usd: w.usd });
  }
  const arbitrage = new Map([...seen.entries()].filter(([, ps]) => ps.length >= arbMinPools).map(([a, ps]) => [a, ps.length]));
  const multi = [...seen.entries()].filter(([, ps]) => ps.length >= 3)
    .map(([address, ps]) => ({ address, pools: ps.length, roundTripUsd: ps.reduce((s, x) => s + x.usd, 0), poolNames: ps.map((x) => x.name), arbitrageLike: ps.length >= arbMinPools }))
    .sort((a, b) => b.pools - a.pools || b.roundTripUsd - a.roundTripUsd);

  // Pass 2: score each pool with arbitrage-like wallets left out of round-trip.
  const rows = reads.map(({ p, s, error, deep: deepRead }) => {
    if (error) return { trendingRank: p.rank, name: p.name, dex: p.dex, address: p.address, reportedVolume24hUsd: p.reportedVolume24hUsd, error };
    const m = analyse(s.trades, { minSide, topN: 5, arbitrage });
    return {
      trendingRank: p.rank, name: p.name, dex: p.dex, address: p.address,
      reportedVolume24hUsd: p.reportedVolume24hUsd, liquidityUsd: p.liquidityUsd,
      realPct: m.realVolume.pct,
      realUsdEstimate: Math.round(p.reportedVolume24hUsd * m.realVolume.pct / 100),
      buckets: { organic: m.buckets.organic.pct, concentrated: m.buckets.concentrated.pct, roundTrip: m.buckets.roundTrip.pct, flagged: m.buckets.flagged.pct },
      arbitragePct: m.arbitrage.pct,
      roundTripWallets: m.buckets.roundTrip.wallets,
      top5Pct: m.concentration.topSharePct,
      tradesAnalysed: m.tradesAnalysed,
      coveragePct: pct(m.totalUsd, p.reportedVolume24hUsd),
      complete: s.allWindowsComplete,
      pagesRead: s.apiCalls,
      deepRead: !!deepRead,
    };
  });

  const ok = rows.filter((r) => !r.error);
  // Ranked by realness (share of volume that's real); real dollars break ties.
  const ranked = [...ok].sort((a, b) => b.realPct - a.realPct || b.realUsdEstimate - a.realUsdEstimate);
  ranked.forEach((r, i) => { r.realRank = i + 1; r.rankChange = r.trendingRank - r.realRank; });
  const sortedReal = ok.map((r) => r.realPct).sort((a, b) => a - b);

  return {
    pools: [...ranked, ...rows.filter((r) => r.error)],
    summary: {
      pools: ok.length,
      heavyRoundTrip: ok.filter((r) => r.buckets.roundTrip >= 25).length,
      mostlyRoundTrip: ok.filter((r) => r.buckets.roundTrip >= 50).length,
      medianRealPct: sortedReal.length ? sortedReal[Math.floor(sortedReal.length / 2)] : null,
      biggestDrop: [...ok].sort((a, b) => a.rankChange - b.rankChange)[0] || null,
    },
    multiPoolWallets: multi.filter((m) => m.roundTripUsd >= 1000).slice(0, 10).concat([]),
    multiPoolWalletCount: multi.length,
    rules: { minSide, pageBudgetPerPool: pageBudget, deepBudget, deepPools, multiPoolMinPools: 3, arbitrageMinPools: arbMinPools },
    arbitrageWallets: [...arbitrage.entries()].map(([address, pools]) => ({ address, pools })),
    apiCalls, ms: Date.now() - started,
    generatedAt: new Date().toISOString(),
    attribution: "Powered by CoinGecko API",
  };
}

module.exports = { buildLeaderboard };
