// GET /api/trending → Solana trending pools (rank, name, address, reported 24h volume, liquidity)
const { trendingPools } = require("../lib/coingecko");

module.exports = async (req, res) => {
  try {
    const pools = await trendingPools();
    res.setHeader("Cache-Control", "s-maxage=600, stale-while-revalidate=300");
    return res.status(200).json({ pools, generatedAt: new Date().toISOString(), attribution: "Powered by CoinGecko API" });
  } catch (e) {
    return res.status(502).json({ error: String(e.message || e) });
  }
};
