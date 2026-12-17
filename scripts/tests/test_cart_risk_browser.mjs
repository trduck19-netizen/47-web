/**
 * Uses a disposable Chromium browser and a local Vite fixture only.
 * Run from the repo root: node scripts/tests/test_cart_risk_browser.mjs
 * Optional: CHROMIUM=/path/to/chromium CART_RISK_SCREENSHOTS=/output/directory
 */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { createServer } from 'vite';
import react from '@vitejs/plugin-react';

let tier = 'CAUTION';
let lastOrder;
let rejectNext = false;
let failRiskNext = false;
let requestCount = 0;
const fixtureHtml = '<!DOCTYPE html><html><head><meta charset="utf-8"></head><body><div id="root"></div><script type="module" src="/scripts/tests/fixtures/cart-risk-browser.tsx"></script></body></html>';
const fixtureRisk = (seller, current) => ({
  seller_id: seller,
  risk_tier: current,
  risk_score: { CAUTION: 40, HIGH: 80, BLOCKED: 100, SAFE: 0 }[current],
  hard_blocked: current === 'BLOCKED',
  requires_acknowledgement: current === 'HIGH',
  caution_advisory: current === 'CAUTION',
  signal_count: current === 'CAUTION' ? 1 : current === 'SAFE' ? 0 : 2,
  signal_types: [],
  has_official_flag: false,
  has_internal_ban_link: false,
});
const viteCacheDir = await mkdtemp(join(tmpdir(), 'mall-cart-risk-vite-'));
const server = await createServer({
  configFile: false,
  cacheDir: viteCacheDir,
  plugins: [
    react(),
    {
      name: 'cart-risk-fixture',
      configureServer(vite) {
        vite.middlewares.use(async (req, res, next) => {
          const url = new URL(req.url, 'http://localhost');
          if (url.pathname.endsWith('/cart-risk-fixture')) {
            res.setHeader('Content-Type', 'text/html; charset=utf-8');
            res.end(await vite.transformIndexHtml(req.url, fixtureHtml));
            return;
          }
          if (!url.pathname.startsWith('/api/')) return next();
          res.setHeader('Content-Type', 'application/json');
          if (url.pathname === '/api/marketplace/shop-risk') {
            requestCount++;
            if (failRiskNext) {
              failRiskNext = false;
              res.statusCode = 503;
              res.setHeader('Cache-Control', 'no-store');
              res.end(JSON.stringify({ success: false, error: 'Simulated transient shop-risk outage' }));
              return;
            }
            const products = (url.searchParams.get('product_ids') || '').split(',').filter(Boolean);
            const productSellers = Object.fromEntries(products.map(id => [id, id === 'fixture-high-product' ? 'fixture-high' : 'fixture-safe']));
            const sellers = [...(url.searchParams.get('seller_ids') || '').split(',').filter(Boolean), ...Object.values(productSellers)];
            res.setHeader('Cache-Control', 'no-store');
            res.end(JSON.stringify({
              success: true,
              risks: Object.fromEntries(sellers.map(id => [id, fixtureRisk(id, id === 'fixture-high' ? tier : 'SAFE')])),
              product_sellers: productSellers,
            }));
            return;
          }
          if (url.pathname === '/api/seller-orders/multi' && req.method === 'POST') {
            let body = '';
            for await (const chunk of req) body += chunk;
            lastOrder = JSON.parse(body);
            if (rejectNext) {
              rejectNext = false;
              tier = 'BLOCKED';
              res.statusCode = 403;
              res.end(JSON.stringify({ success: false, error: 'Fixture shop is blocked' }));
              return;
            }
            res.end(JSON.stringify({ success: true, parent_order: { id: 'fixture-order', status: 'PENDING_PAYMENT' } }));
            return;
          }
          res.end(JSON.stringify({ success: true, items: [], vouchers: [], data: [] }));
        });
      },
    },
  ],
  server: { host: '127.0.0.1', port: 0, hmr: false },
});

