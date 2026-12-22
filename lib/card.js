// The share cards, described as plain objects that @vercel/og draws as a PNG. There is no browser
// involved, so every box spells out its own layout.
import { readFileSync } from "node:fs";
import path from "node:path";
import {
  displayName,
  plural,
  realnessLevel,
  ROUND_TRIP_HEADLINE_PCT,
  usdShort,
} from "../shared/format.js";
import { ATTRIBUTION, RULES } from "./config.js";

export const CARD_SIZE = { width: 1200, height: 675 }; // 16:9, which X shows without cropping

const COLOR = {
  background: "#0C1624",
  ink: "#E4ECF5",
  dim: "#8D9EB3",
  rule: "#23364D",
  organic: "#3DBE7C",
  concentrated: "#E5A930",
  roundTrip: "#F2594D",
  flagged: "#9C8BF2",
};
const LEVEL_COLOR = { good: COLOR.organic, mixed: COLOR.concentrated, poor: COLOR.roundTrip };
const BUCKETS = [
  { key: "organic", label: "Organic" },
  { key: "concentrated", label: "Concentrated" },
  { key: "roundTrip", label: "Round-trip" },
  { key: "flagged", label: "Flagged" },
];
const DISPLAY_FONT = { fontFamily: "Archivo" };

let fonts;
export function loadFonts() {
  const read = (file) => readFileSync(path.join(process.cwd(), "fonts", file));
  fonts ??= [
    { name: "Archivo", weight: 800, style: "normal", data: read("ArchivoBlack-Regular.ttf") },
    { name: "Inter", weight: 400, style: "normal", data: read("Inter-Regular.otf") },
    { name: "Inter", weight: 600, style: "normal", data: read("Inter-SemiBold.otf") },
  ];
  return fonts;
}

/** Today's report card: the headline, and the pools behind it. */
export function dailyCard({ summary, pools, generatedAt }) {
  const byRoundTrip = pools
    .filter((pool) => !pool.error)
    .sort((a, b) => b.buckets.roundTrip - a.buckets.roundTrip);
  const heavy = byRoundTrip.filter((pool) => pool.buckets.roundTrip >= RULES.heavyRoundTripPct);
  // The rows always match the headline: the heavy pools, or on a day without any, the three closest.
  const shown = heavy.length ? heavy.slice(0, 4) : byRoundTrip.slice(0, 3);
  const headline = heavy.length
    ? `${heavy.length} of the top ${summary.pools} trending Solana pools had a quarter or more of their volume going round-trip.`
    : `None of the top ${summary.pools} trending Solana pools had a quarter of their volume going round-trip. The most round-trip:`;
  const moreNote =
    heavy.length > shown.length ? `Top ${shown.length} of ${heavy.length} shown. ` : "";
  const date = new Date(generatedAt).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });

  return frame(
    header(`Solana trending, ${date}`),
    box(
      {
        ...DISPLAY_FONT,
        fontSize: 50,
        lineHeight: 1.1,
        marginTop: 28,
        letterSpacing: -1,
        maxWidth: 1000,
      },
      headline,
    ),
    box({ flexDirection: "column", gap: 18, marginTop: 30 }, shown.map(poolRow)),
    box(
      { fontSize: 20, color: COLOR.dim, marginTop: 22 },
      `${moreNote}Round-trip: wallets with ${RULES.minSide}+ buys and ${RULES.minSide}+ sells. Arbitrage bots excluded. A signal, not proof.`,
    ),
  );
}

