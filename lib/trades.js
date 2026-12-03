// Samples a pool's last-24h trades across evenly spaced time windows, fetched in parallel,
// using /pools/{pool}/trades/range (Analyst plan). Quiet pools are covered fully;
// busy pools get the same number of trades from every part of the day.
const { cg, NET } = require("./coingecko");

const isoMinute = (ms) => new Date(ms).toISOString().slice(0, 16); // YYYY-MM-DDTHH:MM (UTC)

async function fetchWindow(pool, fromMs, toMs, maxPages) {
  const out = [];
  let cursor, pages = 0, complete = false;
  while (pages < maxPages) {
    const r = await cg(`/onchain/networks/${NET}/pools/${pool}/trades/range`, {
      from: isoMinute(fromMs), to: isoMinute(toMs), per_page: 300, include_anomalous: true, cursor,
    });
    pages++;
    const data = r.data || [];
    for (const d of data) out.push(d);
    cursor = r.meta && r.meta.next_cursor;
    if (!cursor || !data.length) { complete = true; break; }
  }
  return { from: new Date(fromMs).toISOString(), to: new Date(toMs).toISOString(), pages, complete, trades: out };
}

async function sampleTrades(pool, { windows = 12, pagesPerWindow = 2, hours = 24 } = {}) {
  const end = Date.now() - 60 * 1000;
  const start = end - hours * 3600 * 1000;
  const span = (end - start) / windows;
  const results = await Promise.all(
    Array.from({ length: windows }, (_, i) => fetchWindow(pool, start + i * span, start + (i + 1) * span, pagesPerWindow))
  );
  const seen = new Set();
  const trades = [];
  for (const w of results) for (const d of w.trades) {
    const a = d.attributes || {};
    const ts = Date.parse(a.block_timestamp);
    if (seen.has(d.id) || (Number.isFinite(ts) && (ts < start - 60000 || ts > end + 60000))) continue;
    seen.add(d.id);
    trades.push(a);
  }
  return {
    trades,
    windows: results.map((w) => ({ from: w.from, to: w.to, pages: w.pages, complete: w.complete, trades: w.trades.length })),
    apiCalls: results.reduce((s, w) => s + w.pages, 0),
    allWindowsComplete: results.every((w) => w.complete),
  };
}

module.exports = { sampleTrades };
