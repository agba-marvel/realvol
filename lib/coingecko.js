// Minimal CoinGecko Pro API client. The key comes only from process.env.COINGECKO_API_KEY.
const BASE = "https://pro-api.coingecko.com/api/v3";
const NET = "solana";
const B58 = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

class CgError extends Error {
  constructor(message, status) { super(message); this.status = status; }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function cg(path, params = {}, attempt = 0) {
  if (!process.env.COINGECKO_API_KEY) throw new CgError("COINGECKO_API_KEY is not set in Vercel environment variables (then redeploy).", 500);
  const url = new URL(BASE + path);
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== null && v !== "") url.searchParams.set(k, String(v));
  const r = await fetch(url, { headers: { accept: "application/json", "x-cg-pro-api-key": process.env.COINGECKO_API_KEY } });
  if (r.status === 429 && attempt < 2) { await sleep(1000 * (attempt + 1)); return cg(path, params, attempt + 1); }
  const text = await r.text();
  if (!r.ok) throw new CgError(`CoinGecko ${r.status} on ${path.split("?")[0]}: ${text.slice(0, 200)}`, r.status);
  return JSON.parse(text);
}

function poolSummary(d) {
  const a = (d && d.attributes) || {};
  return {
    address: a.address,
    name: a.name,
    reportedVolume24hUsd: Number(a.volume_usd && a.volume_usd.h24) || 0,
    liquidityUsd: Number(a.reserve_in_usd) || 0,
    poolCreatedAt: a.pool_created_at || null,
    dex: (d && d.relationships && d.relationships.dex && d.relationships.dex.data && d.relationships.dex.data.id) || null,
  };
}

// Accepts a pool address or a token address; returns the pool to analyse.
async function resolvePool(address) {
  try {
    const p = await cg(`/onchain/networks/${NET}/pools/${address}`);
    if (p && p.data && p.data.attributes && p.data.attributes.address) return { pool: poolSummary(p.data), input: "pool" };
  } catch (e) {
    if (e.status !== 404) throw e;
  }
  const t = await cg(`/onchain/networks/${NET}/tokens/${address}/pools`, { page: 1 });
  const pools = (t.data || []).map(poolSummary).filter((p) => p.address);
  if (!pools.length) throw new CgError("No Solana pool or token found for that address.", 404);
  pools.sort((a, b) => b.reportedVolume24hUsd - a.reportedVolume24hUsd);
  return { pool: pools[0], input: "token", otherPools: pools.length - 1 };
}

async function trendingPools() {
  const t = await cg(`/onchain/networks/${NET}/trending_pools`, { duration: "24h", page: 1 });
  return (t.data || []).map((d, i) => ({ rank: i + 1, ...poolSummary(d) }));
}

module.exports = { cg, CgError, NET, B58, poolSummary, resolvePool, trendingPools };
