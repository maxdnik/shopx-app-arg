/* global __dirname */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');
const crypto = require('node:crypto');
const root = path.resolve(__dirname, '..');
const product = { id: 'synthetic-product', slug: 'synthetic-product', title: 'Synthetic product', priceUSD: 10, selectedOptions: { Talle: '9' } };
const flush = async () => { for (let i = 0; i < 40; i++) await new Promise(resolve => setImmediate(resolve)); };
function flatten(node) { return !node || typeof node !== 'object' ? [] : [node, ...[node.props?.children].flat(Infinity).flatMap(flatten)]; }
function text(node) { return node == null ? '' : typeof node !== 'object' ? String(node) : [node.props?.children].flat(Infinity).map(text).join(' '); }
function fixture({ guest = false, lostResponse = false, switchAccountAfterPost = false } = {}) {
  const storage = new Map(), hooks = [], cache = new Map(), events = [], alerts = [];
  let index = 0, focus, activate, timer, posts = 0, statusReads = 0, status = { ok: true, status: 'preference_created', paymentStatus: '', completed: false };
  let user = guest ? null : { email: 'buyer@example.invalid', fullName: 'Synthetic', dni: 'synthetic', address: { province: 'Buenos Aires', city: 'La Plata', postalCode: '1900', streetName: 'Synthetic', streetNumber: '1' } };
  const auth = { getStoredUser: async () => user, getAppAccount: async () => ({ user, checkoutProfile: { complete: true, missingFields: [] } }) };
  const storageApi = { getItem: async key => storage.get(key) || null, setItem: async (key, value) => storage.set(key, value), removeItem: async key => storage.delete(key) };
  const native = { ActivityIndicator: 'ActivityIndicator', Text: 'Text', View: 'View', ScrollView: 'ScrollView', TextInput: 'TextInput', Image: 'Image', TouchableOpacity: 'TouchableOpacity',
    StyleSheet: { create: value => value }, Alert: { alert: (...args) => alerts.push(args) },
    AppState: { addEventListener: (_name, callback) => { activate = callback; return { remove() {} }; } },
    Linking: { openURL: async url => { assert.ok([...storage.values()].some(value => JSON.parse(value).checkoutSessionId === 'aaaaaaaaaaaaaaaaaaaaaaaa'), 'persist the attempt before opening provider'); events.push({ opened: url }); } } };
  const jsx = (type, props) => ({ type, props });
  const mocks = {
    react: { useState(initial) { const at = index++; if (!(at in hooks)) hooks[at] = typeof initial === 'function' ? initial() : initial; return [hooks[at], value => { hooks[at] = typeof value === 'function' ? value(hooks[at]) : value; }]; }, useRef(initial) { const at = index++; return hooks[at] ||= { current: initial }; }, useCallback: callback => callback },
    'react/jsx-runtime': { jsx, jsxs: jsx }, 'react-native': native,
    'expo-router': { router: { push: value => events.push({ push: value }), replace: value => events.push({ replace: value }), back() {} }, useFocusEffect: callback => { focus = callback; } },
    '@expo/vector-icons': { Feather: 'Feather', MaterialCommunityIcons: 'Icon' }, 'react-native-safe-area-context': { useSafeAreaInsets: () => ({ top: 0, bottom: 0 }) },
    '@react-native-async-storage/async-storage': storageApi,
    'expo-crypto': { CryptoDigestAlgorithm: { SHA256: 'sha256' }, digestStringAsync: async (_, value) => crypto.createHash('sha256').update(value).digest('hex') },
    '../components/AppBottomNav': { AppBottomNav: 'Nav' }, '../components/PriceSummary': { PriceSummary: 'Summary' },
    '../lib/auth': auth, './auth': auth,
    '../lib/benefit-attempt': { getPendingBenefitAttempt: async () => null },
    '../lib/orders': { createMercadoPagoCheckout: async payload => { posts++; assert.ok([...storage.values()].some(value => JSON.parse(value).phase === 'uncertain'), 'persist uncertainty before POST'); assert.equal(payload.items[0].selections.Talle, '9'); if (lostResponse) throw new Error('Synthetic lost response'); if (switchAccountAfterPost) user = { ...user, email: 'other@example.invalid' }; return { ok: true, checkoutSessionId: 'aaaaaaaaaaaaaaaaaaaaaaaa', totalARS: 10000, init_point: 'https://www.mercadopago.com.ar/checkout' }; } },
  };
  class ApiError extends Error {}
  const requestApi = { ApiError, request: async url => {
    if (url.startsWith('/api/app/checkout/status')) { statusReads++; return status; }
    if (url === '/api/app/cart/preview') return { ok: true, totalUSD: 10, totalARS: 10000, exchangeRateUsed: 1000, checkoutEnabled: true, items: [{ priceUSD: 10 }], pricingBreakdown: [{ label: 'Precio', amount: 10 }] };
    throw new Error('Unexpected request: ' + url);
  } };
  mocks['./request'] = requestApi; mocks['../lib/request'] = requestApi;
  function load(relative) {
    const filename = path.resolve(root, relative); if (cache.has(filename)) return cache.get(filename);
    const target = { exports: {} }; cache.set(filename, target.exports);
    const code = ts.transpileModule(fs.readFileSync(filename, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true } }).outputText;
    vm.runInNewContext(code, { module: target, exports: target.exports, process: { env: {} }, URL, Date, AbortController, console: { log() {} },
      setInterval: callback => { timer = callback; return 1; }, clearInterval() {}, setTimeout, clearTimeout,
      require(id) { if (id in mocks) return mocks[id]; if (id.startsWith('.')) { const base = path.resolve(path.dirname(filename), id); return load(fs.existsSync(base + '.ts') ? base + '.ts' : base + '.tsx'); } throw new Error('Forbidden dependency: ' + id); } }, { filename });
    return target.exports;
  }
  const cart = load('lib/cart-store.ts'), Screen = load('app/cart.tsx').default;
  return { cart, storage, events, alerts, posts: () => posts, statusReads: () => statusReads, render: () => { index = 0; return Screen(); }, focus: () => focus(), activate: () => activate('active'), tick: () => timer(), approve: () => { status = { ok: true, status: 'approved', paymentStatus: 'approved', completed: true, orderId: 'approved-order', orderNumber: 'AR-TEST' }; } };
}
function button(tree, label) { const found = flatten(tree).find(node => node.type === 'TouchableOpacity' && text(node).includes(label)); assert.ok(found, label); return found; }
test('actual cart component persists before payment, reconciles on return, preserves added items and never posts from a callback', async () => {
  const f = fixture(); await f.cart.addProductToCart(product); f.render(); const cleanup = f.focus(); await flush(); let tree = f.render();
  flatten(tree).find(node => node.props?.accessibilityRole === 'checkbox').props.onPress(); tree = f.render();
  await button(tree, 'Pagar con Mercado Pago').props.onPress(); await flush(); assert.equal(f.posts(), 1, JSON.stringify(f.alerts)); assert.equal(f.events.filter(e => e.opened).length, 1);
  f.activate(); await flush(); tree = f.render(); assert.match(text(tree), /verificando el pago/); assert.equal(f.posts(), 1);
  for (let i = 0; i < 12; i++) { f.tick(); await flush(); }
  assert.equal(f.statusReads(), 7, 'one focus read plus at most six automatic polls');
  await f.cart.addProductToCart({ ...product, slug: 'new-item', id: 'new-item' }); f.approve(); f.activate(); await flush(); tree = f.render();
  assert.equal((await f.cart.getCartItems()).length, 1); assert.equal((await f.cart.getCartItems())[0].product.id, 'new-item'); assert.match(text(tree), /Pedido confirmado/); assert.equal(f.posts(), 1); cleanup();
});
test('actual cart component retains uncertain POST and guest login carries a safe return target', async () => {
  const f = fixture({ lostResponse: true }); await f.cart.addProductToCart(product); f.render(); const cleanup = f.focus(); await flush(); let tree = f.render();
  flatten(tree).find(node => node.props?.accessibilityRole === 'checkbox').props.onPress(); tree = f.render(); await button(tree, 'Pagar con Mercado Pago').props.onPress(); await flush();
  f.activate(); await flush(); tree = f.render(); assert.match(text(tree), /No tenemos un identificador/, JSON.stringify(f.alerts)); assert.equal(f.posts(), 1); assert.equal(f.events.filter(e => e.opened).length, 0);
  button(tree, 'Revisé mis pedidos').props.onPress(); const dialog = f.alerts.at(-1); assert.match(dialog[1], /no cancela ningún pago/);
  dialog[2].find(action => action.text === 'Ya revisé; descartar aviso').onPress(); await flush();
  assert.equal(f.posts(), 1); assert.equal((await f.cart.getCartItems()).length, 1); assert.equal([...f.storage.values()].some(value => JSON.parse(value).phase === 'uncertain'), false); cleanup();
  const guest = fixture({ guest: true }); await guest.cart.addProductToCart(product); guest.render(); const stop = guest.focus(); await flush(); tree = guest.render();
  await button(tree, 'Iniciar sesión').props.onPress(); await flush(); assert.equal(guest.events.at(-1).push.pathname, '/profile'); assert.equal(guest.events.at(-1).push.params.returnTo, 'cart'); stop();
});

test('a response arriving after an account switch remains recoverable only by the initiating account', async () => {
  const f = fixture({ switchAccountAfterPost: true }); await f.cart.addProductToCart(product); f.render(); const cleanup = f.focus(); await flush(); let tree = f.render();
  flatten(tree).find(node => node.props?.accessibilityRole === 'checkbox').props.onPress(); tree = f.render();
  await button(tree, 'Pagar con Mercado Pago').props.onPress(); await flush();
  const ownerKey = 'SHOPX_PENDING_PAYMENT_V1_' + crypto.createHash('sha256').update('buyer@example.invalid').digest('hex');
  const otherKey = 'SHOPX_PENDING_PAYMENT_V1_' + crypto.createHash('sha256').update('other@example.invalid').digest('hex');
  assert.equal(JSON.parse(f.storage.get(ownerKey)).checkoutSessionId, 'aaaaaaaaaaaaaaaaaaaaaaaa');
  assert.equal(f.storage.has(otherKey), false); assert.equal(f.events.filter(event => event.opened).length, 0);
  assert.equal(f.posts(), 1); assert.equal((await f.cart.getCartItems()).length, 1); cleanup();
});
