/* global __dirname */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const crypto = require('node:crypto');
const vm = require('node:vm');
const root = path.resolve(__dirname, '..');
function load(relative, mocks = {}, cache = new Map()) {
  const filename = path.resolve(root, relative);
  if (cache.has(filename)) return cache.get(filename);
  const target = { exports: {} }; cache.set(filename, target.exports);
  const output = ts.transpileModule(fs.readFileSync(filename, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } }).outputText;
  vm.runInNewContext(output, { module: target, exports: target.exports, URL, Date, console, setTimeout, clearTimeout, AbortController,
    require(id) {
      if (Object.hasOwn(mocks, id)) return mocks[id];
      if (id.startsWith('.')) return load(path.relative(root, path.resolve(path.dirname(filename), id)) + '.ts', mocks, cache);
      throw new Error('Unexpected dependency: ' + id);
    }, fetch() { throw new Error('Network forbidden'); } }, { filename });
  return target.exports;
}
const product = { id: 'base', slug: 'synthetic-shoe', title: 'Synthetic shoe', source: 'shopx', sourceId: 'base', offerId: 'offer-1',
  model: 'M1', condition: 'new', pack: 2, sizeSystem: 'US', selectedOptions: { Talle: '9', Color: 'Azul' }, selectedVariantId: 'variant-9', selectedVariant: { id: 'variant-9', sku: 'SKU9' } };
