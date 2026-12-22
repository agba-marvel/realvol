// Runs the page: loads the data, switches between the leaderboard and an X-ray, and keeps the
// address bar, the search box and the trending pools in step with what's on screen.
import { displayName } from "../shared/format.js";
import { renderLeaderboard } from "./leaderboard.js";
import { $, el, onTap, prefersReducedMotion, xrayLink } from "./ui.js";
import { loadingReport, renderXray } from "./xray.js";

const THEME_KEY = "realvol-theme"; // index.html reads this too, before the page is drawn
const SCROLLING = prefersReducedMotion ? "auto" : "smooth";

let trendingPools = [];
let selectedAddress = null; // the pool whose X-ray is open
let isLeaderboardRequested = false;
let viewsOpened = 0;

/** Gets JSON from RealVol's API. Any error it throws has a message that's fit to show. */
async function getJson(path, fallbackMessage) {
  let response;
  let body;
  try {
    response = await fetch(path);
    body = await response.json();
  } catch {
    throw new Error(fallbackMessage); // no connection, or a timeout page where JSON should be
  }
  if (!response.ok) throw new Error(body.error || fallbackMessage);
  return body;
}

const notice = (text) => el("div", { class: "notice" }, text);

// ---------- Trending pools ----------

async function loadTrending() {
  try {
    const { pools } = await getJson("/api/trending", "Trending pools didn't load.");
    trendingPools = pools;
    $("#trending").replaceChildren(
      ...pools.map(({ rank, name, address }) =>
        onTap(
          el("a", { class: "chip", href: xrayLink(address) }, el("b", {}, rank), displayName(name)),
          () => openXray(address),
        ),
      ),
    );
    select(selectedAddress);
  } catch {
    $("#trending").replaceChildren(
      el("span", { class: "chip" }, "Trending pools didn't load. Paste an address instead."),
    );
  }
}

/**
 * Marks which pool is being looked at, or none for null: its chip is highlighted and its report says
 * where it's trending. Runs again when the trending pools arrive, as an X-ray can be there first.
 */
function select(address) {
  selectedAddress = address;
  for (const chip of $("#trending").querySelectorAll("a")) {
    const isSelected = address !== null && chip.getAttribute("href") === xrayLink(address);
    if (isSelected) chip.setAttribute("aria-current", "true");
    else chip.removeAttribute("aria-current");
  }
  const trendingRank = $("#trending-rank");
  const pool = trendingPools.find((trendingPool) => trendingPool.address === address);
  if (trendingRank && pool) trendingRank.textContent = `Trending #${pool.rank} on Solana. `;
}

// ---------- Views ----------

/**
 * Call when switching views. The function it returns says whether the visitor has moved on since,
 * so that a slow answer never replaces what they're looking at now.
 */
function startView() {
  const thisView = ++viewsOpened;
  return () => thisView !== viewsOpened;
}

function openLeaderboard() {
  startView();
  select(null);
  history.replaceState(null, "", "/");
  $("#address").value = "";
  $("#submit").disabled = false;
  $("#xray").replaceChildren();
  $("#board").hidden = false;
  loadLeaderboard();
  scrollTo({ top: 0, behavior: SCROLLING });
}

/** Loads the leaderboard once. If that fails, coming back to it tries again. */
async function loadLeaderboard() {
  if (isLeaderboardRequested) return;
  isLeaderboardRequested = true;
  try {
    const board = await getJson("/api/leaderboard", "The leaderboard didn't load.");
    $("#board-content").replaceChildren(renderLeaderboard(board, openXray));
  } catch (error) {
    isLeaderboardRequested = false;
    $("#board-content").replaceChildren(notice(`${error.message} Refresh to try again.`));
  }
}

async function openXray(typedAddress) {
  const address = typedAddress.trim();
  if (!address) {
    $("#address").focus();
    return;
  }
  const hasMovedOn = startView();
  select(address);
  history.replaceState(null, "", xrayLink(address));
  $("#address").value = address;
  $("#submit").disabled = true;
  $("#board").hidden = true;
  $("#xray").replaceChildren(loadingReport());

  try {
    const path = `/api/xray?address=${encodeURIComponent(address)}`;
    const xray = await getJson(path, "The X-ray didn't finish. Try again.");
    if (hasMovedOn()) return;
    const report = renderXray(xray);
    $("#xray").replaceChildren(report, backLink());
    select(xray.pool.address); // for a token, that's the pool it trades in most
    report.scrollIntoView({ block: "start", behavior: SCROLLING });
  } catch (error) {
    if (hasMovedOn()) return;
    $("#xray").replaceChildren(notice(error.message), backLink());
  }
  $("#submit").disabled = false;
}

const backLink = () =>
  onTap(
    el("a", { class: "back", href: "/" }, "← All trending pools, ranked by real volume"),
    openLeaderboard,
  );

// ---------- Theme ----------

function showTheme(theme) {
  const page = document.documentElement;
  page.dataset.theme = theme;
  $('meta[name="theme-color"]').content = getComputedStyle(page).getPropertyValue("--page").trim();
  $("#theme").setAttribute("aria-label", `Switch to ${theme === "dark" ? "light" : "dark"} mode`);
}

function switchTheme() {
  const theme = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
  showTheme(theme);
  try {
    localStorage.setItem(THEME_KEY, theme);
  } catch {
    // Storage is blocked, so the choice only lasts until the page is closed.
  }
}

// ---------- Start ----------

showTheme(document.documentElement.dataset.theme);
$("#theme").addEventListener("click", switchTheme);
onTap($(".wordmark"), openLeaderboard);
$("#search").addEventListener("submit", (event) => {
  event.preventDefault();
  openXray($("#address").value);
});

loadTrending();
const linkedAddress = new URLSearchParams(location.search).get("address")?.trim();
if (linkedAddress) openXray(linkedAddress);
else loadLeaderboard();
