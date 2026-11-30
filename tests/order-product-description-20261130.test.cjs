/* global __dirname */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const ts = require("typescript");

function load(relative, mocks = {}, cache = new Map()) {
  const filename = path.resolve(__dirname, "..", relative);
  if (cache.has(filename)) return cache.get(filename);
  const box = { exports: {} };
  cache.set(filename, box.exports);
  const code = ts.transpileModule(fs.readFileSync(filename, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
  }).outputText;
  new Function("require", "module", "exports", code)(id => {
    if (Object.hasOwn(mocks, id)) return mocks[id];
    if (id.startsWith(".")) return load(path.relative(path.resolve(__dirname, ".."), path.resolve(path.dirname(filename), id)) + ".ts", mocks, cache);
    return require(id);
  }, box, box.exports);
  return box.exports;
}

function harness(t, { token = "customer-token", product = { description: "Descripción de la compra", features: ["Característica"], specifications: [{ label: "Color", value: "Azul" }] }, status = 200, response, fetcher } = {}) {
  const calls = [];
  const original = global.fetch;
  global.fetch = async (url, options) => {
    calls.push({ url: String(url), options });
    if (fetcher) return fetcher(url, options);
    return new Response(JSON.stringify(response ?? { ok: status === 200, product }), { status, headers: { "Content-Type": "application/json" } });
  };
  t.after(() => { global.fetch = original; });
  const { getAppOrderProductDescription } = load("lib/order-product-description.ts", {
    "./auth": { getAuthToken: async () => token },
    "./config": { buildApiUrl: route => `https://shopx.test${route}` },
  });
  return { calls, get: getAppOrderProductDescription };
}

test("order descriptions use an authenticated ShopX request scoped to the exact order and item", async t => {
  const value = harness(t);
  const product = await value.get(" #AR000123 ", 1);
  assert.equal(product.description, "Descripción de la compra");
  assert.equal(value.calls.length, 1);
  assert.equal(value.calls[0].url, "https://shopx.test/api/app/orders/%23AR000123/items/1/description");
  assert.equal(value.calls[0].options.method, "GET");
  assert.equal(value.calls[0].options.headers.Authorization, "Bearer customer-token");
  assert.equal(value.calls[0].options.body, undefined);
});

test("missing auth and invalid item references never fetch description data", async t => {
  const value = harness(t, { token: null });
  await assert.rejects(value.get("AR000123", 0), error => error.status === 401);
  for (const [orderId, index] of [["", 0], [" ", 0], ["a".repeat(101), 0], ["AR1", -1], ["AR1", 1.2], ["AR1", Infinity], ["AR1", Number.MAX_SAFE_INTEGER + 1]]) {
    await assert.rejects(value.get(orderId, index), error => error.status === 400);
  }
  assert.equal(value.calls.length, 0);
});

test("the client projects only public description fields and drops raw costs and supplier data", async t => {
  const value = harness(t, { product: {
    description: "Perfume de 100 ml", features: ["Eau de parfum"],
    specifications: [{ label: "Contenido", value: "100 ml", supplierCost: 30 }],
    raw: { supplierToken: "never-return" }, usOriginShipping: 9, pricing: { margin: 12 },
  } });
  assert.deepEqual(await value.get("AR000123", 0), {
    description: "Perfume de 100 ml", features: ["Eau de parfum"], specifications: [{ label: "Contenido", value: "100 ml" }],
  });
});

test("missing legacy descriptions are a valid empty result", async t => {
  const empty = { description: "", features: [], specifications: [] };
  const value = harness(t, { product: empty });
  assert.deepEqual(await value.get("AR000123", 0), empty);
});

test("malformed server descriptions are rejected instead of rendering raw product data", async t => {
  for (const product of [null, [], {}, { description: 123, features: [], specifications: [] }, { description: "x", features: [{}], specifications: [] }, { description: "x", features: [], specifications: [{ label: "Color", value: {} }] }]) {
    await t.test(JSON.stringify(product), async child => {
      const value = harness(child, { product });
      await assert.rejects(value.get("AR000123", 0), error => error.status === 502);
    });
  }
});

test("expired authentication and missing orders retain their server status for UI feedback", async t => {
  for (const status of [401, 404, 500]) {
    await t.test(String(status), async child => {
      const value = harness(child, { status, response: { ok: false, message: "No disponible" } });
      await assert.rejects(value.get("AR000123", 0), error => error.status === status);
    });
  }
});

test("leaving an item aborts its pending network request", async t => {
  const value = harness(t, { fetcher: async (_url, options) => new Promise((resolve, reject) => {
    options.signal.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError")), { once: true });
  }) });
  const controller = new AbortController();
  const pending = value.get("AR000123", 0, controller.signal);
  await new Promise(resolve => setImmediate(resolve));
  controller.abort();
  await assert.rejects(pending, error => error.status === 408);
  assert.equal(value.calls[0].options.signal.aborted, true);
});
