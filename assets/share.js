// The share button: draws a card, shows it on the page, and opens the phone's share sheet with it.
import { el } from "./ui.js";

const ICON = `
  <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
    <path d="M8 1v9M4.5 4.5 8 1l3.5 3.5M2 9v5h12V9" fill="none" stroke="currentColor"
      stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" />
  </svg>`;

/** Returns the button, and the space under it where the finished card appears. */
export function shareButton(label, { cardPath, text, link }) {
  const caption = el("span", {}, label);
  const button = el("button", { class: "share-button", type: "button" }, caption);
  button.insertAdjacentHTML("afterbegin", ICON);
  const result = el("div", { class: "share-result" });

  button.addEventListener("click", async () => {
    button.disabled = true;
    caption.textContent = "Making the card…";
    try {
      const card = await fetchCard(cardPath);
      result.replaceChildren(
        el("img", { src: URL.createObjectURL(card), alt: text }),
        el("p", {}, "Press and hold the image to save it, or use the share sheet."),
      );
      await openShareSheet(card, `${text}\n${link}`);
    } catch (error) {
      result.replaceChildren(el("p", { class: "error" }, error.message));
    } finally {
      button.disabled = false;
      caption.textContent = label;
    }
  });
  return [button, result];
}

async function fetchCard(path) {
  try {
    const response = await fetch(path);
    if (response.ok) return new File([await response.blob()], "realvol.png", { type: "image/png" });
  } catch {
    // No connection. To the visitor that's the same as a card that failed.
  }
  throw new Error("The card didn't render. Try again in a minute.");
}

async function openShareSheet(file, text) {
  if (!navigator.canShare?.({ files: [file] })) return;
  try {
    await navigator.share({ files: [file], text });
  } catch {
    // Closed by the visitor, or refused by the browser because the card took too long to make.
    // Either way the card is on the page, ready to be saved.
  }
}
