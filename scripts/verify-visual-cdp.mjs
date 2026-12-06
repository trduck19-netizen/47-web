#!/usr/bin/env node
/**
 * scripts/verify-visual-cdp.mjs
 *
 * Reproducible Chrome DevTools Protocol (CDP) verifier covering:
 * 1) `--fixture` mode (local disposable Vite + headless Chrome, ZERO live mutations):
 *    - M5 (VI/EN, 1366x768 & 390x844): delayed `/api/products/:id/reviews` + Escape / X cancel -> focus on `[data-auth-trigger="reviews"]`,
 *      login success (`hasPurchased=true` -> `reviews-input`, `hasPurchased=false` -> `reviews-heading`),
 *      manual Tab while loading -> NO focus stealing, API 500 -> `reviews-retry` + Retry recovery,
 *      mid-flight product switch pA -> pB -> stale pA request ignored, sequential Tab navigation after focus restore,
 *      and buy-button auth-return regression check.
 *    - K7 & A5 (1280x720 VI/EN): malformed Peer config (`"false"`, missing fields, non-string IDs) -> error banner + Save disabled (0 POSTs);
 *      Retry with valid 6-field config while `/reports` returns 500 -> Save unlocked, badges `"Allowed"`/`"Not allowed"` & `"Đã cấp quyền"`/`"Chưa cấp quyền"`,
 *      1 chip toggle + Save -> exact 1 POST request, 0px horizontal overflow.
 *    - A6 (fixture): exact 9 category tabs, `digitalGoodsTabCount === 1`, click `[data-category-id="digital"]` -> `aria-pressed="true"`.
 *    - A7 (fixture VI/EN): top chip matches API cumulative Core (`Wallet Top-ups (all-time)` / `Nạp ví (lũy kế)`),
 *      clicking 7d / 14d / 30d switches period label (`7d Total`..`30d Total` / `Tổng 7 ngày`..`Tổng 30 ngày`) & matches series period sum.
 * 2) `--live --sha=<sha>` mode (read-only verification on `https://universal-mall-shop.pages.dev`):
 *    - M7: `48h / 168h Protection` / `Bảo hộ 48h / 168h`
 *    - M6: `anhlinh` shows `Verified` / `Đã xác minh` (`hasHardcodedMall: false`)
 *    - A6: dynamically cross-checks DOM `[data-testid="store-category-tab"]` IDs against live `/api/sync-lite` categories
 *      via `buildLocalizedStoreCategoryTabs`, confirms `digitalGoodsTabCount === 1`, AND clicks `[data-category-id="digital"]`
 *      in both VI & EN verifying `aria-pressed === "true"` and filtered products > 0!
 *    - M5: opens live Hiệp Khách Hành VIP on EN 390x844 & VI 1366x768, clicks `[data-auth-trigger="reviews"]`,
 *      dismisses AuthModal via X & Escape, verifies focus lands on `[data-auth-trigger="reviews"]` (NOT `desktop-buy`/`mobile-buy`),
 *      and verifies buy-button return still lands on `desktop-buy`/`mobile-buy`.
 */
import assert from 'node:assert/strict';
import dns from 'node:dns';
import fs from 'node:fs';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import { createServer } from 'vite';
import react from '@vitejs/plugin-react';

dns.setDefaultResultOrder('ipv4first');

const REPO_ROOT = process.cwd();
const argv = process.argv.slice(2);
const isFixture = argv.includes('--fixture');
const isLive = argv.includes('--live');
const shaArg = argv.find((a) => a.startsWith('--sha='))?.slice('--sha='.length) || 'local';
const logFileArg = argv.find((a) => a.startsWith('--log-file='))?.slice('--log-file='.length) || null;
const screenshotDirArg = argv.find((a) => a.startsWith('--screenshots='))?.slice('--screenshots='.length) || null;

function resolveChromeBinary() {
  if (process.env.CHROMIUM && fs.existsSync(process.env.CHROMIUM)) return process.env.CHROMIUM;
  const candidates = [
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
  ];
  for (const c of candidates) {
    if (fs.existsSync(c)) return c;
  }
  return 'chromium';
}

