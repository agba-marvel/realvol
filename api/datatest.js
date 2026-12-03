// RealVol — Step 1 data test (Vercel serverless function, no dependencies)
// Pulls one Solana pool's last-24h trades from CoinGecko and computes
// wallet concentration, round-trip volume and flagged volume.
// The API key is read from the COINGECKO_API_KEY environment variable. Never put it in code.

const BASE = "https://pro-api.coingecko.com/api/v3";
const NET = "solana";
const B58 = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

function clampInt(v, min, max, def) {
  const n = parseInt(v, 10);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : def;
}
const pct = (a, b) => (b > 0 ? +((100 * a) / b).toFixed(1) : null);
const usd = (n) => "$" + Math.round(n || 0).toLocaleString("en-US");
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

async function cg(path, params = {}) {
  const url = new URL(BASE + path);
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== null) url.searchParams.set(k, String(v));
  const r = await fetch(url, { headers: { accept: "application/json", "x-cg-pro-api-key": process.env.COINGECKO_API_KEY } });
  const text = await r.text();
  if (!r.ok) throw new Error(`CoinGecko returned ${r.status} for ${path}: ${text.slice(0, 300)}`);
  return JSON.parse(text);
}

function poolSummary(d) {
  const a = (d && d.attributes) || {};
  return {
    address: a.address,
    name: a.name,
    reportedVolume24hUsd: Number(a.volume_usd && a.volume_usd.h24) || 0,
    liquidityUsd: Number(a.reserve_in_usd) || 0,
    poolCreatedAt: a.pool_created_at || null,
  };
}

function analyse(trades, minSide) {
  let total = 0, flagged = 0, flaggedTrades = 0;
  const wallets = new Map();
  let oldest = null, newest = null;

  for (const t of trades) {
    const v = Number(t.volume_in_usd) || 0;
    const anom = t.is_anomalous === true;
    total += v;
    if (anom) { flagged += v; flaggedTrades++; }
    const ts = Date.parse(t.block_timestamp);
    if (Number.isFinite(ts)) { oldest = oldest === null ? ts : Math.min(oldest, ts); newest = newest === null ? ts : Math.max(newest, ts); }

    const addr = t.tx_from_address || "unknown";
    let w = wallets.get(addr);
    if (!w) {
      w = { address: addr, trades: 0, usd: 0, buys: 0, sells: 0, buyUsd: 0, sellUsd: 0, cBuys: 0, cSells: 0, cBuyUsd: 0, cSellUsd: 0 };
      wallets.set(addr, w);
    }
    w.trades++; w.usd += v;
    if (t.kind === "buy") { w.buys++; w.buyUsd += v; if (!anom) { w.cBuys++; w.cBuyUsd += v; } }
    else if (t.kind === "sell") { w.sells++; w.sellUsd += v; if (!anom) { w.cSells++; w.cSellUsd += v; } }
  }

  const list = [...wallets.values()];
  // Round-trip uses only NON-flagged trades, so round-trip and flagged never overlap.
  const roundTripAt = (k) =>
    list.reduce((s, w) => (w.cBuys >= k && w.cSells >= k ? s + 2 * Math.min(w.cBuyUsd, w.cSellUsd) : s), 0);
  const roundTrip = roundTripAt(minSide);

  list.sort((a, b) => b.usd - a.usd);
  const topN = (n) => list.slice(0, n).reduce((s, w) => s + w.usd, 0);

  const thresholds = {};
  for (const k of [1, 3, 5, 10, 20]) { const r = roundTripAt(k); thresholds[`${k}+ buys & ${k}+ sells`] = { usd: Math.round(r), pctOfVolume: pct(r, total) }; }

  const real = Math.max(0, total - roundTrip - flagged);
  return {
    tradesAnalysed: trades.length,
    uniqueWallets: list.length,
    analysedVolumeUsd: Math.round(total),
    hoursCovered: oldest !== null ? +((newest - oldest) / 3.6e6).toFixed(2) : 0,
    oldestTrade: oldest !== null ? new Date(oldest).toISOString() : null,
    newestTrade: newest !== null ? new Date(newest).toISOString() : null,
    concentration: { top1Pct: pct(topN(1), total), top5Pct: pct(topN(5), total), top10Pct: pct(topN(10), total) },
    roundTrip: { minTradesEachSide: minSide, usd: Math.round(roundTrip), pctOfVolume: pct(roundTrip, total), byThreshold: thresholds },
    flagged: { usd: Math.round(flagged), pctOfVolume: pct(flagged, total), trades: flaggedTrades },
    realVolume: { usd: Math.round(real), pctOfVolume: pct(real, total) },
    topWallets: list.slice(0, 10).map((w) => ({
      address: w.address, trades: w.trades, buys: w.buys, sells: w.sells,
      volumeUsd: Math.round(w.usd), shareOfVolumePct: pct(w.usd, total),
      roundTripUsd: w.cBuys >= minSide && w.cSells >= minSide ? Math.round(2 * Math.min(w.cBuyUsd, w.cSellUsd)) : 0,
    })),
  };
}

