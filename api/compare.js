// Diagnostic: GET /api/compare?pool=<address>&hours=2
// Compares the last N hours of trades from /trades (trading_period=1d) with /trades/range,
// to check whether the two endpoints return the same trades.
const { cg, NET, B58 } = require("../lib/coingecko");

const isoMinute = (ms) => new Date(ms).toISOString().slice(0, 16);
function stats(list) {
  const v = list.map((t) => Number(t.attributes.volume_in_usd) || 0).sort((a, b) => a - b);
  const sum = v.reduce((s, x) => s + x, 0);
  return { trades: v.length, volumeUsd: Math.round(sum), minUsd: v[0] ?? null, medianUsd: v.length ? v[Math.floor(v.length / 2)] : null,
    under1Usd: v.filter((x) => x < 1).length, under10Usd: v.filter((x) => x < 10).length };
}

module.exports = async (req, res) => {
  const pool = String((req.query || {}).pool || "").trim();
  const hours = Math.min(4, Math.max(1, parseInt((req.query || {}).hours, 10) || 2));
  if (!B58.test(pool)) return res.status(400).json({ error: "pool must be a Solana pool address" });
  try {
    const end = Date.now() - 60000, start = end - hours * 3600000;
    const a = []; let cursor, pages = 0;
    while (pages < 15) {
      const r = await cg(`/onchain/networks/${NET}/pools/${pool}/trades`, { trading_period: "1d", include_anomalous: true, per_page: 300, cursor });
      pages++;
      const data = r.data || [];
      a.push(...data.filter((d) => { const t = Date.parse(d.attributes.block_timestamp); return t >= start && t <= end; }));
      const oldest = Math.min(...data.map((d) => Date.parse(d.attributes.block_timestamp)));
      cursor = r.meta && r.meta.next_cursor;
      if (!cursor || !data.length || oldest < start) break;
    }
    const b = []; let c2, p2 = 0;
    while (p2 < 15) {
      const r = await cg(`/onchain/networks/${NET}/pools/${pool}/trades/range`, { from: isoMinute(start), to: isoMinute(end), include_anomalous: true, per_page: 300, cursor: c2 });
      p2++;
      b.push(...(r.data || []));
      c2 = r.meta && r.meta.next_cursor;
      if (!c2 || !(r.data || []).length) break;
    }
    const idsA = new Set(a.map((d) => d.id)), idsB = new Set(b.map((d) => d.id));
    const onlyA = a.filter((d) => !idsB.has(d.id)), onlyB = b.filter((d) => !idsA.has(d.id));
    res.setHeader("Cache-Control", "no-store");
    return res.status(200).json({
      window: { from: new Date(start).toISOString(), to: new Date(end).toISOString() },
      tradesEndpoint: { pages, ...stats(a) },
      rangeEndpoint: { pages: p2, ...stats(b), firstTs: b[0] && b[0].attributes.block_timestamp, lastTs: b.length ? b[b.length - 1].attributes.block_timestamp : null },
      onlyInTradesEndpoint: { ...stats(onlyA), examples: onlyA.slice(0, 3).map((d) => ({ id: d.id, usd: d.attributes.volume_in_usd, kind: d.attributes.kind, ts: d.attributes.block_timestamp })) },
      onlyInRangeEndpoint: stats(onlyB),
    });
  } catch (e) { return res.status(502).json({ error: String(e.message || e) }); }
};
