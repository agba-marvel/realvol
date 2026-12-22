import assert from "node:assert/strict";
import { test } from "node:test";
import card from "../api/card.js";
import leaderboard from "../api/leaderboard.js";
import trending from "../api/trending.js";
import xray from "../api/xray.js";
import { address, backAndForth, callApi, crowd, pool, useFakeCoinGecko } from "./fake-coingecko.js";

const reply = (body, status = 200) => new Response(JSON.stringify(body), { status });
const arbitrageList = (wallets) => (path) =>
  path === "/api/leaderboard" ? reply({ arbitrageWallets: wallets }) : null;

test("an X-ray splits one pool and leaves out the leaderboard's arbitrage wallets", async (t) => {
  const traded = [
    ...crowd("fan", 50, 10),
    ...backAndForth("arb", 9, 50),
    ...backAndForth("bot", 9, 10),
  ];
  useFakeCoinGecko(t, {
    pools: [pool("mix", traded)],
    respond: arbitrageList([{ address: address("arb"), pools: 6 }]),
  });
  const { status, headers, body } = await callApi(xray, { address: address("mix") });

  assert.equal(status, 200);
  assert.equal(headers["cache-control"], "s-maxage=900, stale-while-revalidate=600");
  assert.equal(body.arbitrageCheck, "applied");
  assert.equal(body.metrics.buckets.roundTrip.usd, 180);
  assert.equal(body.metrics.arbitrage.usd, 900);
});

test("an X-ray made without the arbitrage list is only kept for a minute", async (t) => {
  useFakeCoinGecko(t, {
    pools: [pool("fresh", crowd("fan", 5, 10))],
    respond: (path) => (path === "/api/leaderboard" ? reply({ error: "busy" }, 502) : null),
  });
  const { status, headers, body } = await callApi(xray, { address: address("fresh") });

  assert.equal(status, 200);
  assert.equal(body.arbitrageCheck, "unavailable");
  assert.equal(headers["cache-control"], "s-maxage=60, stale-while-revalidate=0");
});

test("a token is X-rayed through its busiest pool", async (t) => {
  const pools = [
    pool("small", crowd("a", 5, 10), { volume: 50 }),
    pool("large", crowd("b", 5, 10), { volume: 9000 }),
  ];
  useFakeCoinGecko(t, { tokens: { [address("coin")]: pools }, respond: arbitrageList([]) });
  const { body } = await callApi(xray, { address: address("coin") });

  assert.equal(body.pool.name, "large / SOL");
  assert.deepEqual(body.input, { address: address("coin"), type: "token", otherPools: 1 });
});

test("problems come back as a clear message, and are never cached", async (t) => {
  useFakeCoinGecko(t, { pools: [pool("dead", [])], respond: arbitrageList([]) });
  const errorFor = async (text) => {
    const { status, headers, body } = await callApi(xray, { address: text });
    assert.equal(headers["cache-control"], undefined);
    return [status, body.error];
  };
  assert.deepEqual(await errorFor("hello"), [400, "Paste a Solana token or pool address."]);
  assert.deepEqual(await errorFor(address("nobody")), [
    404,
    "No Solana pool or token found for that address.",
  ]);
  assert.deepEqual(await errorFor(address("dead")), [
    404,
    "dead / SOL has had no trades in the last 24 hours.",
  ]);
});

test("visitors who arrive together share one leaderboard build", async (t) => {
  const asked = useFakeCoinGecko(t, { pools: [pool("solo", crowd("fan", 5, 10))] });
  const [first, second] = await Promise.all([callApi(leaderboard), callApi(leaderboard)]);

  assert.equal(first.status, 200);
  assert.deepEqual(second.body, first.body);
  assert.equal(asked.length, 13); // the trending list once, and one page for each of 12 windows
});

test("a rate limit or a server error is tried again", { timeout: 10_000 }, async (t) => {
  const asked = useFakeCoinGecko(t, {
    pools: [pool("solo", [])],
    respond: (path, count) => (count < 3 ? reply({}, count === 1 ? 429 : 502) : null),
  });
  const { status, body } = await callApi(trending);

  assert.equal(status, 200);
  assert.equal(body.pools[0].name, "solo / SOL");
  assert.equal(asked.length, 3);
});

test("a share card is a PNG", async (t) => {
  const board = {
    summary: { pools: 20 },
    pools: [
      { name: "BOTS / SOL", buckets: { organic: 10, concentrated: 30, roundTrip: 60, flagged: 0 } },
    ],
    generatedAt: "2026-12-20T14:37:21.456Z",
  };
  const realFetch = globalThis.fetch; // the card renderer loads its own files with it
  t.mock.method(globalThis, "fetch", async (input, options) =>
    String(input).endsWith("/api/leaderboard") ? reply(board) : realFetch(input, options),
  );
  const { status, headers, body } = await callApi(card);

  assert.equal(status, 200);
  assert.equal(headers["content-type"], "image/png");
  assert.equal(body.subarray(1, 4).toString(), "PNG");
});