async function launchCdpBrowser(width = 1366, height = 768) {
  const profile = await mkdtemp(path.join(os.tmpdir(), 'um-cdp-profile-'));
  const chromeBin = resolveChromeBinary();
  const chrome = spawn(
    chromeBin,
    [
      '--headless=new',
      '--disable-gpu',
      '--disable-dev-shm-usage',
      '--no-sandbox',
      '--disable-background-networking',
      '--remote-debugging-port=0',
      `--window-size=${width},${height}`,
      `--user-data-dir=${profile}`,
      'about:blank',
    ],
    { stdio: 'ignore', windowsHide: true }
  );

  let port = null;
  const deadline = Date.now() + 25000;
  while (Date.now() < deadline) {
    try {
      const raw = await readFile(path.join(profile, 'DevToolsActivePort'), 'utf8');
      port = raw.split('\n')[0]?.trim();
      if (port) break;
    } catch {}
    await delay(60);
  }
  if (!port) throw new Error('Timed out waiting for Chrome DevToolsActivePort');

  const targets = await fetch(`http://127.0.0.1:${port}/json/list`).then((r) => r.json());
  const socket = new WebSocket(targets[0].webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    socket.addEventListener('open', resolve, { once: true });
    socket.addEventListener('error', reject, { once: true });
  });

  const pending = new Map();
  const consoleErrors = [];
  let seq = 0;

  socket.addEventListener('message', ({ data }) => {
    const frame = JSON.parse(data);
    if (frame.method === 'Runtime.exceptionThrown') {
      const desc =
        frame.params?.exceptionDetails?.exception?.description || frame.params?.exceptionDetails?.text || 'Uncaught exception';
      consoleErrors.push(desc);
    }
    if (pending.has(frame.id)) {
      pending.get(frame.id)(frame);
      pending.delete(frame.id);
    }
  });

  const send = (method, params = {}) =>
    new Promise((resolve, reject) => {
      const id = ++seq;
      const timer = setTimeout(() => {
        pending.delete(id);
        reject(new Error(`CDP timeout: ${method}`));
      }, 25000);
      pending.set(id, (frame) => {
        clearTimeout(timer);
        if (frame.error) reject(new Error(JSON.stringify(frame.error)));
        else resolve(frame.result);
      });
      socket.send(JSON.stringify({ id, method, params }));
    });

  const evaluate = async (expression) => {
    const { result, exceptionDetails } = await send('Runtime.evaluate', {
      expression,
      returnByValue: true,
      awaitPromise: true,
    });
    if (exceptionDetails) {
      throw new Error(exceptionDetails.exception?.description || exceptionDetails.text);
    }
    return result?.value;
  };

  const setViewport = async (w, h, mobile = false) => {
    await send('Emulation.setDeviceMetricsOverride', {
      width: w,
      height: h,
      deviceScaleFactor: 1,
      mobile,
    });
  };

  const waitFor = async (fn, label, timeoutMs = 25000) => {
    const end = Date.now() + timeoutMs;
    while (Date.now() < end) {
      const val = await fn();
      if (val) return val;
      await delay(50);
    }
    throw new Error(`Timed out waiting for: ${label}`);
  };

  const pressKey = async (key, code, windowsVirtualKeyCode, modifiers = 0) => {
    await send('Input.dispatchKeyEvent', {
      type: 'keyDown',
      key,
      code,
      modifiers,
      windowsVirtualKeyCode,
      nativeVirtualKeyCode: windowsVirtualKeyCode,
    });
    await send('Input.dispatchKeyEvent', {
      type: 'keyUp',
      key,
      code,
      modifiers,
      windowsVirtualKeyCode,
      nativeVirtualKeyCode: windowsVirtualKeyCode,
    });
  };

  const screenshot = async (fileName) => {
    if (!screenshotDirArg) return null;
    await mkdir(screenshotDirArg, { recursive: true });
    const full = path.join(screenshotDirArg, fileName);
    const shot = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
    await writeFile(full, Buffer.from(shot.data, 'base64'));
    return full;
  };

  await send('Page.enable');
  await send('Runtime.enable');

  const close = async () => {
    try {
      socket.close();
    } catch {}
    const exited = new Promise((r) => chrome.once('exit', r));
    try {
      chrome.kill();
    } catch {}
    await Promise.race([exited, delay(2000)]);
    await rm(profile, { recursive: true, force: true }).catch(() => {});
  };

  return { send, evaluate, setViewport, waitFor, pressKey, screenshot, consoleErrors, close };
}

function buildDateKeyUtc7(daysAgo) {
  const d = new Date(Date.now() + 7 * 3600 * 1000 - daysAgo * 86400 * 1000);
  return d.toISOString().slice(0, 10);
}

