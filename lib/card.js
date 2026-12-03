// Builds the share-card layouts (1200×675, X's 16:9) as plain element objects for @vercel/og.
const fs = require("fs");
const path = require("path");

const C = {
  bg: "#0C1624", sheet: "#132134", ink: "#E4ECF5", dim: "#8D9EB3", rule: "#23364D",
  organic: "#3DBE7C", conc: "#E5A930", rt: "#F2594D", flag: "#9C8BF2",
};

let fontCache = null;
function fonts() {
  if (fontCache) return fontCache;
  const dir = path.join(process.cwd(), "fonts");
  fontCache = [
    { name: "Archivo", data: fs.readFileSync(path.join(dir, "ArchivoBlack-Regular.ttf")), weight: 800, style: "normal" },
    { name: "Inter", data: fs.readFileSync(path.join(dir, "Inter-Regular.otf")), weight: 400, style: "normal" },
    { name: "Inter", data: fs.readFileSync(path.join(dir, "Inter-SemiBold.otf")), weight: 600, style: "normal" },
  ];
  return fontCache;
}

// h(type, style, ...children): tiny element helper. Every div is a flex box, as Satori requires.
function h(type, style = {}, ...children) {
  const kids = children.flat().filter((c) => c !== null && c !== undefined && c !== false);
  return { type, props: { style: type === "div" ? { display: "flex", ...style } : style, children: kids.length === 1 ? kids[0] : kids } };
}

const usd = (n) => "$" + Math.round(n || 0).toLocaleString("en-US");
const usdShort = (n) => (n >= 1e6 ? "$" + (n / 1e6).toFixed(n >= 1e7 ? 1 : 2) + "M" : n >= 1e4 ? "$" + Math.round(n / 1e3) + "K" : usd(n));
const clean = (name) => String(name || "").replace(/ \/ SOL$/, "");
const today = (iso) => new Date(iso || Date.now()).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });

function logo() {
  return h("div", { alignItems: "center", gap: 14 },
    h("div", { width: 46, height: 32, border: `3px solid ${C.ink}`, borderRadius: 8, padding: 4, gap: 0 },
      h("div", { width: 18, height: "100%", background: C.organic, borderRadius: 3 }),
      h("div", { width: 5, height: "100%", background: C.conc }),
      h("div", { width: 9, height: "100%", background: C.rt, borderRadius: 3 })),
    h("div", { fontFamily: "Archivo", fontSize: 34, color: C.ink, letterSpacing: -0.5 }, "RealVol"));
}

function scan(b, height = 26) {
  const parts = [[b.organic, C.organic], [b.concentrated, C.conc], [b.roundTrip, C.rt], [b.flagged, C.flag]].filter(([v]) => v > 0);
  return h("div", { width: "100%", height, borderRadius: height / 3, overflow: "hidden", background: C.rule },
    parts.map(([v, c]) => h("div", { width: `${v}%`, height: "100%", background: c })));
}

function frame(...body) {
  return h("div", { width: 1200, height: 675, background: C.bg, color: C.ink, fontFamily: "Inter", flexDirection: "column", padding: "52px 64px 44px" },
    ...body,
    h("div", { marginTop: "auto", justifyContent: "space-between", alignItems: "flex-end", fontSize: 22, color: C.dim },
      h("div", { fontWeight: 600, color: C.ink }, "realvol.vercel.app"),
      h("div", {}, "Powered by CoinGecko API")));
}

