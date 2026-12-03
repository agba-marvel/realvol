// Realness leaderboard: X-rays every Solana trending pool with a lighter page budget,
// re-ranks them by estimated real USD volume, and finds wallets that round-trip in several pools.
const { trendingPools } = require("./coingecko");
const { sampleTrades } = require("./trades");
const { analyse, pct } = require("./metrics");

async function mapLimit(items, limit, fn) {
  const out = new Array(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) { const i = next++; out[i] = await fn(items[i], i); }
  }));
  return out;
}

async function buildLeaderboard({ pageBudget = 12, concurrency = 4, minSide = 5 } = {}) {
  const started = Date.now();
  const pools = await trendingPools();
  let apiCalls = 1;

  const rows = await mapLimit(pools, concurrency, async (p) => {
    try {
      const s = await sampleTrades(p.address, { windows: 12, pageBudget, maxRounds: pageBudget });
      apiCalls += s.apiCalls;
      const m = analyse(s.trades, { minSide, topN: 5 });
      return {
        trendingRank: p.rank, name: p.name, address: p.address,
        reportedVolume24hUsd: p.reportedVolume24hUsd, liquidityUsd: p.liquidityUsd,
        realPct: m.realVolume.pct,
        realUsdEstimate: Math.round(p.reportedVolume24hUsd * m.realVolume.pct / 100),
        buckets: { organic: m.buckets.organic.pct, concentrated: m.buckets.concentrated.pct, roundTrip: m.buckets.roundTrip.pct, flagged: m.buckets.flagged.pct },
        roundTripWallets: m.buckets.roundTrip.wallets,
        top5Pct: m.concentration.topSharePct,
        tradesAnalysed: m.tradesAnalysed,
        coveragePct: pct(m.totalUsd, p.reportedVolume24hUsd),
        complete: s.allWindowsComplete,
        _rt: m.roundTripList, _total: m.totalUsd,
      };
    } catch (e) {
      return { trendingRank: p.rank, name: p.name, address: p.address, reportedVolume24hUsd: p.reportedVolume24hUsd, error: String(e.message || e) };
    }
  });

  // Wallets that round-trip in 3+ trending pools at once.
  const seen = new Map();
  for (const r of rows) for (const w of r._rt || []) {
    if (!seen.has(w.address)) seen.set(w.address, []);
    seen.get(w.address).push({ name: r.name, address: r.address, usd: w.usd });
  }
  const multi = [...seen.entries()].filter(([, ps]) => ps.length >= 3)
    .map(([address, ps]) => ({ address, pools: ps.length, roundTripUsd: ps.reduce((s, x) => s + x.usd, 0), poolNames: ps.map((x) => x.name) }))
    .sort((a, b) => b.pools - a.pools || b.roundTripUsd - a.roundTripUsd);
  const multiSet = new Set(multi.map((m) => m.address));
  for (const r of rows) {
    if (!r._rt) continue;
    const mu = r._rt.filter((w) => multiSet.has(w.address)).reduce((s, w) => s + w.usd, 0);
    r.multiPoolRoundTripPct = pct(mu, r._total);
    delete r._rt; delete r._total;
  }

  const ok = rows.filter((r) => !r.error);
  const ranked = [...ok].sort((a, b) => b.realUsdEstimate - a.realUsdEstimate);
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
    multiPoolWallets: multi.slice(0, 10),
    rules: { minSide, pageBudgetPerPool: pageBudget, multiPoolMinPools: 3 },
    apiCalls, ms: Date.now() - started,
    generatedAt: new Date().toISOString(),
    attribution: "Data by CoinGecko API",
  };
}

module.exports = { buildLeaderboard };
