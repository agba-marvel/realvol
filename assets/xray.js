// The Volume X-ray report for one pool: what it claims, what looks real, and who is behind it.
import {
  displayName,
  plural,
  realnessLevel,
  ROUND_TRIP_HEADLINE_PCT,
  usd,
  usdShort,
} from "../shared/format.js";
import { shareButton } from "./share.js";
import {
  attribution,
  BUCKETS,
  clockTime,
  countUp,
  el,
  externalLink,
  shortAddress,
  walletLink,
} from "./ui.js";

/** What's on screen while the trades are being read. */
export const loadingReport = () =>
  el(
    "div",
    { class: "report" },
    el(
      "p",
      { class: "report-details" },
      "Reading the last 24 hours of trades in 12 slices. Busy tokens take up to 20 seconds.",
    ),
    el("div", { class: "scan loading" }),
  );

export function renderXray(xray) {
  const { pool, metrics } = xray;
  const realPct = metrics.realVolume.pct;
  return el(
    "article",
    { class: "report" },
    el("h1", { class: "report-title" }, pool.name || "Pool"),
    details(xray),
    claim(pool, realPct),
    scan(metrics.buckets),
    el("p", { class: "verdict" }, verdict(metrics)),
    shareButton("Share this X-ray", {
      cardPath: `/api/card?address=${encodeURIComponent(pool.address)}`,
      text: `${displayName(pool.name)}: ${realPct}% of its 24h volume looks real.`,
      link: `https://realvol.vercel.app/?address=${pool.address}`,
    }),
    el("div", { class: "buckets" }, explainBuckets(metrics).map(bucketRow)),
    el("h2", {}, "Who's trading"),
    el(
      "p",
      { class: "section-note" },
      "The ten busiest wallets. A bar that's half green, half red means the wallet bought and sold in equal measure.",
    ),
    metrics.topWallets.map(walletRow),
    method(xray),
  );
}

function details({ input, pool }) {
  const poolCount = input.otherPools + 1;
  const whichPool = poolCount > 1 ? `Busiest of this token's ${poolCount} pools. ` : null;
  return el(
    "p",
    { class: "report-details" },
    el("span", { id: "trending-rank" }), // app.js fills this in if the pool is trending
    whichPool,
    "Pool ",
    externalLink(
      `https://www.geckoterminal.com/solana/pools/${pool.address}`,
      shortAddress(pool.address),
    ),
    `, ${usdShort(pool.liquidityUsd)} liquidity.`,
  );
}

/** The reported volume, struck through, and the part of it that looks real. */
function claim(pool, realPct) {
  const realVolume = el("div", { class: `real-volume ${realnessLevel(realPct)}` });
  countUp(realVolume, (pool.reportedVolume24hUsd * realPct) / 100, (n) => `≈ ${usdShort(n)}`);
  return el(
    "div",
    { class: "claim" },
    el(
      "div",
      { class: "reported" },
      "Reported 24h volume ",
      el("s", {}, usdShort(pool.reportedVolume24hUsd)),
    ),
    realVolume,
    el("p", { class: "real-share" }, `looks real. That's ${realPct}% of the volume.`),
  );
}

function scan(buckets) {
  const inWords = BUCKETS.map(({ key, label }) => `${label} ${buckets[key].pct}%`).join(", ");
  return el(
    "div",
    { class: "scan", role: "img", "aria-label": inWords },
    BUCKETS.map(({ key, color }, index) =>
      el("span", {
        style: `width: ${buckets[key].pct}%; background: ${color}; --stagger: ${index * 0.08}s`,
      }),
    ),
  );
}

function verdict({ buckets, concentration }) {
  const { roundTrip } = buckets;
  if (roundTrip.pct >= ROUND_TRIP_HEADLINE_PCT) {
    return `${plural(roundTrip.wallets, "wallet")} kept buying and selling the same token, and ${roundTrip.pct}% of the volume went in and came straight back out.`;
  }
  if (concentration.topSharePct >= 40) {
    return `Five wallets did ${concentration.topSharePct}% of all the trading. Few hands, not a crowd.`;
  }
  if (roundTrip.pct >= 10) {
    return `Mostly real, but ${roundTrip.pct}% of the volume is wallets trading back and forth.`;
  }
  return "Most of this volume comes from many different wallets. It looks like a real crowd.";
}