const profile = await mkdtemp(join(tmpdir(), 'mall-cart-risk-'));
const chrome = spawn(process.env.CHROMIUM || 'chromium', [
  '--headless=new', '--disable-gpu', '--disable-dev-shm-usage', '--no-sandbox', '--disable-background-networking',
  '--remote-debugging-port=0', '--window-size=1366,768', `--user-data-dir=${profile}`, 'about:blank',
], { stdio: 'ignore' });
const pending = new Map();
const browserErrors = [];
let socket;
let sequence = 0;
const send = (method, params = {}) => new Promise((resolve, reject) => {
  const id = ++sequence;
  const timeout = setTimeout(() => { pending.delete(id); reject(new Error(`CDP timeout: ${method}`)); }, 25000);
  pending.set(id, (value) => {
    clearTimeout(timeout);
    if (value.error) reject(new Error(JSON.stringify(value.error)));
    else resolve(value.result);
  });
  socket.send(JSON.stringify({ id, method, params }));
});
const evaluate = async (expression) => {
  const { result, exceptionDetails } = await send('Runtime.evaluate', { expression, returnByValue: true });
  if (exceptionDetails) throw new Error(exceptionDetails.exception?.description || exceptionDetails.text);
  return result.value;
};
const waitFor = async (predicate, label) => {
  const end = Date.now() + 40000;
  while (Date.now() < end) {
    if (await predicate()) return;
    await delay(50);
  }
  throw new Error(`Timed out: ${label}`);
};
const matches = (expression, label = expression) => waitFor(() => evaluate(expression), label);
const click = selector => evaluate(`document.querySelector(${JSON.stringify(selector)}).click()`);
const exists = (selector) => `!!document.querySelector(${JSON.stringify(selector)})`;
const contains = (selector, text) => `document.querySelector(${JSON.stringify(selector)})?.textContent.includes(${JSON.stringify(text)})`;
const proceeding = `document.querySelector('[data-testid=cart-proceed-checkout]')`;
const high = '[data-risk-tier=HIGH]';
const caution = '[data-risk-tier=CAUTION]';
const blocked = '[data-risk-tier=BLOCKED]';
const screen = async (name) => {
  if (!process.env.CART_RISK_SCREENSHOTS) return;
  const output = process.env.CART_RISK_SCREENSHOTS;
  await mkdir(output, { recursive: true });
  const shot = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
  await writeFile(join(output, name + '.png'), Buffer.from(shot.data, 'base64'));
};
const open = async (locale) => {
  await send('Page.navigate', { url: `${origin}${locale === 'en' ? '/en' : ''}/cart-risk-fixture?lang=${locale}` });
  await matches(contains('#fixture-language', locale));
};
const reopenCart = async () => {
  await click('#fixture-toggle-cart');
  await matches('!' + exists('[data-testid=cart-proceed-checkout]'));
  await click('#fixture-toggle-cart');
};
let origin;
try {
  await server.listen();
  origin = `http://127.0.0.1:${server.httpServer.address().port}`;
  let port;
  await waitFor(async () => {
    try { [port] = (await readFile(join(profile, 'DevToolsActivePort'), 'utf8')).split('\n'); } catch {}
    return port;
  }, 'Chromium debugging ready');
  const targets = await fetch(`http://127.0.0.1:${port}/json/list`).then(r => r.json());
  socket = new WebSocket(targets[0].webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    socket.addEventListener('open', resolve, { once: true });
    socket.addEventListener('error', reject, { once: true });
  });
  socket.addEventListener('message', ({ data }) => {
    const frame = JSON.parse(data);
    if (frame.method === 'Runtime.exceptionThrown') {
      browserErrors.push(frame.params.exceptionDetails.exception?.description || frame.params.exceptionDetails.text);
    }
    if (pending.has(frame.id)) {
      pending.get(frame.id)(frame);
      pending.delete(frame.id);
    }
  });

  await send('Runtime.enable');
  for (const locale of ['vi', 'en']) {
    // C-B3 & C-B4: Verify fail-closed Retry UI on transient shop-risk failure + visual screenshot + clean recovery
    tier = 'CAUTION';
    failRiskNext = true;
    await open(locale);
    const retryBtnSelector = '[data-testid=shop-risk-retry-btn]';
    const retryText = locale === 'vi' ? 'Th\u1eed l\u1ea1i' : 'Try again';
    await matches(`Array.from(document.querySelectorAll('button')).some(b => b.textContent?.includes(${JSON.stringify(retryText)}))`, 'ShopRiskRetry button visible');
    await matches(`${proceeding}?.disabled === true`, 'Checkout disabled while risk check failed');
    await screen(`cart-risk-retry-${locale}`);
    await evaluate(`(Array.from(document.querySelectorAll('button')).find(b => b.textContent?.includes(${JSON.stringify(retryText)})))?.click()`);

    await matches(contains(caution, locale === 'vi'
      ? 'Gian h\u00e0ng n\u00e0y c\u00f3 1 b\u00e1o c\u00e1o l\u1eeba \u0111\u1ea3o tr\u00ean c\u00e1c ngu\u1ed3n ch\u1ed1ng l\u1eeba \u0111\u1ea3o. H\u00e3y ki\u1ec3m tra k\u1ef9 th\u00f4ng tin tr\u01b0\u1edbc khi thanh to\u00e1n.'
      : 'This shop has 1 scam report in anti-fraud sources. Check the details carefully before paying.'));
    await matches(`${proceeding}?.disabled === false`);
    await screen(`cart-risk-caution-${locale}`);

    tier = 'HIGH';
    await reopenCart();
    await matches(contains(high, locale === 'vi'
      ? 'C\u1ea3nh b\u00e1o r\u1ee7i ro cao: Gian h\u00e0ng n\u00e0y tr\u00f9ng kh\u1edbp nhi\u1ec1u b\u00e1o c\u00e1o l\u1eeba \u0111\u1ea3o. Ch\u1ec9 ti\u1ebfp t\u1ee5c thanh to\u00e1n khi b\u1ea1n \u0111\u00e3 ki\u1ec3m tra k\u1ef9 v\u00e0 ch\u1eafc ch\u1eafn v\u1ec1 giao d\u1ecbch.'
      : 'High risk warning: This shop matches multiple scam reports. Proceed with payment only after checking the details carefully and making sure the transaction is safe.'));
    await matches(contains(high, locale === 'vi' ? 'T\u00f4i \u0111\u00e3 hi\u1ec3u r\u1ee7i ro'
      : 'I have read this HIGH risk warning and acknowledge the risk before proceeding'));
    await matches(`${proceeding}?.disabled === true`);
    await screen(`cart-risk-high-${locale}`);
    await click('[data-testid=shop-risk-high-ack-checkbox]');
    await matches(`${proceeding}?.disabled === false`);
    if (locale === 'vi') {
      // Simulate a stale retail UI gracefully handling the order service's protective refusal.
      rejectNext = true;
      const before = requestCount;
      await click('[data-testid=cart-proceed-checkout]');
      await matches(exists(blocked));
      assert.ok(requestCount > before, 'A rejected order left the cart risk stale');
      assert.equal(lastOrder.risk_acknowledged_seller_ids.join(','), 'fixture-high');
    } else {
      tier = 'BLOCKED';
      await reopenCart();
      await matches(exists(blocked));
    }
    await matches(contains('[data-testid=cart-store-card-fixture-high]', locale === 'vi' ? '\u0110\u00e3 kh\u00f3a — Kh\u00f4ng thanh to\u00e1n' : 'Blocked — Excluded'));
    await matches(exists('[data-testid=remove-blocked-shop-fixture-high]'));
    await matches("document.querySelectorAll('[data-testid=cart-store-card-fixture-high] button:disabled').length === 2");
    await matches(contains('[data-testid=cart-eligible-subtotal]', '60 Core'));
    await matches(`${proceeding}?.disabled === false`);
    await screen(`cart-risk-blocked-${locale}`);

    if (locale === 'vi') {
      await click('[data-testid=cart-proceed-checkout]');
      await waitFor(() => lastOrder?.items?.length === 1, 'eligible subset sent to checkout');
      assert.deepEqual(lastOrder.items, [{ product_id: 'fixture-safe-product', quantity: 1 }]);
      assert.deepEqual(lastOrder.risk_acknowledged_seller_ids, []);
    }

    await click('#fixture-toggle-cart');
    tier = 'SAFE';
    await click('#fixture-toggle-buy-now');
    await matches(exists('fieldset legend'));
    assert.equal(await evaluate(exists('[data-testid=shop-risk-banner]')), false);
    await click('#fixture-toggle-buy-now');
    tier = 'BLOCKED';
    await click('#fixture-toggle-buy-now');
    await matches(exists(blocked));
    assert.equal(await evaluate(exists('fieldset legend')), false, 'Blocked Buy Now exposes the payment selector');
    await screen(`buy-now-risk-blocked-${locale}`);
    console.log(`PASS ${locale}: CAUTION/HIGH wording, high acknowledgement, blocked cart badge and safe subtotal, eligible checkout, blocked payment selector`);
  }
} catch (error) {
  if (browserErrors.length) console.error(browserErrors.join('\n'));
  console.error('CART_RISK_BROWSER_ERROR:', error?.stack || error);
  process.exitCode = 1;
} finally {
  socket?.close();
  const exited = new Promise(resolve => chrome.once('exit', resolve));
  chrome.kill();
  await Promise.race([exited, delay(2000)]);
  await Promise.race([server.close(), delay(1500)]);
  await rm(profile, { recursive: true, force: true }).catch(() => {});
  await rm(viteCacheDir, { recursive: true, force: true }).catch(() => {});
  process.exit(process.exitCode ?? 0);
}