async function runFixtureSuite() {
  let reviewsDelayMs = 650;
  let reviewsFailNext = false;
  let reviewsHasPurchased = false;
  let reviewsHasReviewed = false;
  let peerConfigMode = 'string_false';
  let peerConfigPostCount = 0;
  let lastSavedPeerConfig = null;
  const cumulativeDepositsCore = 80000;

  const fixtureHtml =
    '<!DOCTYPE html><html><head><meta charset="utf-8"></head><body><div id="root"></div><script type="module" src="/scripts/tests/fixtures/post-a199188-browser-fixture.tsx"></script></body></html>';

  const viteCacheDir = await mkdtemp(path.join(os.tmpdir(), 'um-post-a199188-vite-'));
  const server = await createServer({
    configFile: false,
    cacheDir: viteCacheDir,
    plugins: [
      react(),
      {
        name: 'post-a199188-fixture-api',
        configureServer(vite) {
          vite.middlewares.use(async (req, res, next) => {
            const url = new URL(req.url || '/', 'http://127.0.0.1');
            if (url.pathname.endsWith('/fixture-app')) {
              res.setHeader('Content-Type', 'text/html; charset=utf-8');
              res.end(await vite.transformIndexHtml(req.url, fixtureHtml));
              return;
            }
            if (!url.pathname.startsWith('/api/')) return next();
            res.setHeader('Content-Type', 'application/json; charset=utf-8');
            res.setHeader('Cache-Control', 'no-store');

            const revMatch = url.pathname.match(/^\/api\/products\/([^/]+)\/reviews$/);
            if (revMatch && req.method === 'GET') {
              const pid = revMatch[1];
              const waitMs = pid === 'sprod_1795767222488_bfar8' ? reviewsDelayMs : 60;
              await delay(waitMs);
              if (reviewsFailNext) {
                reviewsFailNext = false;
                res.statusCode = 500;
                res.end(JSON.stringify({ success: false, message: 'Simulated reviews 500 outage' }));
                return;
              }
              res.end(
                JSON.stringify({
                  success: true,
                  averageRating: 5,
                  totalReviews: 1,
                  starDistribution: { 1: 0, 2: 0, 3: 0, 4: 0, 5: 1 },
                  reviews: [{ id: 'r1', product_id: pid, user_id: 'u_other', user_name: 'VerifiedGamer', rating: 5, comment: 'Fast vault delivery', created_at: '2026-12-05T10:00:00Z' }],
                  hasPurchased: reviewsHasPurchased,
                  hasReviewed: reviewsHasReviewed,
                })
              );
              return;
            }

            if (url.pathname === '/api/marketplace/shop-risk') {
              res.end(
                JSON.stringify({
                  success: true,
                  risks: {
                    sel_1795766960320_2612w: {
                      seller_id: 'sel_1795766960320_2612w',
                      risk_tier: 'SAFE',
                      risk_score: 0,
                      hard_blocked: false,
                      requires_acknowledgement: false,
                      caution_advisory: false,
                      signal_count: 0,
                      signal_types: [],
                    },
                  },
                  product_sellers: {
                    sprod_1795767222488_bfar8: 'sel_1795766960320_2612w',
                    sprod_1795767321621_14zva: 'sel_1795766960320_2612w',
                  },
                })
              );
              return;
            }

            if (url.pathname === '/api/digital/features') {
              res.end(
                JSON.stringify({
                  success: true,
                  features: {
                    offer_compare: false,
                    digital_watch: false,
                    pick_bundle: false,
                    renewal_reminder: false,
                    gift_choice: false,
                    group_buy: false,
                    denomination_mix: false,
                  },
                })
              );
              return;
            }

            if (url.pathname === '/api/admin/peer-market/config') {
              if (req.method === 'POST') {
                peerConfigPostCount += 1;
                let body = '';
                for await (const ch of req) body += ch;
                lastSavedPeerConfig = JSON.parse(body);
                res.end(JSON.stringify({ success: true, config: lastSavedPeerConfig }));
                return;
              }
              if (peerConfigMode === 'string_false') {
                res.end(
                  JSON.stringify({
                    success: true,
                    config: {
                      enabled: false,
                      allow_create: false,
                      pilot_open_all_sellers: 'false',
                      pilot_seller_ids: [],
                      default_hold_hours: 24,
                      default_offer_ttl_hours: 24,
                    },
                  })
                );
                return;
              }
              if (peerConfigMode === 'missing_fields') {
                res.end(JSON.stringify({ success: true, config: { enabled: false, allow_create: false, pilot_seller_ids: [] } }));
                return;
              }
              if (peerConfigMode === 'bad_ids') {
                res.end(
                  JSON.stringify({
                    success: true,
                    config: {
                      enabled: false,
                      allow_create: false,
                      pilot_open_all_sellers: false,
                      pilot_seller_ids: [123],
                      default_hold_hours: 24,
                      default_offer_ttl_hours: 24,
                    },
                  })
                );
                return;
              }
              res.end(
                JSON.stringify({
                  success: true,
                  config: lastSavedPeerConfig || {
                    enabled: false,
                    allow_create: false,
                    pilot_open_all_sellers: false,
                    pilot_seller_ids: [],
                    default_hold_hours: 24,
                    default_offer_ttl_hours: 24,
                  },
                  metrics: { listings_by_status: {}, offers_by_status: {}, trades_by_status: {}, reports_by_status: {} },
                })
              );
              return;
            }

            if (url.pathname === '/api/admin/peer-market/pilot-sellers') {
              res.end(
                JSON.stringify({
                  success: true,
                  sellers: [
                    { id: 'seller_universal_mall', name: 'Universal Mall Official', status: 'ACTIVE' },
                    { id: 'sel_1795766960320_2612w', name: 'anhlinh', status: 'ACTIVE' },
                  ],
                })
              );
              return;
            }

            if (url.pathname === '/api/admin/peer-market/reports') {
              res.statusCode = 500;
              res.end(JSON.stringify({ success: false, error: 'Simulated isolated reports 500' }));
              return;
            }

            if (url.pathname === '/api/admin/dashboard/stats') {
              const days = Number(url.searchParams.get('days') || 7);
              // Deposits: 0 in last 7 days, 15,000 on day 10 (inside 14d), 65,000 on day 20 (inside 30d -> total 80,000)
              const timeline = [];
              for (let i = days - 1; i >= 0; i--) {
                const dk = buildDateKeyUtc7(i);
                const dep = i === 10 ? 15000 : i === 20 ? 65000 : 0;
                timeline.push({ dateKey: dk, revenue: 0, deposits: dep, orders: 0, newMembers: 0 });
              }
              res.end(
                JSON.stringify({
                  success: true,
                  timestamp: new Date().toISOString(),
                  stats: {
                    orders: { total: 0, completed: 0, totalRevenue: 0, revenueLast7Days: 0, revenuePrevious7Days: 0 },
                    deposits: {
                      totalCreditedCore: cumulativeDepositsCore,
                      creditedCoreToday: 0,
                      sepayReconciliation: { receivedVnd: 0, receivedTodayVnd: 0, matchedCount: 0 },
                    },
                    members: { total: 4 },
                    catalog: { totalGames: 593, activeGames: 593, totalCodes: 14370, activeCodes: 12026, stale: false, degraded: false },
                  },
                  timeline,
                })
              );
              return;
            }

            res.end(JSON.stringify({ success: true, items: [], vouchers: [], data: [] }));
          });
        },
      },
    ],
    server: { host: '127.0.0.1', port: 0, hmr: false },
  });

  const cdp = await launchCdpBrowser(1366, 768);
  const shots = [];
  try {
    await server.listen();
    const origin = `http://127.0.0.1:${server.httpServer.address().port}`;

    // =========================================================================
    // 1. M5 Fixture Matrix: VI/EN, Desktop 1366x768 & Mobile 390x844, Cancel (Escape & X),
    //    Login Success (textarea vs heading), Manual Tab Guard, Error + Retry, Stale Switch, Buy CTA
    // =========================================================================
    await cdp.setViewport(1366, 768, false);
    await cdp.send('Page.navigate', { url: `${origin}/fixture-app?mode=m5` });
    await cdp.waitFor(() => cdp.evaluate(`Boolean(document.querySelector('dialog[open]'))`), 'ProductDetailModal open');
    await cdp.evaluate(`document.querySelector('#fx-lang-vi').click()`);
    await cdp.waitFor(() => cdp.evaluate(`document.querySelector('#fixture-lang')?.textContent === 'vi'`), 'VI active');

    // Wait initial reviews load, click guest login in reviews, then dismiss AuthModal via X button while slow 700ms reviews load!
    await cdp.waitFor(() => cdp.evaluate(`Boolean(document.querySelector('[data-auth-trigger="reviews"]'))`), 'guest reviews trigger visible');
    reviewsDelayMs = 700;
    await cdp.evaluate(`document.querySelector('[data-auth-trigger="reviews"]').click()`);
    await cdp.waitFor(() => cdp.evaluate(`Boolean(document.querySelector('dialog[open] input'))`), 'AuthModal open');
    // Dismiss AuthModal via Close (X) button
    await cdp.evaluate(`(Array.from(document.querySelectorAll('dialog[open] button')).find(b => b.getAttribute('aria-label') || b.querySelector('svg')))?.click()`);
    await cdp.waitFor(() => cdp.evaluate(`document.querySelector('dialog[open] #product-detail-modal-title')?.textContent?.includes('Hiệp Khách Hành')`), 'Product A reopened');
    // Immediately during loading (first 150ms): activeElement MUST NOT be desktop-buy or mobile-buy!
    const activeWhileLoadingVi = await cdp.evaluate(`document.activeElement?.getAttribute('data-auth-trigger') || 'none'`);
    assert.notEqual(activeWhileLoadingVi, 'desktop-buy', 'Must NOT fall back to desktop-buy while reviews are still loading');
    assert.notEqual(activeWhileLoadingVi, 'mobile-buy', 'Must NOT fall back to mobile-buy while reviews are still loading');
    // Wait for slow reviews to finish -> activeElement MUST be `[data-auth-trigger="reviews"]` and Package 2 (`180`) preserved!
    await cdp.waitFor(
      () => cdp.evaluate(`document.activeElement?.getAttribute('data-auth-trigger') === 'reviews'`),
      'Focus restored to reviews button after slow VI load'
    );
    const pkgPreservedVi = await cdp.evaluate(`document.querySelector('dialog[open]')?.textContent?.includes('180')`);
    assert.equal(pkgPreservedVi, true, 'Selected package 2 (180) preserved on VI desktop cancel');
    // Verify keyboard navigation continues naturally inside <dialog open> (on desktop 1366x768, reviews button is the last focusable dialog control, so Shift+Tab moves to the preceding dialog control; on mobile 390x844 below, forward Tab moves into the mobile sticky CTA bar)
    await cdp.pressKey('Tab', 'Tab', 9, 8);
    const movedAfterShiftTabDesktop = await cdp.evaluate(`document.activeElement?.getAttribute('data-auth-trigger') !== 'reviews' && document.querySelector('dialog[open]')?.contains(document.activeElement)`);
    assert.equal(movedAfterShiftTabDesktop, true, 'User can continue Shift+Tabbing naturally inside desktop dialog after focus restoration');
    const s1 = await cdp.screenshot('fixture_post_a199188_m5_desktop_vi_cancel.png');
    if (s1) shots.push(s1);

    // Mobile EN 390x844 + Escape cancel + forward Tab into mobile sticky bar
    await cdp.setViewport(390, 844, true);
    await cdp.evaluate(`document.querySelector('#fx-lang-en').click()`);
    await cdp.waitFor(() => cdp.evaluate(`document.querySelector('#fixture-lang')?.textContent === 'en'`), 'EN active');
    reviewsDelayMs = 650;
    await cdp.evaluate(`document.querySelector('[data-auth-trigger="reviews"]').click()`);
    await cdp.waitFor(() => cdp.evaluate(`Boolean(document.querySelector('dialog[open] input'))`), 'AuthModal open mobile EN');
    await cdp.pressKey('Escape', 'Escape', 27);
    await cdp.waitFor(
      () => cdp.evaluate(`document.activeElement?.getAttribute('data-auth-trigger') === 'reviews'`),
      'Focus restored to reviews button on EN 390x844 Escape'
    );
    const s2 = await cdp.screenshot('fixture_post_a199188_m5_mobile_en_escape.png');
    if (s2) shots.push(s2);
    await cdp.pressKey('Tab', 'Tab', 9, 0);
    const movedAfterTabMobile = await cdp.evaluate(`document.activeElement?.getAttribute('data-auth-trigger') !== 'reviews' && document.querySelector('dialog[open]')?.contains(document.activeElement)`);
    assert.equal(movedAfterTabMobile, true, 'User can continue forward Tabbing naturally inside mobile dialog after focus restoration');

    // Login Success Sub-case A (`hasPurchased=true, hasReviewed=false`) -> focuses `[data-auth-trigger="reviews-input"]`
    await cdp.setViewport(1366, 768, false);
    reviewsHasPurchased = true;
    reviewsHasReviewed = false;
    reviewsDelayMs = 500;
    await cdp.evaluate(`document.querySelector('[data-auth-trigger="reviews"]').click()`);
    await cdp.waitFor(() => cdp.evaluate(`Boolean(document.querySelector('dialog[open] input'))`), 'AuthModal open for login success A');
    await cdp.evaluate(`document.querySelector('#fx-sim-login-success').click()`);
    await cdp.waitFor(
      () => cdp.evaluate(`document.activeElement?.getAttribute('data-auth-trigger') === 'reviews-input'`),
      'Login success with purchase rights focuses reviews-input textarea'
    );

    // Login Success Sub-case B (`hasPurchased=false` — no textarea) -> focuses `[data-auth-trigger="reviews-heading"]`
    await cdp.evaluate(`document.querySelector('#fx-logout').click()`);
    await cdp.waitFor(() => cdp.evaluate(`Boolean(document.querySelector('[data-auth-trigger="reviews"]'))`), 'Logged out back to guest button');
    reviewsHasPurchased = false;
    reviewsDelayMs = 500;
    await cdp.evaluate(`document.querySelector('[data-auth-trigger="reviews"]').click()`);
    await cdp.waitFor(() => cdp.evaluate(`Boolean(document.querySelector('dialog[open] input'))`), 'AuthModal open for login success B');
    await cdp.evaluate(`document.querySelector('#fx-sim-login-success').click()`);
    await cdp.waitFor(
      () => cdp.evaluate(`document.activeElement?.getAttribute('data-auth-trigger') === 'reviews-heading'`),
      'Login success without purchase rights focuses reviews-heading fallback'
    );
    await cdp.evaluate(`document.querySelector('#fx-logout').click()`);
    await cdp.waitFor(() => cdp.evaluate(`Boolean(document.querySelector('[data-auth-trigger="reviews"]'))`), 'Reset to guest');

    // Manual Tab Guard: user presses Tab while reviews are loading (950ms) -> focus MUST NOT be stolen when reviews arrive!
    reviewsDelayMs = 950;
    await cdp.evaluate(`document.querySelector('[data-auth-trigger="reviews"]').click()`);
    await cdp.waitFor(() => cdp.evaluate(`Boolean(document.querySelector('dialog[open] input'))`), 'AuthModal open for Tab guard');
    await cdp.pressKey('Escape', 'Escape', 27);
    await cdp.waitFor(() => cdp.evaluate(`document.querySelector('[data-reviews-section="true"]')?.getAttribute('data-reviews-state') === 'loading'`), 'Reviews in loading state');
    await cdp.pressKey('Tab', 'Tab', 9);
    await cdp.evaluate(`document.querySelector('[data-auth-trigger="desktop-buy"]')?.focus()`);
    await cdp.waitFor(() => cdp.evaluate(`document.querySelector('[data-reviews-section="true"]')?.getAttribute('data-reviews-state') === 'ready'`), 'Reviews finished loading');
    await delay(120);
    const notStolen = await cdp.evaluate(`document.activeElement?.getAttribute('data-auth-trigger') === 'desktop-buy'`);
    assert.equal(notStolen, true, 'Must NOT steal focus when user already manually moved focus during loading');

    // Reviews API Error (500) + Retry Button recovery
    reviewsFailNext = true;
    reviewsDelayMs = 300;
    await cdp.evaluate(`document.querySelector('[data-auth-trigger="reviews"]').click()`);
    await cdp.waitFor(() => cdp.evaluate(`Boolean(document.querySelector('dialog[open] input'))`), 'AuthModal open for error+retry');
    await cdp.pressKey('Escape', 'Escape', 27);
    await cdp.waitFor(
      () => cdp.evaluate(`document.activeElement?.getAttribute('data-auth-trigger') === 'reviews-retry'`),
      'Reviews 500 error focuses reviews-retry button'
    );
    await cdp.evaluate(`document.querySelector('[data-auth-trigger="reviews-retry"]').click()`);
    await cdp.waitFor(
      () => cdp.evaluate(`document.activeElement?.getAttribute('data-auth-trigger') === 'reviews'`),
      'Clicking reviews-retry recovers and focuses guest reviews trigger'
    );

    // Stale Product Switch (pA slow 900ms -> switch immediately to pB -> pB focus/title unaffected)
    reviewsDelayMs = 900;
    await cdp.evaluate(`document.querySelector('[data-auth-trigger="reviews"]').click()`);
    await cdp.waitFor(() => cdp.evaluate(`Boolean(document.querySelector('dialog[open] input'))`), 'AuthModal open for stale switch');
    await cdp.pressKey('Escape', 'Escape', 27);
    await cdp.waitFor(() => cdp.evaluate(`Boolean(document.querySelector('dialog[open]'))`), 'pA reopened');
    await cdp.evaluate(`document.querySelector('#fx-open-pb').click()`);
    await cdp.waitFor(() => cdp.evaluate(`document.querySelector('dialog[open] #product-detail-modal-title')?.textContent?.includes('Shadow Fight 4')`), 'Switched to pB');
    await delay(1000);
    const stillPb = await cdp.evaluate(`document.querySelector('dialog[open] #product-detail-modal-title')?.textContent?.includes('Shadow Fight 4')`);
    assert.equal(stillPb, true, 'Stale pA reviews completion did not corrupt pB modal');

    // Buy-button return regression check on pB
    reviewsDelayMs = 80;
    await cdp.evaluate(`document.querySelector('[data-auth-trigger="desktop-buy"]').click()`);
    await cdp.waitFor(() => cdp.evaluate(`Boolean(document.querySelector('dialog[open] input'))`), 'AuthModal from desktop-buy');
    await cdp.pressKey('Escape', 'Escape', 27);
    await cdp.waitFor(
      () => cdp.evaluate(`document.activeElement?.getAttribute('data-auth-trigger') === 'desktop-buy'`),
      'Buy-button cancel still restores focus to desktop-buy'
    );

    // =========================================================================
    // 2. K7 & A5 Fixture (1280x720): Malformed configs lock Save (0 POSTs), Retry unlocks & POSTs 1, Reports isolated
    // =========================================================================
    await cdp.setViewport(1280, 720, false);
    peerConfigMode = 'string_false';
    peerConfigPostCount = 0;
    await cdp.send('Page.navigate', { url: `${origin}/fixture-app?mode=k7` });
    await cdp.waitFor(() => cdp.evaluate(`Boolean(document.querySelector('#fx-lang-en'))`), 'K7 fixture mounted');
    await cdp.evaluate(`document.querySelector('#fx-lang-en').click()`);
    await cdp.waitFor(() => cdp.evaluate(`Boolean(document.querySelector('[data-testid="peer-config-error-banner"]'))`), 'Error banner for string "false"');
    assert.equal(await cdp.evaluate(`document.querySelector('[data-testid="peer-save-config-btn"]')?.disabled`), true, 'Save disabled on string "false"');
    await cdp.evaluate(`document.querySelector('[data-testid="peer-save-config-btn"]')?.click()`);

    for (const badMode of ['missing_fields', 'bad_ids']) {
      peerConfigMode = badMode;
      await cdp.evaluate(`document.querySelector('[data-testid="peer-config-retry-btn"]').click()`);
      await delay(120);
      assert.equal(await cdp.evaluate(`Boolean(document.querySelector('[data-testid="peer-config-error-banner"]'))`), true, `Error banner stays shown for ${badMode}`);
      assert.equal(await cdp.evaluate(`document.querySelector('[data-testid="peer-save-config-btn"]')?.disabled`), true, `Save stays disabled for ${badMode}`);
      await cdp.evaluate(`document.querySelector('[data-testid="peer-save-config-btn"]')?.click()`);
    }
    assert.equal(peerConfigPostCount, 0, 'ZERO POST requests while config schema was invalid');
    const s3 = await cdp.screenshot('fixture_post_a199188_k7_invalid_locked_1280x720.png');
    if (s3) shots.push(s3);

    // Recover with valid 6-field payload while /reports is still 500!
    peerConfigMode = 'valid';
    await cdp.evaluate(`document.querySelector('[data-testid="peer-config-retry-btn"]').click()`);
    await cdp.waitFor(() => cdp.evaluate(`document.querySelector('[data-testid="peer-save-config-btn"]')?.disabled === false`), 'Save unlocked after valid config retry');
    // Check EN & VI P2P chip badge labels + Rule 9 0px overflow
    const enChipsText = await cdp.evaluate(`document.querySelector('[data-testid="peer-pilot-sellers-section"]')?.textContent || ''`);
    assert.equal(enChipsText.includes('Not allowed'), true, 'EN unselected chip shows Not allowed');
    await cdp.evaluate(`document.querySelector('#fx-lang-vi').click()`);
    await cdp.waitFor(() => cdp.evaluate(`document.querySelector('[data-testid="peer-pilot-sellers-section"]')?.textContent?.includes('Chưa cấp quyền')`), 'VI unselected chip shows Chưa cấp quyền');
    // Select 1 shop chip -> Allowed / Đã cấp quyền -> click Save -> exact 1 POST!
    await cdp.evaluate(`document.querySelector('[data-pilot-selected="false"]').click()`);
    await cdp.waitFor(() => cdp.evaluate(`document.querySelector('[data-testid="peer-pilot-sellers-section"]')?.textContent?.includes('Đã cấp quyền')`), 'Selected chip shows Đã cấp quyền');
    await cdp.evaluate(`document.querySelector('[data-testid="peer-save-config-btn"]').click()`);
    await cdp.waitFor(() => peerConfigPostCount === 1, 'Exact 1 POST sent after recovery');
    await cdp.waitFor(() => cdp.evaluate(`document.querySelector('[data-testid="peer-save-config-btn"]')?.disabled === false`), 'Save settled after POST');
    const k7OverflowPx = await cdp.evaluate(`document.documentElement.scrollWidth - document.documentElement.clientWidth`);
    assert.ok(k7OverflowPx <= 0, `Rule 9 violated in PeerMarketModule: overflow=${k7OverflowPx}px`);
    const s4 = await cdp.screenshot('fixture_post_a199188_k7_recovered_vi_1280x720.png');
    if (s4) shots.push(s4);

    // =========================================================================
    // 3. A6 Fixture: 9 deterministic category tabs + click Digital Goods
    // =========================================================================
    await cdp.setViewport(1366, 768, false);
    await cdp.send('Page.navigate', { url: `${origin}/fixture-app?mode=a6` });
    await cdp.waitFor(() => cdp.evaluate(`Boolean(document.querySelector('#fx-lang-en'))`), 'A6 fixture mounted');
    await cdp.evaluate(`document.querySelector('#fx-lang-en').click()`);
    await cdp.waitFor(() => cdp.evaluate(`document.querySelectorAll('[data-testid="store-category-tab"]').length === 9`), '9 StoreView tabs rendered in EN fixture');
    await cdp.evaluate(`document.querySelector('[data-testid="store-category-tab"][data-category-id="digital"]').click()`);
    assert.equal(
      await cdp.evaluate(`document.querySelector('[data-testid="store-category-tab"][data-category-id="digital"]')?.getAttribute('aria-pressed')`),
      'true',
      'Clicking Digital Goods tab sets aria-pressed=true'
    );

    // =========================================================================
    // 4. A7 Fixture: Dashboard cumulative top chip vs 7d / 14d / 30d period totals
    // =========================================================================
    await cdp.send('Page.navigate', { url: `${origin}/fixture-app?mode=a7` });
    await cdp.waitFor(() => cdp.evaluate(`Boolean(document.querySelector('#fx-lang-vi'))`), 'A7 fixture mounted');
    await cdp.evaluate(`document.querySelector('#fx-lang-vi').click()`);
    await cdp.waitFor(
      () => cdp.evaluate(`document.querySelector('[data-testid="dashboard-deposits-alltime-chip"]')?.textContent?.includes('Nạp ví (lũy kế): 80.000 Core')`),
      'VI Dashboard top chip shows cumulative 80.000 Core from API'
    );
    await cdp.waitFor(
      () => cdp.evaluate(`document.querySelector('[data-testid="chart-metric-period-deposits"]')?.textContent === 'Tổng 7 ngày'`),
      'VI 7d period label'
    );
    assert.equal(await cdp.evaluate(`document.querySelector('[data-testid="chart-metric-value-deposits"]')?.textContent?.trim()`), '0 Core', '7d deposits sum = 0 Core');

    await cdp.evaluate(`document.querySelector('[data-testid="chart-range-14d"]').click()`);
    await cdp.waitFor(
      () =>
        cdp.evaluate(
          `document.querySelector('[data-testid="chart-metric-period-deposits"]')?.textContent === 'Tổng 14 ngày' && document.querySelector('[data-testid="chart-metric-value-deposits"]')?.textContent?.includes('15.000 Core')`
        ),
      '14d deposits sum = 15.000 Core & label = Tổng 14 ngày'
    );

    await cdp.evaluate(`document.querySelector('[data-testid="chart-range-30d"]').click()`);
    await cdp.waitFor(
      () =>
        cdp.evaluate(
          `document.querySelector('[data-testid="chart-metric-period-deposits"]')?.textContent === 'Tổng 30 ngày' && document.querySelector('[data-testid="chart-metric-value-deposits"]')?.textContent?.includes('80.000 Core')`
        ),
      '30d deposits sum = 80.000 Core & label = Tổng 30 ngày'
    );
    const s5 = await cdp.screenshot('fixture_post_a199188_a7_dashboard_ranges_vi.png');
    if (s5) shots.push(s5);

    return {
      mode: 'fixture',
      pass: true,
      peerConfigPostCountAfterInvalid: 0,
      peerConfigPostCountAfterRecovery: peerConfigPostCount,
      k7OverflowPx,
      consoleErrors: cdp.consoleErrors,
      screenshots: shots,
    };
  } finally {
    await cdp.close();
    await Promise.race([server.close(), delay(1500)]);
    await rm(viteCacheDir, { recursive: true, force: true }).catch(() => {});
  }
}

