// GET /api/card            → today's report card (PNG, 1200×675)
// GET /api/card?address=…  → one token's X-ray card
import { ImageResponse } from "@vercel/og";
import { CARD_SIZE, dailyCard, loadFonts, tokenCard } from "../lib/card.js";
import { CACHE } from "../lib/config.js";
import { cacheFor, endpoint, fetchOwnApi, queryText } from "../lib/http.js";

const TIMEOUT = { timeoutMs: 50_000 };

export default endpoint(async (req, res) => {
  const address = queryText(req, "address");
  const card = address
    ? await makeTokenCard(req, address)
    : dailyCard(await fetchOwnApi(req, "/api/leaderboard", TIMEOUT));

  const image = new ImageResponse(card, { ...CARD_SIZE, fonts: loadFonts() });
  const png = Buffer.from(await image.arrayBuffer());
  cacheFor(res, CACHE.card);
  res.setHeader("Content-Type", "image/png");
  res.status(200).send(png);
});

async function makeTokenCard(req, address) {
  const [xray, board] = await Promise.all([
    fetchOwnApi(req, `/api/xray?address=${encodeURIComponent(address)}`, TIMEOUT),
    fetchOwnApi(req, "/api/leaderboard", TIMEOUT).catch(() => null), // only for the trending rank
  ]);
  const row = board?.pools.find((pool) => pool.address === xray.pool.address);
  return tokenCard(xray, row?.trendingRank);
}