/** One token's X-ray card. `trendingRank` is left out for pools that aren't trending. */
export function tokenCard({ pool, metrics }, trendingRank) {
  const { buckets, realVolume, concentration } = metrics;
  const { roundTrip } = buckets;
  const realUsd = (pool.reportedVolume24hUsd * realVolume.pct) / 100;
  const shares = Object.fromEntries(BUCKETS.map(({ key }) => [key, buckets[key].pct]));
  const verdict =
    roundTrip.pct >= ROUND_TRIP_HEADLINE_PCT
      ? `${plural(roundTrip.wallets, "wallet")} kept buying and selling, and ${roundTrip.pct}% of the volume went straight back out.`
      : `The top ${concentration.topN} wallets did ${concentration.topSharePct}% of the trading. Round-trip: ${roundTrip.pct}%.`;

  return frame(
    header(trendingRank ? `Trending #${trendingRank} on Solana` : "Solana volume X-ray"),
    box(
      { marginTop: 26, alignItems: "flex-end", justifyContent: "space-between" },
      box(
        { flexDirection: "column" },
        box(
          { ...DISPLAY_FONT, fontSize: 64, letterSpacing: -1, lineHeight: 1 },
          displayName(pool.name),
        ),
        box(
          { fontSize: 26, color: COLOR.dim, marginTop: 14 },
          `Reported 24h volume ${usdShort(pool.reportedVolume24hUsd)}`,
        ),
      ),
      box(
        { flexDirection: "column", alignItems: "flex-end" },
        box(
          {
            ...DISPLAY_FONT,
            fontSize: 84,
            color: LEVEL_COLOR[realnessLevel(realVolume.pct)],
            lineHeight: 1,
            letterSpacing: -2,
          },
          `≈ ${usdShort(realUsd)}`,
        ),
        box({ fontSize: 26, marginTop: 10 }, `looks real (${realVolume.pct}%)`),
      ),
    ),
    box({ marginTop: 34, width: "100%" }, volumeBar(shares, 34)),
    box(
      { gap: 30, marginTop: 16 },
      BUCKETS.map((bucket) => legendItem(bucket, shares)),
    ),
    box({ fontSize: 30, fontWeight: 600, marginTop: 30, maxWidth: 1050, lineHeight: 1.3 }, verdict),
  );
}

/** A flex box. The renderer needs display: flex on every element that has children. */
function box(style, ...children) {
  const content = children.flat();
  return {
    type: "div",
    props: {
      style: { display: "flex", ...style },
      children: content.length === 1 ? content[0] : content,
    },
  };
}

const frame = (...content) =>
  box(
    {
      ...CARD_SIZE,
      background: COLOR.background,
      color: COLOR.ink,
      fontFamily: "Inter",
      flexDirection: "column",
      padding: "52px 64px 44px",
    },
    ...content,
    box(
      {
        marginTop: "auto",
        justifyContent: "space-between",
        alignItems: "flex-end",
        fontSize: 22,
        color: COLOR.dim,
      },
      box({ fontWeight: 600, color: COLOR.ink }, "realvol.vercel.app"),
      box({}, ATTRIBUTION),
    ),
  );

const header = (note) =>
  box(
    { justifyContent: "space-between", alignItems: "center" },
    logo(),
    box({ fontSize: 22, color: COLOR.dim }, note),
  );

const logo = () =>
  box(
    { alignItems: "center", gap: 14 },
    box(
      {
        width: 46,
        height: 32,
        border: `3px solid ${COLOR.ink}`,
        borderRadius: 8,
        padding: 4,
        gap: 0,
      },
      box({ width: 18, height: "100%", background: COLOR.organic, borderRadius: 3 }),
      box({ width: 5, height: "100%", background: COLOR.concentrated }),
      box({ width: 9, height: "100%", background: COLOR.roundTrip, borderRadius: 3 }),
    ),
    box({ ...DISPLAY_FONT, fontSize: 34, color: COLOR.ink, letterSpacing: -0.5 }, "RealVol"),
  );

/** The four-colour bar. `shares` holds a percentage per bucket. */
const volumeBar = (shares, height) =>
  box(
    {
      width: "100%",
      height,
      borderRadius: height / 3,
      overflow: "hidden",
      background: COLOR.rule,
    },
    BUCKETS.filter(({ key }) => shares[key] > 0).map(({ key }) =>
      box({ width: `${shares[key]}%`, height: "100%", background: COLOR[key] }),
    ),
  );

const poolRow = (pool) =>
  box(
    { alignItems: "center", gap: 24 },
    box(
      { width: 270, flexShrink: 0, fontSize: 32, fontWeight: 600 },
      displayName(pool.name).slice(0, 15),
    ),
    box({ flexGrow: 1, flexShrink: 1, minWidth: 0, width: 400 }, volumeBar(pool.buckets, 24)),
    box(
      {
        width: 290,
        flexShrink: 0,
        justifyContent: "flex-end",
        fontSize: 28,
        color: COLOR.roundTrip,
        fontWeight: 600,
        whiteSpace: "nowrap",
      },
      `${pool.buckets.roundTrip}% round-trip`,
    ),
  );

const legendItem = ({ key, label }, shares) =>
  box(
    { alignItems: "center", gap: 10, fontSize: 22, color: COLOR.dim },
    box({ width: 16, height: 16, borderRadius: 4, background: COLOR[key] }),
    `${label} ${shares[key]}%`,
  );
