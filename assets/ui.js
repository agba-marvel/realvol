// Small building blocks used by every part of the page.

export const $ = (selector) => document.querySelector(selector);

export const prefersReducedMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;

/** The four parts a pool's volume is split into, in the order they're always shown. */
export const BUCKETS = [
  { key: "organic", label: "Organic", color: "var(--organic)" },
  { key: "concentrated", label: "Concentrated", color: "var(--concentrated)" },
  { key: "roundTrip", label: "Round-trip", color: "var(--round-trip)" },
  { key: "flagged", label: "Flagged", color: "var(--flagged)" },
];

/**
 * Makes an element: el("p", { class: "verdict" }, "Some text", anotherElement).
 * Text always goes in as text, so a token's name can never inject HTML. Attributes and children
 * that are null are left out.
 */
export function el(tag, attributes = {}, ...children) {
  const element = document.createElement(tag);
  for (const [name, value] of Object.entries(attributes)) {
    if (value !== null) element.setAttribute(name, value);
  }
  element.append(...children.flat().filter((child) => child !== null));
  return element;
}

/**
 * Makes a link act inside the page. It stays a real link, so it can still be copied or opened in a
 * new tab, but a plain tap runs `action` instead of loading a new page.
 */
export function onTap(link, action) {
  link.addEventListener("click", (event) => {
    if (event.metaKey || event.ctrlKey || event.shiftKey) return;
    event.preventDefault();
    action();
  });
  return link;
}

export const xrayLink = (address) => `/?address=${encodeURIComponent(address)}`;

export const externalLink = (href, text) =>
  el("a", { href, target: "_blank", rel: "noopener" }, text);

export const shortAddress = (address) => `${address.slice(0, 4)}…${address.slice(-4)}`;

export const walletLink = (address) =>
  externalLink(`https://solscan.io/account/${address}`, shortAddress(address));

/** CoinGecko's attribution guide asks for this wording and link wherever its data is shown. */
export const attribution = () =>
  el(
    "p",
    { class: "attribution" },
    "Powered by ",
    externalLink(
      "https://www.coingecko.com/en/api?utm_source=realvol&utm_medium=referral",
      "CoinGecko API",
    ),
  );

/** "2026-12-20T14:37:21Z" → "15:37", in the visitor's own time zone */
export const clockTime = (isoTime) =>
  new Date(isoTime).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });

/** Puts a number in `element` and counts up to it from zero, slowing down as it gets there. */
export function countUp(element, target, format, durationMs = 1100) {
  element.textContent = format(target);
  if (prefersReducedMotion) return;
  const startedAt = performance.now();
  const step = (now) => {
    const progress = Math.min(1, (now - startedAt) / durationMs);
    element.textContent = format(target * (1 - (1 - progress) ** 3));
    if (progress < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}
