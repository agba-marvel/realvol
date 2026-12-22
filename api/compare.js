// Diagnostic: GET /api/compare?pool=<address>&hours=2
// Reads a pool's last few hours from both of CoinGecko's trade endpoints and reports any trade that
// only one of them returns. This is how /trades/range was checked before RealVol relied on it.
import { getRecentTrades, getTradesInRange, isSolanaAddress } from "../lib/coingecko.js";
import { endpoint, HttpError, queryInt, queryText } from "../lib/http.js";
import { sum } from "../lib/metrics.js";
import { readPages } from "../lib/trades.js";

const MAX_PAGES = 15;

export default endpoint(async (req, res) => {
  const pool = queryText(req, "pool");
  if (!isSolanaAddress(pool)) throw new HttpError(400, "pool must be a Solana pool address");
  const hours = queryInt(req, "hours", { min: 1, max: 4, fallback: 2 });
  const toMs = Date.now() - 60_000;
  const fromMs = toMs - hours * 3_600_000;

  // /trades has no time filter and lists the newest first, so read back until it's past the start.
  const recent = await readPages((cursor) => getRecentTrades(pool, { cursor }), {
    maxPages: MAX_PAGES,
    isEnough: (page) => page.trades.some((trade) => timeOf(trade) < fromMs),
  });
  const range = await readPages((cursor) => getTradesInRange(pool, { fromMs, toMs, cursor }), {
    maxPages: MAX_PAGES,
  });
  const recentTrades = recent.trades.filter(
    (trade) => timeOf(trade) >= fromMs && timeOf(trade) <= toMs,
  );
  const onlyInRecent = missingFrom(range.trades, recentTrades);
  const onlyInRange = missingFrom(recentTrades, range.trades);

  res.setHeader("Cache-Control", "no-store");
  res.status(200).json({
    window: { from: new Date(fromMs).toISOString(), to: new Date(toMs).toISOString() },
    tradesEndpoint: { pages: recent.pages, ...describeTrades(recentTrades) },
    rangeEndpoint: {
      pages: range.pages,
      ...describeTrades(range.trades),
      firstTs: range.trades[0]?.timestamp,
      lastTs: range.trades.at(-1)?.timestamp ?? null,
    },
    onlyInTradesEndpoint: {
      ...describeTrades(onlyInRecent),
      examples: onlyInRecent
        .slice(0, 3)
        .map(({ id, usd, side, timestamp }) => ({ id, usd, kind: side, ts: timestamp })),
    },
    onlyInRangeEndpoint: describeTrades(onlyInRange),
  });
});

const timeOf = (trade) => Date.parse(trade.timestamp);

/** The trades in `candidates` that `trades` doesn't have. */
function missingFrom(trades, candidates) {
  const ids = new Set(trades.map((trade) => trade.id));
  return candidates.filter((trade) => !ids.has(trade.id));
}

function describeTrades(trades) {
  const sizes = trades.map((trade) => trade.usd).sort((a, b) => a - b);
  return {
    trades: sizes.length,
    volumeUsd: Math.round(sum(sizes, (usd) => usd)),
    minUsd: sizes[0] ?? null,
    medianUsd: sizes[Math.floor(sizes.length / 2)] ?? null,
    under1Usd: sizes.filter((usd) => usd < 1).length,
    under10Usd: sizes.filter((usd) => usd < 10).length,
  };
}