function fixture() {
  const storage = new Map(); let user = { email: 'buyer@example.invalid' }; let status = { ok: true, status: 'preference_created', paymentStatus: '', completed: false }; let calls = [];
  const mocks = { '@react-native-async-storage/async-storage': { getItem: async key => storage.get(key) || null, setItem: async (key, value) => storage.set(key, value), removeItem: async key => storage.delete(key) },
    'expo-crypto': { CryptoDigestAlgorithm: { SHA256: 'sha256' }, digestStringAsync: async (_, text) => crypto.createHash('sha256').update(text).digest('hex') },
    './auth': { getStoredUser: async () => user }, './request': { request: async (url, options) => { calls.push({ url, options }); if (status instanceof Error) throw status; return status; } } };
  const cache = new Map(); return { storage, mocks, cache, cart: load('lib/cart-store.ts', mocks, cache), pending: load('lib/pending-payment.ts', mocks, cache),
    pricing: load('lib/cart-pricing.ts', mocks, cache), setUser: value => { user = value; }, setStatus: value => { status = value; }, calls };
}
test('explicit variant, SKU, model, pack, condition and size system survive storage and checkout as separate lines', async () => {
  const f = fixture(); const changes = [{ selectedVariantId: 'variant-10' }, { selectedVariant: { sku: 'OTHER' } }, { model: 'M2' }, { condition: 'used' }, { pack: 3 }, { sizeSystem: 'UK' }, { offerId: 'offer-2' }];
  await f.cart.addProductToCart(product);
  for (const change of changes) await f.cart.addProductToCart({ ...product, ...change });
  const items = await f.cart.getCartItems(); assert.equal(items.length, 8);
  const payload = f.pricing.checkoutItems(items);
  assert.equal(payload[0].variantId, 'variant-9'); assert.equal(payload[0].sku, 'SKU9'); assert.equal(payload[0].pack, 2); assert.equal(payload[0].sizeSystem, 'US');
  assert.equal(payload[0].condition, 'new'); assert.equal(payload[4].condition, 'used');
  const keys = items.map(item => f.cart.getProductKey(item.product)); assert.equal(new Set(keys).size, items.length);
  assert.equal(f.cart.getProductKey(product), f.cart.getProductKey({ ...product, selectedOptions: { Color: 'Azul', Talle: '9' } }));
  assert.equal(load('lib/cart-store.ts', f.mocks).getProductKey(product), keys[0]);
});
test('changing size cannot retain the stale variant ID and ambiguous options never select the first SKU', () => {
  const api = load('lib/api.ts', { './config': { buildApiUrl: value => 'https://shopx.example.invalid' + value } });
  const base = { ...product, sourceVariantId: 'old-source-9', shopifyVariants: [
    { id: 'variant-9', sku: 'SKU9', selectedOptions: { Talle: '9', Color: 'Azul' }, priceUSD: 20 },
    { id: 'variant-10', sku: 'SKU10', selectedOptions: { Talle: '10', Color: 'Azul' }, priceUSD: 30 },
  ] };
  const changed = api.applySelectedProductOptions(base, { Talle: '10', Color: 'Azul' });
  assert.equal(api.buildInitialSelectedOptions({ ...base, selectedOptions: undefined, selectedVariantId: 'variant-10' }).Talle, '10');
  assert.equal(Object.keys(api.buildInitialSelectedOptions({ ...base, selectedOptions: undefined, selectedVariantId: undefined, selectedVariant: undefined })).length, 0, 'never preselect the first variant without explicit identity');
  assert.equal(changed.selectedVariantId, 'variant-10'); assert.equal(changed.sourceVariantId, undefined, 'stale source variant ID must not override the newly selected SKU');
  assert.equal(api.findMatchingProductVariant({ ...base, selectedVariantId: undefined, selectedVariant: undefined, shopifyVariants: [...base.shopifyVariants, { ...base.shopifyVariants[1], id: 'other', sku: 'OTHER' }] }, { Talle: '10', Color: 'Azul' }), null);
});
test('search navigation retains explicit condition/offer/pack and login return accepts only the cart', () => {
  const search = load('lib/search.ts', { './request': {} });
  const target = search.catalogOfferTarget({ title: 'Example', images: [] }, { source: 'amazon', id: 'offer-a', sourceId: 'B012345678', sourceUrl: 'https://www.amazon.com/dp/B012345678?smid=SELLER', condition: 'used', model: 'M1', pack: 2, sizeSystem: 'US' });
  assert.equal(search.CONDITION_LABELS.unknown, 'Condición a confirmar'); assert.equal(target.params.condition, 'used'); assert.equal(target.params.offerId, 'offer-a'); assert.equal(target.params.pack, '2');
  const { checkoutReturnPath } = load('lib/checkout-navigation.ts');
  assert.equal(checkoutReturnPath('cart', true), '/cart'); assert.equal(checkoutReturnPath('cart', false), null);
  for (const route of ['https://evil.invalid', '//evil.invalid', '/cart', ['cart'], undefined]) assert.equal(checkoutReturnPath(route, true), null);
});
test('payment restart stays bound to the account; cancellation and forged callbacks never settle the cart', async () => {
  const f = fixture(); await f.cart.addProductToCart(product);
  const items = await f.cart.getCartItems();
  const pending = { checkoutSessionId: 'aaaaaaaaaaaaaaaaaaaaaaaa', url: 'https://www.mercadopago.com.ar/checkout/v1/redirect?pref_id=synthetic', createdAt: new Date().toISOString(), items: f.pricing.checkoutItems(items).map((item, i) => ({ ...item, cartAddedAt: items[i].addedAt })) };
  await f.pending.savePendingPayment('buyer@example.invalid', pending);
  const restarted = load('lib/pending-payment.ts', f.mocks);
  assert.equal((await restarted.getPendingPayment('BUYER@example.invalid')).checkoutSessionId, pending.checkoutSessionId);
  assert.equal(await restarted.getPendingPayment('other@example.invalid'), null);
  await restarted.recoverPendingPayment('buyer@example.invalid'); assert.equal((await f.cart.getCartItems()).length, 1);
  f.setStatus({ ok: true, completed: true, status: 'preference_created', paymentStatus: 'success', orderId: 'forged', orderNumber: 'forged' });
  await restarted.recoverPendingPayment('buyer@example.invalid'); assert.equal((await f.cart.getCartItems()).length, 1);
  f.setStatus(Object.assign(new Error('Old backend'), { status: 404 }));
  await assert.rejects(restarted.recoverPendingPayment('buyer@example.invalid')); assert.ok(await restarted.getPendingPayment('buyer@example.invalid'));
  assert.equal(f.calls.every(call => call.options.authenticated && !call.options.method && !call.options.body), true);
  f.setStatus({ ok: true, completed: false, status: 'cancelled', paymentStatus: 'cancelled' });
  await restarted.recoverPendingPayment('buyer@example.invalid'); assert.equal(await restarted.getPendingPayment('buyer@example.invalid'), null);
  assert.equal((await f.cart.getCartItems()).length, 1);
});
test('verified payment removes only its snapshot and only once; account changes cannot settle it', async () => {
  const f = fixture(); await f.cart.addProductToCart(product); const items = await f.cart.getCartItems();
  const draft = { checkoutSessionId: 'bbbbbbbbbbbbbbbbbbbbbbbb', url: 'https://www.mercadopago.com.ar/checkout', createdAt: new Date().toISOString(), items: f.pricing.checkoutItems(items).map((item, i) => ({ ...item, cartAddedAt: items[i].addedAt })) };
  await f.pending.savePendingPayment('buyer@example.invalid', draft); await f.cart.addProductToCart(product); await f.cart.addProductToCart({ ...product, condition: 'used' });
  f.setStatus({ ok: true, completed: true, status: 'approved', paymentStatus: 'approved', orderId: 'real-order', orderNumber: 'AR-TEST' });
  f.setUser({ email: 'other@example.invalid' }); await assert.rejects(f.pending.recoverPendingPayment('buyer@example.invalid'), /cuenta/); assert.equal((await f.cart.getCartItems())[0].quantity, 2);
  f.setUser({ email: 'buyer@example.invalid' }); await Promise.all([f.pending.recoverPendingPayment('buyer@example.invalid'), f.pending.recoverPendingPayment('buyer@example.invalid')]);
  const remaining = await f.cart.getCartItems(); assert.equal(remaining.length, 2); assert.equal(remaining[0].quantity, 1); assert.equal(remaining[1].product.condition, 'used');
  assert.equal(await f.pending.getPendingPayment('buyer@example.invalid'), null);
});

