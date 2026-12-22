// Diagnostic: GET /api/datatest?rank=1  (or ?pool=<address>)
// The experiment RealVol started from: one pool's trades, read newest first instead of in windows,
// with every number laid out for checking by hand.
// Options: maxPages, minSide, and format=json for the raw numbers.
import { getPool, getRecentTrades, getTrendingPools, isSolanaAddress } from "../lib/coingecko.js";
import { ATTRIBUTION, CACHE, RULES } from "../lib/config.js";
import { cacheFor, endpoint, HttpError, queryInt, queryText } from "../lib/http.js";
import { groupByWallet, measureVolume, percent, roundTripUsd, sum } from "../lib/metrics.js";
import { readPages } from "../lib/trades.js";
import { usd } from "../shared/format.js";

export default endpoint(async (req, res) => {
  const startedAt = Date.now();
  const params = {
    rank: queryInt(req, "rank", { min: 1, max: 20, fallback: 1 }),
    maxPages: queryInt(req, "maxPages", { min: 1, max: 30, fallback: 10 }),
    minSide: queryInt(req, "minSide", { min: 1, max: 100, fallback: RULES.minSide }),
  };
  const address = queryText(req, "pool");
  if (address) params.pool = address;

  const pool = address ? await getPoolAt(address) : await getPoolAtRank(params.rank);
  const { trades, pages, complete } = await readPages(
    (cursor) => getRecentTrades(pool.address, { cursor }),
    { maxPages: params.maxPages },
  );
  const metrics = summarise(removeRepeats(trades), params.minSide);
  const result = {
    pool,
    params,
    fetch: { pages, complete, ms: Date.now() - startedAt },
    coveragePct: percent(metrics.analysedVolumeUsd, pool.reportedVolume24hUsd),
    metrics,
    attribution: ATTRIBUTION,
  };

  cacheFor(res, CACHE.datatest);
  if (queryText(req, "format") === "json") {
    res.status(200).json(result);
    return;
  }
  res.setHeader("Content-Type", "text/html; charset=utf-8");
  res.status(200).send(renderPage(result));
});

async function getPoolAt(address) {
  if (!isSolanaAddress(address)) throw new HttpError(400, "pool must be a Solana pool address");
  const pool = await getPool(address);
  if (!pool) throw new HttpError(404, "No Solana pool found at that address.");
  return pool;
}

async function getPoolAtRank(rank) {
  const pools = await getTrendingPools();
  if (!pools.length) throw new Error("trending_pools returned no pools");
  const { rank: trendingRank, ...pool } = pools[Math.min(rank, pools.length) - 1];
  return { ...pool, trendingRank };
}

/** New trades arriving between two pages push older ones along, so a trade can show up twice. */
const removeRepeats = (trades) => [...new Map(trades.map((trade) => [trade.id, trade])).values()];

function summarise(trades, minSide) {
  const ledger = groupByWallet(trades);
  const { wallets, totalUsd } = ledger;
  const { buckets, realVolume } = measureVolume(ledger, { minSide });
  const times = trades.map((trade) => Date.parse(trade.timestamp)).filter(Number.isFinite);
  const oldest = times.reduce((a, b) => Math.min(a, b), Infinity);
  const newest = times.reduce((a, b) => Math.max(a, b), -Infinity);
  const topShare = (count) =>
    percent(
      sum(wallets.slice(0, count), (w) => w.usd),
      totalUsd,
    );
  const roundTripAt = (threshold) => sum(wallets, (wallet) => roundTripUsd(wallet, threshold));

  return {
    tradesAnalysed: trades.length,
    uniqueWallets: wallets.length,
    analysedVolumeUsd: Math.round(totalUsd),
    hoursCovered: times.length ? Number(((newest - oldest) / 3_600_000).toFixed(2)) : 0,
    oldestTrade: times.length ? new Date(oldest).toISOString() : null,
    newestTrade: times.length ? new Date(newest).toISOString() : null,
    concentration: { top1Pct: topShare(1), top5Pct: topShare(5), top10Pct: topShare(10) },
    roundTrip: {
      minTradesEachSide: minSide,
      usd: buckets.roundTrip.usd,
      pctOfVolume: buckets.roundTrip.pct,
      byThreshold: Object.fromEntries(
        [1, 3, 5, 10, 20].map((threshold) => [
          `${threshold}+ buys & ${threshold}+ sells`,
          {
            usd: Math.round(roundTripAt(threshold)),
            pctOfVolume: percent(roundTripAt(threshold), totalUsd),
          },
        ]),
      ),
    },
    flagged: {
      usd: buckets.flagged.usd,
      pctOfVolume: buckets.flagged.pct,
      trades: buckets.flagged.trades,
    },
    realVolume: { usd: realVolume.usd, pctOfVolume: realVolume.pct },
    topWallets: wallets.slice(0, 10).map((wallet) => ({
      address: wallet.address,
      trades: wallet.trades,
      buys: wallet.buys,
      sells: wallet.sells,
      volumeUsd: Math.round(wallet.usd),
      shareOfVolumePct: percent(wallet.usd, totalUsd),
      roundTripUsd: Math.round(roundTripUsd(wallet, minSide)),
    })),
  };
}

