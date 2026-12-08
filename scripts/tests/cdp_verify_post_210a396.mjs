#!/usr/bin/env node
/**
 * scripts/tests/cdp_verify_post_210a396.mjs
 *
 * Real headless Chromium CDP verifier for Post-210a396 fixes (§1, §2, §3, §4(c)):
 * - Mode 1 (local fixture, default): spins up a local Vite server with minimal mock store/news API
 *   so §1, §2, and §3 can be verified in real Chromium BEFORE deploy.
 * - Mode 2 (live verification): pass `--base-url=https://universal-mall-shop.pages.dev`
 *   and optional `--admin-url=https://admin-universal-mall.pages.dev --log-file=docs/cdp_verify_<sha>.log`
 *   to verify live SSR headers, CSP, /en/ -> /en/news -> Back -> re-click English -> reload,
 *   3 homepage news cards with thumbnails + unified count, and /gian-hang/:slug Find Similar click #1.
 */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path, { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

const DEFAULT_CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';

function parseArgs(argv) {
  const out = { baseUrl: '', adminUrl: '', storeSlug: 'anhlinh', logFile: '' };
  for (let i = 2; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--base-url=')) out.baseUrl = a.slice('--base-url='.length).replace(/\/+$/, '');
    else if (a === '--base-url' && argv[i + 1]) out.baseUrl = argv[++i].replace(/\/+$/, '');
    else if (a.startsWith('--admin-url=')) out.adminUrl = a.slice('--admin-url='.length).replace(/\/+$/, '');
    else if (a === '--admin-url' && argv[i + 1]) out.adminUrl = argv[++i].replace(/\/+$/, '');
    else if (a.startsWith('--store-slug=')) out.storeSlug = a.slice('--store-slug='.length).trim();
    else if (a.startsWith('--log-file=')) out.logFile = a.slice('--log-file='.length).trim();
    else if (a === '--log-file' && argv[i + 1]) out.logFile = argv[++i].trim();
  }
  return out;
}

const args = parseArgs(process.argv);
const isLiveMode = Boolean(args.baseUrl);
const logLines = [];
function log(line) {
  const s = String(line);
  logLines.push(s);
  console.log(s);
}

let viteServer = null;
let viteCacheDir = null;
let chrome = null;
let profile = null;
let socket = null;

try {
  let origin = args.baseUrl;

  if (!isLiveMode) {
    const { createServer } = await import('vite');
    const react = (await import('@vitejs/plugin-react')).default;
    viteCacheDir = await mkdtemp(join(tmpdir(), 'mall-post210-vite-'));
    viteServer = await createServer({
      configFile: path.resolve(process.cwd(), 'vite.config.ts'),
      cacheDir: viteCacheDir,
      server: { host: '127.0.0.1', port: 0, hmr: false },
      plugins: [
        {
          name: 'post-210a396-mock-api',
          configureServer(vite) {
            vite.middlewares.use(async (req, res, next) => {
              const url = new URL(req.url || '/', 'http://127.0.0.1');
              if (!url.pathname.startsWith('/api/')) return next();
              res.setHeader('Content-Type', 'application/json; charset=utf-8');
              if (url.pathname === '/api/marketplace/products') {
                res.end(
                  JSON.stringify({
                    success: true,
                    items: [
                      {
                        id: 'prod_cdp_1',
                        seller_id: 'seller_cdp_1',
                        seller_slug: 'anhlinh',
                        seller_name: 'AnhLinh Digital',
                        name: 'ChatGPT Plus 1 Month',
                        name_en: 'ChatGPT Plus 1 Month',
                        category: 'AI_ACCOUNTS',
                        price_vnd: 99000,
                        stock_quantity: 12,
                        image_url: '/icon-192.webp',
                        status: 'ACTIVE',
                      },
                      {
                        id: 'prod_cdp_2',
                        seller_id: 'seller_cdp_2',
                        seller_slug: 'othershop',
                        seller_name: 'Other Digital',
                        name: 'ChatGPT Team 1 Month',
                        name_en: 'ChatGPT Team 1 Month',
                        category: 'AI_ACCOUNTS',
                        price_vnd: 109000,
                        stock_quantity: 5,
                        image_url: '/icon-192.webp',
                        status: 'ACTIVE',
                      },
                    ],
                  })
                );
                return;
              }
              if (url.pathname === '/api/stores/anhlinh') {
                res.end(
                  JSON.stringify({
                    success: true,
                    store: {
                      id: 'seller_cdp_1',
                      slug: 'anhlinh',
                      name: 'AnhLinh Digital',
                      status: 'ACTIVE',
                      verified: 1,
                      rating: 4.9,
                      total_sales: 50,
                      bio: 'Digital store',
                      is_vacation: false,
                    },
                  })
                );
                return;
              }
              if (url.pathname === '/api/stores/anhlinh/products') {
                res.end(
                  JSON.stringify({
                    success: true,
                    products: [
                      {
                        id: 'prod_cdp_1',
                        seller_id: 'seller_cdp_1',
                        seller_slug: 'anhlinh',
                        seller_name: 'AnhLinh Digital',
                        name: 'ChatGPT Plus 1 Month',
                        name_en: 'ChatGPT Plus 1 Month',
                        category_name: 'AI_ACCOUNTS',
                        price_core: 99000,
                        price_vnd: 99000,
                        stock_quantity: 12,
                        available_stock: 12,
                        image_url: '/icon-192.webp',
                        status: 'ACTIVE',
                      },
                    ],
                  })
                );
                return;
              }
              if (url.pathname === '/api/stores/anhlinh/ratings') {
                res.end(JSON.stringify({ success: true, avg_stars: 5, total_ratings: 1, ratings: [] }));
                return;
              }
              if (url.pathname === '/api/news') {
                res.end(JSON.stringify({ success: true, articles: [], total: 0 }));
                return;
              }
              if (url.pathname === '/api/marketplace/shop-risk') {
                res.end(JSON.stringify({ success: true, risks: {}, product_sellers: {} }));
                return;
              }
              if (url.pathname === '/api/announcements/active') {
                res.end(JSON.stringify({ success: true, announcements: [] }));
                return;
              }
              res.end(JSON.stringify({ success: true, items: [], data: [], games: [], products: [], vouchers: [] }));
            });
          },
        },
      ],
    });
    await viteServer.listen();
    origin = `http://127.0.0.1:${viteServer.httpServer.address().port}`;
  }

  log(`=== Post-210a396 Real Chromium CDP Verification (${isLiveMode ? 'LIVE' : 'LOCAL'}) ===`);
  log(`Origin: ${origin}`);

  // 0. Live SSR & Security Header Checks (§1 & §4(c))
  if (isLiveMode) {
    const checkHeaderHtml = async (pathStr, expectLang) => {
      const r = await fetch(`${origin}${pathStr}`, { redirect: 'follow' });
      const html = await r.text();
      assert.equal(r.status, 200, `${pathStr} should return 200`);
      const cl = (r.headers.get('content-language') || '').toLowerCase();
      assert.ok(cl.includes(expectLang), `${pathStr} Content-Language (${cl}) must include ${expectLang}`);
      assert.ok(
        new RegExp(`<html[^>]+lang="${expectLang}"`, 'i').test(html),
        `${pathStr} SSR HTML must contain <html lang="${expectLang}">`
      );
      if (expectLang === 'en') {
        assert.ok(html.includes('content="notranslate"'), `${pathStr} EN SSR HTML must contain meta google notranslate`);
      }
      const csp = r.headers.get('content-security-policy') || '';
      assert.ok(!csp.includes("'unsafe-eval'"), `${pathStr} CSP must not include 'unsafe-eval'`);
      assert.ok(!csp.includes('my.sepay.vn'), `${pathStr} CSP must not include unused my.sepay.vn`);
      return { status: r.status, cl, csp, xfo: r.headers.get('x-frame-options') };
    };

    await checkHeaderHtml('/en/', 'en');
    await checkHeaderHtml('/en/news', 'en');
    const storeHeaders = await checkHeaderHtml(`/gian-hang/${encodeURIComponent(args.storeSlug)}`, 'vi');
    assert.ok(
      storeHeaders.csp.includes('https://web.telegram.org'),
      'Shop /gian-hang/:slug CSP must allow Telegram Mini App frame-ancestors'
    );
    assert.equal(storeHeaders.xfo, null, 'Shop /gian-hang/:slug must not send X-Frame-Options: DENY');

    if (args.adminUrl) {
      const rAdmin = await fetch(`${args.adminUrl}/gian-hang/${encodeURIComponent(args.storeSlug)}`, {
        redirect: 'follow',
      });
      const adminCsp = rAdmin.headers.get('content-security-policy') || '';
      const adminXfo = rAdmin.headers.get('x-frame-options') || '';
      assert.equal(adminXfo.toUpperCase(), 'DENY', 'Admin host /gian-hang/* must enforce X-Frame-Options: DENY');
      assert.ok(adminCsp.includes("frame-ancestors 'none'"), "Admin host must enforce frame-ancestors 'none'");
      assert.ok(!adminCsp.includes("'unsafe-eval'"), "Admin host CSP must not include 'unsafe-eval'");
    }
    log('  ✅ [SSR & CSP] /en/, /en/news, /gian-hang/* host-scoped headers & CSP verified');
  }

  // Launch headless Chromium
  const chromeBin = process.env.CHROMIUM || (fs.existsSync(DEFAULT_CHROME) ? DEFAULT_CHROME : 'chromium');
  profile = await mkdtemp(join(tmpdir(), 'mall-post210-cdp-'));
  chrome = spawn(
    chromeBin,
    [
      '--headless=new',
      '--disable-gpu',
      '--disable-dev-shm-usage',
      '--no-sandbox',
      '--disable-background-networking',
      '--remote-debugging-port=0',
      '--window-size=1366,768',
      `--user-data-dir=${profile}`,
      'about:blank',
    ],
    { stdio: 'ignore' }
  );

  const pending = new Map();
  const runtimeErrors = [];
  const cspErrors = [];
  let seq = 0;

  const waitFor = async (predicate, label, timeoutMs = 35000) => {
    const end = Date.now() + timeoutMs;
    while (Date.now() < end) {
      if (await predicate()) return;
      await delay(100);
    }
    throw new Error(`Timed out waiting for: ${label}`);
  };

  let port = '';
  await waitFor(async () => {
    try {
      [port] = (await readFile(join(profile, 'DevToolsActivePort'), 'utf8')).split('\n');
    } catch {}
    return Boolean(port);
  }, 'Chromium DevToolsActivePort');

  const targets = await fetch(`http://127.0.0.1:${port}/json/list`).then((r) => r.json());
  const pageTarget = targets.find((t) => t.type === 'page') || targets[0];
  socket = new WebSocket(pageTarget.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    socket.addEventListener('open', resolve, { once: true });
    socket.addEventListener('error', reject, { once: true });
  });

  const send = (method, params = {}) =>
    new Promise((resolve, reject) => {
      const id = ++seq;
      const timer = setTimeout(() => {
        pending.delete(id);
        reject(new Error(`CDP timeout: ${method}`));
      }, 25000);
      pending.set(id, (msg) => {
        clearTimeout(timer);
        if (msg.error) reject(new Error(JSON.stringify(msg.error)));
        else resolve(msg.result);
      });
      socket.send(JSON.stringify({ id, method, params }));
    });

  socket.addEventListener('message', ({ data }) => {
    const frame = JSON.parse(String(data));
    if (frame.method === 'Runtime.exceptionThrown') {
      const msg = frame.params?.exceptionDetails?.exception?.description || frame.params?.exceptionDetails?.text || 'Exception';
      runtimeErrors.push(msg);
    }
    if (frame.method === 'Log.entryAdded') {
      const txt = String(frame.params?.entry?.text || '');
      if (/content security policy|csp|unsafe-eval/i.test(txt)) {
        cspErrors.push(txt);
      }
    }
    if (pending.has(frame.id)) {
      pending.get(frame.id)(frame);
      pending.delete(frame.id);
    }
  });

  const evaluate = async (expression) => {
    const { result, exceptionDetails } = await send('Runtime.evaluate', {
      expression,
      returnByValue: true,
      awaitPromise: true,
    });
    if (exceptionDetails) {
      throw new Error(exceptionDetails.exception?.description || exceptionDetails.text || 'Eval error');
    }
    return result?.value;
  };

  await send('Page.enable');
  await send('Runtime.enable');
  await send('Log.enable');

  // ---------------------------------------------------------------------------
  // Test 1: §1 & §2 — Fresh /en/ load, news thumbnails & unified total, /en/news -> Back -> re-click English -> reload
  // ---------------------------------------------------------------------------
  await send('Page.navigate', { url: `${origin}/en/` });
  await waitFor(
    () =>
      evaluate(`(function(){
        return document.documentElement.lang === 'en'
          && document.querySelectorAll('[data-testid="mall-home-news-card"]').length >= 3;
      })()`),
    '/en/ homepage with 3 news cards'
  );
  await delay(600);

  const homeSnap = await evaluate(`(function(){
    const html = document.documentElement;
    const meta = document.querySelector('meta[name="google"]');
    const cards = Array.from(document.querySelectorAll('[data-testid="mall-home-news-card"]'));
    const cardImgs = cards.map(c => {
      const img = c.querySelector('img');
      return { exists: !!img, complete: !!img?.complete, naturalWidth: Number(img?.naturalWidth || 0), src: img?.getAttribute('src') || '' };
    });
    const newsScopeEl = document.querySelector('[data-testid="mall-news-preview-scope"]');
    const viewAllEl = document.querySelector('[data-testid="mall-news-view-all-link"]');
    const bodyText = document.body.innerText || '';
    return {
      path: location.pathname,
      lang: html.lang,
      translate: html.getAttribute('translate'),
      hasNotranslateClass: html.classList.contains('notranslate'),
      metaContent: meta?.getAttribute('content') || '',
      cardCount: cards.length,
      cardImgs,
      newsScopeText: newsScopeEl?.textContent?.trim() || '',
      viewAllText: viewAllEl?.textContent?.trim() || '',
      overflowPx: Math.max(0, document.documentElement.scrollWidth - window.innerWidth),
      hasViNavLeak: /Sàn Thương Mại|Tin Tức Game/i.test(bodyText),
    };
  })()`);

  assert.equal(homeSnap.lang, 'en');
  assert.equal(homeSnap.translate, 'no');
  assert.equal(homeSnap.hasNotranslateClass, true);
  assert.equal(homeSnap.metaContent, 'notranslate');
  assert.equal(homeSnap.cardCount, 3, 'Homepage news preview must show 3 cards');
  assert.equal(homeSnap.overflowPx, 0, `/en/ overflowPx must be 0, got ${homeSnap.overflowPx}`);
  assert.equal(homeSnap.hasViNavLeak, false, '/en/ must not leak Vietnamese header text');
  for (let i = 0; i < homeSnap.cardImgs.length; i++) {
    assert.ok(homeSnap.cardImgs[i].exists, `Home news card ${i} must render thumbnail img`);
    assert.ok(
      homeSnap.cardImgs[i].complete && homeSnap.cardImgs[i].naturalWidth > 0,
      `Home news card ${i} thumbnail must load cleanly (${JSON.stringify(homeSnap.cardImgs[i])})`
    );
  }
  const homeTotalMatch = homeSnap.newsScopeText.match(/of\s+(\d+)\s+articles/i);
  assert.ok(homeTotalMatch, `Expected EN homepage scope "of N articles", got "${homeSnap.newsScopeText}"`);
  const homeNewsTotal = Number(homeTotalMatch[1]);
  assert.ok(homeNewsTotal >= 200, `Expected unified total >= 200 (not 10 or 3), got ${homeNewsTotal}`);
  log(`  ✅ [§1 & §2 Home /en/] lang=en, notranslate=ok, 3 thumbnails loaded, scope="${homeSnap.newsScopeText}", overflow=0`);

  // Navigate to /en/news via clicking "View all" link
  await evaluate(`document.querySelector('[data-testid="mall-news-view-all-link"]')?.click()`);
  await waitFor(
    () =>
      evaluate(`(function(){
        return location.pathname === '/en/news'
          && /Showing\\s+\\d+/.test(document.body.innerText || '');
      })()`),
    '/en/news page with EN pagination'
  );
  await delay(400);

  const newsSnap = await evaluate(`(function(){
    const text = document.body.innerText || '';
    const mShowing = text.match(/Showing\\s+\\d+\\s*-\\s*\\d+\\s+of\\s+(\\d+)\\s+more\\s+articles\\s+\\((\\d+)\\s+total\\s+with\\s+featured\\)/i);
    return {
      path: location.pathname,
      lang: document.documentElement.lang,
      showingMatch: mShowing ? mShowing[0] : '',
      gridTotal: mShowing ? Number(mShowing[1]) : 0,
      allTotal: mShowing ? Number(mShowing[2]) : 0,
      hasViPaginationLeak: /Đang hiển thị|Trang\\s+\\d+|Tiếp theo|bài viết/i.test(text),
      hasHeroPlusGridConsistent: text.includes(${JSON.stringify(String(homeNewsTotal))}),
      overflowPx: Math.max(0, document.documentElement.scrollWidth - window.innerWidth),
    };
  })()`);

  assert.equal(newsSnap.path, '/en/news');
  assert.equal(newsSnap.lang, 'en');
  assert.equal(newsSnap.hasViPaginationLeak, false, '/en/news pagination must have 0 Vietnamese strings');
  assert.equal(
    newsSnap.gridTotal,
    homeNewsTotal - 1,
    `/en/news grid pagination (${newsSnap.gridTotal}) should equal total (${homeNewsTotal}) - 1 hero article`
  );
  assert.equal(
    newsSnap.allTotal,
    homeNewsTotal,
    `/en/news pagination allTotal (${newsSnap.allTotal}) must match homepage total (${homeNewsTotal})`
  );
  assert.equal(newsSnap.overflowPx, 0, `/en/news overflowPx must be 0, got ${newsSnap.overflowPx}`);
  log(`  ✅ [§2 /en/news] path=/en/news, pagination="${newsSnap.showingMatch}" (hero+grid=${homeNewsTotal}), 0 VI leaks, overflow=0`);

  // History Back WITHOUT dismissing popup or scrolling
  await evaluate(`window.history.back()`);
  await waitFor(
    () =>
      evaluate(`(function(){
        return location.pathname === '/en/' || location.pathname === '/en';
      })()`),
    'Back navigation to /en/'
  );
  await delay(500);

  const backSnap = await evaluate(`(function(){
    const text = document.body.innerText || '';
    return {
      path: location.pathname,
      lang: document.documentElement.lang,
      hasNewsCards: document.querySelectorAll('[data-testid="mall-home-news-card"]').length,
      scopeText: document.querySelector('[data-testid="mall-news-preview-scope"]')?.textContent?.trim() || '',
      hasViNavLeak: /Sàn Thương Mại|Tin Tức Game/i.test(text),
    };
  })()`);
  assert.equal(backSnap.lang, 'en');
  assert.equal(backSnap.hasViNavLeak, false, 'Returning Back to /en/ must stay in English');
  assert.ok(backSnap.scopeText.includes(`of ${homeNewsTotal} articles`), `Back /en/ scope drifted: ${backSnap.scopeText}`);

  // Simulate Chrome Auto-Translate DOM mutation, then re-click active "English" option -> must immediately repaint EN!
  const beforeMutate = await evaluate(`(function(){
    const el = document.querySelector('[data-testid="mall-news-preview-scope"]');
    if (!el) return '';
    el.textContent = 'Đang hiển thị bản dịch giả lập của Chrome';
    return el.textContent;
  })()`);
  assert.ok(beforeMutate.includes('bản dịch giả lập'));

  await evaluate(`(function(){
    const enBtn = document.querySelector('[data-lang-option="en"]');
    if (enBtn) enBtn.click();
  })()`);
  await waitFor(
    () =>
      evaluate(`(function(){
        const t = document.querySelector('[data-testid="mall-news-preview-scope"]')?.textContent || '';
        return /Showing\\s+\\d+\\s+latest\\s+of\\s+\\d+\\s+articles/i.test(t);
      })()`),
    'Re-clicking active English option must repaint DOM back to EN immediately'
  );

  // Full reload of /en/
  await send('Page.reload', { ignoreCache: true });
  await waitFor(
    () =>
      evaluate(`(function(){
        return document.documentElement.lang === 'en'
          && document.querySelectorAll('[data-testid="mall-home-news-card"]').length >= 3;
      })()`),
    '/en/ reload stays EN'
  );
  log('  ✅ [§1 Back + Re-click EN + Reload] /en/ -> /en/news -> Back -> re-click English DOM recovery -> reload all EN!');

  // ---------------------------------------------------------------------------
  // Test 2: §3 — PublicStoreView dialog "Tìm sản phẩm tương tự" opens SimilarProductsModal on click #1
  // ---------------------------------------------------------------------------
  await send('Page.navigate', { url: `${origin}/gian-hang/${encodeURIComponent(args.storeSlug)}` });
  await waitFor(
    () =>
      evaluate(`(function(){
        const buttons = Array.from(document.querySelectorAll('button, [role="button"]'));
        return document.body.innerText.length > 100 && buttons.length > 5;
      })()`),
    `/gian-hang/${args.storeSlug} store render`
  );
  await delay(700);

  const storeOverflow = await evaluate(`Math.max(0, document.documentElement.scrollWidth - window.innerWidth)`);
  assert.equal(storeOverflow, 0, `/gian-hang/${args.storeSlug} overflowPx must be 0, got ${storeOverflow}`);

  // Open the first product detail dialog on the store page
  await waitFor(
    () =>
      evaluate(`(function(){
        const els = Array.from(document.querySelectorAll('article, [role="button"], button, .group'));
        return els.some(e => /₫|đ|VND|Core|Xem chi tiết|Mua ngay/i.test(e.textContent || ''));
      })()`),
    'Store product cards rendered'
  );
  const openedCard = await evaluate(`(function(){
    const mediaTrigger = document.querySelector('article .cursor-pointer');
    if (mediaTrigger) {
      mediaTrigger.click();
      return true;
    }
    const btns = Array.from(document.querySelectorAll('article button'));
    const buyBtn = btns.find(b => /Chi tiết|Mua ngay|Xem gói|Buy|Details/i.test(b.textContent || ''));
    if (buyBtn) { buyBtn.click(); return true; }
    return false;
  })()`);
  assert.equal(openedCard, true, 'Must find and click a product card on store page');

  await waitFor(
    () => evaluate(`!!document.querySelector('[data-testid="public-store-find-similar-btn"]')`),
    'PublicStoreView dialog with [data-testid="public-store-find-similar-btn"]'
  );

  // Click Find Similar ONCE (Click #1) -> dialog closes AND SimilarProductsModal opens!
  await evaluate(`document.querySelector('[data-testid="public-store-find-similar-btn"]').click()`);
  await waitFor(
    () =>
      evaluate(`(function(){
        const similar = document.querySelector('[data-testid="similar-products-modal"]');
        const storeBtnStillVisible = !!document.querySelector('[data-testid="public-store-find-similar-btn"]');
        return !!similar && !storeBtnStillVisible;
      })()`),
    'Click #1 on public-store-find-similar-btn must close store dialog and open SimilarProductsModal'
  );
  log(`  ✅ [§3 /gian-hang/${args.storeSlug}] Click #1 on Find Similar closed store dialog & opened SimilarProductsModal, overflow=0`);

  assert.equal(cspErrors.length, 0, `Expected 0 CSP errors, got: ${cspErrors.join(' | ')}`);
  assert.equal(runtimeErrors.length, 0, `Expected 0 runtime exceptions, got: ${runtimeErrors.join(' | ')}`);
  log(`  ✅ [Console & CSP] 0 CSP errors, 0 uncaught runtime exceptions`);
  log('CDP_VERIFY_POST_210A396_PASS=1');
} finally {
  try { socket?.close(); } catch {}
  try { chrome?.kill('SIGKILL'); } catch {}
  try { await viteServer?.close(); } catch {}
  if (profile) await rm(profile, { recursive: true, force: true }).catch(() => {});
  if (viteCacheDir) await rm(viteCacheDir, { recursive: true, force: true }).catch(() => {});
  if (args.logFile) {
    const outPath = path.resolve(process.cwd(), args.logFile);
    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    fs.writeFileSync(outPath, logLines.join('\n') + '\n', 'utf8');
  }
}