/** Adds to each bucket its share, a one-line summary, and how it's worked out. */
function explainBuckets({ buckets, concentration, rules }) {
  const text = {
    organic: {
      summary: `${usd(buckets.organic.usd)} from everyone else`,
      explanation:
        "Volume that isn't flagged, isn't round-trip, and doesn't come from the five busiest wallets.",
    },
    concentrated: {
      summary: "the five busiest wallets' remaining trades",
      explanation: `Still real trading, but it comes from a handful of wallets. The five busiest did ${concentration.topSharePct}% of all volume, and the busiest one alone did ${concentration.top1Pct}%.`,
    },
    roundTrip: {
      summary: `${plural(buckets.roundTrip.wallets, "wallet")} trading back and forth`,
      explanation: `For every wallet with at least ${rules.minSide} buys and ${rules.minSide} sells, we count twice the smaller of what it bought and what it sold: money that went in and came straight back out. Flagged trades are left out here so nothing is counted twice.`,
    },
    flagged: {
      summary: `${plural(buckets.flagged.trades, "trade")} CoinGecko marked as anomalous`,
      explanation:
        "Trades CoinGecko itself flags as anomalous, for example an irregular price impact or USD size.",
    },
  };
  return BUCKETS.map(({ key, label, color }) => ({
    label,
    color,
    pct: buckets[key].pct,
    ...text[key],
  }));
}

function bucketRow({ label, color, pct, summary, explanation }) {
  const share = el("span", { class: "bucket-share" });
  countUp(share, pct, (n) => `${Math.round(n * 10) / 10}%`, 900);
  return el(
    "details",
    { class: "bucket" },
    el(
      "summary",
      {},
      el("span", { class: "bucket-swatch", style: `background: ${color}` }),
      el("span", { class: "bucket-name" }, label, el("small", {}, summary)),
      share,
    ),
    el("p", {}, explanation),
  );
}

function walletRow({ address, label, arbitragePools, volumeUsd, sharePct, buys, sells }, index) {
  const buyPct = (100 * buys) / (buys + sells || 1);
  const sellPct = (100 * sells) / (buys + sells || 1);
  const stagger = `--stagger: ${index * 0.07}s`;
  return el(
    "div",
    { class: "wallet" },
    el("div", {}, walletLink(address), label ? walletTag(label, arbitragePools) : null),
    el(
      "div",
      { class: "wallet-volume" },
      usd(volumeUsd),
      el("small", {}, `${sharePct}% of volume`),
    ),
    el(
      "div",
      { class: "wallet-bar" },
      el("span", { style: `width: ${buyPct}%; background: var(--organic); ${stagger}` }),
      el("span", { style: `width: ${sellPct}%; background: var(--round-trip); ${stagger}` }),
    ),
    el(
      "div",
      { class: "wallet-counts" },
      el("span", {}, plural(buys, "buy")),
      el("span", {}, plural(sells, "sell")),
    ),
  );
}

function walletTag(label, arbitragePools) {
  if (label === "arbitrage-like") {
    return el("span", { class: "tag arbitrage" }, `arbitrage-like, ${arbitragePools} pools`);
  }
  return el("span", { class: `tag ${label === "round-trip" ? "round-trip" : "one-sided"}` }, label);
}

function method({ metrics, sample, generatedAt }) {
  const { arbitrage, totalUsd, tradesAnalysed, uniqueWallets } = metrics;
  const coverage = sample.allWindowsComplete
    ? "That's every trade in the period."
    : `${sample.windowsComplete} of ${sample.windows} slices were read in full; the busier ones were sampled, so the percentages are estimates.`;
  return el(
    "div",
    { class: "method" },
    el(
      "p",
      {},
      `Based on ${tradesAnalysed.toLocaleString()} trades from ${uniqueWallets.toLocaleString()} wallets, taken from ${sample.windows} two-hour slices of the last 24 hours. ${coverage}`,
    ),
    arbitrage.wallets
      ? el(
          "p",
          {},
          `${plural(arbitrage.wallets, "arbitrage-like wallet")} (${arbitrage.pct}% of volume) round-trip in 5 or more of today's trending pools. They aren't counted as round-trip here, because arbitrage keeps prices in line rather than faking demand.`,
        )
      : null,
    el(
      "p",
      {},
      `The sample holds ${usd(totalUsd)} of trading, ${sample.coveragePct}% of the reported 24h volume. The ≈ figure applies the sample's real share to the reported volume. Updated ${clockTime(generatedAt)}.`,
    ),
    attribution(),
  );
}
