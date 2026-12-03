// Samples a pool's last-24h trades across evenly spaced time windows, fetched in parallel,
// using /pools/{pool}/trades/range (Analyst plan). Quiet pools are covered fully;
// busy pools get the same number of trades from every part of the day.
const { cg, NET } = require("./coingecko");

const isoMinute = (ms) => new Date(ms).toISOString().slice(0, 16); // YYYY-MM-DDTHH:MM (UTC)

async function fetchPage(w, pool) {
  const r = await cg(`/onchain/networks/${NET}/pools/${pool}/trades/range`, {
    from: isoMinute(w.fromMs), to: isoMinute(w.toMs), per_page: 300, include_anomalous: true, cursor: w.cursor,
  });
  w.pages++;
  const data = r.data || [];
  w.trades.push(...data);
  w.cursor = r.meta && r.meta.next_cursor;
  if (!w.cursor || !data.length) w.complete = true;
}

// Reads every window in parallel, one page per round. Windows that finish early free up
// their share of the page budget for the busy windows, so a pool whose trading is bunched
// into a few hours still gets read in full.
async function readRounds(ws, pool, pageBudget, maxRounds) {
  let used = 0;
  for (let round = 0; round < maxRounds; round++) {
    const open = ws.filter((w) => !w.complete);
    if (!open.length || used >= pageBudget) break;
    const batch = open.slice(0, pageBudget - used);
    await Promise.all(batch.map((w) => fetchPage(w, pool)));
    used += batch.length;
  }
  return used;
}

function collect(state, apiCalls) {
  const { ws, start, end } = state;
  const seen = new Set();
  const trades = [];
  for (const w of ws) for (const d of w.trades) {
    const a = d.attributes || {};
    const ts = Date.parse(a.block_timestamp);
    if (seen.has(d.id) || (Number.isFinite(ts) && (ts < start - 60000 || ts > end + 60000))) continue;
    seen.add(d.id);
    trades.push(a);
  }
  const result = {
    trades,
    windows: ws.map((w) => ({ from: new Date(w.fromMs).toISOString(), to: new Date(w.toMs).toISOString(), pages: w.pages, complete: w.complete, trades: w.trades.length })),
    apiCalls,
    allWindowsComplete: ws.every((w) => w.complete),
  };
  Object.defineProperty(result, "state", { value: state, enumerable: false }); // kept for topUp, never serialised
  return result;
}

async function sampleTrades(pool, { windows = 12, pageBudget = 60, maxRounds = 12, hours = 24 } = {}) {
  const end = Date.now() - 60 * 1000;
  const start = end - hours * 3600 * 1000;
  const span = (end - start) / windows;
  const ws = Array.from({ length: windows }, (_, i) => ({
    fromMs: start + i * span, toMs: start + (i + 1) * span, cursor: undefined, pages: 0, complete: false, trades: [],
  }));
  const used = await readRounds(ws, pool, pageBudget, maxRounds);
  return collect({ pool, ws, start, end }, used);
}

// Continues an earlier sample (same time windows, same cursors) until it has used
// `pageBudget` pages in total. Pages already read are not fetched again.
async function topUp(sample, { pageBudget = 60, maxRounds = 12 } = {}) {
  const st = sample.state;
  if (!st || sample.allWindowsComplete || sample.apiCalls >= pageBudget) return sample;
  const used = await readRounds(st.ws, st.pool, pageBudget - sample.apiCalls, maxRounds);
  return collect(st, sample.apiCalls + used);
}

module.exports = { sampleTrades, topUp };