function dailyCard(board) {
  const s = board.summary;
  // Rows match the headline: only pools at or over the 25% line (the most round-trip first, up to 4).
  // On a day with none, show the 3 most round-trip pools under a headline that says so.
  const byRt = [...board.pools].filter((r) => !r.error).sort((a, b) => b.buckets.roundTrip - a.buckets.roundTrip);
  const heavy = byRt.filter((r) => r.buckets.roundTrip >= 25);
  const worst = (heavy.length ? heavy : byRt).slice(0, heavy.length ? 4 : 3);
  const headline = heavy.length
    ? `${heavy.length} of the top ${s.pools} trending Solana pools had a quarter or more of their volume going round-trip.`
    : `None of the top ${s.pools} trending Solana pools had a quarter of their volume going round-trip. The most round-trip:`;
  const more = heavy.length > 4 ? `Top 4 of ${heavy.length} shown. ` : "";
  return frame(
    h("div", { justifyContent: "space-between", alignItems: "center" },
      logo(),
      h("div", { fontSize: 22, color: C.dim }, `Solana trending, ${today(board.generatedAt)}`)),
    h("div", { fontFamily: "Archivo", fontSize: 50, lineHeight: 1.1, marginTop: 28, letterSpacing: -1, maxWidth: 1000 },
      headline),
    h("div", { flexDirection: "column", gap: 18, marginTop: 30 },
      worst.map((r) => h("div", { alignItems: "center", gap: 24 },
        h("div", { width: 270, flexShrink: 0, fontSize: 32, fontWeight: 600 }, clean(r.name).slice(0, 15)),
        h("div", { flexGrow: 1, flexShrink: 1, minWidth: 0, width: 400 }, scan(r.buckets, 24)),
        h("div", { width: 290, flexShrink: 0, justifyContent: "flex-end", fontSize: 28, color: C.rt, fontWeight: 600, whiteSpace: "nowrap" }, `${r.buckets.roundTrip}% round-trip`)))),
    h("div", { fontSize: 20, color: C.dim, marginTop: 22 },
      `${more}Round-trip: wallets with 5+ buys and 5+ sells. Arbitrage bots excluded. A signal, not proof.`));
}

function tokenCard(x, trendingRank) {
  const m = x.metrics, b = m.buckets, p = x.pool;
  const realUsd = p.reportedVolume24hUsd * m.realVolume.pct / 100;
  const color = m.realVolume.pct >= 80 ? C.organic : m.realVolume.pct >= 60 ? C.conc : C.rt;
  const leg = (label, v, c) => h("div", { alignItems: "center", gap: 10, fontSize: 22, color: C.dim },
    h("div", { width: 16, height: 16, borderRadius: 4, background: c }), `${label} ${v}%`);
  return frame(
    h("div", { justifyContent: "space-between", alignItems: "center" },
      logo(),
      h("div", { fontSize: 22, color: C.dim }, trendingRank ? `Trending #${trendingRank} on Solana` : "Solana volume X-ray")),
    h("div", { marginTop: 26, alignItems: "flex-end", justifyContent: "space-between" },
      h("div", { flexDirection: "column" },
        h("div", { fontFamily: "Archivo", fontSize: 64, letterSpacing: -1, lineHeight: 1 }, clean(p.name)),
        h("div", { fontSize: 26, color: C.dim, marginTop: 14 }, `Reported 24h volume ${usdShort(p.reportedVolume24hUsd)}`)),
      h("div", { flexDirection: "column", alignItems: "flex-end" },
        h("div", { fontFamily: "Archivo", fontSize: 84, color, lineHeight: 1, letterSpacing: -2 }, `≈ ${usdShort(realUsd)}`),
        h("div", { fontSize: 26, marginTop: 10 }, `looks real (${m.realVolume.pct}%)`))),
    h("div", { marginTop: 34, width: "100%" }, scan({ organic: b.organic.pct, concentrated: b.concentrated.pct, roundTrip: b.roundTrip.pct, flagged: b.flagged.pct }, 34)),
    h("div", { gap: 30, marginTop: 16 },
      leg("Organic", b.organic.pct, C.organic), leg("Concentrated", b.concentrated.pct, C.conc),
      leg("Round-trip", b.roundTrip.pct, C.rt), leg("Flagged", b.flagged.pct, C.flag)),
    h("div", { fontSize: 30, fontWeight: 600, marginTop: 30, maxWidth: 1050, lineHeight: 1.3 },
      b.roundTrip.pct >= 20
        ? `${b.roundTrip.wallets} ${b.roundTrip.wallets === 1 ? "wallet" : "wallets"} kept buying and selling, and ${b.roundTrip.pct}% of the volume went straight back out.`
        : `The top 5 wallets did ${m.concentration.topSharePct}% of the trading. Round-trip: ${b.roundTrip.pct}%.`));
}

module.exports = { fonts, dailyCard, tokenCard };
