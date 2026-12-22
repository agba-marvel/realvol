// A stand-in for CoinGecko, so the tests run offline, need no key, and always see the same trades.

const HOUR_MS = 3_600_000;
let nextId = 1;

/**
 * A made-up Solana address that's readable in a failing test: address("bot") → "bot1111…"
 * To pass for a real one, a name can't contain 0, O, I or l.
 */
export const address = (name) => name.padEnd(44, "1");

/** `count` trades by one wallet, spread over the last 20 hours. */
export function trades(wallet, side, count, usd, { flagged = false, hoursAgo } = {}) {
  return Array.from({ length: count }, (_, index) => {
    const age = hoursAgo ?? 1 + (19 * index) / count;
    return {
      id: `trade-${nextId++}`,
      attributes: {
        tx_from_address: address(wallet),
        kind: side,
        volume_in_usd: String(usd),
        is_anomalous: flagged,
        block_timestamp: new Date(Date.now() - age * HOUR_MS).toISOString(),
      },
    };
  });
}

/** Equal buying and selling: `count` buys and `count` sells of `usd` each. */
export const backAndForth = (wallet, count, usd) => [
  ...trades(wallet, "buy", count, usd),
  ...trades(wallet, "sell", count, usd),
];

/** Many wallets that each buy once, spread over the last 20 hours. */
export const crowd = (name, count, usd) =>
  Array.from({ length: count }, (_, index) =>
    trades(`${name}x${index}x`, "buy", 1, usd, { hoursAgo: 1 + (19 * index) / count }),
  ).flat();

export const pool = (name, poolTrades, { dex = "raydium", volume } = {}) => ({
  address: address(name),
  name: `${name} / SOL`,
  dex,
  trades: poolTrades,
  volume: volume ?? poolTrades.reduce((sum, t) => sum + Number(t.attributes.volume_in_usd), 0),
});

const toRecord = ({ address: poolAddress, name, dex, volume }) => ({
  attributes: {
    address: poolAddress,
    name,
    volume_usd: { h24: String(volume) },
    reserve_in_usd: "50000",
  },
  relationships: { dex: { data: { id: dex } } },
});

const reply = (body, status = 200) => new Response(JSON.stringify(body), { status });

/**
 * Replaces fetch() for one test. `tokens` maps a token's address to its pools. `respond` can answer
 * any request itself, to fake a failure. Returns the paths that were asked for.
 */
export function useFakeCoinGecko(t, { pools = [], tokens = {}, respond = () => null } = {}) {
  const asked = [];
  t.mock.method(console, "error", () => {});
  process.env.COINGECKO_API_KEY = "test-key";
  t.mock.method(globalThis, "fetch", async (input) => {
    const url = new URL(input);
    const path = url.pathname.replace("/api/v3/onchain/networks/solana", "");
    asked.push(path);
    const special = respond(path, asked.length);
    if (special) return special;

    if (path === "/trending_pools") return reply({ data: pools.map(toRecord) });
    const [, kind, id, ...rest] = path.split("/");
    if (kind === "tokens") {
      return tokens[id] ? reply({ data: tokens[id].map(toRecord) }) : reply({}, 404);
    }
    const found = [...pools, ...Object.values(tokens).flat()].find((p) => p.address === id);
    if (kind !== "pools" || !found) return reply({}, 404);
    return rest.length
      ? tradePage(found.trades, url.searchParams)
      : reply({ data: toRecord(found) });
  });
  return asked;
}

function tradePage(poolTrades, query) {
  const from = Date.parse(`${query.get("from")}Z`);
  const to = Date.parse(`${query.get("to")}Z`) + 59_999; // CoinGecko includes the whole last minute
  const timeOf = ({ attributes }) => Date.parse(attributes.block_timestamp);
  const newestFirst = poolTrades
    .filter((trade) => timeOf(trade) >= from && timeOf(trade) <= to)
    .sort((a, b) => timeOf(b) - timeOf(a));
  const start = Number(query.get("cursor") ?? 0);
  const end = start + Number(query.get("per_page"));
  const meta = end < newestFirst.length ? { next_cursor: `${end}` } : {};
  return reply({ data: newestFirst.slice(start, end), meta });
}

/** Calls an /api function the way Vercel does, and returns what it sent. */
export async function callApi(handler, query = {}) {
  const sent = { headers: {} };
  const res = {
    setHeader: (name, value) => (sent.headers[name.toLowerCase()] = value),
    status: (status) => Object.assign(sent, { status }) && res,
    json: (body) => Object.assign(sent, { body }) && res,
    send: (body) => Object.assign(sent, { body }) && res,
  };
  await handler({ query, headers: { host: "realvol.test" } }, res);
  return sent;
}
