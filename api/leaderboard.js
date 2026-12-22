// GET /api/leaderboard → Solana's trending pools, ranked by how much of their volume is real.
import { LoadingCache } from "../lib/cache.js";
import { CACHE } from "../lib/config.js";
import { cacheFor, endpoint } from "../lib/http.js";
import { buildLeaderboard } from "../lib/leaderboard.js";

const cache = new LoadingCache({ ttlSeconds: CACHE.leaderboard.fresh });

export default endpoint(async (req, res) => {
  const board = await cache.get("leaderboard", buildLeaderboard);
  cacheFor(res, CACHE.leaderboard);
  res.status(200).json(board);
});