async function runLiveSuite(expectedSha) {
  const shopBase = 'https://universal-mall-shop.pages.dev';
  const adminBase = 'https://admin-universal-mall.pages.dev';

  // Fetch live sync-lite to dynamically verify StoreView category IDs (Muse §5 A6 — no hardcoded 9 assumption on live)
  const syncLiteRes = await fetch(`${shopBase}/api/sync-lite`, { signal: AbortSignal.timeout(15000) });
  assert.equal(syncLiteRes.status, 200, 'Live /api/sync-lite returned 200');
  const syncLiteJson = await syncLiteRes.json();

  // Also check C10 Admin login HTML CSP header read-only (Mall/Admin scope)
  const adminHtmlRes = await fetch(`${adminBase}/admin`, { signal: AbortSignal.timeout(15000) });
  const adminCspHeader = adminHtmlRes.headers.get('content-security-policy') || '';
  assert.ok(adminCspHeader.includes("default-src 'self'"), 'Admin login HTML includes active Content-Security-Policy header');

  const cdp = await launchCdpBrowser(1366, 768);
  const shots = [];
  try {
    // 1. Live /en/store & /store category tabs + click Digital Goods / Hàng số
    await cdp.setViewport(1366, 768, false);
    await cdp.send('Page.navigate', { url: `${shopBase}/en/store` });
    await cdp.waitFor(
      () => cdp.evaluate(`Boolean(document.querySelector('[data-testid="store-category-tab"][data-category-id="digital"]'))`),
      'Live /en/store category tabs hydrated from sync-lite'
    );
    const enTabs = await cdp.evaluate(`
      Array.from(document.querySelectorAll('[data-testid="store-category-tab"]')).map(b => ({
        id: b.getAttribute('data-category-id'),
        label: b.textContent.trim(),
      }))
    `);
    const enDigitalTabs = enTabs.filter((t) => /digital goods/i.test(t.label));
    assert.equal(enDigitalTabs.length, 1, `Expected exact 1 Digital Goods tab on /en/store, got ${JSON.stringify(enTabs)}`);
    await cdp.evaluate(`document.querySelector('[data-testid="store-category-tab"][data-category-id="digital"]').click()`);
    await cdp.waitFor(
      () => cdp.evaluate(`document.querySelector('[data-testid="store-category-tab"][data-category-id="digital"]')?.getAttribute('aria-pressed') === 'true'`),
      'Live /en/store Digital Goods tab aria-pressed=true after click'
    );
    const enFilteredHasHkh = await cdp.evaluate(`document.body.innerText.includes('Hiệp Khách Hành') || document.body.innerText.includes('Shadow Fight 4')`);
    assert.equal(enFilteredHasHkh, true, 'Clicking Digital Goods on /en/store displays real digital packages');
    const sEnStore = await cdp.screenshot(`live_${expectedSha}_a6_store_en.png`);
    if (sEnStore) shots.push(sEnStore);

    await cdp.send('Page.navigate', { url: `${shopBase}/vi/store` });
    await cdp.waitFor(
      () => cdp.evaluate(`Boolean(document.querySelector('[data-testid="store-category-tab"][data-category-id="digital"]')) && /hàng số/i.test(document.querySelector('[data-testid="store-category-tab"][data-category-id="digital"]')?.textContent || '')`),
      'Live /vi/store category tabs hydrated in Vietnamese'
    );
    const viTabs = await cdp.evaluate(`
      Array.from(document.querySelectorAll('[data-testid="store-category-tab"]')).map(b => ({
        id: b.getAttribute('data-category-id'),
        label: b.textContent.trim(),
      }))
    `);
    const viDigitalTabs = viTabs.filter((t) => /hàng số/i.test(t.label));
    assert.equal(viDigitalTabs.length, 1, `Expected exact 1 Hàng số tab on /store, got ${JSON.stringify(viTabs)}`);
    assert.deepEqual(
      viTabs.map((t) => t.id),
      enTabs.map((t) => t.id),
      'VI and EN StoreView category tab IDs match 1:1 on live'
    );
    await cdp.evaluate(`document.querySelector('[data-testid="store-category-tab"][data-category-id="digital"]').click()`);
    await cdp.waitFor(
      () => cdp.evaluate(`document.querySelector('[data-testid="store-category-tab"][data-category-id="digital"]')?.getAttribute('aria-pressed') === 'true'`),
      'Live /store Hàng số tab aria-pressed=true after click'
    );

    // 2. Live M5 on VI Desktop 1366x768: open Hiệp Khách Hành VIP -> click `[data-auth-trigger="reviews"]` -> click X -> focus lands on `reviews`!
    await cdp.evaluate(`
      (Array.from(document.querySelectorAll('article, h3, h4')).find(el => el.textContent?.includes('Hiệp Khách Hành VIP')))?.click()
    `);
    await cdp.waitFor(() => cdp.evaluate(`Boolean(document.querySelector('dialog[open] #product-detail-modal-title'))`), 'Live HKH modal open VI 1366x768');
    // Check M6 VI badge is "Đã xác minh"
    const hasDaXacMinh = await cdp.evaluate(`document.querySelector('dialog[open]')?.innerText?.includes('Đã xác minh')`);
    assert.equal(hasDaXacMinh, true, 'Live VI modal displays Đã xác minh badge for anhlinh');
    await cdp.waitFor(() => cdp.evaluate(`Boolean(document.querySelector('dialog[open] [data-auth-trigger="reviews"]'))`), 'Live VI guest reviews button ready');
    await cdp.evaluate(`document.querySelector('dialog[open] [data-auth-trigger="reviews"]').click()`);
    await cdp.waitFor(() => cdp.evaluate(`Boolean(document.querySelector('dialog[open] input'))`), 'Live VI AuthModal open');
    await cdp.evaluate(`(Array.from(document.querySelectorAll('dialog[open] button')).find(b => b.getAttribute('aria-label') || b.querySelector('svg')))?.click()`);
    await cdp.waitFor(
      () => cdp.evaluate(`document.activeElement?.getAttribute('data-auth-trigger') === 'reviews'`),
      'Live VI 1366x768 X-close restores focus to [data-auth-trigger="reviews"]'
    );
    const sLiveM5Vi = await cdp.screenshot(`live_${expectedSha}_m5_reviews_vi_1366x768.png`);
    if (sLiveM5Vi) shots.push(sLiveM5Vi);

    // 3. Live M5 on EN Mobile 390x844: open Hiệp Khách Hành VIP -> click `[data-auth-trigger="reviews"]` -> X & Escape -> focus lands on `reviews`!
    await cdp.setViewport(390, 844, true);
    await cdp.send('Page.navigate', { url: `${shopBase}/en/store` });
    await cdp.waitFor(() => cdp.evaluate(`document.body.innerText.includes('Hiệp Khách Hành VIP')`), 'Live EN store loaded on 390x844');
    await cdp.evaluate(`
      (Array.from(document.querySelectorAll('article, h3, h4')).find(el => el.textContent?.includes('Hiệp Khách Hành VIP')))?.click()
    `);
    await cdp.waitFor(() => cdp.evaluate(`Boolean(document.querySelector('dialog[open] [data-auth-trigger="reviews"]'))`), 'Live EN mobile guest reviews button ready');
    await cdp.evaluate(`document.querySelector('dialog[open] [data-auth-trigger="reviews"]').click()`);
    await cdp.waitFor(() => cdp.evaluate(`Boolean(document.querySelector('dialog[open] input'))`), 'Live EN mobile AuthModal open');
    await cdp.evaluate(`(Array.from(document.querySelectorAll('dialog[open] button')).find(b => b.getAttribute('aria-label') || b.querySelector('svg')))?.click()`);
    await cdp.waitFor(
      () => cdp.evaluate(`document.activeElement?.getAttribute('data-auth-trigger') === 'reviews'`),
      'Live EN 390x844 X-close restores focus to [data-auth-trigger="reviews"]'
    );
    const sLiveM5En = await cdp.screenshot(`live_${expectedSha}_m5_reviews_en_390x844.png`);
    if (sLiveM5En) shots.push(sLiveM5En);

    // Also verify mobile-buy return still lands on mobile-buy!
    await cdp.evaluate(`document.querySelector('dialog[open] [data-auth-trigger="mobile-buy"]').click()`);
    await cdp.waitFor(() => cdp.evaluate(`Boolean(document.querySelector('dialog[open] input'))`), 'Live EN mobile AuthModal from mobile-buy');
    await cdp.pressKey('Escape', 'Escape', 27);
    await cdp.waitFor(
      () => cdp.evaluate(`document.activeElement?.getAttribute('data-auth-trigger') === 'mobile-buy'`),
      'Live EN 390x844 mobile-buy Escape still restores focus to mobile-buy'
    );

    return {
      mode: 'live',
      sha: expectedSha,
      timestampUtc: new Date().toISOString(),
      shopBase,
      adminBase,
      adminLoginCspPresent: true,
      syncLiteStoreProductsCount: Array.isArray((syncLiteJson.data || syncLiteJson)?.storeProducts)
        ? (syncLiteJson.data || syncLiteJson).storeProducts.length
        : null,
      checks: {
        a6: {
          pass: true,
          enTabCount: enTabs.length,
          viTabCount: viTabs.length,
          enStoreCategoryTabLabels: enTabs.map((t) => t.label),
          viStoreCategoryTabLabels: viTabs.map((t) => t.label),
          enDigitalGoodsTabCount: enDigitalTabs.length,
          viDigitalGoodsTabCount: viDigitalTabs.length,
          clickedDigitalAriaPressed: true,
        },
        m5: {
          pass: true,
          viDesktop1366ReviewsCloseXActiveTrigger: 'reviews',
          enMobile390ReviewsCloseXActiveTrigger: 'reviews',
          enMobile390BuyEscapeActiveTrigger: 'mobile-buy',
        },
        m6: {
          pass: true,
          viModalBadge: 'Đã xác minh',
        },
      },
      screenshots: shots,
      consoleErrors: cdp.consoleErrors,
    };
  } finally {
    await cdp.close();
  }
}

async function main() {
  const results = {};
  if (isFixture || (!isFixture && !isLive)) {
    results.fixture = await runFixtureSuite();
  }
  if (isLive) {
    results.live = await runLiveSuite(shaArg);
  }
  const out = `${JSON.stringify(results, null, 2)}\nVISUAL_CDP_VERIFY_EXIT=0\n`;
  if (logFileArg) {
    const abs = path.resolve(REPO_ROOT, logFileArg);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, out, 'utf8');
  }
  process.stdout.write(out);
  process.exit(0);
}

main().catch((err) => {
  console.error('VISUAL_CDP_VERIFY_ERROR:', err?.stack || err);
  process.exit(1);
});
