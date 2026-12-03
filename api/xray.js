// Volume X-ray: GET /api/xray?address=<Solana pool or token address>&minSide=5&pages=2
const { B58, CgError, resolvePool } = require("../lib/coingecko");
const { sampleTrades } = require("../lib/trades");
const { analyse, pct } = require("../lib/metrics");

const cache = new Map(); // warm-instance cache; the CDN cache below does most of the work
const TTL = 15 * 60 * 1000;
const clampInt = (v, min, max, def) => { const n = parseInt(v, 10); return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : def; };

// Wallets the leaderboard found round-tripping in many trending pools (arbitrage-like).
// Read from the cached leaderboard; if it isn't ready within a few seconds, carry on without it.
async function arbitrageMap(req) {
  try {
    const host = req.headers["x-forwarded-host"] || req.headers.host;
    const r = await fetch(`https://${host}/api/leaderboard`, { signal: AbortSignal.timeout(6000) });
    if (!r.ok) return null;
    const j = await r.json();
    return new Map((j.arbitrageWallets || []).map((w) => [w.address, w.pools]));
  } catch { return null; }
}

module.exports = async (req, res) => {
  const q = req.query || {};
  const address = String(q.address || "").trim();
  if (!B58.test(address)) return res.status(400).json({ error: "Paste a Solana token or pool address." });
  const minSide = clampInt(q.minSide, 1, 100, 5);
  const pageBudget = clampInt(q.budget, 12, 90, 60);
  const key = `${address}|${minSide}|${pageBudget}`;

  try {
    const hit = cache.get(key);
    if (hit && Date.now() - hit.at < TTL) { res.setHeader("Cache-Control", "s-maxage=900, stale-while-revalidate=600"); return res.status(200).json(hit.body); }

    const started = Date.now();
    const arbP = arbitrageMap(req);
    const { pool, input, otherPools } = await resolvePool(address);
    const sample = await sampleTrades(pool.address, { windows: 12, pageBudget });
    const arbitrage = await arbP;
    const { roundTripList, ...metrics } = analyse(sample.trades, { minSide, topN: 5, arbitrage });

    const body = {
      input: { address, type: input, otherPools: otherPools || 0 },
      pool,
      sample: {
        hours: 24,
        windows: sample.windows.length,
        windowsComplete: sample.windows.filter((w) => w.complete).length,
        allWindowsComplete: sample.allWindowsComplete,
        coveragePct: pct(metrics.totalUsd, pool.reportedVolume24hUsd),
        apiCalls: sample.apiCalls + (input === "token" ? 2 : 1),
        ms: Date.now() - started,
      },
      metrics,
      arbitrageCheck: arbitrage ? "applied" : "unavailable",
      generatedAt: new Date().toISOString(),
      attribution: "Data by CoinGecko API",
    };
    cache.set(key, { at: Date.now(), body });
    res.setHeader("Cache-Control", "s-maxage=900, stale-while-revalidate=600");
    return res.status(200).json(body);
  } catch (e) {
    const status = e instanceof CgError && e.status === 404 ? 404 : 502;
    return res.status(status).json({ error: String(e.message || e) });
  }
};
