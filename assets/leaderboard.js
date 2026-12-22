// The home page: the day's headline, the trending pools ranked by how real their volume is, and the
// wallets that turn up in several pools at once.
import { displayName, usd, usdShort } from "../shared/format.js";
import { shareButton } from "./share.js";
import { attribution, BUCKETS, clockTime, el, onTap, walletLink, xrayLink } from "./ui.js";

const MULTI_POOL_WALLETS_SHOWN = 5;

/** `openXray` is called with a pool's address when it's tapped. */
export function renderLeaderboard(board, openXray) {
  const { pools, summary } = board;
  const { heavyRoundTrip, pools: poolCount } = summary;
  const nameOf = tellApart(pools);

  return el(
    "div",
    {},
    el(
      "p",
      { class: "headline" },
      `${heavyRoundTrip} of the top ${poolCount} trending Solana pools had at least a quarter of their volume going round-trip.`,
    ),
    el(
      "p",
      { class: "board-note" },
      describeDrop(summary.biggestDrop),
      "Tap any pool for its full X-ray.",
    ),
    shareButton("Share today's report card", {
      cardPath: "/api/card",
      text: `${heavyRoundTrip} of the top ${poolCount} trending Solana pools had a quarter or more of their volume going round-trip today.`,
      link: "https://realvol.vercel.app",
    }),
    pools.map((pool, index) =>
      onTap(
        el(
          "a",
          { class: "row", href: xrayLink(pool.address) },
          pool.error ? unreadPool(pool) : rankedPool(pool, nameOf(pool), index),
        ),
        () => openXray(pool.address),
      ),
    ),
    multiPoolSection(board),
    el(
      "p",
      { class: "board-footnote" },
      `Updated ${clockTime(board.generatedAt)}. Ranked by the share of each pool's volume that's real (not round-trip or flagged); ≈ dollars = reported 24h volume × that share. Busy pools are sampled, so open a pool's X-ray for the full read.`,
    ),
    attribution(),
  );
}

function describeDrop(pool) {
  if (!pool || pool.rankChange >= 0) return null;
  return `${displayName(pool.name)} is trending #${pool.trendingRank} but ranks #${pool.realRank} for real volume. `;
}

/**
 * Names pools so that no two rows read the same. When two share a name, the exchange tells them
 * apart, or the start of the pool's address if they're on the same exchange too.
 */
function tellApart(pools) {
  return ({ name, dex, address }) => {
    const namesakes = pools.filter((pool) => pool.name === name);
    if (namesakes.length === 1) return displayName(name);
    const isOnlyOneOnExchange = dex && namesakes.filter((pool) => pool.dex === dex).length === 1;
    const detail = isOnlyOneOnExchange ? exchangeName(dex) : `pool ${address.slice(0, 4)}`;
    return `${displayName(name)} (${detail})`;
  };
}

/** "raydium-clmm" → "Raydium Clmm" */
const exchangeName = (dex) =>
  dex.replace(/[-_]/g, " ").replace(/\b\w/g, (letter) => letter.toUpperCase());

const unreadPool = (pool) => [
  el("span", { class: "row-rank" }, "–"),
  el(
    "span",
    { class: "row-name" },
    pool.name,
    el("small", {}, "Couldn't read this pool's trades."),
  ),
];

function rankedPool(pool, name, index) {
  const { buckets, realPct } = pool;
  return [
    el("span", { class: "row-rank" }, pool.realRank),
    el("span", { class: "row-name" }, name, el("small", {}, trendingNote(pool))),
    el(
      "span",
      { class: "row-value" },
      `≈ ${usdShort(pool.realUsdEstimate)}`,
      el("small", {}, `${realPct}% real`),
    ),
    el(
      "span",
      { class: "row-bar" },
      BUCKETS.map(({ key, color }) =>
        el("span", {
          style: `width: ${buckets[key]}%; background: ${color}; --stagger: ${index * 0.04}s`,
        }),
      ),
    ),
  ];
}

/** "Trending #18 ↑15, 16.8% round-trip" */
function trendingNote({ trendingRank, rankChange, buckets }) {
  const roundTrip = `, ${buckets.roundTrip}% round-trip`;
  if (!rankChange) return [`Trending #${trendingRank}`, roundTrip];
  const movement =
    rankChange > 0
      ? el("span", { class: "moved-up" }, `↑${rankChange}`)
      : el("span", { class: "moved-down" }, `↓${-rankChange}`);
  return [`Trending #${trendingRank} `, movement, roundTrip];
}

function multiPoolSection({ multiPoolWallets: wallets, multiPoolWalletCount: total, rules }) {
  if (!wallets.length) return null;
  const shown = wallets.slice(0, MULTI_POOL_WALLETS_SHOWN);
  const names = (poolNames) => poolNames.map(displayName).join(", ");
  return el(
    "div",
    { class: "multi-pool" },
    el("h2", {}, "Same wallets, many pools"),
    el(
      "p",
      { class: "section-note" },
      `Wallets that traded back and forth in ${rules.multiPoolMinPools} or more of today's trending pools. A wallet doing this in ${rules.arbitrageMinPools}+ pools is most likely an arbitrage bot, so RealVol doesn't count it as round-trip. Check any of them on Solscan.`,
    ),
    shown.map((wallet) =>
      el(
        "div",
        { class: "multi-pool-wallet" },
        walletLink(wallet.address),
        ` traded back and forth in ${wallet.pools} pools (${usd(wallet.roundTripUsd)})`,
        wallet.arbitrageLike ? el("span", { class: "tag arbitrage" }, "arbitrage-like") : null,
        el("small", {}, names(wallet.poolNames)),
      ),
    ),
    total > MULTI_POOL_WALLETS_SHOWN
      ? el(
          "p",
          { class: "section-note multi-pool-more" },
          `Showing ${shown.length} of the ${total} wallets that did this in ${rules.multiPoolMinPools}+ pools today.`,
        )
      : null,
  );
}