function renderHtml(r) {
  const m = r.metrics;
  const card = (label, big, sub) => `<div class="card"><div class="lbl">${esc(label)}</div><div class="big">${esc(big)}</div><div class="sub">${esc(sub)}</div></div>`;
  const rows = m.topWallets.map((w, i) => `<tr><td>${i + 1}</td><td><a href="https://solscan.io/account/${esc(w.address)}">${esc(w.address.slice(0, 4))}…${esc(w.address.slice(-4))}</a></td><td>${w.buys}/${w.sells}</td><td>${usd(w.volumeUsd)}</td><td>${w.shareOfVolumePct}%</td><td>${usd(w.roundTripUsd)}</td></tr>`).join("");
  const thr = Object.entries(m.roundTrip.byThreshold).map(([k, v]) => `<tr><td>${esc(k)}</td><td>${usd(v.usd)}</td><td>${v.pctOfVolume}%</td></tr>`).join("");
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>RealVol data test</title><style>
body{font-family:-apple-system,system-ui,sans-serif;margin:0;padding:16px;background:#0d0f14;color:#e8eaf0}
h1{font-size:20px;margin:0 0 4px}.muted{color:#9aa0ad;font-size:13px}a{color:#7cb7ff}
.grid{display:grid;grid-template-columns:1fr 1fr;gap:10px;margin:14px 0}
.card{background:#171a22;border-radius:12px;padding:12px}.lbl{font-size:12px;color:#9aa0ad}.big{font-size:26px;font-weight:700;margin:4px 0}.sub{font-size:12px;color:#9aa0ad}
table{width:100%;border-collapse:collapse;font-size:12px;margin:8px 0 18px}td,th{padding:6px 4px;border-bottom:1px solid #262a35;text-align:left}
form{background:#171a22;border-radius:12px;padding:12px;margin:14px 0}input{width:100%;box-sizing:border-box;padding:8px;margin:4px 0 8px;border-radius:8px;border:1px solid #333;background:#0d0f14;color:#e8eaf0;font-size:16px}
button{padding:10px 14px;border-radius:8px;border:0;background:#3b82f6;color:#fff;font-size:16px}
</style></head><body>
<h1>${esc(r.pool.name || "Pool")}</h1>
<div class="muted">${r.pool.trendingRank ? `Trending #${r.pool.trendingRank} on Solana · ` : ""}<a href="https://www.geckoterminal.com/solana/pools/${esc(r.pool.address)}">${esc(r.pool.address)}</a></div>
<div class="muted">Analysed ${m.tradesAnalysed.toLocaleString()} trades (${m.uniqueWallets.toLocaleString()} wallets) over ${m.hoursCovered}h · ${r.fetch.pages} page(s)${r.fetch.complete ? " · full 24h" : " · page cap hit"} · coverage ${r.coveragePct ?? "?"}% of reported 24h volume</div>
<div class="grid">
${card("Analysed volume", usd(m.analysedVolumeUsd), `Reported 24h: ${usd(r.pool.reportedVolume24hUsd)}`)}
${card("Top 5 wallets", m.concentration.top5Pct + "%", `Top 1: ${m.concentration.top1Pct}% · Top 10: ${m.concentration.top10Pct}%`)}
${card("Round-trip", m.roundTrip.pctOfVolume + "%", `${usd(m.roundTrip.usd)} · wallets with ${m.roundTrip.minTradesEachSide}+ buys & sells`)}
${card("Flagged by CoinGecko", m.flagged.pctOfVolume + "%", `${usd(m.flagged.usd)} · ${m.flagged.trades} trades`)}
${card("Real volume (lower-bound estimate)", m.realVolume.pctOfVolume + "%", `${usd(m.realVolume.usd)} = analysed − round-trip − flagged`)}
${card("Liquidity", usd(r.pool.liquidityUsd), r.pool.poolCreatedAt ? `Pool created ${r.pool.poolCreatedAt.slice(0, 10)}` : "")}
</div>
<b>Top 10 wallets by volume</b>
<table><tr><th>#</th><th>Wallet</th><th>B/S</th><th>Vol</th><th>Share</th><th>Round-trip</th></tr>${rows}</table>
<b>Round-trip at different thresholds</b>
<table><tr><th>Rule</th><th>USD</th><th>% vol</th></tr>${thr}</table>
<form method="get"><b>Run again</b>
<div class="muted">Trending rank (1–20)</div><input name="rank" inputmode="numeric" value="${r.params.rank}">
<div class="muted">…or a pool address (overrides rank)</div><input name="pool" value="">
<div class="muted">Max pages of 300 trades (1–30)</div><input name="maxPages" inputmode="numeric" value="${r.params.maxPages}">
<div class="muted">Min buys AND sells per wallet for round-trip</div><input name="minSide" inputmode="numeric" value="${r.params.minSide}">
<button>Run</button></form>
<div class="muted">Round-trip volume is a wash signal, not proof of fraud. Bots spread over many wallets are undercounted, so real volume is a lower bound. <a href="?${new URLSearchParams({ ...r.params, format: "json" })}">Raw JSON</a> · took ${r.fetch.ms} ms</div>
<p class="muted">Powered by <a href="https://www.coingecko.com/en/api?utm_source=realvol&utm_medium=referral">CoinGecko API</a></p>
</body></html>`;
}

module.exports = async (req, res) => {
  const started = Date.now();
  const q = req.query || {};
  const asJson = q.format === "json";
  try {
    if (!process.env.COINGECKO_API_KEY) {
      return res.status(500).json({ error: "COINGECKO_API_KEY is not set. Add it in Vercel → Settings → Environment Variables, then redeploy." });
    }
    const params = { rank: clampInt(q.rank, 1, 20, 1), maxPages: clampInt(q.maxPages, 1, 30, 10), minSide: clampInt(q.minSide, 1, 100, 5) };

    let pool;
    let poolAddr = q.pool ? String(q.pool).trim() : "";
    if (poolAddr) {
      if (!B58.test(poolAddr)) return res.status(400).json({ error: "pool must be a Solana pool address" });
      pool = poolSummary((await cg(`/onchain/networks/${NET}/pools/${poolAddr}`)).data);
      params.pool = poolAddr;
    } else {
      const list = (await cg(`/onchain/networks/${NET}/trending_pools`, { duration: "24h", page: 1 })).data || [];
      if (!list.length) throw new Error("trending_pools returned no pools");
      const i = Math.min(params.rank, list.length);
      pool = { ...poolSummary(list[i - 1]), trendingRank: i };
      poolAddr = pool.address;
    }

    const trades = [];
    const seen = new Set();
    let cursor = null, pages = 0, complete = false;
    while (pages < params.maxPages) {
      const r = await cg(`/onchain/networks/${NET}/pools/${poolAddr}/trades`, {
        trading_period: "1d", include_anomalous: true, per_page: 300, cursor: cursor || undefined,
      });
      pages++;
      const data = r.data || [];
      for (const d of data) if (!seen.has(d.id)) { seen.add(d.id); trades.push(d.attributes || {}); }
      cursor = r.meta && r.meta.next_cursor;
      if (!cursor || !data.length) { complete = true; break; }
    }

    const metrics = analyse(trades, params.minSide);
    const result = {
      pool, params,
      fetch: { pages, complete, ms: Date.now() - started },
      coveragePct: pct(metrics.analysedVolumeUsd, pool.reportedVolume24hUsd),
      metrics,
      attribution: "Powered by CoinGecko API",
    };

    res.setHeader("Cache-Control", "s-maxage=600, stale-while-revalidate=300");
    if (asJson) return res.status(200).json(result);
    res.setHeader("Content-Type", "text/html; charset=utf-8");
    return res.status(200).send(renderHtml(result));
  } catch (e) {
    return res.status(502).json({ error: String(e.message || e) });
  }
};
