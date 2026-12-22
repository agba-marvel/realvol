// CoinGecko onchain API client. Every call RealVol makes goes through this file, so it doubles as
// the list of endpoints in use. The key comes from the environment and never leaves the server.

const API = "https://pro-api.coingecko.com/api/v3";
const SOLANA = "/onchain/networks/solana";
const SOLANA_ADDRESS = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/; // base58
const TRADES_PER_PAGE = 300; // the most CoinGecko returns at once

// All attempts together have to fit in the 60 seconds Vercel gives a function.
const MAX_ATTEMPTS = 3;
const RETRY_DELAY_MS = 1000;
const TIMEOUT_MS = 15_000;

class CoinGeckoError extends Error {
  constructor(message, { status, cause } = {}) {
    super(message, { cause });
    this.name = "CoinGeckoError";
    this.status = status;
  }
}

export const isSolanaAddress = (text) => SOLANA_ADDRESS.test(text);

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Sends one request, trying again when the problem looks temporary: rate limit, 5xx, no answer. */
async function send(url, headers) {
  for (let attempt = 1; ; attempt++) {
    const isLastAttempt = attempt === MAX_ATTEMPTS;
    try {
      const response = await fetch(url, { headers, signal: AbortSignal.timeout(TIMEOUT_MS) });
      const text = await response.text();
      const isTemporary = response.status === 429 || response.status >= 500;
      if (!isTemporary || isLastAttempt) return { ok: response.ok, status: response.status, text };
    } catch (cause) {
      if (isLastAttempt) {
        throw new CoinGeckoError("CoinGecko didn't answer. Try again in a minute.", { cause });
      }
    }
    await sleep(RETRY_DELAY_MS * attempt);
  }
}

async function request(path, params = {}) {
  const key = process.env.COINGECKO_API_KEY;
  if (!key) {
    throw new CoinGeckoError(
      "COINGECKO_API_KEY is not set in Vercel environment variables (then redeploy).",
    );
  }
  const url = new URL(API + path);
  for (const [name, value] of Object.entries(params)) {
    if (value !== undefined && value !== null) url.searchParams.set(name, String(value));
  }
  const { ok, status, text } = await send(url, {
    accept: "application/json",
    "x-cg-pro-api-key": key,
  });
  if (!ok) {
    throw new CoinGeckoError(`CoinGecko ${status} on ${path}: ${text.slice(0, 200)}`, { status });
  }
  return JSON.parse(text);
}

/** Like request(), but null when CoinGecko has nothing at that address. */
async function requestIfFound(path, params) {
  try {
    return await request(path, params);
  } catch (error) {
    if (error.status === 404) return null;
    throw error;
  }
}

function toPool(record) {
  const attributes = record?.attributes ?? {};
  return {
    address: attributes.address,
    name: attributes.name,
    reportedVolume24hUsd: Number(attributes.volume_usd?.h24) || 0,
    liquidityUsd: Number(attributes.reserve_in_usd) || 0,
    poolCreatedAt: attributes.pool_created_at || null,
    dex: record?.relationships?.dex?.data?.id || null,
  };
}

function toTrade({ id, attributes = {} }) {
  return {
    id,
    wallet: attributes.tx_from_address || "unknown",
    side: attributes.kind, // "buy" or "sell"
    usd: Number(attributes.volume_in_usd) || 0,
    flagged: attributes.is_anomalous === true,
    timestamp: attributes.block_timestamp,
  };
}

const toTradePage = (body) => ({
  trades: (body.data ?? []).map(toTrade),
  nextCursor: body.meta?.next_cursor || null,
});

/** Solana's trending pools, in trending order. */
export async function getTrendingPools() {
  const body = await request(`${SOLANA}/trending_pools`, { duration: "24h", page: 1 });
  return (body.data ?? []).map((record, index) => ({ rank: index + 1, ...toPool(record) }));
}

/** One pool, or null if the address isn't a pool. */
export async function getPool(address) {
  const body = await requestIfFound(`${SOLANA}/pools/${address}`);
  const pool = toPool(body?.data);
  return pool.address ? pool : null;
}

/** The pools a token trades in, or an empty list if the address isn't a token. */
export async function getTokenPools(address) {
  const body = await requestIfFound(`${SOLANA}/tokens/${address}/pools`, { page: 1 });
  return (body?.data ?? []).map(toPool).filter((pool) => pool.address);
}

/** One page of a pool's trades between two moments. CoinGecko takes whole minutes, in UTC. */
export async function getTradesInRange(poolAddress, { fromMs, toMs, cursor }) {
  const toMinute = (ms) => new Date(ms).toISOString().slice(0, 16);
  return toTradePage(
    await request(`${SOLANA}/pools/${poolAddress}/trades/range`, {
      from: toMinute(fromMs),
      to: toMinute(toMs),
      per_page: TRADES_PER_PAGE,
      include_anomalous: true,
      cursor,
    }),
  );
}

/** One page of a pool's last 24 hours of trades, newest first. Only the diagnostics use this. */
export async function getRecentTrades(poolAddress, { cursor } = {}) {
  return toTradePage(
    await request(`${SOLANA}/pools/${poolAddress}/trades`, {
      trading_period: "1d",
      include_anomalous: true,
      per_page: TRADES_PER_PAGE,
      cursor,
    }),
  );
}
