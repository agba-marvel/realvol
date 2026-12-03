// GET /api/leaderboard → Solana trending pools re-ranked by estimated real volume.
const { buildLeaderboard } = require("../lib/leaderboard");

let cached = null;
const TTL = 20 * 60 * 1000;

module.exports = async (req, res) => {
  try {
    if (!cached || Date.now() - cached.at > TTL) cached = { at: Date.now(), body: await buildLeaderboard() };
    res.setHeader("Cache-Control", "s-maxage=1200, stale-while-revalidate=1800");
    return res.status(200).json(cached.body);
  } catch (e) {
    return res.status(502).json({ error: String(e.message || e) });
  }
};
