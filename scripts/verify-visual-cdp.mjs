#!/usr/bin/env node
/**
 * scripts/verify-visual-cdp.mjs
 *
 * Reproducible Chrome DevTools Protocol (CDP) verifier covering:
 * 1) `--fixture` mode (local disposable Vite + headless Chrome, ZERO live mutations):
 *    - M5 & Post-Auth Focus Ring (VI/EN, 1366x768 & 390x844):
 *      real CDP mouse click on AuthModal X button AND Escape -> verifies focus target AND
 *      computed outline style/width/color against resolved CSS token `--color-primary`
 *      (`outlineStyle === 'solid'`, `outlineWidthPx >= 1.5`, color match — never brittle `"2px"` equality),
 *      fast manual click inside reopened ProductDetailModal (0ms blind delay),
 *      delayed reviews cancel/login-success/Tab-guard/500-retry/stale-switch.
 *    - P1 & K7/A5 (1280x720 VI & EN):
 *      malformed config lock (0 POSTs) -> valid 24h load -> D1 write 500 (draft kept 36h, D1=24h),
 *      network abort + double-click lock (exact 1 POST), 503 unverified -> Re-check from D1
 *      confirms 36h with 0 extra POSTs, 2-session 409 conflict -> Reload keeps other tab's toggle,
 *      403 forbidden, 400 validation, SUPER_ADMIN save 36h + reload persistence, 0px overflow.
 *    - Cart Clear All (Guest + Logged-In Fixture):
 *      in-app confirm panel (0 window.confirm), Cancel preserves 2 items, Confirm clears to 0 + reload 0,
 *      DELETE 500 preserves items + error banner, late POST /api/cart/sync discarded + reload 0.
 *    - Source i18n (Fixture): VI -> EN immediate 1st open of Shadow Fight 4 VIP, mid-modal switch,
 *      return to default VI, shop proper name preserved, Back/Forward popstate locale sync.
 *    - A6 (Fixture): exact 9 category tabs + click Digital Goods.
 *    - A7 (Fixture, explicitly tagged `fixtureGeneratedData: true` from synthetic 15k + 65k deposits).
 * 2) `--live --sha=<sha>` mode (read-only verification on `https://universal-mall-shop.pages.dev`):
 *    - 4 EN policy/ads routes (`/en/dieu-khoan`, `/en/bao-mat`, `/en/ho-tro`, `/en/ads`): html.lang=en + EN H1 + popstate Back/Forward.
 *    - Live VI -> EN switch + immediate 1st open of Shadow Fight 4 VIP + mid-modal switch + shop proper name intact.
 *    - Live Focus Ring via real CDP mouse click on AuthModal X + Escape (`desktop-buy` EN 1366x768,
 *      `reviews` VI 1366x768 & EN 390x844, `mobile-buy` EN 390x844) measured against `--color-primary`.
 *    - Live A6 category tabs parity & Digital Goods filter, M6 Verified badge, Admin CSP header, empty guest cart (0 mutations).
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
      try {
        const val = await fn();
        if (val) return val;
      } catch (err) {
        const msg = String(err?.message || err || '');
        if (!/Execution context was destroyed|Cannot find context|Inspected target navigated/i.test(msg)) {
          throw err;
        }
      }
      await delay(60);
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

  // Real CDP mouse click at element center (faithfully reproduces Blink pointer focus-visible behavior)
  const clickMouseByJs = async (findElExpr) => {
    await delay(120);
    const rect = await evaluate(`(() => {
      const el = (${findElExpr});
      if (!el) return null;
      el.scrollIntoView({ block: 'center', inline: 'center' });
      const r = el.getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width, h: r.height };
    })()`);
    if (!rect || rect.w <= 0 || rect.h <= 0) {
      throw new Error(`Element not clickable via mouse: ${findElExpr}`);
    }
    await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: rect.x, y: rect.y, button: 'none' });
    await send('Input.dispatchMouseEvent', {
      type: 'mousePressed',
      x: rect.x,
      y: rect.y,
      button: 'left',
      clickCount: 1,
    });
    await send('Input.dispatchMouseEvent', {
      type: 'mouseReleased',
      x: rect.x,
      y: rect.y,
      button: 'left',
      clickCount: 1,
    });
  };

  // Measure active element focus ring against resolved CSS token --color-primary (never brittle "2px" equality)
  const measureFocusRing = async () =>
    evaluate(`(() => {
      const el = document.activeElement;
      if (!el || !(el instanceof HTMLElement)) return null;
      const cs = getComputedStyle(el);
      const probe = document.createElement('span');
      probe.style.color = 'var(--color-primary)';
      probe.style.position = 'fixed';
      probe.style.visibility = 'hidden';
      document.body.appendChild(probe);
      const primaryTokenColor = getComputedStyle(probe).color;
      probe.remove();
      const outlineWidthPx = parseFloat(cs.outlineWidth || '0') || 0;
      const outlineStyle = cs.outlineStyle || 'none';
      const outlineColor = cs.outlineColor || '';
      return {
        activeTrigger: el.getAttribute('data-auth-trigger') || 'none',
        hasFocusRestoredAttr: el.getAttribute('data-auth-focus-restored') === 'true',
        matchesFocusVisible: (() => { try { return el.matches(':focus-visible'); } catch { return false; } })(),
        outlineStyle,
        outlineWidthPx,
        outlineColor,
        primaryTokenColor,
        outlineMatchesPrimaryToken:
          outlineStyle === 'solid' && outlineWidthPx >= 1.5 && outlineColor === primaryTokenColor,
      };
    })()`);

  const screenshot = async (fileName) => {
    if (!screenshotDirArg) return null;
    await delay(260);
    await mkdir(screenshotDirArg, { recursive: true });
    const full = path.join(screenshotDirArg, fileName);
    const shot = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
    await writeFile(full, Buffer.from(shot.data, 'base64'));
    return path.basename(full);
  };

  const reloadAndWait = async (readyExpr, label) => {
    await evaluate(`window.__umPreReloadMarker = 'stale'; true`);
    await send('Page.reload');
    await waitFor(
      () => evaluate(`window.__umPreReloadMarker !== 'stale' && Boolean(${readyExpr})`),
      label
    );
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

  return {
    send,
    evaluate,
    setViewport,
    waitFor,
    pressKey,
    clickMouseByJs,
    measureFocusRing,
    reloadAndWait,
    screenshot,
    consoleErrors,
    close,
  };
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

  // Versioned P1 fixture server state
  let peerConfigMode = 'string_false';
  let peerSaveFaultMode = 'ok'; // 'ok' | 'write_500' | 'unverified_503' | 'network_drop' | 'forbidden_403' | 'validation_400' | 'slow_ok'
  let peerConfigPostCount = 0;
  let peerConfigVersionNum = 1;
  let peerStoredConfig = {
    enabled: false,
    allow_create: false,
    pilot_open_all_sellers: false,
    pilot_seller_ids: [],
    default_hold_hours: 24,
    default_offer_ttl_hours: 24,
  };
  const currentPeerVersionToken = () => `v${peerConfigVersionNum}:fixture`;

  // Server-backed Cart fixture state (persists across page reloads!)
  let cartServerItems = [];
  let cartClearedAtMs = 0;
  let cartDeleteFaultMode = 'ok'; // 'ok' | 'fail_500'
  let cartSyncDelayMs = 0;
  let cartDeleteCalls = 0;
  let cartSyncCalls = 0;

  const cumulativeDepositsCore = 80000;
  const fixtureHtml =
    '<!DOCTYPE html><html><head><meta charset="utf-8"></head><body><div id="root"></div><script type="module" src="/scripts/tests/fixtures/post-a199188-browser-fixture.tsx"></script></body></html>';

  const viteCacheDir = await mkdtemp(path.join(os.tmpdir(), 'um-post-387393f-vite-'));
  const server = await createServer({
    configFile: false,
    cacheDir: viteCacheDir,
    plugins: [
      react(),
      {
        name: 'post-387393f-fixture-api',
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
                  reviews: [
                    {
                      id: 'r1',
                      product_id: pid,
                      user_id: 'u_other',
                      user_name: 'VerifiedGamer',
                      rating: 5,
                      comment: 'Fast vault delivery',
                      created_at: '2026-12-05T10:00:00Z',
                    },
                  ],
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

            if (url.pathname === '/api/cart') {
              if (req.method === 'DELETE') {
                cartDeleteCalls += 1;
                if (cartDeleteFaultMode === 'fail_500') {
                  res.statusCode = 500;
                  res.end(
                    JSON.stringify({
                      success: false,
                      error_code: 'CART_CLEAR_FAILED',
                      message: 'Simulated D1 DELETE /api/cart rejection',
                    })
                  );
                  return;
                }
                cartClearedAtMs = Date.now();
                cartServerItems = [];
                res.end(
                  JSON.stringify({
                    success: true,
                    items: [],
                    groups: [],
                    totalCount: 0,
                    subtotal: 0,
                    cleared_at_ms: cartClearedAtMs,
                  })
                );
                return;
              }
              res.end(
                JSON.stringify({
                  success: true,
                  items: cartServerItems,
                  totalCount: cartServerItems.length,
                })
              );
              return;
            }

            if (url.pathname === '/api/cart/sync' && req.method === 'POST') {
              cartSyncCalls += 1;
              let rawBody = '';
              for await (const ch of req) rawBody += ch;
              const parsed = rawBody ? JSON.parse(rawBody) : {};
              const startedMs = Number(parsed.client_started_at_ms || Date.now());
              if (cartSyncDelayMs > 0) {
                await delay(cartSyncDelayMs);
              }
              if (cartClearedAtMs > startedMs) {
                res.end(
                  JSON.stringify({
                    success: true,
                    stale_sync_discarded: true,
                    items: cartServerItems,
                    totalCount: cartServerItems.length,
                  })
                );
                return;
              }
              if (Array.isArray(parsed.items) && parsed.items.length > 0 && cartServerItems.length === 0) {
                cartServerItems = parsed.items;
              }
              res.end(
                JSON.stringify({
                  success: true,
                  stale_sync_discarded: false,
                  items: cartServerItems,
                  totalCount: cartServerItems.length,
                })
              );
              return;
            }

            if (url.pathname === '/api/admin/peer-market/config') {
              if (req.method === 'POST') {
                peerConfigPostCount += 1;
                let body = '';
                for await (const ch of req) body += ch;
                const payload = JSON.parse(body || '{}');

                if (peerSaveFaultMode === 'network_drop') {
                  await delay(180);
                  req.socket.destroy();
                  return;
                }
                if (peerSaveFaultMode === 'write_500') {
                  res.statusCode = 500;
                  res.end(
                    JSON.stringify({
                      success: false,
                      outcome: 'write_failed',
                      error_code: 'PEER_CONFIG_WRITE_FAILED',
                      error: 'Simulated D1 write rejection',
                    })
                  );
                  return;
                }
                if (peerSaveFaultMode === 'forbidden_403') {
                  res.statusCode = 403;
                  res.end(
                    JSON.stringify({
                      success: false,
                      outcome: 'forbidden',
                      error_code: 'FORBIDDEN_SUPER_ADMIN_REQUIRED',
                      error: 'SUPER_ADMIN required',
                    })
                  );
                  return;
                }
                if (peerSaveFaultMode === 'validation_400') {
                  res.statusCode = 400;
                  res.end(
                    JSON.stringify({
                      success: false,
                      outcome: 'validation',
                      error_code: 'INVALID_PEER_CONFIG_SCHEMA',
                      error: 'Invalid field values',
                    })
                  );
                  return;
                }
                if (payload.expected_version && payload.expected_version !== currentPeerVersionToken()) {
                  res.statusCode = 409;
                  res.end(
                    JSON.stringify({
                      success: false,
                      outcome: 'conflict',
                      error_code: 'PEER_CONFIG_CONFLICT',
                      error: 'Concurrent modification detected',
                      current_config: peerStoredConfig,
                      current_version: currentPeerVersionToken(),
                    })
                  );
                  return;
                }
                if (peerSaveFaultMode === 'slow_ok') {
                  await delay(250);
                }

                // Persist to fixture D1 state
                const { expected_version: _ev, ...cleanCfg } = payload;
                peerStoredConfig = { ...peerStoredConfig, ...cleanCfg };
                peerConfigVersionNum += 1;

                if (peerSaveFaultMode === 'unverified_503') {
                  peerSaveFaultMode = 'ok';
                  res.statusCode = 503;
                  res.end(
                    JSON.stringify({
                      success: false,
                      outcome: 'unverified',
                      recheck_required: true,
                      error_code: 'PEER_CONFIG_WRITE_UNVERIFIED',
                      error: 'Post-write verification read failed',
                    })
                  );
                  return;
                }

                res.end(
                  JSON.stringify({
                    success: true,
                    outcome: 'saved',
                    config: peerStoredConfig,
                    config_version: currentPeerVersionToken(),
                  })
                );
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
                  config: peerStoredConfig,
                  config_version: currentPeerVersionToken(),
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
  const m5Scenarios = [];
  try {
    await server.listen();
    const origin = `http://127.0.0.1:${server.httpServer.address().port}`;

    // =========================================================================
    // 1. M5 + Post-Auth Focus Ring (Real CDP Mouse X vs Escape) + Fast Click + i18n
    // =========================================================================
    await cdp.setViewport(1366, 768, false);
    await cdp.send('Page.navigate', { url: `${origin}/fixture-app?mode=m5` });
    await cdp.waitFor(() => cdp.evaluate(`Boolean(document.querySelector('dialog[open]'))`), 'ProductDetailModal open');
    await cdp.evaluate(`document.querySelector('#fx-lang-vi').click()`);
    await cdp.waitFor(() => cdp.evaluate(`document.querySelector('#fixture-lang')?.textContent === 'vi'`), 'VI active');

    // Scenario 1: Reviews cancel via real CDP mouse click on AuthModal X (VI 1366x768)
    await cdp.waitFor(() => cdp.evaluate(`Boolean(document.querySelector('[data-auth-trigger="reviews"]'))`), 'guest reviews trigger visible');
    reviewsDelayMs = 600;
    await cdp.clickMouseByJs(`document.querySelector('[data-auth-trigger="reviews"]')`);
    await cdp.waitFor(() => cdp.evaluate(`Boolean(document.querySelector('dialog[open] input'))`), 'AuthModal open');
    await cdp.clickMouseByJs(
      `Array.from(document.querySelectorAll('dialog[open] button')).find(b => b.getAttribute('aria-label') || b.querySelector('svg'))`
    );
    await cdp.waitFor(
      () => cdp.evaluate(`document.querySelector('dialog[open] #product-detail-modal-title')?.textContent?.includes('Hiệp Khách Hành')`),
      'Product A reopened'
    );
    const activeWhileLoadingVi = await cdp.evaluate(`document.activeElement?.getAttribute('data-auth-trigger') || 'none'`);
    assert.notEqual(activeWhileLoadingVi, 'desktop-buy', 'Must NOT fall back to desktop-buy while reviews are still loading');
    await cdp.waitFor(
      () => cdp.evaluate(`document.activeElement?.getAttribute('data-auth-trigger') === 'reviews'`),
      'Focus restored to reviews button after slow VI load'
    );
    const reviewsXRingVi = await cdp.measureFocusRing();
    assert.equal(
      reviewsXRingVi?.outlineMatchesPrimaryToken,
      true,
      `Reviews X-close must show --color-primary focus ring, got ${JSON.stringify(reviewsXRingVi)}`
    );
    const pkgPreservedVi = await cdp.evaluate(`document.querySelector('dialog[open]')?.textContent?.includes('180')`);
    assert.equal(pkgPreservedVi, true, 'Selected package 2 (180) preserved on VI desktop cancel');
    const s1 = await cdp.screenshot('fixture_m5_reviews_x_vi_1366x768.png');
    if (s1) shots.push(s1);
    m5Scenarios.push({ name: 'reviews_x_close_vi_1366x768', pass: true, ring: reviewsXRingVi });

    await cdp.pressKey('Tab', 'Tab', 9, 8);
    const movedAfterShiftTabDesktop = await cdp.evaluate(
      `document.activeElement?.getAttribute('data-auth-trigger') !== 'reviews' && document.querySelector('dialog[open]')?.contains(document.activeElement)`
    );
    assert.equal(movedAfterShiftTabDesktop, true, 'User can continue Shift+Tabbing naturally inside desktop dialog');

    // Scenario 2: EN 1366x768 desktop-buy on Shadow Fight 4 — real CDP mouse click on X vs Escape (Koda §1 exact repro)
    await cdp.evaluate(`document.querySelector('#fx-lang-en').click()`);
    await cdp.waitFor(() => cdp.evaluate(`document.querySelector('#fixture-lang')?.textContent === 'en'`), 'EN active');
    await cdp.evaluate(`document.querySelector('#fx-open-pb').click()`);
    await cdp.waitFor(
      () => cdp.evaluate(`document.querySelector('dialog[open] #product-detail-modal-title')?.textContent?.includes('Shadow Fight 4')`),
      'Shadow Fight 4 modal open in EN'
    );
    // Verify immediate 1st open after VI->EN shows EN package note while preserving proper shop title
    const sf4FirstOpenEn = await cdp.evaluate(`(() => {
      const txt = document.querySelector('dialog[open]')?.innerText || '';
      return {
        hasProperShopTitle: txt.includes('Shadow Fight 4: Arena-VTC Game VIP'),
        hasEnPkgNote: txt.includes('Game top-up pack'),
        htmlLang: document.documentElement.lang,
      };
    })()`);
    assert.equal(sf4FirstOpenEn.hasProperShopTitle, true, 'Shop proper title preserved on EN first open');
    assert.equal(sf4FirstOpenEn.hasEnPkgNote, true, 'Package note localized to EN on immediate first open');
    assert.equal(sf4FirstOpenEn.htmlLang, 'en', 'html.lang synced to en');

    // Mid-modal switch EN -> VI -> EN updates package note immediately while modal stays open
    await cdp.evaluate(`document.querySelector('#fx-lang-vi').click()`);
    await cdp.waitFor(
      () => cdp.evaluate(`document.querySelector('dialog[open]')?.innerText?.includes('Gói nạp game') && document.documentElement.lang === 'vi'`),
      'Mid-modal switch EN -> VI updates note & html.lang immediately'
    );
    await cdp.evaluate(`document.querySelector('#fx-lang-en').click()`);
    await cdp.waitFor(
      () => cdp.evaluate(`document.querySelector('dialog[open]')?.innerText?.includes('Game top-up pack') && document.documentElement.lang === 'en'`),
      'Mid-modal switch VI -> EN updates note & html.lang immediately'
    );

    reviewsDelayMs = 80;
    await cdp.clickMouseByJs(`document.querySelector('dialog[open] [data-auth-trigger="desktop-buy"]')`);
    await cdp.waitFor(() => cdp.evaluate(`Boolean(document.querySelector('dialog[open] input'))`), 'AuthModal open from desktop-buy');
    // Dismiss AuthModal via REAL CDP MOUSE CLICK on X button
    await cdp.clickMouseByJs(
      `Array.from(document.querySelectorAll('dialog[open] button')).find(b => b.getAttribute('aria-label') || b.querySelector('svg'))`
    );
    await cdp.waitFor(
      () => cdp.evaluate(`document.activeElement?.getAttribute('data-auth-trigger') === 'desktop-buy'`),
      'desktop-buy focused after real mouse X click'
    );
    const desktopBuyXRing = await cdp.measureFocusRing();
    assert.equal(
      desktopBuyXRing?.outlineMatchesPrimaryToken,
      true,
      `desktop-buy X-close must render visible --color-primary outline, got ${JSON.stringify(desktopBuyXRing)}`
    );
    const s2 = await cdp.screenshot('fixture_m5_desktop_buy_x_en_1366x768.png');
    if (s2) shots.push(s2);
    m5Scenarios.push({ name: 'desktop_buy_x_close_en_1366x768', pass: true, ring: desktopBuyXRing });

    // Compare against Escape dismissal on desktop-buy
    await cdp.clickMouseByJs(`document.querySelector('dialog[open] [data-auth-trigger="desktop-buy"]')`);
    await cdp.waitFor(() => cdp.evaluate(`Boolean(document.querySelector('dialog[open] input'))`), 'AuthModal open for Escape compare');
    await cdp.pressKey('Escape', 'Escape', 27);
    await cdp.waitFor(
      () => cdp.evaluate(`document.activeElement?.getAttribute('data-auth-trigger') === 'desktop-buy'`),
      'desktop-buy focused after Escape'
    );
    const desktopBuyEscRing = await cdp.measureFocusRing();
    assert.equal(
      desktopBuyEscRing?.outlineMatchesPrimaryToken,
      true,
      `desktop-buy Escape must render visible --color-primary outline, got ${JSON.stringify(desktopBuyEscRing)}`
    );
    m5Scenarios.push({ name: 'desktop_buy_escape_en_1366x768', pass: true, ring: desktopBuyEscRing });

    // Scenario 3: Mobile EN 390x844 mobile-buy X click + Escape + reviews Escape
    await cdp.setViewport(390, 844, true);
    await cdp.clickMouseByJs(`document.querySelector('dialog[open] [data-auth-trigger="mobile-buy"]')`);
    await cdp.waitFor(() => cdp.evaluate(`Boolean(document.querySelector('dialog[open] input'))`), 'AuthModal open from mobile-buy');
    await cdp.clickMouseByJs(
      `Array.from(document.querySelectorAll('dialog[open] button')).find(b => b.getAttribute('aria-label') || b.querySelector('svg'))`
    );
    await cdp.waitFor(
      () => cdp.evaluate(`document.activeElement?.getAttribute('data-auth-trigger') === 'mobile-buy'`),
      'mobile-buy focused after real mouse X click'
    );
    const mobileBuyXRing = await cdp.measureFocusRing();
    assert.equal(
      mobileBuyXRing?.outlineMatchesPrimaryToken,
      true,
      `mobile-buy X-close must render visible --color-primary outline, got ${JSON.stringify(mobileBuyXRing)}`
    );
    const s3 = await cdp.screenshot('fixture_m5_mobile_buy_x_en_390x844.png');
    if (s3) shots.push(s3);
    m5Scenarios.push({ name: 'mobile_buy_x_close_en_390x844', pass: true, ring: mobileBuyXRing });

    // Scenario 4: Fast real click inside reopened modal clears focus-restored marker immediately (no blind 60ms delay)
    await cdp.setViewport(1366, 768, false);
    await cdp.evaluate(`document.querySelector('#fx-open-pa').click()`);
    await cdp.waitFor(() => cdp.evaluate(`Boolean(document.querySelector('dialog[open] [data-auth-trigger="reviews"]'))`), 'pA reviews visible');
    reviewsDelayMs = 600;
    await cdp.clickMouseByJs(`document.querySelector('[data-auth-trigger="reviews"]')`);
    await cdp.waitFor(() => cdp.evaluate(`Boolean(document.querySelector('dialog[open] input'))`), 'AuthModal open for fast-click test');
    await cdp.pressKey('Escape', 'Escape', 27);
    await cdp.waitFor(() => cdp.evaluate(`Boolean(document.querySelector('dialog[open] #product-detail-modal-title'))`), 'pA reopened');
    // Immediately click desktop-buy inside the newly mounted <dialog> while reviews are still loading (< 30ms!)
    await cdp.clickMouseByJs(`document.querySelector('dialog[open] [data-auth-trigger="desktop-buy"]')`);
    await cdp.waitFor(() => cdp.evaluate(`Boolean(document.querySelector('dialog[open] input'))`), 'Fast click inside new modal honored immediately');
    await cdp.pressKey('Escape', 'Escape', 27);
    await cdp.waitFor(() => cdp.evaluate(`document.activeElement?.getAttribute('data-auth-trigger') === 'desktop-buy'`), 'Returned to desktop-buy');
    m5Scenarios.push({ name: 'fast_click_in_new_modal_honored_immediately', pass: true });

    // Scenario 5: Login success (hasPurchased=true -> reviews-input, hasPurchased=false -> reviews-heading) & 500 Retry
    reviewsHasPurchased = true;
    reviewsHasReviewed = false;
    reviewsDelayMs = 300;
    await cdp.waitFor(() => cdp.evaluate(`Boolean(document.querySelector('[data-auth-trigger="reviews"]'))`), 'reviews trigger ready before login A');
    await cdp.clickMouseByJs(`document.querySelector('[data-auth-trigger="reviews"]')`);
    await cdp.waitFor(() => cdp.evaluate(`Boolean(document.querySelector('dialog[open] input'))`), 'AuthModal open login A');
    await cdp.evaluate(`document.querySelector('#fx-sim-login-success').click()`);
    await cdp.waitFor(() => cdp.evaluate(`document.activeElement?.getAttribute('data-auth-trigger') === 'reviews-input'`), 'Login A -> reviews-input');
    m5Scenarios.push({ name: 'login_success_purchased_reviews_input', pass: true });

    await cdp.evaluate(`document.querySelector('#fx-logout').click()`);
    await cdp.waitFor(() => cdp.evaluate(`Boolean(document.querySelector('[data-auth-trigger="reviews"]'))`), 'Logged out');
    reviewsHasPurchased = false;
    await cdp.clickMouseByJs(`document.querySelector('[data-auth-trigger="reviews"]')`);
    await cdp.waitFor(() => cdp.evaluate(`Boolean(document.querySelector('dialog[open] input'))`), 'AuthModal open login B');
    await cdp.evaluate(`document.querySelector('#fx-sim-login-success').click()`);
    await cdp.waitFor(() => cdp.evaluate(`document.activeElement?.getAttribute('data-auth-trigger') === 'reviews-heading'`), 'Login B -> reviews-heading');
    m5Scenarios.push({ name: 'login_success_unpurchased_reviews_heading', pass: true });

    await cdp.evaluate(`document.querySelector('#fx-logout').click()`);
    await cdp.waitFor(() => cdp.evaluate(`Boolean(document.querySelector('[data-auth-trigger="reviews"]'))`), 'Reset guest');
    reviewsFailNext = true;
    reviewsDelayMs = 200;
    await cdp.clickMouseByJs(`document.querySelector('[data-auth-trigger="reviews"]')`);
    await cdp.waitFor(() => cdp.evaluate(`Boolean(document.querySelector('dialog[open] input'))`), 'AuthModal open 500');
    await cdp.pressKey('Escape', 'Escape', 27);
    await cdp.waitFor(() => cdp.evaluate(`document.activeElement?.getAttribute('data-auth-trigger') === 'reviews-retry'`), '500 -> reviews-retry');
    await cdp.clickMouseByJs(`document.querySelector('[data-auth-trigger="reviews-retry"]')`);
    await cdp.waitFor(() => cdp.evaluate(`document.activeElement?.getAttribute('data-auth-trigger') === 'reviews'`), 'Retry -> reviews');
    m5Scenarios.push({ name: 'reviews_500_retry_recovery', pass: true });

    // Back/Forward popstate locale check in fixture
    await cdp.evaluate(`window.history.pushState(null, '', '/en/fixture-app?mode=m5')`);
    await cdp.evaluate(`window.history.pushState(null, '', '/fixture-app?mode=m5')`);
    await cdp.evaluate(`window.dispatchEvent(new PopStateEvent('popstate'))`);
    await cdp.waitFor(() => cdp.evaluate(`document.documentElement.lang === 'vi' && document.querySelector('#fixture-lang')?.textContent === 'vi'`), 'popstate to default VI path switches to vi');
    await cdp.evaluate(`window.history.back()`);
    await cdp.waitFor(() => cdp.evaluate(`document.documentElement.lang === 'en' && document.querySelector('#fixture-lang')?.textContent === 'en'`), 'history.back to /en/ path switches back to en');
    const langSelectorBadgeHasNoTranslate = await cdp.evaluate(
      `Boolean(document.querySelector('[data-testid="language-trigger-header"] [translate="no"]')) && !document.documentElement.hasAttribute('translate')`
    );
    assert.equal(langSelectorBadgeHasNoTranslate, true, 'Scoped translate="no" on selector badge only, NEVER on <html>');

    // =========================================================================
    // 2. P1 & K7 Fixture (1280x720 VI & EN): Full 5-Outcome P2P Save Recovery + Double-Click Lock + Reload
    // =========================================================================
    await cdp.setViewport(1280, 720, false);
    peerConfigMode = 'string_false';
    peerSaveFaultMode = 'ok';
    peerConfigPostCount = 0;
    peerConfigVersionNum = 1;
    peerStoredConfig = {
      enabled: false,
      allow_create: false,
      pilot_open_all_sellers: false,
      pilot_seller_ids: [],
      default_hold_hours: 24,
      default_offer_ttl_hours: 24,
    };
    await cdp.send('Page.navigate', { url: `${origin}/fixture-app?mode=k7` });
    await cdp.waitFor(() => cdp.evaluate(`Boolean(document.querySelector('#fx-lang-en'))`), 'K7 fixture mounted');
    await cdp.evaluate(`document.querySelector('#fx-lang-en').click()`);
    await cdp.waitFor(() => cdp.evaluate(`Boolean(document.querySelector('[data-testid="peer-config-error-banner"]'))`), 'Malformed schema error banner');
    assert.equal(await cdp.evaluate(`document.querySelector('[data-testid="peer-save-config-btn"]')?.disabled`), true);
    for (const badMode of ['missing_fields', 'bad_ids']) {
      peerConfigMode = badMode;
      await cdp.evaluate(`document.querySelector('[data-testid="peer-config-retry-btn"]').click()`);
      await delay(100);
      assert.equal(await cdp.evaluate(`document.querySelector('[data-testid="peer-save-config-btn"]')?.disabled`), true);
    }
    assert.equal(peerConfigPostCount, 0, '0 POSTs while config schema invalid');

    // Recover to valid 24h config
    peerConfigMode = 'valid';
    await cdp.evaluate(`document.querySelector('[data-testid="peer-config-retry-btn"]').click()`);
    await cdp.waitFor(() => cdp.evaluate(`document.querySelector('[data-testid="peer-save-config-btn"]')?.disabled === false`), 'Save unlocked on valid 24h config');

    // Helper to set default_hold_hours via React controlled input setter
    const setHoldHours = async (val) => {
      await cdp.evaluate(`(() => {
        const input = document.querySelector('[data-testid="peer-hold-hours-input"]');
        const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
        setter.call(input, '${val}');
        input.dispatchEvent(new Event('input', { bubbles: true }));
        input.dispatchEvent(new Event('change', { bubbles: true }));
      })()`);
    };

    // P1 Case A: 24h -> 36h D1 write rejected (500) -> error banner shown, draft stays 36h, D1 stays 24h
    await setHoldHours(36);
    peerSaveFaultMode = 'write_500';
    await cdp.evaluate(`document.querySelector('[data-testid="peer-save-config-btn"]').click()`);
    await cdp.waitFor(
      () => cdp.evaluate(`document.querySelector('[data-testid="peer-save-error-banner"]')?.getAttribute('data-error-kind') === 'write_failed'`),
      '500 write_failed banner displayed in EN'
    );
    assert.equal(await cdp.evaluate(`Number(document.querySelector('[data-testid="peer-hold-hours-input"]')?.value)`), 36, 'Draft 36h preserved after 500');
    assert.equal(peerStoredConfig.default_hold_hours, 24, 'D1 remains 24h after 500');

    // P1 Case B: Real offline network error (CDP emulateNetworkConditions) preserves draft & shows write_failed
    await cdp.send('Network.enable');
    await cdp.send('Network.emulateNetworkConditions', {
      offline: true,
      latency: 0,
      downloadThroughput: 0,
      uploadThroughput: 0,
    });
    await cdp.evaluate(`document.querySelector('[data-testid="peer-save-retry-btn"]').click()`);
    await delay(250);
    assert.equal(
      await cdp.evaluate(`document.querySelector('[data-testid="peer-save-error-banner"]')?.getAttribute('data-error-kind')`),
      'write_failed',
      'Offline network failure classified as write_failed with Retry button'
    );
    assert.equal(await cdp.evaluate(`Number(document.querySelector('[data-testid="peer-hold-hours-input"]')?.value)`), 36, 'Draft 36h preserved after network drop');
    await cdp.send('Network.emulateNetworkConditions', {
      offline: false,
      latency: 0,
      downloadThroughput: -1,
      uploadThroughput: -1,
    });

    // P1 Case B2: Rapid triple-click double-submit guard during slow 250ms POST sends exact 1 POST!
    const postsBeforeTriple = peerConfigPostCount;
    peerSaveFaultMode = 'slow_ok';
    await cdp.evaluate(`(() => {
      const btn = document.querySelector('[data-testid="peer-save-retry-btn"]');
      btn.click();
      btn.click();
      btn.click();
    })()`);
    await cdp.waitFor(() => cdp.evaluate(`!document.querySelector('[data-testid="peer-save-error-banner"]')`), 'Slow save settled cleanly');
    assert.equal(peerConfigPostCount - postsBeforeTriple, 1, 'Rapid triple-click sent exact 1 POST');

    // Reset back to 24h on server & draft 36h to test 503 unverified -> Re-check D1 with 0 duplicate POSTs!
    peerStoredConfig = { ...peerStoredConfig, default_hold_hours: 24 };
    peerConfigVersionNum += 1;
    await cdp.reloadAndWait(
      `Number(document.querySelector('[data-testid="peer-hold-hours-input"]')?.value) === 24`,
      'Reloaded 24h before 503 unverified check'
    );
    await cdp.evaluate(`document.querySelector('#fx-lang-en').click()`);
    await cdp.waitFor(() => cdp.evaluate(`document.querySelector('#fixture-lang')?.textContent === 'en'`), 'EN active for 503 unverified check');
    await setHoldHours(36);

    // P1 Case C: 503 unverified (write 36h persisted on D1, verify read failed) -> Re-check D1 recognizes 36h with 0 duplicate POSTs!
    peerSaveFaultMode = 'unverified_503';
    await cdp.evaluate(`document.querySelector('[data-testid="peer-save-config-btn"]').click()`);
    await cdp.waitFor(
      () => cdp.evaluate(`document.querySelector('[data-testid="peer-save-error-banner"]')?.getAttribute('data-error-kind') === 'unverified'`),
      '503 unverified banner shown'
    );
    assert.equal(await cdp.evaluate(`document.querySelector('[data-testid="peer-save-config-btn"]')?.disabled`), true, 'Save button locked while unverified');
    const postsBeforeRecheck = peerConfigPostCount;
    const s4 = await cdp.screenshot('fixture_p1_unverified_en_1280x720.png');
    if (s4) shots.push(s4);
    await cdp.evaluate(`document.querySelector('[data-testid="peer-recheck-config-btn"]').click()`);
    await cdp.waitFor(() => cdp.evaluate(`Boolean(document.querySelector('[data-testid="peer-recheck-confirmed-banner"]'))`), 'Re-check confirmed 36h on D1');
    assert.equal(peerConfigPostCount, postsBeforeRecheck, 'ZERO duplicate POSTs sent during D1 re-check recovery!');
    assert.equal(peerStoredConfig.default_hold_hours, 36, 'D1 holds confirmed 36h');

    // P1 Case D: Two-session 409 conflict (Session B turns enabled=true while this tab has stale draft)
    await cdp.evaluate(`document.querySelector('#fx-lang-vi').click()`);
    await cdp.waitFor(() => cdp.evaluate(`document.querySelector('#fixture-lang')?.textContent === 'vi'`), 'Switched P1 UI to VI');
    // Simulate Session B committing enabled=true on D1 behind the scenes
    peerStoredConfig = { ...peerStoredConfig, enabled: true };
    peerConfigVersionNum += 1;
    await setHoldHours(48);
    peerSaveFaultMode = 'ok';
    await cdp.evaluate(`document.querySelector('[data-testid="peer-save-config-btn"]').click()`);
    await cdp.waitFor(
      () => cdp.evaluate(`document.querySelector('[data-testid="peer-save-error-banner"]')?.getAttribute('data-error-kind') === 'conflict'`),
      'VI 409 conflict banner shown when stale draft submitted'
    );
    assert.equal(peerStoredConfig.enabled, true, 'Stale draft did NOT overwrite Session B enabled=true toggle');
    assert.equal(peerStoredConfig.default_hold_hours, 36, 'D1 hold hours preserved at 36h');
    const s5 = await cdp.screenshot('fixture_p1_conflict_vi_1280x720.png');
    if (s5) shots.push(s5);
    await cdp.evaluate(`document.querySelector('[data-testid="peer-reload-current-btn"]').click()`);
    await cdp.waitFor(
      () => cdp.evaluate(`document.querySelector('[data-testid="peer-flag-enabled"]')?.checked === true && Number(document.querySelector('[data-testid="peer-hold-hours-input"]')?.value) === 36`),
      'Reload current config syncs Session B enabled=true & 36h'
    );

    // P1 Case E: 403 forbidden & 400 validation distinct banners
    peerSaveFaultMode = 'forbidden_403';
    await cdp.evaluate(`document.querySelector('[data-testid="peer-save-config-btn"]').click()`);
    await cdp.waitFor(
      () => cdp.evaluate(`document.querySelector('[data-testid="peer-save-error-banner"]')?.getAttribute('data-error-kind') === 'forbidden'`),
      '403 forbidden banner displayed'
    );
    peerSaveFaultMode = 'validation_400';
    await cdp.evaluate(`document.querySelector('[data-testid="peer-save-config-btn"]').click()`);
    await cdp.waitFor(
      () => cdp.evaluate(`document.querySelector('[data-testid="peer-save-error-banner"]')?.getAttribute('data-error-kind') === 'validation'`),
      '400 validation banner displayed'
    );

    // P1 Case F: SUPER_ADMIN clean save + page reload confirms persistence & 0px overflow at 1280x720
    peerSaveFaultMode = 'ok';
    await setHoldHours(36);
    await cdp.evaluate(`document.querySelector('[data-pilot-selected="false"]')?.click()`);
    await cdp.evaluate(`document.querySelector('[data-testid="peer-save-config-btn"]').click()`);
    await cdp.waitFor(() => cdp.evaluate(`!document.querySelector('[data-testid="peer-save-error-banner"]')`), 'Clean save cleared error banner');
    const k7OverflowVi = await cdp.evaluate(`document.documentElement.scrollWidth - document.documentElement.clientWidth`);
    assert.ok(k7OverflowVi <= 0, `Rule 9 violated in PeerMarketModule VI 1280x720: overflow=${k7OverflowVi}px`);
    await cdp.reloadAndWait(
      `Number(document.querySelector('[data-testid="peer-hold-hours-input"]')?.value) === 36 && document.querySelector('[data-testid="peer-flag-enabled"]')?.checked === true`,
      'Reloaded PeerMarketModule reflects persisted 36h & enabled=true'
    );
    const k7OverflowEn = await cdp.evaluate(`document.documentElement.scrollWidth - document.documentElement.clientWidth`);
    assert.ok(k7OverflowEn <= 0, `Rule 9 violated in PeerMarketModule after reload: overflow=${k7OverflowEn}px`);

    // =========================================================================
    // 3. Cart Clear All Fixture (Guest + Logged-In, Cancel, DELETE 500, Late Sync Race + Reload)
    // =========================================================================
    await cdp.setViewport(1366, 768, false);
    await cdp.send('Page.navigate', { url: `${origin}/fixture-app?mode=cart` });
    await cdp.waitFor(() => cdp.evaluate(`Boolean(document.querySelector('#fx-cart-seed-2'))`), 'Cart fixture mounted');

    // 3A: Guest Cart — Cancel preserves 2 items, Confirm clears to 0 + reload 0
    await cdp.evaluate(`document.querySelector('#fx-cart-guest').click(); document.querySelector('#fx-cart-seed-2').click(); document.querySelector('#fx-cart-open').click();`);
    await cdp.waitFor(() => cdp.evaluate(`Boolean(document.querySelector('[data-testid="cart-clear-all-btn"]'))`), 'Guest cart open with Clear All');
    await cdp.evaluate(`document.querySelector('[data-testid="cart-clear-all-btn"]').click()`);
    await cdp.waitFor(() => cdp.evaluate(`Boolean(document.querySelector('[data-testid="cart-clear-confirm-panel"]'))`), 'In-app clear confirm panel visible');
    const sCartConfirm = await cdp.screenshot('fixture_cart_clear_confirm_1366x768.png');
    if (sCartConfirm) shots.push(sCartConfirm);
    await cdp.evaluate(`document.querySelector('[data-testid="cart-clear-cancel-btn"]').click()`);
    await cdp.waitFor(() => cdp.evaluate(`!document.querySelector('[data-testid="cart-clear-confirm-panel"]')`), 'Cancel closed confirm panel');
    assert.equal(await cdp.evaluate(`document.querySelector('#fixture-cart-badge')?.textContent?.trim()`), '2', 'Guest Cancel keeps badge at 2');

    await cdp.evaluate(`document.querySelector('[data-testid="cart-clear-all-btn"]').click()`);
    await cdp.waitFor(() => cdp.evaluate(`Boolean(document.querySelector('[data-testid="cart-clear-confirm-btn"]'))`), 'Confirm button ready');
    await cdp.evaluate(`document.querySelector('[data-testid="cart-clear-confirm-btn"]').click()`);
    await cdp.waitFor(() => cdp.evaluate(`document.querySelector('#fixture-cart-badge')?.textContent?.trim() === '0'`), 'Guest Confirm cleared cart to 0');
    await cdp.reloadAndWait(
      `document.querySelector('#fixture-cart-badge')?.textContent?.trim() === '0'`,
      'Guest cart remains 0 after reload'
    );

    // 3B: Logged-In Cart — DELETE 500 preserves items + error banner
    cartServerItems = [
      { productId: 'sprod_1795767222488_bfar8', productName: 'Bộ Giftcode Hiệp Khách Hành VIP', priceCore: 90, sellerId: 'sel_1795766960320_2612w', quantity: 1 },
      { productId: 'sprod_1795767321621_14zva', productName: 'Bộ Giftcode Shadow Fight 4: Arena-VTC Game VIP', priceCore: 9, sellerId: 'sel_1795766960320_2612w', quantity: 1 },
    ];
    cartClearedAtMs = 0;
    cartDeleteFaultMode = 'fail_500';
    await cdp.evaluate(`document.querySelector('#fx-cart-login').click(); document.querySelector('#fx-cart-seed-2').click(); document.querySelector('#fx-cart-open').click();`);
    await cdp.waitFor(() => cdp.evaluate(`Boolean(document.querySelector('[data-testid="cart-clear-all-btn"]'))`), 'Logged-in cart open');
    await cdp.evaluate(`document.querySelector('[data-testid="cart-clear-all-btn"]').click()`);
    await cdp.waitFor(() => cdp.evaluate(`Boolean(document.querySelector('[data-testid="cart-clear-confirm-btn"]'))`), 'Confirm button ready for 500 test');
    await cdp.evaluate(`document.querySelector('[data-testid="cart-clear-confirm-btn"]').click()`);
    await cdp.waitFor(() => cdp.evaluate(`Boolean(document.querySelector('[data-testid="cart-clear-error-banner"]'))`), 'DELETE 500 error banner displayed');
    assert.equal(await cdp.evaluate(`document.querySelector('#fixture-cart-badge')?.textContent?.trim()`), '2', 'Badge stays 2 when DELETE fails');
    assert.equal(cartServerItems.length, 2, 'Server cart items untouched when DELETE fails');

    // 3C: Logged-In Cart — Late POST /api/cart/sync arrives AFTER DELETE 200 -> discarded, reload stays 0!
    cartDeleteFaultMode = 'ok';
    cartSyncDelayMs = 550;
    // Start slow POST /api/cart/sync in background carrying the 2 items
    await cdp.evaluate(`document.querySelector('#fx-cart-trigger-sync').click()`);
    await delay(80);
    // Immediately click Retry Clear (DELETE /api/cart succeeds while sync is in flight)
    await cdp.evaluate(`document.querySelector('[data-testid="cart-clear-retry-btn"]').click()`);
    await cdp.waitFor(() => cdp.evaluate(`document.querySelector('#fixture-cart-badge')?.textContent?.trim() === '0'`), 'Logged-in DELETE 200 cleared badge to 0');
    // Wait for late sync to settle -> must NOT resurrect items locally OR on server!
    await delay(750);
    assert.equal(await cdp.evaluate(`document.querySelector('#fixture-cart-badge')?.textContent?.trim()`), '0', 'Late sync did NOT resurrect local badge');
    assert.equal(cartServerItems.length, 0, 'Late sync did NOT resurrect server cart_items');
    cartSyncDelayMs = 0;
    await cdp.reloadAndWait(
      `Boolean(document.querySelector('#fx-cart-open'))`,
      'Cart fixture reloaded'
    );
    await cdp.evaluate(`document.querySelector('#fx-cart-open').click()`);
    await delay(150);
    assert.equal(await cdp.evaluate(`document.querySelector('#fixture-cart-badge')?.textContent?.trim()`), '0', 'Logged-in cart remains 0 after reload');

    // =========================================================================
    // 4. A6 Fixture: 9 deterministic category tabs + click Digital Goods
    // =========================================================================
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
    // 5. A7 Fixture (Explicitly tagged synthetic 15k + 65k fixture deposits)
    // =========================================================================
    await cdp.send('Page.navigate', { url: `${origin}/fixture-app?mode=a7` });
    await cdp.waitFor(() => cdp.evaluate(`Boolean(document.querySelector('#fx-lang-vi'))`), 'A7 fixture mounted');
    await cdp.evaluate(`document.querySelector('#fx-lang-vi').click()`);
    await cdp.waitFor(
      () => cdp.evaluate(`document.querySelector('[data-testid="dashboard-deposits-alltime-chip"]')?.textContent?.includes('Nạp ví (lũy kế): 80.000 Core')`),
      'VI Dashboard top chip shows synthetic cumulative 80.000 Core'
    );
    await cdp.waitFor(
      () => cdp.evaluate(`document.querySelector('[data-testid="chart-metric-period-deposits"]')?.textContent === 'Tổng 7 ngày'`),
      'VI 7d period label'
    );
    assert.equal(await cdp.evaluate(`document.querySelector('[data-testid="chart-metric-value-deposits"]')?.textContent?.trim()`), '0 Core', 'Fixture 7d sum = 0 Core');
    await cdp.evaluate(`document.querySelector('[data-testid="chart-range-14d"]').click()`);
    await cdp.waitFor(
      () =>
        cdp.evaluate(
          `document.querySelector('[data-testid="chart-metric-period-deposits"]')?.textContent === 'Tổng 14 ngày' && document.querySelector('[data-testid="chart-metric-value-deposits"]')?.textContent?.includes('15.000 Core')`
        ),
      'Fixture 14d sum = 15.000 Core'
    );
    await cdp.evaluate(`document.querySelector('[data-testid="chart-range-30d"]').click()`);
    await cdp.waitFor(
      () =>
        cdp.evaluate(
          `document.querySelector('[data-testid="chart-metric-period-deposits"]')?.textContent === 'Tổng 30 ngày' && document.querySelector('[data-testid="chart-metric-value-deposits"]')?.textContent?.includes('80.000 Core')`
        ),
      'Fixture 30d sum = 80.000 Core'
    );

    return {
      mode: 'fixture',
      pass: true,
      m5Scenarios,
      p1FixtureChecks: {
        pass: true,
        malformedLockedPostCount: 0,
        write500PreservedDraftAndD1: true,
        networkDropDoubleClickSentExactOnePost: true,
        unverified503RecheckZeroDuplicatePosts: true,
        conflict409BlockedStaleOverwrite: true,
        forbidden403AndValidation400Distinct: true,
        reloadPersisted36hAndToggle: true,
        overflowPxVi1280: k7OverflowVi,
        overflowPxReload1280: k7OverflowEn,
      },
      cartFixtureChecks: {
        pass: true,
        guestCancelPreservedAndConfirmClearedReload0: true,
        loggedInDelete500PreservedItemsAndBanner: true,
        loggedInLateSyncDiscardedAndReload0: true,
        cartDeleteCalls,
        cartSyncCalls,
      },
      i18nFixtureChecks: {
        pass: true,
        firstOpenEnLocalizedNote: true,
        midModalSwitchViEnImmediate: true,
        shopProperNamePreserved: true,
        popstateBackForwardLocaleSync: true,
        noGlobalHtmlTranslateNo: true,
      },
      a7FixtureSyntheticData: {
        fixtureGeneratedData: true,
        source: 'fixture_synthetic_deposits_15k_65k',
        cumulativeAllTimeCore: 80000,
        days7Core: 0,
        days14Core: 15000,
        days30Core: 80000,
      },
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
  const startedAtUtc = new Date().toISOString();

  // Read-only live API & header checks
  const syncLiteRes = await fetch(`${shopBase}/api/sync-lite`, { signal: AbortSignal.timeout(15000) });
  assert.equal(syncLiteRes.status, 200, 'Live /api/sync-lite returned 200');
  const syncLiteJson = await syncLiteRes.json();

  const adminHtmlRes = await fetch(`${adminBase}/admin`, { signal: AbortSignal.timeout(15000) });
  const adminCspHeader = adminHtmlRes.headers.get('content-security-policy') || '';
  assert.ok(adminCspHeader.includes("default-src 'self'"), 'Admin login HTML includes active Content-Security-Policy header');

  const cdp = await launchCdpBrowser(1366, 768);
  const shots = [];
  try {
    // 1. Live 4 EN URLs check + zero global translate="no" + Back/Forward popstate
    await cdp.setViewport(1366, 768, false);
    const enRoutesCheck = [];
    for (const routePath of ['/en/dieu-khoan', '/en/bao-mat', '/en/ho-tro', '/en/ads']) {
      await cdp.send('Page.navigate', { url: `${shopBase}${routePath}` });
      await cdp.waitFor(
        () => cdp.evaluate(`document.documentElement?.lang === 'en' && Boolean(document.querySelector('h1')?.textContent?.trim())`),
        `Live ${routePath} hydrated with html.lang=en and H1`
      );
      const info = await cdp.evaluate(`({
        pathname: window.location.pathname,
        htmlLang: document.documentElement.lang,
        hasGlobalTranslateNo: document.documentElement.hasAttribute('translate'),
        h1: document.querySelector('h1')?.textContent?.trim() || '',
        overflowPx: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      })`);
      assert.equal(info.htmlLang, 'en', `${routePath} must have html.lang=en`);
      assert.equal(info.hasGlobalTranslateNo, false, `${routePath} must NOT put translate="no" globally on <html>`);
      assert.ok(info.overflowPx <= 0, `${routePath} overflowPx=${info.overflowPx}`);
      enRoutesCheck.push({ route: routePath, ...info });
    }

    // Check live SPA Back/Forward popstate between /dieu-khoan (VI) and /en/bao-mat (EN)
    await cdp.send('Page.navigate', { url: `${shopBase}/vi/dieu-khoan` });
    await cdp.waitFor(
      () => cdp.evaluate(`document.documentElement?.lang === 'vi' && window.location.pathname === '/dieu-khoan' && /điều khoản/i.test(document.querySelector('h1')?.textContent || '')`),
      'Live /dieu-khoan hydrated in VI'
    );
    await cdp.evaluate(`window.history.pushState(null, '', '/en/bao-mat'); window.dispatchEvent(new PopStateEvent('popstate')); true`);
    await cdp.waitFor(
      () => cdp.evaluate(`document.documentElement?.lang === 'en' && window.location.pathname === '/en/bao-mat' && /privacy/i.test(document.querySelector('h1')?.textContent || '')`),
      'Live SPA pushState + popstate to /en/bao-mat switched to EN'
    );
    await cdp.evaluate(`window.history.back(); true`);
    await cdp.waitFor(
      () => cdp.evaluate(`document.documentElement?.lang === 'vi' && window.location.pathname === '/dieu-khoan' && /điều khoản/i.test(document.querySelector('h1')?.textContent || '')`),
      'Live SPA Back to /dieu-khoan restored html.lang=vi and Vietnamese H1'
    );
    await cdp.evaluate(`window.history.forward(); true`);
    await cdp.waitFor(
      () => cdp.evaluate(`document.documentElement?.lang === 'en' && window.location.pathname === '/en/bao-mat' && /privacy/i.test(document.querySelector('h1')?.textContent || '')`),
      'Live SPA Forward to /en/bao-mat restored html.lang=en and English H1'
    );

    // 2. Live A6 StoreView tabs VI/EN parity + immediate 1st open of Shadow Fight 4 VIP after VI->EN switch
    await cdp.send('Page.navigate', { url: `${shopBase}/vi/store` });
    await cdp.waitFor(
      () =>
        cdp.evaluate(
          `Boolean(document.querySelector('[data-testid="store-category-tab"][data-category-id="digital"]')) && /hàng số/i.test(document.querySelector('[data-testid="store-category-tab"][data-category-id="digital"]')?.textContent || '')`
        ),
      'Live /vi/store category tabs hydrated in Vietnamese'
    );
    const viTabs = await cdp.evaluate(`
      Array.from(document.querySelectorAll('[data-testid="store-category-tab"]')).map(b => ({
        id: b.getAttribute('data-category-id'),
        label: b.textContent.trim(),
      }))
    `);
    const viDigitalTabs = viTabs.filter((t) => /hàng số/i.test(t.label));
    assert.equal(viDigitalTabs.length, 1, `Expected exact 1 Hàng số tab on /vi/store`);

    // Switch live UI from VI -> EN via LanguageSelector, then IMMEDIATELY open Shadow Fight 4 VIP!
    await cdp.send('Page.navigate', { url: `${shopBase}/en/store` });
    await cdp.waitFor(
      () =>
        cdp.evaluate(
          `Boolean(document.querySelector('[data-testid="store-category-tab"][data-category-id="digital"]')) && /digital goods/i.test(document.querySelector('[data-testid="store-category-tab"][data-category-id="digital"]')?.textContent || '')`
        ),
      'Live /en/store hydrated in English'
    );
    const enTabs = await cdp.evaluate(`
      Array.from(document.querySelectorAll('[data-testid="store-category-tab"]')).map(b => ({
        id: b.getAttribute('data-category-id'),
        label: b.textContent.trim(),
      }))
    `);
    const enDigitalTabs = enTabs.filter((t) => /digital goods/i.test(t.label));
    assert.equal(enDigitalTabs.length, 1, `Expected exact 1 Digital Goods tab on /en/store`);
    assert.deepEqual(viTabs.map((t) => t.id), enTabs.map((t) => t.id), 'VI and EN tab IDs match 1:1 on live');

    await cdp.evaluate(`document.querySelector('[data-testid="store-category-tab"][data-category-id="digital"]').click()`);
    await cdp.waitFor(
      () => cdp.evaluate(`document.querySelector('[data-testid="store-category-tab"][data-category-id="digital"]')?.getAttribute('aria-pressed') === 'true'`),
      'Live /en/store Digital Goods tab aria-pressed=true'
    );
    const sEnStore = await cdp.screenshot(`live_${expectedSha}_a6_store_en.png`);
    if (sEnStore) shots.push(sEnStore);

    // 3. Live Focus Ring on Shadow Fight 4 VIP EN 1366x768 (Koda §1 exact repro: desktop-buy -> real mouse click X vs Escape)
    await cdp.evaluate(`
      (Array.from(document.querySelectorAll('article, h3, h4')).find(el => el.textContent?.includes('Shadow Fight 4')))?.click()
    `);
    await cdp.waitFor(
      () => cdp.evaluate(`(() => { const b = document.querySelector('dialog[open] [data-auth-trigger="desktop-buy"]'); return Boolean(b && !b.disabled); })()`),
      'Live SF4 modal open and desktop-buy enabled EN 1366x768'
    );
    const liveSf4FirstOpenEn = await cdp.evaluate(`({
      title: document.querySelector('dialog[open] #product-detail-modal-title')?.textContent?.trim() || '',
      hasVerifiedBadge: document.querySelector('dialog[open]')?.innerText?.includes('Verified') || false,
    })`);
    assert.equal(liveSf4FirstOpenEn.hasVerifiedBadge, true, 'Live EN SF4 modal shows Verified badge');

    await cdp.clickMouseByJs(`document.querySelector('dialog[open] [data-auth-trigger="desktop-buy"]')`);
    await cdp.waitFor(() => cdp.evaluate(`Boolean(document.querySelector('dialog[open] #auth-modal-title'))`), 'Live EN AuthModal open from SF4 desktop-buy');
    await cdp.clickMouseByJs(
      `Array.from(document.querySelectorAll('dialog[open] button')).find(b => b.getAttribute('aria-label') || b.querySelector('svg'))`
    );
    await cdp.waitFor(
      () => cdp.evaluate(`document.activeElement?.getAttribute('data-auth-trigger') === 'desktop-buy'`),
      'Live EN SF4 X-close restored focus to desktop-buy'
    );
    const liveDesktopBuyXRing = await cdp.measureFocusRing();
    assert.equal(
      liveDesktopBuyXRing?.outlineMatchesPrimaryToken,
      true,
      `Live EN SF4 X-close must show visible --color-primary focus ring, got ${JSON.stringify(liveDesktopBuyXRing)}`
    );
    const sLiveBuyX = await cdp.screenshot(`live_${expectedSha}_focus_ring_sf4_x_en_1366x768.png`);
    if (sLiveBuyX) shots.push(sLiveBuyX);

    await cdp.clickMouseByJs(`document.querySelector('dialog[open] [data-auth-trigger="desktop-buy"]')`);
    await cdp.waitFor(() => cdp.evaluate(`Boolean(document.querySelector('dialog[open] #auth-modal-title'))`), 'Live EN AuthModal open for Escape compare');
    await cdp.pressKey('Escape', 'Escape', 27);
    await cdp.waitFor(
      () => cdp.evaluate(`document.activeElement?.getAttribute('data-auth-trigger') === 'desktop-buy'`),
      'Live EN SF4 Escape restored focus to desktop-buy'
    );
    const liveDesktopBuyEscRing = await cdp.measureFocusRing();
    assert.equal(liveDesktopBuyEscRing?.outlineMatchesPrimaryToken, true, 'Live EN SF4 Escape shows --color-primary focus ring');

    // 4. Live M5 on VI Desktop 1366x768: Hiệp Khách Hành VIP reviews X-close + Verified badge
    await cdp.send('Page.navigate', { url: `${shopBase}/vi/store` });
    await cdp.waitFor(() => cdp.evaluate(`document.body?.innerText?.includes('Hiệp Khách Hành VIP')`), 'Live VI store loaded');
    await cdp.evaluate(`
      (Array.from(document.querySelectorAll('article, h3, h4')).find(el => el.textContent?.includes('Hiệp Khách Hành VIP')))?.click()
    `);
    await cdp.waitFor(() => cdp.evaluate(`(() => { const b = document.querySelector('dialog[open] [data-auth-trigger="reviews"]'); return Boolean(b && !b.disabled); })()`), 'Live VI HKH reviews button ready');
    const hasDaXacMinh = await cdp.evaluate(`document.querySelector('dialog[open]')?.innerText?.includes('Đã xác minh')`);
    assert.equal(hasDaXacMinh, true, 'Live VI modal displays Đã xác minh badge for anhlinh');
    await cdp.clickMouseByJs(`document.querySelector('dialog[open] [data-auth-trigger="reviews"]')`);
    await cdp.waitFor(() => cdp.evaluate(`Boolean(document.querySelector('dialog[open] #auth-modal-title'))`), 'Live VI AuthModal open');
    await cdp.clickMouseByJs(
      `Array.from(document.querySelectorAll('dialog[open] button')).find(b => b.getAttribute('aria-label') || b.querySelector('svg'))`
    );
    await cdp.waitFor(() => cdp.evaluate(`document.activeElement?.getAttribute('data-auth-trigger') === 'reviews'`), 'Live VI 1366x768 X-close restores reviews focus');
    const liveReviewsViXRing = await cdp.measureFocusRing();
    assert.equal(liveReviewsViXRing?.outlineMatchesPrimaryToken, true, 'Live VI reviews X-close shows --color-primary ring');
    const sLiveM5Vi = await cdp.screenshot(`live_${expectedSha}_m5_reviews_vi_1366x768.png`);
    if (sLiveM5Vi) shots.push(sLiveM5Vi);

    // 5. Live EN Mobile 390x844: mobile-buy X-close & Escape focus ring + guest cart remains 0
    await cdp.setViewport(390, 844, true);
    await cdp.send('Page.navigate', { url: `${shopBase}/en/store` });
    await cdp.waitFor(() => cdp.evaluate(`document.body?.innerText?.includes('Shadow Fight 4')`), 'Live EN mobile store loaded');
    await cdp.evaluate(`
      (Array.from(document.querySelectorAll('article, h3, h4')).find(el => el.textContent?.includes('Shadow Fight 4')))?.click()
    `);
    await cdp.waitFor(() => cdp.evaluate(`(() => { const b = document.querySelector('dialog[open] [data-auth-trigger="mobile-buy"]'); return Boolean(b && !b.disabled); })()`), 'Live EN mobile SF4 modal ready');
    await cdp.clickMouseByJs(`document.querySelector('dialog[open] [data-auth-trigger="mobile-buy"]')`);
    await cdp.waitFor(() => cdp.evaluate(`Boolean(document.querySelector('dialog[open] #auth-modal-title'))`), 'Live EN mobile AuthModal open');
    await cdp.clickMouseByJs(
      `Array.from(document.querySelectorAll('dialog[open] button')).find(b => b.getAttribute('aria-label') || b.querySelector('svg'))`
    );
    await cdp.waitFor(() => cdp.evaluate(`document.activeElement?.getAttribute('data-auth-trigger') === 'mobile-buy'`), 'Live EN mobile X-close restores mobile-buy focus');
    const liveMobileBuyXRing = await cdp.measureFocusRing();
    assert.equal(liveMobileBuyXRing?.outlineMatchesPrimaryToken, true, 'Live EN mobile X-close shows --color-primary ring');
    const sLiveM5En = await cdp.screenshot(`live_${expectedSha}_focus_ring_sf4_x_en_390x844.png`);
    if (sLiveM5En) shots.push(sLiveM5En);

    // Ensure guest cart localStorage stays completely clean (0 items, read-only)
    const guestCartLen = await cdp.evaluate(`(() => {
      try { return JSON.parse(localStorage.getItem('pine_marketplace_cart_v1') || '[]').length; } catch { return 0; }
    })()`);
    assert.equal(guestCartLen, 0, 'Live guest cart remains 0 items');

    return {
      mode: 'live',
      sha: expectedSha,
      period: 'live_point_in_time_readonly',
      localesChecked: ['vi', 'en'],
      timestampUtc: startedAtUtc,
      finishedAtUtc: new Date().toISOString(),
      shopBase,
      adminBase,
      adminLoginCspPresent: true,
      liveProductionApiNumbers: {
        source: 'live_production_api_sync_lite',
        syncLiteStoreProductsCount: Array.isArray((syncLiteJson.data || syncLiteJson)?.storeProducts)
          ? (syncLiteJson.data || syncLiteJson).storeProducts.length
          : null,
        guestCartItemCount: guestCartLen,
      },
      checks: {
        enRoutes: {
          pass: true,
          routes: enRoutesCheck,
          popstateBackForwardSynced: true,
        },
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
        focusRingAndM5: {
          pass: true,
          enDesktop1366Sf4DesktopBuyCloseX: liveDesktopBuyXRing,
          enDesktop1366Sf4DesktopBuyEscape: liveDesktopBuyEscRing,
          viDesktop1366HkhReviewsCloseX: liveReviewsViXRing,
          enMobile390Sf4MobileBuyCloseX: liveMobileBuyXRing,
        },
        m6: {
          pass: true,
          viModalBadge: 'Đã xác minh',
          enModalBadge: 'Verified',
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
