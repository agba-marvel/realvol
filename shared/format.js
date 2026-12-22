// Wording and formatting used by both the web page and the share cards, so a pool never reads one
// way on the site and another way on the image people post.

/** 1234.5 → "$1,235" */
export const usd = (amount) => `$${Math.round(amount || 0).toLocaleString("en-US")}`;

/** 4912345 → "$4.91M", 682300 → "$682K", 9500 → "$9,500" */
export function usdShort(amount) {
  if (amount >= 1e7) return `$${(amount / 1e6).toFixed(1)}M`;
  if (amount >= 999_500) return `$${(amount / 1e6).toFixed(2)}M`; // from here "K" would round to "$1000K"
  if (amount >= 1e4) return `$${Math.round(amount / 1e3)}K`;
  return usd(amount);
}

/** plural(1, "wallet") → "1 wallet", plural(40, "wallet") → "40 wallets" */
export const plural = (count, noun) => `${count} ${noun}${count === 1 ? "" : "s"}`;

/** "CATE / SOL" → "CATE". Other pairs, like "TRUMP / USDC", keep both sides. */
export const displayName = (poolName) => String(poolName || "").replace(/ \/ SOL$/, "");

/** How a real share is coloured: "good" is green, "mixed" is amber, "poor" is red. */
export function realnessLevel(realPct) {
  if (realPct >= 80) return "good";
  if (realPct >= 60) return "mixed";
  return "poor";
}

/** From this share up, round-trip is the first thing said about a pool. */
export const ROUND_TRIP_HEADLINE_PCT = 20;
