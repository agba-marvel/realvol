// Splits analysed USD volume into four non-overlapping buckets:
//   flagged       – trades CoinGecko marks is_anomalous
//   roundTrip     – per wallet with minSide+ buys AND minSide+ sells (non-flagged trades only): 2 × min(buyUsd, sellUsd)
//   concentrated  – the rest of the top-N wallets' volume
//   organic       – everything else
// Real volume (lower-bound estimate) = total − roundTrip − flagged.
const pct = (a, b) => (b > 0 ? +((100 * a) / b).toFixed(1) : 0);

function analyse(trades, { minSide = 5, topN = 5, arbitrage = null } = {}) {
  // arbitrage: Map(address -> number of trending pools it round-trips in). Those wallets are not counted as round-trip.
  let total = 0, flagged = 0, flaggedTrades = 0;
  const wallets = new Map();
  for (const t of trades) {
    const v = Number(t.volume_in_usd) || 0;
    const anom = t.is_anomalous === true;
    total += v;
    if (anom) { flagged += v; flaggedTrades++; }
    const addr = t.tx_from_address || "unknown";
    let w = wallets.get(addr);
    if (!w) { w = { address: addr, trades: 0, usd: 0, buys: 0, sells: 0, buyUsd: 0, sellUsd: 0, cUsd: 0, cBuys: 0, cSells: 0, cBuyUsd: 0, cSellUsd: 0 }; wallets.set(addr, w); }
    w.trades++; w.usd += v;
    if (!anom) w.cUsd += v;
    if (t.kind === "buy") { w.buys++; w.buyUsd += v; if (!anom) { w.cBuys++; w.cBuyUsd += v; } }
    else if (t.kind === "sell") { w.sells++; w.sellUsd += v; if (!anom) { w.cSells++; w.cSellUsd += v; } }
  }

  const list = [...wallets.values()];
  const isArb = (w) => !!(arbitrage && arbitrage.has(w.address));
  const rtOf = (w, k) => (!isArb(w) && w.cBuys >= k && w.cSells >= k ? 2 * Math.min(w.cBuyUsd, w.cSellUsd) : 0);
  const rawRtOf = (w, k) => (w.cBuys >= k && w.cSells >= k ? 2 * Math.min(w.cBuyUsd, w.cSellUsd) : 0);
  let roundTrip = 0, roundTripWallets = 0;
  for (const w of list) { w.roundTripUsd = rtOf(w, minSide); roundTrip += w.roundTripUsd; if (w.roundTripUsd > 0) roundTripWallets++; }

  list.sort((a, b) => b.usd - a.usd);
  const top = list.filter((w) => !isArb(w)).slice(0, topN); // arbitrage-like wallets aren't 'few hands holding the token'
  const concentrated = top.reduce((s, w) => s + Math.max(0, w.cUsd - w.roundTripUsd), 0);
  const topShare = top.reduce((s, w) => s + w.usd, 0);
  const organic = Math.max(0, total - flagged - roundTrip - concentrated);
  const real = Math.max(0, total - roundTrip - flagged);

  const byThreshold = [1, 3, 5, 10, 20].map((k) => {
    const r = list.reduce((s, w) => s + rtOf(w, k), 0);
    return { minSide: k, usd: Math.round(r), pct: pct(r, total) };
  });

  let arbUsd = 0, arbWallets = 0;
  for (const w of list) if (isArb(w)) { arbUsd += w.usd; arbWallets++; }
  const label = (w) => {
    if (isArb(w)) return "arbitrage-like";
    if (w.roundTripUsd > 0 && w.roundTripUsd >= 0.5 * w.cUsd) return "round-trip";
    if (w.sells >= 10 && w.buys === 0) return "one-sided seller";
    if (w.buys >= 10 && w.sells === 0) return "one-sided buyer";
    return "";
  };

  return {
    tradesAnalysed: trades.length,
    uniqueWallets: list.length,
    totalUsd: Math.round(total),
    buckets: {
      organic: { usd: Math.round(organic), pct: pct(organic, total) },
      concentrated: { usd: Math.round(concentrated), pct: pct(concentrated, total) },
      roundTrip: { usd: Math.round(roundTrip), pct: pct(roundTrip, total), wallets: roundTripWallets },
      flagged: { usd: Math.round(flagged), pct: pct(flagged, total), trades: flaggedTrades },
    },
    realVolume: { usd: Math.round(real), pct: pct(real, total) },
    concentration: { topN, topSharePct: pct(topShare, total), top1Pct: pct(top[0] ? top[0].usd : 0, total) },
    arbitrage: { usd: Math.round(arbUsd), pct: pct(arbUsd, total), wallets: arbWallets },
    rules: { minSide, topN },
    byThreshold,
    roundTripList: list.map((w) => ({ address: w.address, usd: Math.round(rawRtOf(w, minSide)) })).filter((w) => w.usd > 0),
    topWallets: list.slice(0, 10).map((w) => ({
      address: w.address, trades: w.trades, buys: w.buys, sells: w.sells,
      volumeUsd: Math.round(w.usd), sharePct: pct(w.usd, total), roundTripUsd: Math.round(w.roundTripUsd), label: label(w), arbitragePools: isArb(w) ? arbitrage.get(w.address) : 0,
    })),
  };
}

module.exports = { analyse, pct };