const ENTITIES = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
const escapeHtml = (text) => String(text ?? "").replace(/[&<>"']/g, (char) => ENTITIES[char]);

const card = (label, value, note) =>
  `<div class="card"><div class="lbl">${escapeHtml(label)}</div><div class="big">${escapeHtml(value)}</div><div class="sub">${escapeHtml(note)}</div></div>`;

const tableRow = (cells) => `<tr>${cells.map((cell) => `<td>${cell}</td>`).join("")}</tr>`;

function walletRow(wallet, index) {
  const address = escapeHtml(wallet.address);
  const short = `${escapeHtml(wallet.address.slice(0, 4))}…${escapeHtml(wallet.address.slice(-4))}`;
  return tableRow([
    index + 1,
    `<a href="https://solscan.io/account/${address}">${short}</a>`,
    `${wallet.buys}/${wallet.sells}`,
    usd(wallet.volumeUsd),
    `${wallet.shareOfVolumePct}%`,
    usd(wallet.roundTripUsd),
  ]);
}

function renderPage({ pool, params, fetch, coveragePct, metrics }) {
  const { concentration, roundTrip, flagged, realVolume } = metrics;
  const address = escapeHtml(pool.address);
  const thresholds = Object.entries(roundTrip.byThreshold);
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
<h1>${escapeHtml(pool.name || "Pool")}</h1>
<div class="muted">${pool.trendingRank ? `Trending #${pool.trendingRank} on Solana · ` : ""}<a href="https://www.geckoterminal.com/solana/pools/${address}">${address}</a></div>
<div class="muted">Analysed ${metrics.tradesAnalysed.toLocaleString()} trades (${metrics.uniqueWallets.toLocaleString()} wallets) over ${metrics.hoursCovered}h · ${fetch.pages} page(s)${fetch.complete ? " · full 24h" : " · page cap hit"} · coverage ${coveragePct}% of reported 24h volume</div>
<div class="grid">
${card("Analysed volume", usd(metrics.analysedVolumeUsd), `Reported 24h: ${usd(pool.reportedVolume24hUsd)}`)}
${card("Top 5 wallets", `${concentration.top5Pct}%`, `Top 1: ${concentration.top1Pct}% · Top 10: ${concentration.top10Pct}%`)}
${card("Round-trip", `${roundTrip.pctOfVolume}%`, `${usd(roundTrip.usd)} · wallets with ${roundTrip.minTradesEachSide}+ buys & sells`)}
${card("Flagged by CoinGecko", `${flagged.pctOfVolume}%`, `${usd(flagged.usd)} · ${flagged.trades} trades`)}
${card("Real volume (at most)", `${realVolume.pctOfVolume}%`, `${usd(realVolume.usd)} = analysed − round-trip − flagged`)}
${card("Liquidity", usd(pool.liquidityUsd), pool.poolCreatedAt ? `Pool created ${pool.poolCreatedAt.slice(0, 10)}` : "")}
</div>
<b>Top 10 wallets by volume</b>
<table><tr><th>#</th><th>Wallet</th><th>B/S</th><th>Vol</th><th>Share</th><th>Round-trip</th></tr>${metrics.topWallets.map(walletRow).join("")}</table>
<b>Round-trip at different thresholds</b>
<table><tr><th>Rule</th><th>USD</th><th>% vol</th></tr>${thresholds.map(([rule, share]) => tableRow([escapeHtml(rule), usd(share.usd), `${share.pctOfVolume}%`])).join("")}</table>
<form method="get"><b>Run again</b>
<div class="muted">Trending rank (1–20)</div><input name="rank" inputmode="numeric" value="${params.rank}">
<div class="muted">…or a pool address (overrides rank)</div><input name="pool" value="">
<div class="muted">Max pages of 300 trades (1–30)</div><input name="maxPages" inputmode="numeric" value="${params.maxPages}">
<div class="muted">Min buys AND sells per wallet for round-trip</div><input name="minSide" inputmode="numeric" value="${params.minSide}">
<button>Run</button></form>
<div class="muted">Round-trip volume is a wash signal, not proof of fraud. Bots spread over many wallets are missed, so the round-trip share is a minimum and the real share is an upper bound. <a href="?${new URLSearchParams({ ...params, format: "json" })}">Raw JSON</a> · took ${fetch.ms} ms</div>
<p class="muted">Powered by <a href="https://www.coingecko.com/en/api?utm_source=realvol&utm_medium=referral">CoinGecko API</a></p>
</body></html>`;
}
