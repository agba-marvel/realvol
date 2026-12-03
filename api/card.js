// GET /api/card            → today's report card (PNG, 1200×675)
// GET /api/card?address=…  → one token's X-ray card
const { fonts, dailyCard, tokenCard } = require("../lib/card");

async function getJson(req, path) {
  const host = req.headers["x-forwarded-host"] || req.headers.host;
  const r = await fetch(`https://${host}${path}`, { signal: AbortSignal.timeout(50000) });
  const j = await r.json();
  if (!r.ok) throw new Error(j.error || `${path} failed`);
  return j;
}

module.exports = async (req, res) => {
  try {
    const { ImageResponse } = await import("@vercel/og");
    const address = String((req.query || {}).address || "").trim();
    let element;
    if (address) {
      const [x, board] = await Promise.all([
        getJson(req, "/api/xray?address=" + encodeURIComponent(address)),
        getJson(req, "/api/leaderboard").catch(() => null),
      ]);
      const row = board && board.pools.find((r) => r.address === x.pool.address);
      element = tokenCard(x, row && row.trendingRank);
    } else {
      element = dailyCard(await getJson(req, "/api/leaderboard"));
    }
    const img = new ImageResponse(element, { width: 1200, height: 675, fonts: fonts() });
    const buf = Buffer.from(await img.arrayBuffer());
    res.setHeader("Content-Type", "image/png");
    res.setHeader("Cache-Control", "s-maxage=1200, stale-while-revalidate=1800");
    return res.status(200).send(buf);
  } catch (e) {
    return res.status(502).json({ error: String(e.message || e) });
  }
};
