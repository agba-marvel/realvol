import assert from "node:assert/strict";
import { test } from "node:test";
import { LoadingCache } from "../lib/cache.js";

/** A load function that returns 1, then 2, then 3, so a test can see how often it ran. */
const counter = () => {
  let runs = 0;
  return async () => ++runs;
};

test("a value is reused until it expires", async (t) => {
  let now = 0;
  t.mock.method(Date, "now", () => now);
  const cache = new LoadingCache({ ttlSeconds: 60 });
  const load = counter();

  assert.equal(await cache.get("key", load), 1);
  now = 59_000;
  assert.equal(await cache.get("key", load), 1);
  now = 60_000;
  assert.equal(await cache.get("key", load), 2);
});

test("a failed load isn't remembered", async () => {
  const cache = new LoadingCache({ ttlSeconds: 60 });
  await assert.rejects(
    cache.get("key", () => Promise.reject(new Error("down"))),
    /down/,
  );
  assert.equal(await cache.get("key", counter()), 1);
});

test("the oldest value makes room when the cache is full", async () => {
  const cache = new LoadingCache({ ttlSeconds: 60, maxEntries: 2 });
  const loads = { a: counter(), b: counter(), c: counter() };
  for (const key of ["a", "b", "c"]) await cache.get(key, loads[key]);

  assert.equal(await cache.get("c", loads.c), 1); // still there
  assert.equal(await cache.get("a", loads.a), 2); // had to load again
});