test('a lost checkout response persists an explicit uncertainty; dismissal neither clears cart nor contacts provider', async () => {
  const f = fixture(); await f.cart.addProductToCart(product);
  const items = f.pricing.checkoutItems(await f.cart.getCartItems());
  await f.pending.saveUncertainCheckout('buyer@example.invalid', { phase: 'uncertain', createdAt: new Date().toISOString(), items });
  const restarted = load('lib/pending-payment.ts', f.mocks);
  assert.equal((await restarted.getUncertainCheckout('buyer@example.invalid')).phase, 'uncertain');
  assert.equal(await restarted.getPendingPayment('buyer@example.invalid'), null);
  await assert.rejects(restarted.saveUncertainCheckout('buyer@example.invalid', { phase: 'uncertain', items }), /anterior/);
  assert.equal(await restarted.recoverPendingPayment('buyer@example.invalid'), null); assert.equal(f.calls.length, 0);
  await restarted.clearUncertainCheckout('buyer@example.invalid'); assert.equal((await f.cart.getCartItems()).length, 1); assert.equal(f.calls.length, 0);
  await restarted.saveUncertainCheckout('buyer@example.invalid', { phase: 'uncertain', items });
  await restarted.savePendingPayment('buyer@example.invalid', { checkoutSessionId: 'cccccccccccccccccccccccc', url: 'https://www.mercadopago.com.ar/checkout', items });
  assert.equal(await restarted.getUncertainCheckout('buyer@example.invalid'), null);
  await restarted.clearUncertainCheckout('buyer@example.invalid'); assert.ok(await restarted.getPendingPayment('buyer@example.invalid'), 'local dismissal must not erase a recoverable session');
});
test('changing an external ASIN drops stale offer IDs; missing explicit product facts require review', () => {
  const { selectedExternalOfferIdentity } = load('lib/external-product-selection.ts');
  const original = 'https://www.amazon.com/dp/B012345678?smid=SELLER';
  assert.equal(selectedExternalOfferIdentity(original, original, { sourceId: 'B012345678', offerId: 'offer-old' }, {}).offerId, 'offer-old');
  const changed = selectedExternalOfferIdentity(original, 'https://www.amazon.com/dp/B012345679', { sourceId: 'B012345678', offerId: 'offer-old' }, {});
  assert.equal(changed.sourceId, 'B012345679'); assert.equal(changed.offerId, undefined);
  const { offeredIdentityIssue, resolvedSelectionIssue } = load('lib/product-identity.ts');
  assert.equal(resolvedSelectionIssue(product, product), '');
  assert.match(resolvedSelectionIssue(product, { ...product, selectedOptions: { Talle: '10', Color: 'Azul' } }), /no confirmó/);
  assert.match(resolvedSelectionIssue(product, { ...product, selectedOptions: {} }), /no confirmó/);
  assert.equal(offeredIdentityIssue({ condition: 'used', model: 'M1', pack: '2', sizeSystem: 'US' }, product), 'Necesitamos revisar la condición de la oferta elegida. La ficha cambió o no permite confirmarlo.');
  assert.equal(offeredIdentityIssue({ condition: 'new', model: 'M1', pack: '2', sizeSystem: 'US' }, product), '');
  assert.equal(offeredIdentityIssue({ condition: 'unknown' }, product), '', 'unknown is not evidence of new or an explicit purchase restriction');
  assert.match(offeredIdentityIssue({ condition: 'new' }, { title: 'Synthetic' }), /revisar/);
  assert.equal(offeredIdentityIssue({}, { title: 'Synthetic' }), '');
});

test('US, UK and unqualified size stay distinct throughout variant confirmation', () => {
  const api = load('lib/api.ts', { './config': { buildApiUrl: value => 'https://shopx.example.invalid' + value } });
  const base = { slug: 'sizing', title: 'Synthetic', shopifyVariants: [
    { id: 'us9', sku: 'US9', selectedOptions: { 'US Size': '9' }, priceUSD: 20 },
    { id: 'uk9', sku: 'UK9', selectedOptions: { 'UK Size': '9' }, priceUSD: 30 },
    { id: 'us10', sku: 'US10', selectedOptions: { 'US Size': '10' }, priceUSD: 20 },
    { id: 'uk10', sku: 'UK10', selectedOptions: { 'UK Size': '10' }, priceUSD: 30 },
  ] };
  const groups = api.getSelectableOptionGroups(base);
  assert.ok(groups.some(group => group.name === 'Talle (US)'));
  assert.ok(groups.some(group => group.name === 'Talle (UK)'));
  assert.equal(api.findMatchingProductVariant(base, { 'Talle (UK)': '9' }).id, 'uk9');
  assert.equal(api.findMatchingProductVariant(base, { Talle: '9' }), null);
  const selected = api.applySelectedProductOptions({ ...base, selectedVariantId: 'us9' }, { 'Talle (UK)': '9' });
  assert.equal(selected.selectedVariantId, 'uk9'); assert.equal(selected.selectedOptions['Talle (US)'], undefined);
});
