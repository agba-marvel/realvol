// Plumbing shared by the functions in /api: errors, query options, cache headers, and calls from
// one function to another.

/** An error with a status code and a message written for the visitor. */
export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.name = "HttpError";
    this.status = status;
  }
}

/** Wraps a handler so that anything it throws reaches the visitor as JSON: { "error": "…" }. */
export function endpoint(handler) {
  return async (req, res) => {
    try {
      await handler(req, res);
    } catch (error) {
      const isExpected = error instanceof HttpError;
      if (!isExpected) console.error(error); // for Vercel's logs
      res.status(isExpected ? error.status : 502).json({ error: error.message });
    }
  };
}

export const queryText = (req, name) => String(req.query?.[name] ?? "").trim();

/** A whole-number option, kept between `min` and `max`. */
export function queryInt(req, name, { min, max, fallback }) {
  const value = parseInt(req.query?.[name], 10);
  return Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : fallback;
}

/** Lets Vercel's CDN reuse a response. Set just before sending, so errors are never cached. */
export function cacheFor(res, { fresh, stale }) {
  res.setHeader("Cache-Control", `s-maxage=${fresh}, stale-while-revalidate=${stale}`);
}

/**
 * Calls another RealVol function through its public URL instead of importing it, so the answer
 * comes from the CDN whenever it's already there.
 */
export async function fetchOwnApi(req, path, { timeoutMs }) {
  const response = await fetch(siteUrl(req) + path, { signal: AbortSignal.timeout(timeoutMs) });
  const body = await response.json();
  if (!response.ok) throw new Error(body.error || `${path} failed`);
  return body;
}

/** https on Vercel, http on localhost, so `vercel dev` works too. */
function siteUrl(req) {
  const { host } = req.headers;
  const isLocal = /^(localhost|127\.0\.0\.1)(:|$)/.test(host);
  const protocol = req.headers["x-forwarded-proto"]?.split(",")[0].trim();
  return `${protocol || (isLocal ? "http" : "https")}://${host}`;
}
