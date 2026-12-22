// GET /api/xray?address=<Solana token or pool> → one pool's last 24 hours, split into four buckets.
// Options: minSide (buys and sells a wallet needs to count as round-trip) and budget (pages of
// trades to read).
import { LoadingCache } from "../lib/cache.js";
import { isSolanaAddress } from "../lib/coingecko.js";
import { CACHE, RULES, SAMPLING } from "../lib/config.js";
import { cacheFor, endpoint, fetchOwnApi, HttpError, queryInt, queryText } from "../lib/http.js";
import { buildXray } from "../lib/xray.js";

const cache = new LoadingCache({ ttlSeconds: CACHE.xray.fresh });

export default endpoint(async (req, res) => {
  const address = queryText(req, "address");
  if (!isSolanaAddress(address)) throw new HttpError(400, "Paste a Solana token or pool address.");
  const minSide = queryInt(req, "minSide", { min: 1, max: 100, fallback: RULES.minSide });
  const pageBudget = queryInt(req, "budget", { min: 12, max: 90, fallback: SAMPLING.xrayPages });

  const key = [address, minSide, pageBudget].join("|");
  const xray = await cache.get(key, () =>
    buildXray(address, { minSide, pageBudget, arbitrageLookup: findArbitrageWallets(req) }),
  );

  // Without the arbitrage check a pool can look worse than it is, so that version isn't kept long.
  const isChecked = xray.arbitrageCheck === "applied";
  if (!isChecked) cache.delete(key);
  cacheFor(res, isChecked ? CACHE.xray : CACHE.uncheckedXray);
  res.status(200).json(xray);
});

/** The leaderboard's arbitrage-like wallets, or null if it can't answer within a few seconds. */
async function findArbitrageWallets(req) {
  try {
    const board = await fetchOwnApi(req, "/api/leaderboard", { timeoutMs: 6000 });
    return new Map(board.arbitrageWallets.map(({ address, pools }) => [address, pools]));
  } catch {
    return null;
  }
}
