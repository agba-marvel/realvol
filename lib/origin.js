// Base URL of this deployment, for one function calling another (card → xray/leaderboard, xray → leaderboard).
// Uses https on Vercel and http on localhost, so `vercel dev` works too.
function origin(req) {
  const host = req.headers["x-forwarded-host"] || req.headers.host;
  const fwd = String(req.headers["x-forwarded-proto"] || "").split(",")[0].trim();
  const proto = fwd || (/^(localhost|127\.0\.0\.1)(:|$)/.test(host) ? "http" : "https");
  return `${proto}://${host}`;
}

module.exports = { origin };
