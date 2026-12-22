// GET /api/trending → Solana's trending pools as CoinGecko lists them, with nothing worked out yet.
import { getTrendingPools } from "../lib/coingecko.js";
import { ATTRIBUTION, CACHE } from "../lib/config.js";
import { cacheFor, endpoint } from "../lib/http.js";

export default endpoint(async (req, res) => {
  const pools = await getTrendingPools();
  cacheFor(res, CACHE.trending);
  res.status(200).json({
    pools,
    generatedAt: new Date().toISOString(),
    attribution: ATTRIBUTION,
  });
});
