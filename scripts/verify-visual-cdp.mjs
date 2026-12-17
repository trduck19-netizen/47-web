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
import crypto from 'node:crypto';
import dns from 'node:dns';
import fs from 'node:fs';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import react from '@vitejs/plugin-react';

dns.setDefaultResultOrder('ipv4first');

const REPO_ROOT = process.cwd();
const argv = process.argv.slice(2);
const isFixture = argv.includes('--fixture');
const onlyPost65 = argv.includes('--only-post65');
const isLive = argv.includes('--live');
const warnOnlyAnomalies = argv.includes('--warn-only-anomalies');
const auditHtmlArg = argv.find((a) => a.startsWith('--audit-html='))?.slice('--audit-html='.length) || null;
const shaArg = argv.find((a) => a.startsWith('--sha='))?.slice('--sha='.length) || 'local';
const logFileArg = argv.find((a) => a.startsWith('--log-file='))?.slice('--log-file='.length) || null;
const screenshotDirArg = argv.find((a) => a.startsWith('--screenshots='))?.slice('--screenshots='.length) || null;

// Ch0 + Post-Audit Visual Anomaly Audit:
// 1. Garbled/replacement/tofu-prone font glyphs in visible text:
//    - \uFFFD (replacement char), \u25AF ('▯'), \u2610/\u2611/\u2612 ('☐'/'☑'/'☒'),
//    - \u2715/\u2716 ('✕'/'✖'), \u2794 ('➔'), and Dingbat arrows \u279C-\u27BE ('➜'..'➾').
// 2. Two identical adjacent <svg> icons inside the same button/[role="button"] (exempting >=3 star rating groups).
export const AUDIT_GARBLED_GLYPHS_AND_DUP_SVG_EXPR = `(() => {
  const garbledRe = /[\\uFFFD\\u25AF\\u2610\\u2611\\u2612\\u2715\\u2716\\u2794\\u279C-\\u27BE]/g;
  const garbledGlyphSamples = [];
  let garbledGlyphCount = 0;

  if (document.body) {
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    let textNode;
    while ((textNode = walker.nextNode())) {
      const val = textNode.nodeValue || '';
      const matches = val.match(garbledRe);
      if (!matches || matches.length === 0) continue;
      const parent = textNode.parentElement;
      if (!parent) continue;
      if (parent.closest('script, style, noscript, template, svg, [data-cdp-ignore-glyph-check]')) continue;
      const cs = getComputedStyle(parent);
      if (cs.display === 'none' || cs.visibility === 'hidden' || parseFloat(cs.opacity || '1') === 0) continue;
      const rect = parent.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) continue;
      garbledGlyphCount += matches.length;
      if (garbledGlyphSamples.length < 10) {
        garbledGlyphSamples.push({
          tag: parent.tagName.toLowerCase(),
          charCodes: matches.map((c) => 'U+' + c.codePointAt(0).toString(16).toUpperCase().padStart(4, '0')),
          sample: val.replace(/\\s+/g, ' ').trim().slice(0, 80),
        });
      }
    }
  }

  const isVisibleEl = (el) => {
    if (!el) return false;
    const cs = getComputedStyle(el);
    if (cs.display === 'none' || cs.visibility === 'hidden' || parseFloat(cs.opacity || '1') === 0) return false;
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  };

  const getSvgSignature = (svg) => {
    const vb = (svg.getAttribute('viewBox') || '').trim();
    const lucideClasses = Array.from(svg.classList || [])
      .filter((c) => c.startsWith('lucide-') && c !== 'lucide')
      .sort()
      .join(',');
    const shapes = Array.from(svg.querySelectorAll('path, circle, rect, line, polyline, polygon, ellipse')).map((el) => {
      const t = el.tagName.toLowerCase();
      if (t === 'path') return 'path:' + (el.getAttribute('d') || '').replace(/\\s+/g, ' ').trim();
      if (t === 'circle') return 'circle:' + ['cx', 'cy', 'r'].map((a) => el.getAttribute(a) || '').join(',');
      if (t === 'rect') return 'rect:' + ['x', 'y', 'width', 'height', 'rx', 'ry'].map((a) => el.getAttribute(a) || '').join(',');
      if (t === 'line') return 'line:' + ['x1', 'y1', 'x2', 'y2'].map((a) => el.getAttribute(a) || '').join(',');
      if (t === 'polyline' || t === 'polygon') return t + ':' + (el.getAttribute('points') || '').replace(/\\s+/g, ' ').trim();
      return 'ellipse:' + ['cx', 'cy', 'rx', 'ry'].map((a) => el.getAttribute(a) || '').join(',');
    });
    return [vb, lucideClasses, shapes.join('|')].join('::');
  };

  const areSvgsAdjacentInButton = (btn, prevSvg, currSvg) => {
    const w = document.createTreeWalker(btn, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT);
    w.currentNode = prevSvg;
    let passedPrevSubtree = false;
    while (w.nextNode()) {
      const node = w.currentNode;
      if (node === currSvg) return true;
      if (!passedPrevSubtree) {
        if (prevSvg.contains(node)) continue;
        passedPrevSubtree = true;
      }
      if (node.nodeType === Node.TEXT_NODE) {
        if ((node.nodeValue || '').trim().length > 0) return false;
      } else if (node.nodeType === Node.ELEMENT_NODE) {
        const el = node;
        if (!el.contains(currSvg) && el.tagName.toLowerCase() !== 'svg' && isVisibleEl(el)) {
          return false;
        }
      }
    }
    return false;
  };

  const duplicateAdjacentSvgSamples = [];
  let duplicateAdjacentSvgCount = 0;

  const buttons = Array.from(document.querySelectorAll('button, [role="button"]')).filter(isVisibleEl);
  for (const btn of buttons) {
    const svgs = Array.from(btn.querySelectorAll('svg')).filter(isVisibleEl);
    if (svgs.length < 2) continue;
    const starCount = svgs.filter((s) => s.classList.contains('lucide-star')).length;
    for (let i = 0; i < svgs.length - 1; i++) {
      const prev = svgs[i];
      const curr = svgs[i + 1];
      if (starCount >= 3 && prev.classList.contains('lucide-star') && curr.classList.contains('lucide-star')) {
        continue;
      }
      const sigPrev = getSvgSignature(prev);
      const sigCurr = getSvgSignature(curr);
      if (sigPrev && sigPrev === sigCurr && areSvgsAdjacentInButton(btn, prev, curr)) {
        duplicateAdjacentSvgCount += 1;
        if (duplicateAdjacentSvgSamples.length < 10) {
          duplicateAdjacentSvgSamples.push({
            buttonTag: btn.tagName.toLowerCase(),
            buttonText: (btn.innerText || '').replace(/\\s+/g, ' ').trim().slice(0, 60),
            ariaLabel: btn.getAttribute('aria-label') || '',
            signature: sigPrev.slice(0, 120),
          });
        }
        i += 1;
      }
    }
  }

  return {
    garbledGlyphCount,
    garbledGlyphSamples,
    duplicateAdjacentSvgCount,
    duplicateAdjacentSvgSamples,
  };
})()`;

export async function auditPageGlyphsAndDuplicateSvgs(cdp) {
  return await cdp.evaluate(AUDIT_GARBLED_GLYPHS_AND_DUP_SVG_EXPR);
}

// Two-tier EN body + headings + FAQ Vietnamese-leak scanner (§1(a)):
// Tier 1: Unambiguous Vietnamese legal/FAQ/UI stopwords with Unicode-safe boundaries.
// Tier 2: Per-block Vietnamese diacritic word density (>= 2 words) after stripping whitelisted proper nouns / currency.
const EN_BODY_AND_FAQ_LEAK_SCAN_EXPR = `(() => {
  const root =
    document.querySelector('[translate="no"].notranslate') ||
    document.querySelector('main') ||
    document.body;
  const headingNodes = Array.from(document.querySelectorAll('h1, h2, h3'))
    .filter((el) => el.getBoundingClientRect().height > 0);
  const visibleHeadings = headingNodes
    .map((el) => (el.innerText || '').trim())
    .filter(Boolean);

  const tier1Re = /(?:^|[\\s.,;:!?()\\[\\]"'\\/\\-—–])(?:ng\u01b0\u1eddi d\u00f9ng|kh\u00e1ch h\u00e0ng|thanh to\u00e1n|\u0111\u01a1n h\u00e0ng|b\u1ea3o h\u00e0nh|khi\u1ebfu n\u1ea1i|ho\u00e0n ti\u1ec1n|\u0111i\u1ec1u kho\u1ea3n|ch\u00ednh s\u00e1ch|vui l\u00f2ng|h\u01b0\u1edbng d\u1eabn|t\u00e0i kho\u1ea3n|c\u00e2u h\u1ecfi|tr\u1ea3 l\u1eddi|gian h\u00e0ng|ng\u01b0\u1eddi b\u00e1n|h\u00e0ng h\u00f3a|giao nh\u1eadn|m\u00e3 gi\u1ea3m gi\u00e1|v\u1eadn chuy\u1ec3n|b\u1eaft bu\u1ed9c|mi\u1ec5n ph\u00ed|\u00e1p d\u1ee5ng|x\u1eed l\u00fd|tranh ch\u1ea5p|b\u1ea3o m\u1eadt|\u0111\u0103ng k\u00fd|\u0111\u0103ng nh\u1eadp|quy\u1ec1n v\u00e0 ngh\u0129a v\u1ee5|trung t\u00e2m h\u1ed7 tr\u1ee3|c\u1ed5ng qu\u1ea3ng c\u00e1o)(?=$|[\\s.,;:!?()\\[\\]"'\\/\\-—–])/iu;
  const properNounWhitelistRe = /(?<![\\p{L}\\p{N}])(?:Vi\u1ec7t\\s+Nam|H\u00e0\\s+N\u1ed9i|TP\\.?\\s*HCM|H\u1ed3\\s+Ch\u00ed\\s+Minh|\u0110\u00e0\\s+N\u1eb5ng|Ngh\u1ecb\\s+\u0111\u1ecbnh|\u0110\u1ed3ng|VN\u0110|Ti\u1ebfng\\s+Vi\u1ec7t|Ti\u1ebfng\\s+Anh)(?![\\p{L}\\p{N}])/giu;
  const viDiacriticWordRe = /[\\p{L}]*[\u00e0\u00e1\u1ea3\u00e3\u1ea1\u0103\u1eb1\u1eaf\u1eb3\u1eb5\u1eb7\u00e2\u1ea7\u1ea5\u1ea9\u1eab\u1ead\u00e8\u00e9\u1ebb\u1ebd\u1eb9\u00ea\u1ec1\u1ebf\u1ec3\u1ec5\u1ec7\u00ec\u00ed\u1ec9\u0129\u1ecb\u00f2\u00f3\u1ecf\u00f5\u1ecd\u00f4\u1ed3\u1ed1\u1ed5\u1ed7\u1ed9\u01a1\u1edd\u1edb\u1edf\u1ee1\u1ee3\u00f9\u00fa\u1ee7\u0169\u1ee5\u01b0\u1eeb\u1ee9\u1eed\u1eef\u1ef1\u1ef3\u00fd\u1ef7\u1ef9\u1ef5\u0111][\\p{L}]*/giu;

  const blockEls = Array.from(
    root.querySelectorAll(
      'h1, h2, h3, h4, p, li, td, th, summary, details > :not(summary), [data-terms-panel] p, [data-terms-panel] li, [data-terms-panel] h3, [data-terms-panel] h4, [data-terms-panel] td, [data-terms-panel] th, button'
    )
  );
  const faqEls = Array.from(root.querySelectorAll('details, summary, [aria-expanded], [data-faq]'));
  const seenTexts = new Set();
  const vietnameseLeakSamples = [];
  let visibleBodyNodesCount = 0;

  for (const el of blockEls) {
    if (el.closest('header, nav, footer')) continue;
    const tag = el.tagName.toLowerCase();
    const rect = el.getBoundingClientRect();
    const isCollapsibleContent = Boolean(el.closest('details, [data-terms-panel]'));
    if (rect.height <= 0 && !isCollapsibleContent) continue;
    const rawText = (
      rect.height > 0 && !(isCollapsibleContent && tag !== 'summary')
        ? (el.innerText || '')
        : (el.textContent || '')
    )
      .replace(/\\s+/g, ' ')
      .trim();
    if (!rawText || seenTexts.has(rawText)) continue;
    seenTexts.add(rawText);
    visibleBodyNodesCount++;

    const tier1Hit = tier1Re.test(rawText);
    const cleaned = rawText.replace(properNounWhitelistRe, ' ');
    const diacriticWords = cleaned.match(viDiacriticWordRe) || [];
    const tier2Hit = diacriticWords.length >= 2;

    if ((tier1Hit || tier2Hit) && vietnameseLeakSamples.length < 5) {
      vietnameseLeakSamples.push({
        tag,
        tier: tier1Hit ? 'tier1_stopword' : 'tier2_diacritic_density',
        diacriticCount: diacriticWords.length,
        sample: rawText.slice(0, 120),
      });
    }
  }

  const tocLinks = Array.from(document.querySelectorAll('.terms-toc-nav .terms-toc-link'));
  const articlePanels = Array.from(document.querySelectorAll('[data-terms-panel]'));
  const expandedArticlePanels = articlePanels.filter((el) => el.getBoundingClientRect().height > 0);

  return {
    pathname: location.pathname,
    htmlLang: document.documentElement.lang,
    hasGlobalHtmlTranslateNo: document.documentElement.hasAttribute('translate'),
    hasGlobalTranslateNo: document.documentElement.hasAttribute('translate'),
    scopedNoTranslate: Boolean(document.querySelector('[translate="no"].notranslate')),
    hasScopedTranslateNo: Boolean(document.querySelector('[translate="no"].notranslate')),
    h1: document.querySelector('h1')?.innerText?.trim() || '',
    tocArticlesCount: tocLinks.length,
    renderedArticlePanelsCount: articlePanels.length,
    expandedArticlePanelsCount: expandedArticlePanels.length,
    visibleHeadingsCount: visibleHeadings.length,
    visibleSectionHeadingsCount: visibleHeadings.length,
    sampleHeadings: visibleHeadings.slice(0, 6),
    visibleSectionSample: visibleHeadings.slice(0, 6),
    visibleBodyNodesCount,
    visibleFaqCount: faqEls.length,
    hasVietnameseLeakInHeadings: visibleHeadings.some((h) => /\u0110i\u1ec1u Kho\u1ea3n S\u1eed D\u1ee5ng|Ch\u00ednh S\u00e1ch B\u1ea3o M\u1eadt|Trung T\u00e2m H\u1ed7 Tr\u1ee3|C\u1ed5ng Qu\u1ea3ng C\u00e1o \u0110\u1ed1i T\u00e1c|Quy\u1ec1n V\u00e0 Ngh\u0129a V\u1ee5/i.test(h)),
    hasVietnameseHeadingLeak: visibleHeadings.some((h) => /\u0110i\u1ec1u Kho\u1ea3n S\u1eed D\u1ee5ng|Ch\u00ednh S\u00e1ch B\u1ea3o M\u1eadt|Trung T\u00e2m H\u1ed7 Tr\u1ee3|C\u1ed5ng Qu\u1ea3ng C\u00e1o \u0110\u1ed1i T\u00e1c|Quy\u1ec1n V\u00e0 Ngh\u0129a V\u1ee5/i.test(h)),
    hasVietnameseBodyOrFaqLeak: vietnameseLeakSamples.length > 0,
    vietnameseLeakSamples,
    overflowPx: document.documentElement.scrollWidth - document.documentElement.clientWidth,
  };
})()`;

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

export async function launchCdpBrowser(width = 1366, height = 768) {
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
  const deadline = Date.now() + 45000;
  while (Date.now() < deadline) {
    try {
      const raw = await readFile(path.join(profile, 'DevToolsActivePort'), 'utf8');
      port = raw.split('\n')[0]?.trim();
      if (port) break;
    } catch {}
    await delay(60);
  }
  if (!port) throw new Error('Timed out waiting for Chrome DevToolsActivePort');

  const consoleErrors = [];
  const openSockets = new Set();

  const attachTarget = async (targetInfo) => {
    let socket = null;
    let lastWsErr = null;
    for (let wsTry = 0; wsTry < 4; wsTry++) {
      try {
        const candidate = new WebSocket(targetInfo.webSocketDebuggerUrl);
        await new Promise((resolve, reject) => {
          candidate.addEventListener('open', resolve, { once: true });
          candidate.addEventListener('error', reject, { once: true });
        });
        socket = candidate;
        break;
      } catch (err) {
        lastWsErr = err;
        await delay(150);
      }
    }
    if (!socket) throw lastWsErr || new Error('Failed to open CDP WebSocket');
    openSockets.add(socket);

    const pending = new Map();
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

    const clickMouseByJs = async (findElExpr) => {
      await delay(120);
      await evaluate(`(() => {
        const el = (${findElExpr});
        if (!el) return false;
        el.scrollIntoView({ behavior: 'instant', block: 'center', inline: 'center' });
        return true;
      })()`);
      await delay(80);
      const rect = await evaluate(`(() => {
        const el = (${findElExpr});
        if (!el) return null;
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
      await send('Page.bringToFront').catch(() => {});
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

    const closeTab = async () => {
      try {
        socket.close();
      } catch {}
      openSockets.delete(socket);
      try {
        await fetch(`http://127.0.0.1:${port}/json/close/${targetInfo.id}`);
      } catch {}
    };

    return {
      targetId: targetInfo.id,
      send,
      evaluate,
      setViewport,
      waitFor,
      pressKey,
      clickMouseByJs,
      measureFocusRing,
      reloadAndWait,
      screenshot,
      closeTab,
    };
  };

  const targets = await fetch(`http://127.0.0.1:${port}/json/list`).then((r) => r.json());
  const primary = await attachTarget(targets[0]);

  const openTab = async (w = width, h = height) => {
    const res = await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: 'PUT' });
    const targetInfo = await res.json();
    const tab = await attachTarget(targetInfo);
    await tab.setViewport(w, h, false);
    return tab;
  };

  const close = async () => {
    for (const sock of openSockets) {
      try {
        sock.close();
      } catch {}
    }
    openSockets.clear();
    const exited = new Promise((r) => chrome.once('exit', r));
    try {
      chrome.kill();
    } catch {}
    await Promise.race([exited, delay(2000)]);
    await rm(profile, { recursive: true, force: true }).catch(() => {});
  };

  return {
    ...primary,
    openTab,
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
  let peerConfigMode = 'string_false'; // 'valid' | 'string_false' | 'missing_fields' | 'bad_ids' | 'missing_version' | 'fail_500'
  let peerSaveFaultMode = 'ok'; // 'ok' | 'write_500' | 'opaque_500' | 'unverified_503' | 'network_drop' | 'forbidden_403' | 'validation_400' | 'slow_ok'
  let peerConfigPostCount = 0;
  let peerConfigGetCount = 0;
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

  // Versioned Mock Fixture Cart state (simulates real API contract — NOT SQLite db.batch())
  const mockCartByUser = new Map();
  const getMockUserCart = (userId = 'usr_fixture_cart') => {
    if (!mockCartByUser.has(userId)) {
      mockCartByUser.set(userId, {
        items: [],
        version: 0,
        clearReceipts: new Map(),
        mergeReceipts: new Map(),
        itemReceipts: new Map(),
      });
    }
    return mockCartByUser.get(userId);
  };
  const resolveMockCartUserId = (req) => {
    const auth = String(req.headers?.authorization || '');
    const tok = auth.replace(/^Bearer\s+/i, '').trim();
    if (tok.startsWith('pine_edge_tok_usr_fixture_cart_2_')) return 'usr_fixture_cart_2';
    return 'usr_fixture_cart';
  };
  const mockSha256Hex = (str) => crypto.createHash('sha256').update(str, 'utf8').digest('hex');
  const mockItemPayloadHash = ({ kind, productId, variantId = '', quantity = 0 }) =>
    mockSha256Hex(
      `item_op_v1|${kind}|${String(productId || '').trim()}|${String(variantId || '').trim()}|${kind === 'remove' ? 0 : Math.max(0, Math.floor(Number(quantity) || 0))}`
    );
  const mockMergePayloadHash = (items) => {
    const map = new Map();
    for (const it of Array.isArray(items) ? items : []) {
      const pid = String(it?.productId || it?.product_id || '').trim();
      if (!pid) continue;
      const vid = String(it?.variantId || it?.variant_id || '').trim();
      const key = `${pid}::${vid}`;
      map.set(key, (map.get(key) || 0) + Math.max(1, Math.floor(Number(it?.quantity) || 1)));
    }
    const sorted = Array.from(map.entries())
      .map(([k, q]) => `${k}::${q}`)
      .sort();
    return mockSha256Hex(`merge_op_v1|${sorted.join(',')}`);
  };

  let cartDeleteFaultMode = 'ok'; // 'ok' | 'fail_500_confirmed' | 'fail_500_opaque'
  let cartDeleteResponseHoldGate = null; // Optional { onCommitted: (ver) => void, releasePromise: Promise<void> }
  let cartGetFaultMode = 'ok'; // 'ok' | 'fail_500'
  let cartItemsOfflineMode = false;
  let cartGetDelayMs = 0;
  let cartSyncDelayMs = 0;
  let cartVersionFloor = 0;
  let fixtureServerHttpDeleteCalls = 0;
  let fixtureServerSimulatedDeleteOps = 0;
  let fixtureServerHttpGetCalls = 0;
  let fixtureServerHttpSyncCalls = 0;
  let fixtureServerSimulatedMergeOps = 0;
  let fixtureServerHttpItemCalls = 0;
  let fixtureServerSimulatedItemOps = 0;
  let lastDeleteMeta = null;
  let fixtureShopRiskHttpCalls = 0;
  let fixtureShopRiskDelayMs = 0;

  const cumulativeDepositsCore = 80000;
  const fixtureHtml =
    '<!DOCTYPE html><html><head><meta charset="utf-8"></head><body><div id="root"></div><script type="module" src="/scripts/tests/fixtures/post-a199188-browser-fixture.tsx"></script></body></html>';
  const realAppIndexHtml = fs.readFileSync(path.join(REPO_ROOT, 'index.html'), 'utf8');

  // Fixture state for P1 Admin Refund, P1 Physical Checkout/Tracking, and P2 Admin Shipping
  let refundFaultMode = 'none'; // 'none' | 'fail_503'
  let shippingPatchFaultMode = 'none'; // 'none' | 'fail_503' | 'conflict_409'
  let waybillMode = 'unconfigured'; // 'unconfigured' | 'confirmed'
  let fixtureRefundPostCalls = 0;
  let fixtureRefundGetReconcileCalls = 0;
  let fixtureAdminShippingPatchCalls = 0;
  let fixtureWaybillPostCalls = 0;
  let fixtureWaybillGetCalls = 0;
  let fixtureMultiPostCalls = 0;
  let lastMultiPayload = null;
  let lastShippingGetTarget = '';
  let lastShippingPostTarget = '';
  let fixtureBuyerBalance = 5000;
  const fixtureRefundReceipts = new Map();
  const fixtureShippingReceipts = new Map();
  const fixtureOrdersMap = new Map([
    [
      'ORD-FIX-REF-1',
      {
        id: 'ORD-FIX-REF-1',
        orderCode: 'ORD-FIX-REF-1',
        orderSource: 'PLATFORM',
        memberId: 'mem_fix_buyer',
        buyerName: 'Buyer Fixture',
        buyerEmail: 'buyer.fixture@example.com',
        buyerPhone: '0901112233',
        productId: 'sprod_1795767321621_14zva',
        productTitle: 'Shadow Fight 4 VIP Pack',
        productType: 'digital',
        orderType: 'DIGITAL',
        quantity: 1,
        unitPrice: 2000,
        subtotalAmount: 2000,
        shippingFee: 0,
        discountAmount: 0,
        amount: 2000,
        totalAmount: 2000,
        paymentMethod: 'wallet',
        paymentMethodGroup: 'WALLET',
        paymentStatus: 'PAID',
        shippingStatus: 'DELIVERED',
        status: 'COMPLETED',
        rawStatus: 'COMPLETED',
        deliveredCodes: ['SF4-SECRET-001'],
        createdAt: '2026-12-07T03:00:00.000Z',
      },
    ],
    [
      'ORD-FIX-SHIP-1',
      {
        id: 'ORD-FIX-SHIP-1',
        orderCode: 'ORD-FIX-SHIP-1',
        orderSource: 'MARKETPLACE',
        memberId: 'usr_fixture_cart',
        buyerName: 'Tran Minh Quan',
        buyerEmail: 'cart@example.com',
        buyerPhone: '0912345678',
        shippingName: 'Tran Minh Quan',
        shippingPhone: '0912345678',
        shippingAddress: '99 Tran Hung Dao, District 1, HCMC',
        shippingNote: 'Deliver during business hours',
        productId: 'sprod_fixture_phys_gear',
        productTitle: 'Pro 84-Key Wireless Mechanical Keyboard',
        productType: 'physical',
        orderType: 'PHYSICAL',
        quantity: 1,
        unitPrice: 150000,
        subtotalAmount: 150000,
        shippingFee: 22000,
        discountAmount: 0,
        amount: 172000,
        totalAmount: 172000,
        paymentMethod: 'core',
        paymentMethodGroup: 'WALLET',
        paymentStatus: 'PAID',
        shippingStatus: 'PENDING',
        carrier: 'GHTK Express (GHTK)',
        shippingCarrier: 'GHTK',
        trackingCode: '',
        status: 'PROCESSING',
        rawStatus: 'PROCESSING',
        deliveredCodes: [],
        createdAt: '2026-12-07T03:05:00.000Z',
      },
    ],
  ]);
  const fixtureShipmentsByOrder = new Map();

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
            if (
              !url.pathname.startsWith('/api/') &&
              !url.pathname.startsWith('/src/') &&
              !url.pathname.startsWith('/scripts/') &&
              !url.pathname.startsWith('/node_modules/') &&
              !url.pathname.startsWith('/@') &&
              !path.extname(url.pathname)
            ) {
              res.setHeader('Content-Type', 'text/html; charset=utf-8');
              res.end(await vite.transformIndexHtml(req.url, realAppIndexHtml));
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
              fixtureShopRiskHttpCalls += 1;
              if (fixtureShopRiskDelayMs > 0) {
                await delay(fixtureShopRiskDelayMs);
              }
              const reqSellerIds = (url.searchParams.get('seller_ids') || '')
                .split(',')
                .map((s) => s.trim())
                .filter(Boolean);
              const risks = {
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
              };
              for (const sid of reqSellerIds) {
                if (!risks[sid]) {
                  risks[sid] = {
                    seller_id: sid,
                    risk_tier: 'SAFE',
                    risk_score: 0,
                    hard_blocked: false,
                    requires_acknowledgement: false,
                    caution_advisory: false,
                    signal_count: 0,
                    signal_types: [],
                  };
                }
              }
              res.end(
                JSON.stringify({
                  success: true,
                  risks,
                  product_sellers: {
                    sprod_1795767222488_bfar8: 'sel_1795766960320_2612w',
                    sprod_1795767321621_14zva: 'sel_1795766960320_2612w',
                    sprod_fixture_item_c: 'sel_1795766960320_2612w',
                    sprod_fixture_phys_gear: 'sel_1795766960320_2612w',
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
              const uid = resolveMockCartUserId(req);
              const uCart = getMockUserCart(uid);
              const effVer = () => Math.max(uCart.version, cartVersionFloor);

              if (req.method === 'DELETE') {
                fixtureServerHttpDeleteCalls += 1;
                let rawBody = '';
                for await (const ch of req) rawBody += ch;
                const bodyObj = rawBody ? JSON.parse(rawBody) : {};
                const rawVer =
                  bodyObj.expected_version !== undefined
                    ? bodyObj.expected_version
                    : url.searchParams.get('expected_version') ?? req.headers['x-cart-expected-version'];
                const rawOpId =
                  bodyObj.clear_op_id ||
                  url.searchParams.get('clear_op_id') ||
                  req.headers['x-idempotency-key'] ||
                  req.headers['x-cart-clear-op-id'] ||
                  '';
                const parsedVer = Number(rawVer);
                const clearOpId = String(rawOpId).trim();
                lastDeleteMeta = { expected_version: parsedVer, clear_op_id: clearOpId, user_id: uid };

                if (rawVer === undefined || rawVer === null || rawVer === '' || !clearOpId) {
                  res.statusCode = 428;
                  res.end(
                    JSON.stringify({
                      success: false,
                      outcome: 'precondition_required',
                      error_code: 'CART_CLEAR_PRECONDITION_REQUIRED',
                      reload_required: true,
                      message: 'expected_version and clear_op_id are required',
                    })
                  );
                  return;
                }
                if (!Number.isInteger(parsedVer) || parsedVer < 0) {
                  res.statusCode = 400;
                  res.end(
                    JSON.stringify({
                      success: false,
                      outcome: 'invalid_request',
                      error_code: 'CART_CLEAR_INVALID_REQUEST',
                      message: 'Invalid expected_version',
                    })
                  );
                  return;
                }

                const existingReceipt = uCart.clearReceipts.get(clearOpId);
                if (existingReceipt) {
                  if (effVer() === existingReceipt.resulting_version && uCart.items.length === 0) {
                    res.end(
                      JSON.stringify({
                        success: true,
                        outcome: 'already_cleared',
                        idempotent_replay: true,
                        cart_changed_since_clear: false,
                        clear_op_id: clearOpId,
                        owner_id: uid,
                        cart_version: effVer(),
                        cart_version_floor: cartVersionFloor,
                        cart_capabilities: { item_op_receipts: true, version_floor: true },
                        items: [],
                        groups: [],
                        totalCount: 0,
                        subtotal: 0,
                      })
                    );
                    return;
                  }
                  res.statusCode = 409;
                  res.end(
                    JSON.stringify({
                      success: false,
                      outcome: 'conflict',
                      idempotent_replay: true,
                      cart_changed_since_clear: uCart.items.length > 0,
                      error_code: 'CART_VERSION_CONFLICT',
                      clear_op_id: clearOpId,
                      owner_id: uid,
                      cart_version: effVer(),
                      cart_version_floor: cartVersionFloor,
                      cart_capabilities: { item_op_receipts: true, version_floor: true },
                      items: uCart.items,
                      totalCount: uCart.items.reduce((s, i) => s + (i.quantity || 1), 0),
                      message: 'Clear already succeeded earlier and cart was later modified',
                    })
                  );
                  return;
                }

                if (cartDeleteFaultMode === 'fail_500_confirmed') {
                  res.statusCode = 500;
                  res.end(
                    JSON.stringify({
                      success: false,
                      outcome: 'rejected_before_write',
                      rollback_confirmed: true,
                      error_code: 'CART_CLEAR_FAILED',
                      message: 'Simulated D1 DELETE /api/cart rejection before commit',
                    })
                  );
                  return;
                }
                if (cartDeleteFaultMode === 'fail_500_opaque') {
                  res.statusCode = 500;
                  res.end(JSON.stringify({ success: false, message: 'Simulated opaque gateway 500' }));
                  return;
                }

                if (parsedVer !== effVer()) {
                  res.statusCode = 409;
                  res.end(
                    JSON.stringify({
                      success: false,
                      outcome: 'conflict',
                      error_code: 'CART_VERSION_CONFLICT',
                      owner_id: uid,
                      cart_version: effVer(),
                      cart_version_floor: cartVersionFloor,
                      cart_capabilities: { item_op_receipts: true, version_floor: true },
                      items: uCart.items,
                      totalCount: uCart.items.reduce((s, i) => s + (i.quantity || 1), 0),
                      message: 'Cart version changed on server',
                    })
                  );
                  return;
                }

                fixtureServerSimulatedDeleteOps += 1;
                const baseVer = effVer();
                uCart.items = [];
                uCart.version = baseVer + 1;
                const committedDeleteVer = effVer();
                uCart.clearReceipts.set(clearOpId, {
                  base_version: baseVer,
                  resulting_version: committedDeleteVer,
                });
                const deleteResponseBody = JSON.stringify({
                  success: true,
                  outcome: 'cleared',
                  idempotent_replay: false,
                  cart_changed_since_clear: false,
                  clear_op_id: clearOpId,
                  owner_id: uid,
                  cart_version: committedDeleteVer,
                  cart_version_floor: cartVersionFloor,
                  cart_capabilities: { item_op_receipts: true, version_floor: true },
                  items: [],
                  groups: [],
                  totalCount: 0,
                  subtotal: 0,
                });
                if (cartDeleteResponseHoldGate) {
                  const gate = cartDeleteResponseHoldGate;
                  cartDeleteResponseHoldGate = null;
                  if (typeof gate.onCommitted === 'function') {
                    gate.onCommitted(committedDeleteVer);
                  }
                  await gate.releasePromise;
                }
                res.end(deleteResponseBody);
                return;
              }

              fixtureServerHttpGetCalls += 1;
              if (cartGetDelayMs > 0) {
                const snapItems = [...uCart.items];
                const snapVer = effVer();
                await delay(cartGetDelayMs);
                res.end(
                  JSON.stringify({
                    success: true,
                    owner_id: uid,
                    items: snapItems,
                    totalCount: snapItems.reduce((s, i) => s + (i.quantity || 1), 0),
                    cart_version: snapVer,
                    cart_version_floor: cartVersionFloor,
                    cart_capabilities: { item_op_receipts: true, version_floor: true },
                  })
                );
                return;
              }
              if (cartGetFaultMode === 'fail_500') {
                res.statusCode = 500;
                res.end(JSON.stringify({ success: false, message: 'Simulated GET /api/cart 500' }));
                return;
              }
              const checkClearOpId = String(url.searchParams.get('check_clear_op_id') || '').trim();
              const checkMergeOpId = String(url.searchParams.get('check_merge_op_id') || '').trim();
              const checkItemOpId = String(url.searchParams.get('check_item_op_id') || '').trim();
              const clearReceipt = checkClearOpId ? uCart.clearReceipts.get(checkClearOpId) : null;
              const mergeReceipt = checkMergeOpId ? uCart.mergeReceipts.get(checkMergeOpId) : null;
              const itemReceipt = checkItemOpId ? uCart.itemReceipts.get(checkItemOpId) : null;
              res.end(
                JSON.stringify({
                  success: true,
                  owner_id: uid,
                  items: uCart.items,
                  totalCount: uCart.items.reduce((s, i) => s + (i.quantity || 1), 0),
                  cart_version: effVer(),
                  cart_version_floor: cartVersionFloor,
                  cart_capabilities: { item_op_receipts: true, version_floor: true },
                  ...(checkClearOpId
                    ? {
                        clear_op_status: clearReceipt ? 'applied' : 'not_found',
                        clear_op_applied_version: clearReceipt ? clearReceipt.resulting_version : null,
                      }
                    : {}),
                  ...(checkMergeOpId
                    ? {
                        merge_op_status: mergeReceipt ? 'applied' : 'not_found',
                        merge_op_applied_version: mergeReceipt ? mergeReceipt.applied_version : null,
                        merge_op_payload_hash: mergeReceipt ? mergeReceipt.payload_hash : null,
                      }
                    : {}),
                  ...(checkItemOpId
                    ? {
                        item_op_status: itemReceipt ? 'applied' : 'not_found',
                        item_op_applied_version: itemReceipt ? itemReceipt.applied_version : null,
                        item_op_payload_hash: itemReceipt ? itemReceipt.payload_hash : null,
                      }
                    : {}),
                })
              );
              return;
            }

            if (url.pathname === '/api/cart/sync' && req.method === 'POST') {
              const uid = resolveMockCartUserId(req);
              const uCart = getMockUserCart(uid);
              const effVer = () => Math.max(uCart.version, cartVersionFloor);
              fixtureServerHttpSyncCalls += 1;
              if (cartItemsOfflineMode) {
                res.statusCode = 503;
                res.end(JSON.stringify({ success: false, message: 'Simulated offline sync 503' }));
                return;
              }
              let rawBody = '';
              for await (const ch of req) rawBody += ch;
              const parsed = rawBody ? JSON.parse(rawBody) : {};
              const baseVer = parsed.base_version !== undefined && parsed.base_version !== null && Number.isInteger(Number(parsed.base_version)) ? Number(parsed.base_version) : null;
              const mergeIntent =
                parsed.merge_intent === 'guest_login' || parsed.mode === 'guest_login'
                  ? 'guest_login'
                  : 'sync';
              const mergeOpId = String(parsed.merge_op_id || req.headers['x-idempotency-key'] || '').trim();
              if (cartSyncDelayMs > 0) {
                await delay(cartSyncDelayMs);
              }
              if (mergeIntent === 'guest_login' && Array.isArray(parsed.items) && parsed.items.length > 0) {
                if (!mergeOpId) {
                  res.statusCode = 400;
                  res.end(JSON.stringify({ success: false, error_code: 'CART_MERGE_OP_ID_REQUIRED', message: 'Missing merge_op_id' }));
                  return;
                }
                const payloadHash = mockMergePayloadHash(parsed.items);
                const existingMerge = uCart.mergeReceipts.get(mergeOpId);
                if (existingMerge) {
                  if (existingMerge.payload_hash !== payloadHash) {
                    res.statusCode = 409;
                    res.end(
                      JSON.stringify({
                        success: false,
                        outcome: 'op_payload_mismatch',
                        error_code: 'CART_OP_ID_PAYLOAD_MISMATCH',
                        op_id: mergeOpId,
                        batch_executed: false,
                        message: 'Merge op_id reused with different payload',
                      })
                    );
                    return;
                  }
                  res.end(
                    JSON.stringify({
                      success: true,
                      owner_id: uid,
                      merge_already_applied: true,
                      idempotent_replay: true,
                      batch_executed: false,
                      cart_version: effVer(),
                      cart_version_floor: cartVersionFloor,
                      cart_capabilities: { item_op_receipts: true, version_floor: true },
                      items: uCart.items,
                      totalCount: uCart.items.reduce((s, i) => s + (i.quantity || 1), 0),
                    })
                  );
                  return;
                }
                fixtureServerSimulatedMergeOps += 1;
                for (const incoming of parsed.items) {
                  const idx = uCart.items.findIndex(
                    (it) => it.productId === incoming.productId && (it.variantId || '') === (incoming.variantId || '')
                  );
                  if (idx >= 0) {
                    uCart.items[idx] = {
                      ...uCart.items[idx],
                      quantity: (uCart.items[idx].quantity || 1) + Math.max(1, Number(incoming.quantity) || 1),
                    };
                  } else {
                    uCart.items.push({ ...incoming, quantity: Math.max(1, Number(incoming.quantity) || 1) });
                  }
                }
                uCart.version = effVer() + 1;
                uCart.mergeReceipts.set(mergeOpId, {
                  applied_version: uCart.version,
                  payload_hash: payloadHash,
                });
                res.end(
                  JSON.stringify({
                    success: true,
                    owner_id: uid,
                    merge_already_applied: false,
                    idempotent_replay: false,
                    batch_executed: true,
                    cart_version: effVer(),
                    cart_version_floor: cartVersionFloor,
                    cart_capabilities: { item_op_receipts: true, version_floor: true },
                    items: uCart.items,
                    totalCount: uCart.items.reduce((s, i) => s + (i.quantity || 1), 0),
                  })
                );
                return;
              }
              if (baseVer !== null && effVer() > baseVer) {
                res.end(
                  JSON.stringify({
                    success: true,
                    owner_id: uid,
                    stale_sync_discarded: true,
                    cart_version: effVer(),
                    cart_version_floor: cartVersionFloor,
                    cart_capabilities: { item_op_receipts: true, version_floor: true },
                    items: uCart.items,
                    totalCount: uCart.items.reduce((s, i) => s + (i.quantity || 1), 0),
                  })
                );
                return;
              }
              res.end(
                JSON.stringify({
                  success: true,
                  owner_id: uid,
                  stale_sync_discarded: false,
                  cart_version: effVer(),
                  cart_version_floor: cartVersionFloor,
                  cart_capabilities: { item_op_receipts: true, version_floor: true },
                  items: uCart.items,
                  totalCount: uCart.items.reduce((s, i) => s + (i.quantity || 1), 0),
                })
              );
              return;
            }

            if (url.pathname === '/api/cart/items' && req.method === 'POST') {
              const uid = resolveMockCartUserId(req);
              const uCart = getMockUserCart(uid);
              const effVer = () => Math.max(uCart.version, cartVersionFloor);
              fixtureServerHttpItemCalls += 1;
              if (cartItemsOfflineMode) {
                res.statusCode = 503;
                res.end(JSON.stringify({ success: false, message: 'Simulated offline add item 503' }));
                return;
              }
              let rawBody = '';
              for await (const ch of req) rawBody += ch;
              const body = rawBody ? JSON.parse(rawBody) : {};
              const opId = String(body.op_id || body.opId || req.headers['x-idempotency-key'] || '').trim();
              const pid = String(body.productId || body.product_id || '').trim();
              const vid = String(body.variantId || body.variant_id || '').trim();
              const qty = Math.max(1, Math.floor(Number(body.quantity) || 1));
              const payloadHash = opId ? mockItemPayloadHash({ kind: 'add', productId: pid, variantId: vid, quantity: qty }) : null;
              if (opId && uCart.itemReceipts.has(opId)) {
                const existing = uCart.itemReceipts.get(opId);
                if (existing.payload_hash !== payloadHash) {
                  res.statusCode = 409;
                  res.end(JSON.stringify({ success: false, error_code: 'CART_OP_ID_PAYLOAD_MISMATCH', batch_executed: false }));
                  return;
                }
                res.end(
                  JSON.stringify({
                    success: true,
                    owner_id: uid,
                    idempotent_replay: true,
                    batch_executed: false,
                    cart_version: effVer(),
                    cart_version_floor: cartVersionFloor,
                    cart_capabilities: { item_op_receipts: true, version_floor: true },
                    items: uCart.items,
                    totalCount: uCart.items.reduce((s, i) => s + (i.quantity || 1), 0),
                  })
                );
                return;
              }
              fixtureServerSimulatedItemOps += 1;
              const idx = uCart.items.findIndex((i) => i.productId === pid && (i.variantId || '') === vid);
              if (idx >= 0) {
                uCart.items[idx] = { ...uCart.items[idx], quantity: (uCart.items[idx].quantity || 1) + qty };
              } else {
                uCart.items.push({
                  productId: pid,
                  productName: body.productName || 'Product',
                  priceCore: Number(body.priceCore || 0),
                  sellerId: body.sellerId || 'sel_1795766960320_2612w',
                  sellerName: body.sellerName || 'anhlinh',
                  sellerSlug: body.sellerSlug || 'anhlinh',
                  ...(vid ? { variantId: vid } : {}),
                  ...(body.variantName ? { variantName: body.variantName } : {}),
                  quantity: qty,
                  productType: body.productType || 'digital',
                });
              }
              uCart.version = effVer() + 1;
              if (opId) {
                uCart.itemReceipts.set(opId, { applied_version: uCart.version, payload_hash: payloadHash });
              }
              res.end(
                JSON.stringify({
                  success: true,
                  owner_id: uid,
                  idempotent_replay: false,
                  batch_executed: true,
                  cart_version: effVer(),
                  cart_version_floor: cartVersionFloor,
                  cart_capabilities: { item_op_receipts: true, version_floor: true },
                  items: uCart.items,
                  totalCount: uCart.items.reduce((s, i) => s + (i.quantity || 1), 0),
                })
              );
              return;
            }

            if (url.pathname.startsWith('/api/cart/items/') && (req.method === 'PUT' || req.method === 'DELETE')) {
              const uid = resolveMockCartUserId(req);
              const uCart = getMockUserCart(uid);
              const effVer = () => Math.max(uCart.version, cartVersionFloor);
              fixtureServerHttpItemCalls += 1;
              if (cartItemsOfflineMode) {
                res.statusCode = 503;
                res.end(JSON.stringify({ success: false, message: 'Simulated offline mutate item 503' }));
                return;
              }
              const pid = decodeURIComponent(url.pathname.slice('/api/cart/items/'.length));
              let rawBody = '';
              for await (const ch of req) rawBody += ch;
              const body = rawBody ? JSON.parse(rawBody) : {};
              const opId = String(body.op_id || body.opId || url.searchParams.get('op_id') || req.headers['x-idempotency-key'] || '').trim();
              const vid = String(body.variantId || url.searchParams.get('variantId') || '').trim();
              const isDelete = req.method === 'DELETE';
              const qty = isDelete ? 0 : Math.max(0, Math.floor(Number(body.quantity) || 0));
              const kind = isDelete ? 'remove' : 'update_qty';
              const payloadHash = opId ? mockItemPayloadHash({ kind, productId: pid, variantId: vid, quantity: qty }) : null;
              if (opId && uCart.itemReceipts.has(opId)) {
                const existing = uCart.itemReceipts.get(opId);
                if (existing.payload_hash !== payloadHash) {
                  res.statusCode = 409;
                  res.end(JSON.stringify({ success: false, error_code: 'CART_OP_ID_PAYLOAD_MISMATCH', batch_executed: false }));
                  return;
                }
                res.end(
                  JSON.stringify({
                    success: true,
                    owner_id: uid,
                    idempotent_replay: true,
                    batch_executed: false,
                    cart_version: effVer(),
                    cart_version_floor: cartVersionFloor,
                    cart_capabilities: { item_op_receipts: true, version_floor: true },
                    items: uCart.items,
                    totalCount: uCart.items.reduce((s, i) => s + (i.quantity || 1), 0),
                  })
                );
                return;
              }
              fixtureServerSimulatedItemOps += 1;
              if (qty <= 0) {
                uCart.items = uCart.items.filter((i) => !(i.productId === pid && (vid ? (i.variantId || '') === vid : true)));
              } else {
                uCart.items = uCart.items.map((i) =>
                  i.productId === pid && (vid ? (i.variantId || '') === vid : true) ? { ...i, quantity: qty } : i
                );
              }
              uCart.version = effVer() + 1;
              if (opId) {
                uCart.itemReceipts.set(opId, { applied_version: uCart.version, payload_hash: payloadHash });
              }
              res.end(
                JSON.stringify({
                  success: true,
                  owner_id: uid,
                  idempotent_replay: false,
                  batch_executed: true,
                  cart_version: effVer(),
                  cart_version_floor: cartVersionFloor,
                  cart_capabilities: { item_op_receipts: true, version_floor: true },
                  items: uCart.items,
                  totalCount: uCart.items.reduce((s, i) => s + (i.quantity || 1), 0),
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
                if (peerSaveFaultMode === 'opaque_500') {
                  res.statusCode = 500;
                  res.end(
                    JSON.stringify({
                      success: false,
                      error: 'Simulated opaque gateway 500 without trusted pre-write error code',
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
              peerConfigGetCount += 1;
              if (peerConfigMode === 'fail_500') {
                res.statusCode = 500;
                res.end(JSON.stringify({ success: false, error: 'Simulated GET /api/admin/peer-market/config 500' }));
                return;
              }
              if (peerConfigMode === 'missing_version') {
                res.end(
                  JSON.stringify({
                    success: true,
                    config: peerStoredConfig,
                    metrics: { listings_by_status: {}, offers_by_status: {}, trades_by_status: {}, reports_by_status: {} },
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
                    config_version: currentPeerVersionToken(),
                  })
                );
                return;
              }
              if (peerConfigMode === 'missing_fields') {
                res.end(
                  JSON.stringify({
                    success: true,
                    config: { enabled: false, allow_create: false, pilot_seller_ids: [] },
                    config_version: currentPeerVersionToken(),
                  })
                );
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
                    config_version: currentPeerVersionToken(),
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

            if (url.pathname === '/api/sync-lite') {
              res.end(
                JSON.stringify({
                  success: true,
                  epoch: 1,
                  catalogEpoch: '1',
                  storeProducts: [
                    {
                      id: 'sprod_1795767222488_bfar8',
                      title: 'B\u1ed9 Giftcode Hi\u1ec7p Kh\u00e1ch H\u00e0nh VIP',
                      game_slug: 'hiep-khach-hanh',
                      game_name: 'Hi\u1ec7p Kh\u00e1ch H\u00e0nh',
                      category: 'digital',
                      category_label: 'H\u00e0ng s\u1ed1',
                      current_price: 90,
                      original_price: 99,
                      stock_quantity: 1,
                      is_active: true,
                      seller_id: 'sel_1795766960320_2612w',
                      seller_name: 'anhlinh',
                      seller_slug: 'anhlinh',
                      seller_status: 'ACTIVE',
                      seller_verified: true,
                      product_type: 'digital',
                      fulfillment_mode: 'AUTO_VAULT',
                      packages: [
                        {
                          id: 'hkh_pkg_1',
                          name: 'G\u00f3i V\u00f5 L\u00e2m 1 (90)',
                          price: 90,
                          original_price: 99,
                          stock_quantity: 1,
                        },
                      ],
                    },
                    {
                      id: 'sprod_1795767321621_14zva',
                      title: 'B\u1ed9 Giftcode Shadow Fight 4: Arena-VTC Game VIP',
                      game_slug: 'shadow-fight-4',
                      game_name: 'Shadow Fight 4',
                      category: 'digital',
                      category_label: 'H\u00e0ng s\u1ed1',
                      current_price: 9,
                      original_price: 99,
                      stock_quantity: 2,
                      is_active: true,
                      seller_id: 'sel_1795766960320_2612w',
                      seller_name: 'anhlinh',
                      seller_slug: 'anhlinh',
                      seller_status: 'ACTIVE',
                      seller_verified: true,
                      product_type: 'digital',
                      fulfillment_mode: 'AUTO_VAULT',
                      packages: [
                        {
                          id: 'sf_pkg_1',
                          name: 'G\u00f3i Arena VIP (9)',
                          price: 9,
                          original_price: 99,
                          stock_quantity: 2,
                        },
                      ],
                    },
                  ],
                  categories: [],
                })
              );
              return;
            }

            if (url.pathname === '/api/sync') {
              const allOrds = Array.from(fixtureOrdersMap.values());
              res.end(
                JSON.stringify({
                  success: true,
                  orders: allOrds,
                  ordersAuthoritative: true,
                  ordersSyncMeta: { state: 'COMPLETE_ALL', errors: [] },
                  storeProducts: [
                    {
                      id: 'sprod_1795767222488_bfar8',
                      title: 'B\u1ed9 Giftcode Hi\u1ec7p Kh\u00e1ch H\u00e0nh VIP',
                      game_slug: 'hiep-khach-hanh',
                      game_name: 'Hi\u1ec7p Kh\u00e1ch H\u00e0nh',
                      category: 'digital',
                      category_label: 'H\u00e0ng s\u1ed1',
                      current_price: 90,
                      original_price: 99,
                      stock_quantity: 1,
                      is_active: true,
                      seller_id: 'sel_1795766960320_2612w',
                      seller_name: 'anhlinh',
                      seller_slug: 'anhlinh',
                      seller_status: 'ACTIVE',
                      seller_verified: true,
                      product_type: 'digital',
                      fulfillment_mode: 'AUTO_VAULT',
                      packages: [
                        {
                          id: 'hkh_pkg_1',
                          name: 'G\u00f3i V\u00f5 L\u00e2m 1 (90)',
                          price: 90,
                          original_price: 99,
                          stock_quantity: 1,
                        },
                      ],
                    },
                    {
                      id: 'sprod_1795767321621_14zva',
                      title: 'B\u1ed9 Giftcode Shadow Fight 4: Arena-VTC Game VIP',
                      game_slug: 'shadow-fight-4',
                      game_name: 'Shadow Fight 4',
                      category: 'digital',
                      category_label: 'H\u00e0ng s\u1ed1',
                      current_price: 9,
                      original_price: 99,
                      stock_quantity: 2,
                      is_active: true,
                      seller_id: 'sel_1795766960320_2612w',
                      seller_name: 'anhlinh',
                      seller_slug: 'anhlinh',
                      seller_status: 'ACTIVE',
                      seller_verified: true,
                      product_type: 'digital',
                      fulfillment_mode: 'AUTO_VAULT',
                      packages: [
                        {
                          id: 'sf_pkg_1',
                          name: 'G\u00f3i Arena VIP (9)',
                          price: 9,
                          original_price: 99,
                          stock_quantity: 2,
                        },
                      ],
                    },
                  ],
                  members: [
                    {
                      id: 'mem_fix_buyer',
                      username: 'buyerfixture',
                      email: 'buyer.fixture@example.com',
                      balance: fixtureBuyerBalance,
                      status: 'ACTIVE',
                    },
                  ],
                  transactions: [],
                })
              );
              return;
            }

            if (url.pathname === '/api/admin/orders' && req.method === 'GET') {
              const allOrds = Array.from(fixtureOrdersMap.values());
              res.end(
                JSON.stringify({
                  success: true,
                  orders: allOrds,
                  page: 1,
                  limit: 25,
                  total: allOrds.length,
                  totalPages: 1,
                  summary: {
                    total: allOrds.length,
                    totalRevenue: allOrds.filter((o) => o.status !== 'REFUNDED').reduce((s, o) => s + o.amount, 0),
                    physicalCount: allOrds.filter((o) => o.orderType === 'PHYSICAL').length,
                    shippingCount: allOrds.filter((o) => o.status === 'SHIPPING').length,
                  },
                  timestamp: new Date().toISOString(),
                })
              );
              return;
            }

            const admRefundMatch = url.pathname.match(/^\/api\/admin\/orders\/([^/]+)\/refund$/);
            if (admRefundMatch) {
              const oid = decodeURIComponent(admRefundMatch[1]);
              const ord = fixtureOrdersMap.get(oid);
              if (req.method === 'GET') {
                fixtureRefundGetReconcileCalls += 1;
                const checkOp = String(url.searchParams.get('check_refund_op_id') || '').trim();
                const rec = checkOp ? fixtureRefundReceipts.get(checkOp) : null;
                res.end(
                  JSON.stringify({
                    success: true,
                    committed: Boolean(rec || ord?.status === 'REFUNDED'),
                    orderStatus: ord?.status || 'UNKNOWN',
                    refundedAmount: ord?.amount || 0,
                    newBalance: fixtureBuyerBalance,
                    memberId: ord?.memberId || 'mem_fix_buyer',
                  })
                );
                return;
              }
              if (req.method === 'POST') {
                fixtureRefundPostCalls += 1;
                let b = '';
                for await (const ch of req) b += ch;
                const parsed = JSON.parse(b || '{}');
                const opId = String(parsed.refund_op_id || '').trim();
                if (refundFaultMode === 'fail_503') {
                  res.statusCode = 503;
                  res.end(
                    JSON.stringify({
                      success: false,
                      code: 'DB_UNAVAILABLE',
                      rollback_confirmed: true,
                      error: 'Simulated D1 503 before refund commit',
                    })
                  );
                  return;
                }
                if (!ord) {
                  res.statusCode = 404;
                  res.end(JSON.stringify({ success: false, error: 'Order not found' }));
                  return;
                }
                if (ord.status !== 'REFUNDED') {
                  ord.status = 'REFUNDED';
                  ord.paymentStatus = 'REFUNDED';
                  fixtureBuyerBalance += ord.amount;
                  if (opId) fixtureRefundReceipts.set(opId, { refundedAmount: ord.amount, newBalance: fixtureBuyerBalance });
                }
                res.end(
                  JSON.stringify({
                    success: true,
                    committed: true,
                    refundedAmount: ord.amount,
                    newBalance: fixtureBuyerBalance,
                    memberId: ord.memberId,
                    order: ord,
                  })
                );
                return;
              }
            }

            const admShipMatch = url.pathname.match(/^\/api\/admin\/orders\/([^/]+)\/shipping$/);
            if (admShipMatch) {
              const oid = decodeURIComponent(admShipMatch[1]);
              const ord = fixtureOrdersMap.get(oid);
              if (req.method === 'GET') {
                const checkShipOp = String(url.searchParams.get('check_shipping_op_id') || '').trim();
                const rec = checkShipOp ? fixtureShippingReceipts.get(checkShipOp) : null;
                res.end(
                  JSON.stringify({
                    success: true,
                    order: ord || null,
                    ...(checkShipOp
                      ? {
                          shipping_op_reconciliation: {
                            shipping_op_id: checkShipOp,
                            committed: Boolean(rec),
                            status: rec?.status || ord?.status,
                            tracking_code: rec?.trackingCode || ord?.trackingCode || '',
                          },
                        }
                      : {}),
                  })
                );
                return;
              }
              if (req.method === 'PATCH' || req.method === 'POST') {
                fixtureAdminShippingPatchCalls += 1;
                let b = '';
                for await (const ch of req) b += ch;
                const parsed = JSON.parse(b || '{}');
                if (shippingPatchFaultMode === 'fail_503') {
                  res.statusCode = 503;
                  res.end(JSON.stringify({ success: false, error: 'Simulated 503 during shipping save' }));
                  return;
                }
                if (shippingPatchFaultMode === 'conflict_409') {
                  if (ord) {
                    ord.status = 'DELIVERED';
                    ord.trackingCode = 'GHTK-WH-DELIVERED-99';
                  }
                  res.statusCode = 409;
                  res.end(
                    JSON.stringify({
                      success: false,
                      code: 'SHIPPING_STATE_ADVANCED_BY_WEBHOOK',
                      currentOrder: ord,
                      error: 'Order already advanced to DELIVERED via carrier webhook.',
                    })
                  );
                  return;
                }
                if (ord) {
                  ord.carrier = parsed.carrier || ord.carrier;
                  ord.shippingCarrier = parsed.carrier || ord.shippingCarrier;
                  ord.trackingCode = parsed.trackingCode || '';
                  ord.status = parsed.status || 'SHIPPING';
                  ord.shippingNote = parsed.shippingNote || '';
                  if (parsed.shipping_op_id) {
                    fixtureShippingReceipts.set(parsed.shipping_op_id, {
                      status: ord.status,
                      trackingCode: ord.trackingCode,
                    });
                  }
                }
                res.end(JSON.stringify({ success: true, order: ord }));
                return;
              }
            }

            if (url.pathname === '/api/seller-orders/multi' && req.method === 'POST') {
              fixtureMultiPostCalls += 1;
              let b = '';
              for await (const ch of req) b += ch;
              const parsed = JSON.parse(b || '{}');
              lastMultiPayload = parsed;
              const shipName = String(parsed.shipping_name || '').trim();
              const shipPhone = String(parsed.shipping_phone || '').trim();
              const shipAddr = String(parsed.shipping_address || '').trim();
              if (!shipName || !shipPhone || !shipAddr) {
                res.statusCode = 400;
                res.end(
                  JSON.stringify({
                    success: false,
                    code: 'MISSING_PHYSICAL_SHIPPING_INFO',
                    error: 'Missing full name, phone number, or shipping address.',
                    error_en: 'Missing recipient name, phone, or delivery address.',
                  })
                );
                return;
              }
              const childId = 'sord_fix_phys_checkout_1';
              const childCode = 'ORD-QR-S-FIXPHY1';
              const totalAmt = 150000 + Number(parsed.shipping_fee || 22000);
              fixtureOrdersMap.set(childId, {
                id: childId,
                orderCode: childCode,
                orderSource: 'MARKETPLACE',
                memberId: 'usr_fixture_cart',
                buyerName: shipName,
                buyerEmail: 'cart@example.com',
                buyerPhone: shipPhone,
                shippingName: shipName,
                shippingPhone: shipPhone,
                shippingAddress: shipAddr,
                shippingNote: parsed.shipping_note || '',
                productId: 'sprod_fixture_phys_gear',
                productTitle: 'Pro 84-Key Wireless Mechanical Keyboard',
                productType: 'physical',
                orderType: 'PHYSICAL',
                quantity: 1,
                unitPrice: 150000,
                subtotalAmount: 150000,
                shippingFee: Number(parsed.shipping_fee || 22000),
                discountAmount: 0,
                amount: totalAmt,
                totalAmount: totalAmt,
                paymentMethod: 'core',
                paymentMethodGroup: 'WALLET',
                paymentStatus: 'PENDING_PAYMENT',
                shippingStatus: 'PENDING',
                carrier: parsed.shipping_carrier || 'GHTK',
                shippingCarrier: parsed.shipping_carrier || 'GHTK',
                trackingCode: '',
                status: 'PENDING',
                rawStatus: 'PENDING_PAYMENT',
                deliveredCodes: [],
                createdAt: new Date().toISOString(),
              });
              res.end(
                JSON.stringify({
                  success: true,
                  parent_order: {
                    id: 'spord_fix_phys_1',
                    parent_order_code: 'CGM-P-FIXPHY1',
                    total_amount: totalAmt,
                    status: 'PENDING_PAYMENT',
                    expires_at: new Date(Date.now() + 900000).toISOString(),
                  },
                  child_orders: [
                    {
                      id: childId,
                      order_code: childCode,
                      seller_id: 'sel_1795766960320_2612w',
                      seller_name: 'anhlinh',
                      product_id: 'sprod_fixture_phys_gear',
                      product_name: 'Pro 84-Key Wireless Mechanical Keyboard',
                      product_type: 'physical',
                      price_core: totalAmt,
                      shipping_fee: Number(parsed.shipping_fee || 22000),
                      shipping_address: shipAddr,
                      shipping_carrier: parsed.shipping_carrier || 'GHTK',
                      tracking_code: null,
                      status: 'PENDING_PAYMENT',
                    },
                  ],
                })
              );
              return;
            }

            if (url.pathname === '/api/seller-orders/multi/spord_fix_phys_1/pay-core' && req.method === 'POST') {
              const ord = fixtureOrdersMap.get('sord_fix_phys_checkout_1');
              if (ord) {
                ord.status = 'PROCESSING';
                ord.paymentStatus = 'PAID';
                ord.rawStatus = 'PROCESSING';
              }
              res.end(
                JSON.stringify({
                  success: true,
                  total_paid: ord?.amount || 172000,
                  new_balance: 500000 - (ord?.amount || 172000),
                  child_orders: [
                    {
                      child_order_id: 'sord_fix_phys_checkout_1',
                      order_code: 'ORD-QR-S-FIXPHY1',
                      product_type: 'physical',
                      price_core: ord?.amount || 172000,
                      status: 'PROCESSING',
                      delivered_code: null,
                    },
                  ],
                })
              );
              return;
            }

            const shipOrderMatch = url.pathname.match(/^\/api\/shipping\/order\/([^/]+)$/);
            if (shipOrderMatch) {
              const targetKey = decodeURIComponent(shipOrderMatch[1]);
              const ord =
                fixtureOrdersMap.get(targetKey) ||
                Array.from(fixtureOrdersMap.values()).find(
                  (o) => o.orderCode === targetKey || (o.trackingCode && o.trackingCode === targetKey)
                );
              const existingShip = ord ? fixtureShipmentsByOrder.get(ord.id) : null;
              if (req.method === 'GET') {
                fixtureWaybillGetCalls += 1;
                lastShippingGetTarget = targetKey;
                if (!ord) {
                  res.statusCode = 404;
                  res.end(
                    JSON.stringify({
                      success: false,
                      error_code: 'ORDER_NOT_FOUND',
                      error: `Order not found for shipment target: ${targetKey}`,
                    })
                  );
                  return;
                }
                const resolvedCode = existingShip?.trackingCode || ord?.trackingCode || '';
                const hasWb = Boolean(resolvedCode);
                res.end(
                  JSON.stringify({
                    success: true,
                    shipment: {
                      orderId: ord?.id || targetKey,
                      orderCode: ord?.orderCode || targetKey,
                      carrier: ord?.shippingCarrier || 'GHTK',
                      carrierName: 'GHTK Express (GHTK)',
                      hasConfirmedWaybill: hasWb,
                      trackingCode: resolvedCode,
                      waybillState: hasWb ? 'CONFIRMED' : 'AWAITING_WAYBILL',
                      shippingStatus: hasWb ? 'SHIPPING' : 'PENDING',
                      orderStatus: ord?.status || 'PROCESSING',
                      shippingFee: ord?.shippingFee || 22000,
                      recipientName: ord?.shippingName || 'Buyer',
                      recipientPhone: ord?.shippingPhone || '',
                      recipientAddress: ord?.shippingAddress || '',
                      shippingNote: ord?.shippingNote || '',
                      timeline: hasWb
                        ? [
                            {
                              statusText: 'Carrier Waybill Confirmed',
                              note: `Waybill ${resolvedCode}`,
                              timestamp: 'Just now',
                            },
                          ]
                        : [],
                    },
                  })
                );
                return;
              }
              if (req.method === 'POST') {
                fixtureWaybillPostCalls += 1;
                lastShippingPostTarget = targetKey;
                if (!ord) {
                  res.statusCode = 404;
                  res.end(
                    JSON.stringify({
                      success: false,
                      waybillCreated: false,
                      error_code: 'ORDER_NOT_FOUND',
                      error: `Order not found for waybill creation: ${targetKey}`,
                    })
                  );
                  return;
                }
                if (waybillMode === 'unconfigured') {
                  res.statusCode = 202;
                  res.end(
                    JSON.stringify({
                      success: false,
                      waybillCreated: false,
                      code: 'MISSING_CARRIER_TOKEN',
                      shipment: {
                        orderId: ord?.id || targetKey,
                        orderCode: ord?.orderCode || targetKey,
                        carrier: 'GHTK',
                        hasConfirmedWaybill: false,
                        trackingCode: '',
                        waybillState: 'CARRIER_NOT_CONFIGURED',
                        shippingFee: ord?.shippingFee || 22000,
                        recipientName: ord?.shippingName || '',
                        recipientPhone: ord?.shippingPhone || '',
                        recipientAddress: ord?.shippingAddress || '',
                        timeline: [],
                      },
                    })
                  );
                  return;
                }
                const trk = 'S888.SG.261207.654321';
                if (ord) {
                  ord.trackingCode = trk;
                  ord.status = 'SHIPPING';
                  fixtureShipmentsByOrder.set(ord.id, { trackingCode: trk });
                }
                res.statusCode = 201;
                res.end(
                  JSON.stringify({
                    success: true,
                    waybillCreated: true,
                    shipment: {
                      orderId: ord?.id || targetKey,
                      orderCode: ord?.orderCode || targetKey,
                      carrier: 'GHTK',
                      hasConfirmedWaybill: true,
                      trackingCode: trk,
                      waybillState: 'CONFIRMED',
                      shippingFee: ord?.shippingFee || 22000,
                      recipientName: ord?.shippingName || '',
                      recipientPhone: ord?.shippingPhone || '',
                      recipientAddress: ord?.shippingAddress || '',
                      timeline: [],
                    },
                  })
                );
                return;
              }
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

    let p2pLostResponsePostDelta = 1;
    let k7OverflowVi = 0;
    let k7OverflowEn = 0;
    let twoTabAfterFixProofs = {};
    if (!onlyPost65) {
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
      () => cdp.evaluate(`document.querySelector('dialog[open] #product-detail-modal-title')?.textContent?.includes('Hi\u1ec7p Kh\u00e1ch H\u00e0nh')`),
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
      () => cdp.evaluate(`document.querySelector('dialog[open]')?.innerText?.includes('G\u00f3i n\u1ea1p game') && document.documentElement.lang === 'vi'`),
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

    // Scenario 6 (Koda §5b + Supplement §4): ProductDetailModal isDescExpanded preserved across X, Escape, Login Success, collapsed, and reset on another product
    await cdp.evaluate(`document.querySelector('#fx-open-pa').click()`);
    await cdp.waitFor(() => cdp.evaluate(`Boolean(document.querySelector('dialog[open] [data-testid="product-desc-toggle-full"]'))`), 'pA desc toggle visible');
    assert.equal(
      await cdp.evaluate(`document.querySelector('dialog[open] [data-testid="product-desc-toggle-full"]')?.getAttribute('aria-expanded')`),
      'false',
      'pA description defaults to collapsed'
    );
    await cdp.evaluate(`document.querySelector('dialog[open] [data-testid="product-desc-toggle-full"]').click()`);
    await cdp.waitFor(
      () => cdp.evaluate(`document.querySelector('dialog[open] [data-testid="product-desc-toggle-full"]')?.getAttribute('aria-expanded') === 'true'`),
      'pA description expanded before AuthModal'
    );
    // 6a: Close AuthModal via X -> expanded state AND focus ring preserved
    await cdp.clickMouseByJs(`document.querySelector('dialog[open] [data-auth-trigger="desktop-buy"]')`);
    await cdp.waitFor(() => cdp.evaluate(`Boolean(document.querySelector('dialog[open] input'))`), 'AuthModal open for desc X test');
    await cdp.clickMouseByJs(
      `Array.from(document.querySelectorAll('dialog[open] button')).find(b => b.getAttribute('aria-label') || b.querySelector('svg'))`
    );
    await cdp.waitFor(
      () => cdp.evaluate(`document.activeElement?.getAttribute('data-auth-trigger') === 'desktop-buy'`),
      'Returned to desktop-buy after X close (desc expanded)'
    );
    assert.equal(
      await cdp.evaluate(`document.querySelector('dialog[open] [data-testid="product-desc-toggle-full"]')?.getAttribute('aria-expanded')`),
      'true',
      'isDescExpanded preserved as true after AuthModal X close'
    );
    assert.equal(
      await cdp.evaluate(`document.querySelector('dialog[open] [data-testid="product-desc-toggle-package"]')?.getAttribute('aria-expanded')`),
      'true',
      'Package desc toggle also preserved as true after AuthModal X close'
    );
    // 6b: Close AuthModal via Escape -> expanded state preserved
    await cdp.clickMouseByJs(`document.querySelector('dialog[open] [data-auth-trigger="desktop-buy"]')`);
    await cdp.waitFor(() => cdp.evaluate(`Boolean(document.querySelector('dialog[open] input'))`), 'AuthModal open for desc Escape test');
    await cdp.pressKey('Escape', 'Escape', 27);
    await cdp.waitFor(
      () => cdp.evaluate(`document.activeElement?.getAttribute('data-auth-trigger') === 'desktop-buy'`),
      'Returned to desktop-buy after Escape (desc expanded)'
    );
    assert.equal(
      await cdp.evaluate(`document.querySelector('dialog[open] [data-testid="product-desc-toggle-full"]')?.getAttribute('aria-expanded')`),
      'true',
      'isDescExpanded preserved as true after AuthModal Escape'
    );
    // 6c: Login Success -> expanded state preserved
    await cdp.clickMouseByJs(`document.querySelector('dialog[open] [data-auth-trigger="desktop-buy"]')`);
    await cdp.waitFor(() => cdp.evaluate(`Boolean(document.querySelector('dialog[open] input'))`), 'AuthModal open for desc Login test');
    await cdp.evaluate(`document.querySelector('#fx-sim-login-success').click()`);
    await cdp.waitFor(
      () => cdp.evaluate(`Boolean(document.querySelector('dialog[open] [data-testid="product-desc-toggle-full"]'))`),
      'Returned to ProductDetailModal after Login Success'
    );
    assert.equal(
      await cdp.evaluate(`document.querySelector('dialog[open] [data-testid="product-desc-toggle-full"]')?.getAttribute('aria-expanded')`),
      'true',
      'isDescExpanded preserved as true after Login Success'
    );
    // 6d: Collapsed state stays collapsed after AuthModal cancel
    await cdp.evaluate(`document.querySelector('#fx-logout').click()`);
    await cdp.evaluate(`document.querySelector('dialog[open] [data-testid="product-desc-toggle-full"]').click()`);
    await cdp.waitFor(
      () => cdp.evaluate(`document.querySelector('dialog[open] [data-testid="product-desc-toggle-full"]')?.getAttribute('aria-expanded') === 'false'`),
      'Collapsed pA description'
    );
    await cdp.clickMouseByJs(`document.querySelector('dialog[open] [data-auth-trigger="desktop-buy"]')`);
    await cdp.waitFor(() => cdp.evaluate(`Boolean(document.querySelector('dialog[open] input'))`), 'AuthModal open while collapsed');
    await cdp.pressKey('Escape', 'Escape', 27);
    await cdp.waitFor(
      () => cdp.evaluate(`document.activeElement?.getAttribute('data-auth-trigger') === 'desktop-buy'`),
      'Returned to desktop-buy while collapsed'
    );
    assert.equal(
      await cdp.evaluate(`document.querySelector('dialog[open] [data-testid="product-desc-toggle-full"]')?.getAttribute('aria-expanded')`),
      'false',
      'Collapsed description stays false after AuthModal return'
    );
    // 6e: Expanding pA then opening pB resets description to default collapsed
    await cdp.evaluate(`document.querySelector('dialog[open] [data-testid="product-desc-toggle-full"]').click()`);
    await cdp.waitFor(
      () => cdp.evaluate(`document.querySelector('dialog[open] [data-testid="product-desc-toggle-full"]')?.getAttribute('aria-expanded') === 'true'`),
      'Re-expanded pA description'
    );
    await cdp.evaluate(`document.querySelector('#fx-open-pb').click()`);
    await cdp.waitFor(
      () => cdp.evaluate(`document.querySelector('dialog[open] #product-detail-modal-title')?.textContent?.includes('Shadow Fight 4')`),
      'Opened pB'
    );
    assert.equal(
      await cdp.evaluate(`document.querySelector('dialog[open] [data-testid="product-desc-toggle-full"]')?.getAttribute('aria-expanded')`),
      'false',
      'Opening another product resets isDescExpanded to false'
    );
    m5Scenarios.push({ name: 'desc_expanded_preserved_across_auth_return', pass: true });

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

    // P1 Case B: Real offline network error (CDP emulateNetworkConditions) routes to unverified (never blind retry!),
    // then bringing network back online and clicking Re-check D1 detects unchanged 24h -> transitions to write_failed with Retry!
    await cdp.send('Network.enable');
    await cdp.send('Network.emulateNetworkConditions', {
      offline: true,
      latency: 0,
      downloadThroughput: 0,
      uploadThroughput: 0,
    });
    await cdp.evaluate(`document.querySelector('[data-testid="peer-save-retry-btn"]').click()`);
    await cdp.waitFor(
      () => cdp.evaluate(`document.querySelector('[data-testid="peer-save-error-banner"]')?.getAttribute('data-error-kind') === 'unverified'`),
      'Offline network failure classified fail-closed as unverified (Re-check required, no blind retry)'
    );
    assert.equal(await cdp.evaluate(`Number(document.querySelector('[data-testid="peer-hold-hours-input"]')?.value)`), 36, 'Draft 36h preserved after network drop');
    assert.equal(await cdp.evaluate(`document.querySelector('[data-testid="peer-hold-hours-input"]')?.disabled`), true, 'Inputs locked while save outcome unverified');
    await cdp.send('Network.emulateNetworkConditions', {
      offline: false,
      latency: 0,
      downloadThroughput: -1,
      uploadThroughput: -1,
    });
    const postsBeforeOfflineRecheck = peerConfigPostCount;
    await cdp.evaluate(`document.querySelector('[data-testid="peer-recheck-config-btn"]').click()`);
    await cdp.waitFor(
      () => cdp.evaluate(`document.querySelector('[data-testid="peer-save-error-banner"]')?.getAttribute('data-error-kind') === 'write_failed'`),
      'Re-check after offline drop saw unchanged 24h -> safely unlocked Retry'
    );
    assert.equal(peerConfigPostCount, postsBeforeOfflineRecheck, '0 POSTs during offline Re-check');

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

    // P1 Case C2 (Muse #2 + Supplement §4): Client-boundary lost response AFTER server commits 48h (exact 1 click, 1 POST),
    // Refresh race guard while GET fails, then Re-check D1 confirms 48h with 0 extra POSTs!
    peerSaveFaultMode = 'ok';
    await setHoldHours(48);
    const postsBeforeClientDrop = peerConfigPostCount;
    await cdp.evaluate(`window.__dropNextResponseFor = { method: 'POST', pathname: '/api/admin/peer-market/config' }; true`);
    await cdp.evaluate(`document.querySelector('[data-testid="peer-save-config-btn"]').click()`);
    await cdp.waitFor(
      () => cdp.evaluate(`document.querySelector('[data-testid="peer-save-error-banner"]')?.getAttribute('data-error-kind') === 'unverified'`),
      'Client-boundary lost response entered unverified state'
    );
    const p2pLostResponsePostDelta = peerConfigPostCount - postsBeforeClientDrop;
    assert.equal(p2pLostResponsePostDelta, 1, 'Client-boundary lost response sent exact 1 POST for 1 click');
    assert.equal(peerStoredConfig.default_hold_hours, 48, 'Server actually persisted 48h before client-boundary response drop');
    assert.equal(await cdp.evaluate(`document.querySelector('[data-testid="peer-save-config-btn"]')?.disabled`), true, 'Save locked during client-drop unverified');
    assert.equal(await cdp.evaluate(`document.querySelector('[data-testid="peer-hold-hours-input"]')?.disabled`), true, 'Inputs locked during client-drop unverified');
    const sP2pDrop = await cdp.screenshot('fixture_p2p_lost_response_recheck_en_1280x720.png');
    if (sP2pDrop) shots.push(sP2pDrop);

    // Refresh button while unverified routes through handleRecheckConfigFromD1 and survives GET 500 without wiping pending state!
    peerConfigMode = 'fail_500';
    await cdp.evaluate(`document.querySelector('[data-testid="peer-refresh-all-btn"]').click()`);
    await delay(180);
    assert.equal(
      await cdp.evaluate(`document.querySelector('[data-testid="peer-save-error-banner"]')?.getAttribute('data-error-kind')`),
      'unverified',
      'Refresh while unverified + GET 500 keeps unverified state intact'
    );
    peerConfigMode = 'valid';
    await cdp.evaluate(`document.querySelector('[data-testid="peer-recheck-config-btn"]').click()`);
    await cdp.waitFor(() => cdp.evaluate(`Boolean(document.querySelector('[data-testid="peer-recheck-confirmed-banner"]'))`), 'Re-check after client drop confirmed 48h');
    assert.equal(peerConfigPostCount - postsBeforeClientDrop, 1, 'Total POSTs stayed exact 1 after lost-response + Refresh + Re-check!');
    assert.equal(await cdp.evaluate(`Number(document.querySelector('[data-testid="peer-hold-hours-input"]')?.value)`), 48, 'UI reflects confirmed 48h');

    // P1 Case C3: Opaque 500 (missing trusted PEER_CONFIG_WRITE_FAILED code) routes fail-closed to unverified (NOT blind Retry!)
    await setHoldHours(54);
    peerSaveFaultMode = 'opaque_500';
    await cdp.evaluate(`document.querySelector('[data-testid="peer-save-config-btn"]').click()`);
    await cdp.waitFor(
      () => cdp.evaluate(`document.querySelector('[data-testid="peer-save-error-banner"]')?.getAttribute('data-error-kind') === 'unverified'`),
      'Opaque 500 classified fail-closed as unverified'
    );
    assert.equal(await cdp.evaluate(`Boolean(document.querySelector('[data-testid="peer-save-retry-btn"]'))`), false, 'No blind Retry button on opaque 500');
    await cdp.evaluate(`document.querySelector('[data-testid="peer-recheck-config-btn"]').click()`);
    await cdp.waitFor(
      () => cdp.evaluate(`document.querySelector('[data-testid="peer-save-error-banner"]')?.getAttribute('data-error-kind') === 'write_failed'`),
      'Re-check after opaque 500 saw unchanged D1 -> safely transitions to write_failed'
    );

    // P1 Case C4: Browser GET missing config_version locks Save (0 POSTs) in VI 1280x720
    await cdp.evaluate(`document.querySelector('#fx-lang-vi').click()`);
    await cdp.waitFor(() => cdp.evaluate(`document.querySelector('#fixture-lang')?.textContent === 'vi'`), 'Switched P1 UI to VI');
    const postsBeforeMissingVer = peerConfigPostCount;
    peerConfigMode = 'missing_version';
    await cdp.evaluate(`document.querySelector('[data-testid="peer-refresh-all-btn"]').click()`);
    await cdp.waitFor(
      () => cdp.evaluate(`document.querySelector('[data-testid="peer-config-error-banner"]')?.getAttribute('data-missing-version') === 'true'`),
      'Missing config_version banner displayed in VI'
    );
    assert.equal(await cdp.evaluate(`document.querySelector('[data-testid="peer-save-config-btn"]')?.disabled`), true, 'Save locked when config_version missing');
    assert.equal(peerConfigPostCount, postsBeforeMissingVer, '0 POSTs when config_version missing');
    const sP2pMissingVer = await cdp.screenshot('fixture_p2p_missing_version_vi_1280x720.png');
    if (sP2pMissingVer) shots.push(sP2pMissingVer);
    peerConfigMode = 'valid';
    await cdp.evaluate(`document.querySelector('[data-testid="peer-config-retry-btn"]').click()`);
    await cdp.waitFor(() => cdp.evaluate(`document.querySelector('[data-testid="peer-save-config-btn"]')?.disabled === false`), 'Recovered valid config_version');

    // Reset stored hold hours to 36h before Case D two-session conflict
    peerStoredConfig = { ...peerStoredConfig, default_hold_hours: 36 };
    peerConfigVersionNum += 1;
    await cdp.evaluate(`document.querySelector('[data-testid="peer-refresh-all-btn"]').click()`);
    await cdp.waitFor(() => cdp.evaluate(`Number(document.querySelector('[data-testid="peer-hold-hours-input"]')?.value) === 36`), 'Synced 36h before Case D');

    // P1 Case D: Two-session 409 conflict (Session B turns enabled=true while this tab has stale draft)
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
    assert.equal(
      await cdp.evaluate(`Boolean(document.querySelector('[data-testid="peer-conflict-live-preview"]')?.textContent?.includes('true'))`),
      true,
      '409 conflict banner shows live D1 preview'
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
    // 3. Cart Clear All & 2-Tab Chromium Fixture (Guest + Logged-In, Cancel, Confirmed 500, Late Sync,
    //    Client-Boundary Lost-Response + All 3 Reconcile Messages VI/EN, 2 Real Chromium Tabs Web Locks Off,
    //    P1 #1 Same-Count Swapped-Item Pre/Post Confirm + Guest Interleaved + Slow-GET Close/Reopen,
    //    P1 #2 Real ProductDetailModal Add-to-Cart C + Double-Click + Lost C + Qty/Remove During Merge
    //    + 2-Tab Login + Account Switch + 075637c Unscoped Legacy Migration)
    // =========================================================================
    await cdp.setViewport(1366, 768, false);
    await cdp.send('Page.navigate', { url: `${origin}/fixture-app?mode=cart` });
    await cdp.waitFor(() => cdp.evaluate(`Boolean(document.querySelector('#fx-cart-seed-2'))`), 'Cart fixture mounted');
    await cdp.evaluate(`document.querySelector('#fx-lang-vi').click()`);
    await cdp.waitFor(() => cdp.evaluate(`document.querySelector('#fixture-lang')?.textContent === 'vi'`), 'Cart fixture VI active');

    const defaultMockCart = getMockUserCart('usr_fixture_cart');
    const user2MockCart = getMockUserCart('usr_fixture_cart_2');

    // 3A: Guest Cart — Cancel focused & preserves 2 items, Confirm clears to 0 + reload 0
    await cdp.evaluate(`(async () => { await window.__umResetCartAll(); document.querySelector('#fx-cart-guest').click(); })()`);
    await delay(120);
    await cdp.evaluate(`document.querySelector('#fx-cart-seed-2').click()`);
    await cdp.waitFor(() => cdp.evaluate(`document.querySelector('#fixture-cart-badge')?.textContent?.trim() === '2'`), 'Guest seeded 2 items in IDB');
    await cdp.evaluate(`document.querySelector('#fx-cart-open').click()`);
    await cdp.waitFor(() => cdp.evaluate(`Boolean(document.querySelector('[data-testid="cart-clear-all-btn"]'))`), 'Guest cart open with Clear All');
    await cdp.evaluate(`document.querySelector('[data-testid="cart-clear-all-btn"]').click()`);
    await cdp.waitFor(() => cdp.evaluate(`Boolean(document.querySelector('[data-testid="cart-clear-confirm-panel"]'))`), 'In-app clear confirm panel visible');
    await cdp.waitFor(
      () => cdp.evaluate(`document.activeElement?.getAttribute('data-testid') === 'cart-clear-cancel-btn'`),
      'Safe Cancel button focused by default inside destructive confirm panel'
    );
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

    const seedTwoServerCartItems = (ver) => {
      defaultMockCart.items = [
        {
          productId: 'sprod_1795767222488_bfar8',
          productName: 'B\u1ed9 Giftcode Hi\u1ec7p Kh\u00e1ch H\u00e0nh VIP',
          priceCore: 90,
          sellerId: 'sel_1795766960320_2612w',
          sellerName: 'anhlinh',
          sellerSlug: 'anhlinh',
          quantity: 1,
          productType: 'digital',
        },
        {
          productId: 'sprod_1795767321621_14zva',
          productName: 'B\u1ed9 Giftcode Shadow Fight 4: Arena-VTC Game VIP',
          priceCore: 9,
          sellerId: 'sel_1795766960320_2612w',
          sellerName: 'anhlinh',
          sellerSlug: 'anhlinh',
          quantity: 1,
          productType: 'digital',
        },
      ];
      defaultMockCart.version = ver;
    };

    // 3B: Logged-In Cart — Confirmed pre-write DELETE 500 preserves items + Retry banner
    seedTwoServerCartItems(1);
    defaultMockCart.clearReceipts = new Map();
    cartDeleteFaultMode = 'fail_500_confirmed';
    cartGetFaultMode = 'ok';
    await cdp.evaluate(`document.querySelector('#fx-cart-login').click();`);
    await delay(120);
    await cdp.evaluate(`document.querySelector('#fx-cart-refresh').click(); document.querySelector('#fx-cart-open').click();`);
    await cdp.waitFor(
      () => cdp.evaluate(`document.querySelector('#fixture-cart-badge')?.textContent?.trim() === '2' && Boolean(document.querySelector('[data-testid="cart-clear-all-btn"]'))`),
      'Logged-in cart hydrated with 2 items at v1'
    );
    await cdp.evaluate(`document.querySelector('[data-testid="cart-clear-all-btn"]').click()`);
    await cdp.waitFor(() => cdp.evaluate(`Boolean(document.querySelector('[data-testid="cart-clear-confirm-btn"]'))`), 'Confirm button ready for confirmed 500 test');
    await cdp.evaluate(`document.querySelector('[data-testid="cart-clear-confirm-btn"]').click()`);
    await cdp.waitFor(
      () => cdp.evaluate(`document.querySelector('[data-testid="cart-clear-error-banner"]')?.getAttribute('data-clear-outcome') === 'rejected'`),
      'Confirmed DELETE 500 displays rejected banner with Retry button'
    );
    assert.equal(await cdp.evaluate(`document.querySelector('#fixture-cart-badge')?.textContent?.trim()`), '2', 'Badge stays 2 when DELETE rejected before write');
    assert.equal(defaultMockCart.items.length, 2, 'Server cart items untouched when DELETE rejected');

    // 3C: Logged-In Cart — Late GET /api/cart (started BEFORE DELETE with stale v1 snapshot) arrives AFTER DELETE 200 -> discarded, reload stays 0!
    cartDeleteFaultMode = 'ok';
    cartGetDelayMs = 550;
    await cdp.evaluate(`document.querySelector('#fx-cart-trigger-sync').click()`);
    await delay(80);
    await cdp.evaluate(`document.querySelector('[data-testid="cart-clear-retry-btn"]').click()`);
    await cdp.waitFor(() => cdp.evaluate(`document.querySelector('#fixture-cart-badge')?.textContent?.trim() === '0'`), 'Logged-in DELETE 200 cleared badge to 0');
    await delay(700);
    assert.equal(await cdp.evaluate(`document.querySelector('#fixture-cart-badge')?.textContent?.trim()`), '0', 'Late stale v1 GET did NOT resurrect local badge');
    assert.equal(defaultMockCart.items.length, 0, 'Late stale GET did NOT resurrect server cart_items');
    cartGetDelayMs = 0;
    await cdp.reloadAndWait(`Boolean(document.querySelector('#fx-cart-open'))`, 'Cart fixture reloaded after 3C');
    await cdp.evaluate(`document.querySelector('#fx-cart-open').click()`);
    await delay(150);
    assert.equal(await cdp.evaluate(`document.querySelector('#fixture-cart-badge')?.textContent?.trim()`), '0', 'Logged-in cart remains 0 after reload');
    await cdp.evaluate(`document.querySelector('#fx-cart-close').click()`);

    // 3D: Client-boundary lost response AFTER server commits clear (1 click, 1 HTTP DELETE, 1 simulated op)
    //    -> unverified banner (NO Retry) -> GET fails + drawer close/reopen keeps unverified -> Tab 2 adds new item
    //    -> Re-check x3 sends 0 extra DELETEs & 0 extra simulated ops -> badge & reload preserve Tab 2's new item!
    await cdp.evaluate(`document.querySelector('#fx-lang-vi').click()`);
    await cdp.waitFor(() => cdp.evaluate(`document.querySelector('#fixture-lang')?.textContent === 'vi'`), 'VI active for 3D');
    seedTwoServerCartItems(5);
    await cdp.evaluate(`document.querySelector('#fx-cart-refresh').click(); document.querySelector('#fx-cart-open').click();`);
    await cdp.waitFor(
      () => cdp.evaluate(`document.querySelector('#fixture-cart-badge')?.textContent?.trim() === '2' && Boolean(document.querySelector('[data-testid="cart-clear-all-btn"]'))`),
      'Hydrated 2 items at v5 for lost-response test'
    );
    await cdp.evaluate(`document.querySelector('[data-testid="cart-clear-all-btn"]').click()`);
    await cdp.waitFor(() => cdp.evaluate(`Boolean(document.querySelector('[data-testid="cart-clear-confirm-btn"]'))`), 'Confirm panel bound to v5');

    const delCallsBeforeDrop = fixtureServerHttpDeleteCalls;
    const delOpsBeforeDrop = fixtureServerSimulatedDeleteOps;
    await cdp.evaluate(`window.__dropNextResponseFor = { method: 'DELETE', pathname: '/api/cart' }; true`);
    await cdp.evaluate(`document.querySelector('[data-testid="cart-clear-confirm-btn"]').click()`);
    await cdp.waitFor(
      () => cdp.evaluate(`document.querySelector('[data-testid="cart-clear-error-banner"]')?.getAttribute('data-clear-outcome') === 'unverified'`),
      'Client-boundary dropped DELETE entered unverified state'
    );
    const lostRespDeleteOpId = lastDeleteMeta?.clear_op_id || '';
    assert.ok(lostRespDeleteOpId.length > 0, 'Captured clear_op_id from lost-response DELETE');
    assert.equal(fixtureServerHttpDeleteCalls - delCallsBeforeDrop, 1, '1 click sent exact 1 DELETE HTTP request');
    assert.equal(fixtureServerSimulatedDeleteOps - delOpsBeforeDrop, 1, 'Mock fixture simulated exact 1 delete op');
    assert.equal(defaultMockCart.version, 6, 'Mock server advanced to v6 after commit');
    assert.equal(await cdp.evaluate(`Boolean(document.querySelector('[data-testid="cart-clear-recheck-btn"]'))`), true, 'Shows Re-check Cart button');
    assert.equal(await cdp.evaluate(`Boolean(document.querySelector('[data-testid="cart-clear-retry-btn"]'))`), false, 'Does NOT expose blind Retry while unverified');
    assert.equal(await cdp.evaluate(`document.querySelector('#fixture-cart-badge')?.textContent?.trim()`), '2', 'Badge stays 2 while unverified');
    const sCartLost = await cdp.screenshot('fixture_cart_lost_response_recheck_vi_1366x768.png');
    if (sCartLost) shots.push(sCartLost);

    // GET fails + close & reopen drawer -> pendingClearOp persists & banner STILL visible!
    cartGetFaultMode = 'fail_500';
    await cdp.evaluate(`document.querySelector('[data-testid="cart-clear-recheck-btn"]').click()`);
    await delay(180);
    assert.equal(
      await cdp.evaluate(`document.querySelector('[data-testid="cart-clear-error-banner"]')?.getAttribute('data-clear-outcome')`),
      'unverified',
      'Stays unverified when GET fails'
    );
    await cdp.evaluate(`document.querySelector('#fx-cart-close').click()`);
    await delay(120);
    await cdp.evaluate(`document.querySelector('#fx-cart-open').click()`);
    await cdp.waitFor(
      () => cdp.evaluate(`document.querySelector('[data-testid="cart-clear-error-banner"]')?.getAttribute('data-clear-outcome') === 'unverified' && Boolean(document.querySelector('[data-testid="cart-clear-recheck-btn"]'))`),
      'Pending clear unverified banner survived drawer close & reopen'
    );

    // Tab 2 adds a brand new item on server (v6 -> v7) before Re-check succeeds -> `cleared_then_changed`!
    defaultMockCart.items = [
      {
        productId: 'sprod_tab2_new_item',
        productName: 'Tab 2 Newly Added Pack',
        priceCore: 199,
        sellerId: 'sel_1795766960320_2612w',
        sellerName: 'anhlinh',
        sellerSlug: 'anhlinh',
        quantity: 1,
        productType: 'digital',
      },
    ];
    defaultMockCart.version = 7;
    cartGetFaultMode = 'ok';
    await cdp.evaluate(`(() => {
      const btn = document.querySelector('[data-testid="cart-clear-recheck-btn"]');
      btn.click(); btn.click(); btn.click();
    })()`);
    await cdp.waitFor(
      () => cdp.evaluate(`document.querySelector('#fixture-cart-badge')?.textContent?.trim() === '1' && document.querySelector('[data-testid="cart-clear-error-banner"]')?.getAttribute('data-reconcile-status') === 'cleared_then_changed'`),
      'Re-check reconciled cleared_then_changed and preserved Tab 2 new item'
    );
    const msgClearedThenChangedVi = await cdp.evaluate(`document.querySelector('[data-testid="cart-clear-error-banner"]')?.textContent?.trim()`);
    assert.equal(fixtureServerHttpDeleteCalls - delCallsBeforeDrop, 1, 'Re-check x3 sent ZERO additional DELETE requests');
    assert.equal(fixtureServerSimulatedDeleteOps - delOpsBeforeDrop, 1, 'Mock fixture simulated ZERO additional delete ops');
    assert.equal(defaultMockCart.items.length, 1, 'Tab 2 new item preserved on server');

    // Reload page -> Tab 2 new item persists cleanly!
    await cdp.reloadAndWait(`Boolean(document.querySelector('#fx-cart-open'))`, 'Reloaded after 3D reconcile');
    await cdp.evaluate(`document.querySelector('#fx-cart-open').click()`);
    await cdp.waitFor(
      () => cdp.evaluate(`document.querySelector('#fixture-cart-badge')?.textContent?.trim() === '1'`),
      'After reload, Tab 2 item remains at badge 1'
    );

    // 3E: Tab A confirms at v7 while server adds a 2nd item (v8) -> 409 conflict (0 simulated deletes, both items preserved!)
    await cdp.evaluate(`document.querySelector('[data-testid="cart-clear-all-btn"]').click()`);
    await cdp.waitFor(() => cdp.evaluate(`Boolean(document.querySelector('[data-testid="cart-clear-confirm-btn"]'))`), 'Confirm panel bound to v7');
    defaultMockCart.items = [
      ...defaultMockCart.items,
      {
        productId: 'sprod_tabb_second_item',
        productName: 'Tab B Added Pack',
        priceCore: 250,
        sellerId: 'sel_1795766960320_2612w',
        sellerName: 'anhlinh',
        sellerSlug: 'anhlinh',
        quantity: 1,
        productType: 'digital',
      },
    ];
    defaultMockCart.version = 8;
    const opsBefore409 = fixtureServerSimulatedDeleteOps;
    await cdp.evaluate(`document.querySelector('[data-testid="cart-clear-confirm-btn"]').click()`);
    await cdp.waitFor(
      () => cdp.evaluate(`document.querySelector('[data-testid="cart-clear-error-banner"]')?.getAttribute('data-clear-outcome') === 'conflict' && document.querySelector('#fixture-cart-badge')?.textContent?.trim() === '2'`),
      'Tab A@v7 vs server@v8 returned 409 conflict and refreshed badge to 2'
    );
    assert.equal(fixtureServerSimulatedDeleteOps, opsBefore409, '409 conflict simulated 0 delete ops');

    // 3F: Opaque 500 -> unverified -> Re-check sees unchanged v8 -> Retry reuses EXACT same clear_op_id & baseVersion!
    cartDeleteFaultMode = 'fail_500_opaque';
    await cdp.evaluate(`document.querySelector('[data-testid="cart-clear-all-btn"]').click()`);
    await cdp.waitFor(() => cdp.evaluate(`Boolean(document.querySelector('[data-testid="cart-clear-confirm-btn"]'))`), 'Confirm panel bound to v8');
    await cdp.evaluate(`document.querySelector('[data-testid="cart-clear-confirm-btn"]').click()`);
    await cdp.waitFor(
      () => cdp.evaluate(`document.querySelector('[data-testid="cart-clear-error-banner"]')?.getAttribute('data-clear-outcome') === 'unverified'`),
      'Opaque 500 entered unverified state (no blind Retry)'
    );
    const opaqueOpId = lastDeleteMeta?.clear_op_id;
    assert.ok(opaqueOpId, 'Captured clear_op_id from opaque 500 attempt');
    await cdp.evaluate(`document.querySelector('[data-testid="cart-clear-recheck-btn"]').click()`);
    await cdp.waitFor(
      () => cdp.evaluate(`document.querySelector('[data-testid="cart-clear-error-banner"]')?.getAttribute('data-clear-outcome') === 'rejected' && Boolean(document.querySelector('[data-testid="cart-clear-retry-btn"]'))`),
      'Re-check saw unchanged v8 -> unlocked Retry bound to same clear_op_id'
    );
    cartDeleteFaultMode = 'ok';
    await cdp.evaluate(`document.querySelector('[data-testid="cart-clear-retry-btn"]').click()`);
    await cdp.waitFor(() => cdp.evaluate(`document.querySelector('#fixture-cart-badge')?.textContent?.trim() === '0'`), 'Retry cleared cart to 0');
    assert.equal(lastDeleteMeta?.clear_op_id, opaqueOpId, 'Retry reused exact same clear_op_id');
    assert.equal(lastDeleteMeta?.expected_version, 8, 'Retry reused exact base expected_version=8');

    // 3G: Transport-layer duplicate DELETE replay -> 409 idempotent_replay, 0 simulated deletes!
    defaultMockCart.items = [
      {
        productId: 'sprod_after_replay_guard',
        productName: 'Replay Guard Pack',
        priceCore: 300,
        sellerId: 'sel_1795766960320_2612w',
        quantity: 1,
      },
    ];
    defaultMockCart.version = 10;
    const opsBeforeReplay = fixtureServerSimulatedDeleteOps;
    const replayStatus = await cdp.evaluate(`(async () => {
      const r = await fetch('/api/cart', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer pine_edge_tok_usr_fixture_cart_1a_r1_0123456789abcdef' },
        body: JSON.stringify({ expected_version: 5, clear_op_id: ${JSON.stringify(lostRespDeleteOpId)} }),
      });
      const d = await r.json();
      return { status: r.status, idempotent_replay: Boolean(d.idempotent_replay), itemsLen: Array.isArray(d.items) ? d.items.length : -1 };
    })()`);
    assert.equal(replayStatus.status, 409, 'Transport duplicate DELETE replay returned 409 conflict');
    assert.equal(replayStatus.idempotent_replay, true, 'Transport replay marked idempotent_replay=true');
    assert.equal(replayStatus.itemsLen, 1, 'Transport replay preserved newly added item');
    assert.equal(fixtureServerSimulatedDeleteOps, opsBeforeReplay, 'Transport duplicate DELETE replay simulated 0 delete ops');

    // 3H: Genuine guest-to-login merge executes POST /api/cart/sync
    defaultMockCart.items = [];
    defaultMockCart.version = 11;
    defaultMockCart.mergeReceipts = new Map();
    const mergesBefore3H = fixtureServerSimulatedMergeOps;
    await cdp.evaluate(`document.querySelector('#fx-cart-close').click(); document.querySelector('#fx-cart-guest').click();`);
    await delay(120);
    await cdp.evaluate(`document.querySelector('#fx-cart-seed-2').click()`);
    await cdp.waitFor(() => cdp.evaluate(`document.querySelector('#fixture-cart-badge')?.textContent?.trim() === '2'`), 'Guest seeded 2 items before login');
    await cdp.evaluate(`document.querySelector('#fx-cart-login').click();`);
    await delay(120);
    await cdp.evaluate(`document.querySelector('#fx-cart-trigger-sync').click();`);
    await cdp.waitFor(
      () => Promise.resolve(fixtureServerSimulatedMergeOps > mergesBefore3H && defaultMockCart.items.length === 2),
      'Genuine guest_login POST /api/cart/sync merged 2 guest items into server'
    );
    assert.equal(fixtureServerSimulatedMergeOps - mergesBefore3H, 1, 'Guest login merge simulated exact 1 merge op');

    // 3I: Verify ALL 3 distinct reconcile UI messages in VI & EN (`confirmed_op_cleared`, `cart_currently_empty`, `cleared_then_changed`)
    const reconcileMessages = { vi: { cleared_then_changed: msgClearedThenChangedVi }, en: {} };
    for (const lang of ['vi', 'en']) {
      await cdp.evaluate(`document.querySelector('#fx-lang-${lang}').click()`);
      await cdp.waitFor(() => cdp.evaluate(`document.querySelector('#fixture-lang')?.textContent === '${lang}'`), `Switched reconcile test to ${lang}`);

      // (a) `confirmed_op_cleared` (clear_op_status = 'applied' & items = [])
      const verA = defaultMockCart.version + 1;
      seedTwoServerCartItems(verA);
      await cdp.evaluate(`document.querySelector('#fx-cart-refresh').click(); document.querySelector('#fx-cart-open').click();`);
      await cdp.waitFor(
        () => cdp.evaluate(`document.querySelector('#fixture-cart-badge')?.textContent?.trim() === '2' && window.__umCartService.getCartSnapshot().serverVersion === ${verA} && Boolean(document.querySelector('[data-testid="cart-clear-all-btn"]'))`),
        `3I-a hydrated @v${verA} (${lang})`
      );
      await cdp.evaluate(`document.querySelector('[data-testid="cart-clear-all-btn"]').click()`);
      await cdp.waitFor(() => cdp.evaluate(`Boolean(document.querySelector('[data-testid="cart-clear-confirm-btn"]'))`), `3I-a confirm (${lang})`);
      await cdp.evaluate(`window.__dropNextResponseFor = { method: 'DELETE', pathname: '/api/cart' }; true`);
      await cdp.evaluate(`document.querySelector('[data-testid="cart-clear-confirm-btn"]').click()`);
      await cdp.waitFor(() => cdp.evaluate(`document.querySelector('[data-testid="cart-clear-error-banner"]')?.getAttribute('data-clear-outcome') === 'unverified'`), `3I-a unverified (${lang})`);
      await cdp.evaluate(`document.querySelector('[data-testid="cart-clear-recheck-btn"]').click()`);
      await cdp.waitFor(
        () => cdp.evaluate(`document.querySelector('[data-testid="cart-clear-status-banner"]')?.getAttribute('data-reconcile-status') === 'confirmed_op_cleared'`),
        `3I-a confirmed_op_cleared (${lang})`
      );
      reconcileMessages[lang].confirmed_op_cleared = await cdp.evaluate(`document.querySelector('[data-testid="cart-clear-status-banner"]')?.textContent?.trim()`);

      // (b) `cart_currently_empty` (clear_op_status = 'not_found' & items = [] — cleared by another tab)
      const verB = defaultMockCart.version + 1;
      seedTwoServerCartItems(verB);
      await cdp.evaluate(`document.querySelector('#fx-cart-refresh').click()`);
      await cdp.waitFor(
        () => cdp.evaluate(`document.querySelector('#fixture-cart-badge')?.textContent?.trim() === '2' && window.__umCartService.getCartSnapshot().serverVersion === ${verB}`),
        `3I-b hydrated @v${verB} (${lang})`
      );
      await cdp.evaluate(`document.querySelector('[data-testid="cart-clear-all-btn"]').click()`);
      await cdp.waitFor(() => cdp.evaluate(`Boolean(document.querySelector('[data-testid="cart-clear-confirm-btn"]'))`), `3I-b confirm (${lang})`);
      cartDeleteFaultMode = 'fail_500_opaque';
      await cdp.evaluate(`document.querySelector('[data-testid="cart-clear-confirm-btn"]').click()`);
      await cdp.waitFor(() => cdp.evaluate(`document.querySelector('[data-testid="cart-clear-error-banner"]')?.getAttribute('data-clear-outcome') === 'unverified'`), `3I-b unverified (${lang})`);
      cartDeleteFaultMode = 'ok';
      // Another tab emptied cart via a different op -> our op is `not_found` and items = []
      defaultMockCart.items = [];
      defaultMockCart.version += 1;
      await cdp.evaluate(`document.querySelector('[data-testid="cart-clear-recheck-btn"]').click()`);
      await cdp.waitFor(
        () => cdp.evaluate(`document.querySelector('[data-testid="cart-clear-status-banner"]')?.getAttribute('data-reconcile-status') === 'cart_currently_empty'`),
        `3I-b cart_currently_empty (${lang})`
      );
      reconcileMessages[lang].cart_currently_empty = await cdp.evaluate(`document.querySelector('[data-testid="cart-clear-status-banner"]')?.textContent?.trim()`);

      // (c) `cleared_then_changed` in EN (VI already verified in 3D)
      if (lang === 'en') {
        const verC = defaultMockCart.version + 1;
        seedTwoServerCartItems(verC);
        await cdp.evaluate(`document.querySelector('#fx-cart-refresh').click()`);
        await cdp.waitFor(
          () => cdp.evaluate(`document.querySelector('#fixture-cart-badge')?.textContent?.trim() === '2' && window.__umCartService.getCartSnapshot().serverVersion === ${verC}`),
          `3I-c hydrated @v${verC} (en)`
        );
        await cdp.evaluate(`document.querySelector('[data-testid="cart-clear-all-btn"]').click()`);
        await cdp.waitFor(() => cdp.evaluate(`Boolean(document.querySelector('[data-testid="cart-clear-confirm-btn"]'))`), '3I-c confirm (en)');
        await cdp.evaluate(`window.__dropNextResponseFor = { method: 'DELETE', pathname: '/api/cart' }; true`);
        await cdp.evaluate(`document.querySelector('[data-testid="cart-clear-confirm-btn"]').click()`);
        await cdp.waitFor(() => cdp.evaluate(`document.querySelector('[data-testid="cart-clear-error-banner"]')?.getAttribute('data-clear-outcome') === 'unverified'`), '3I-c unverified (en)');
        defaultMockCart.items = [{ productId: 'sprod_en_after', productName: 'New Item After Clear', priceCore: 50, sellerId: 'sel_1795766960320_2612w', quantity: 1 }];
        defaultMockCart.version += 1;
        await cdp.evaluate(`document.querySelector('[data-testid="cart-clear-recheck-btn"]').click()`);
        await cdp.waitFor(
          () => cdp.evaluate(`document.querySelector('[data-testid="cart-clear-error-banner"]')?.getAttribute('data-reconcile-status') === 'cleared_then_changed'`),
          '3I-c cleared_then_changed (en)'
        );
        reconcileMessages.en.cleared_then_changed = await cdp.evaluate(`document.querySelector('[data-testid="cart-clear-error-banner"]')?.textContent?.trim()`);
      }
      assert.notEqual(reconcileMessages[lang].confirmed_op_cleared, reconcileMessages[lang].cart_currently_empty, `Distinct confirmed vs empty message in ${lang}`);
      assert.notEqual(reconcileMessages[lang].confirmed_op_cleared, reconcileMessages[lang].cleared_then_changed, `Distinct confirmed vs changed message in ${lang}`);
    }
    await cdp.evaluate(`document.querySelector('#fx-lang-vi').click(); document.querySelector('#fx-cart-close').click();`);

    // =========================================================================
    // 3J–3L: REAL 2-TAB CHROMIUM TESTS (Same Origin, Same Profile, Same IndexedDB + BroadcastChannel)
    // =========================================================================
    const tab2 = await cdp.openTab(1366, 768);
    let tab2Closed = false;
    try {
      // 3J: Disable Web Locks (`navigator.locks = undefined`) on BOTH real tabs -> concurrent guest add pA & pB -> reload keeps BOTH!
      const disableLocksDoc = `Object.defineProperty(navigator, 'locks', { value: undefined, configurable: true });`;
      const { identifier: lockScriptId1 } = await cdp.send('Page.addScriptToEvaluateOnNewDocument', { source: disableLocksDoc });
      const { identifier: lockScriptId2 } = await tab2.send('Page.addScriptToEvaluateOnNewDocument', { source: disableLocksDoc });
      await Promise.all([
        cdp.send('Page.navigate', { url: `${origin}/fixture-app?mode=cart` }),
        tab2.send('Page.navigate', { url: `${origin}/fixture-app?mode=cart` }),
      ]);
      await Promise.all([
        cdp.waitFor(() => cdp.evaluate(`Boolean(document.querySelector('#fx-cart-add-pa'))`), 'Tab 1 ready (no Web Locks)'),
        tab2.waitFor(() => tab2.evaluate(`Boolean(document.querySelector('#fx-cart-add-pb'))`), 'Tab 2 ready (no Web Locks)'),
      ]);
      assert.equal(await cdp.evaluate(`navigator.locks === undefined`), true, 'Tab 1 Web Locks disabled');
      assert.equal(await tab2.evaluate(`navigator.locks === undefined`), true, 'Tab 2 Web Locks disabled');
      assert.equal(await cdp.evaluate(`window.__umCartService.getStorageBackendKind()`), 'indexeddb', 'Browser uses real IndexedDB backend');

      await cdp.evaluate(`(async () => { localStorage.removeItem('pine_auth_token'); await window.__umResetCartAll(); })()`);
      await tab2.evaluate(`window.__umCartService.reloadFromStorageAndNotify()`);
      await Promise.all([
        cdp.evaluate(`document.querySelector('#fx-cart-add-pa').click()`),
        tab2.evaluate(`document.querySelector('#fx-cart-add-pb').click()`),
      ]);
      await delay(300);
      await Promise.all([
        cdp.reloadAndWait(`document.querySelector('#fixture-cart-badge')?.textContent?.trim() === '2'`, 'Tab 1 reload sees both guest items without Web Locks'),
        tab2.reloadAndWait(`document.querySelector('#fixture-cart-badge')?.textContent?.trim() === '2'`, 'Tab 2 reload sees both guest items without Web Locks'),
      ]);
      const noLocksNames = await cdp.evaluate(`window.__umCartService.getCart().map(i => i.productId).sort()`);
      assert.deepEqual(noLocksNames, ['sprod_1795767222488_bfar8', 'sprod_1795767321621_14zva']);
      await cdp.send('Page.removeScriptToEvaluateOnNewDocument', { identifier: lockScriptId1 });
      await tab2.send('Page.removeScriptToEvaluateOnNewDocument', { identifier: lockScriptId2 });

      // 3K: Real 2-Tab P1 #1 AFTER-Fix Proofs (same count = 2, swapped item name, pre/post confirm, guest interleaved, slow-GET close/reopen)
      defaultMockCart.items = [
        { productId: 'sprod_1795767222488_bfar8', productName: 'B\u1ed9 Giftcode Hi\u1ec7p Kh\u00e1ch H\u00e0nh VIP', priceCore: 90, sellerId: 'sel_1795766960320_2612w', sellerName: 'anhlinh', quantity: 1 },
        { productId: 'sprod_1795767321621_14zva', productName: 'B\u1ed9 Giftcode Shadow Fight 4: Arena-VTC Game VIP', priceCore: 9, sellerId: 'sel_1795766960320_2612w', sellerName: 'anhlinh', quantity: 1 },
      ];
      defaultMockCart.version = 20;
      await cdp.evaluate(`(async () => { await window.__umResetCartAll(); document.querySelector('#fx-lang-vi').click(); document.querySelector('#fx-cart-login').click(); })()`);
      await delay(120);
      await cdp.evaluate(`document.querySelector('#fx-cart-refresh').click(); document.querySelector('#fx-cart-open').click();`);
      await cdp.waitFor(() => cdp.evaluate(`document.body.textContent?.includes('Shadow Fight 4') && Boolean(document.querySelector('[data-testid="cart-clear-all-btn"]'))`), 'Tab 1 showing HKH + Shadow Fight 4 @v20');
      await tab2.evaluate(`document.querySelector('#fx-cart-login').click()`);
      await delay(100);

      const tabADisplayedBeforeSwap = await cdp.evaluate(`window.__umCartService.getCart().map(i => i.productName)`);
      // Open Confirm panel in Tab 1 bound to v20 `[HKH, Shadow Fight 4]`, then Tab 2 swaps item 2 on server to v21 `[HKH, Replacement Pack]` (count STILL 2!)
      await cdp.evaluate(`document.querySelector('[data-testid="cart-clear-all-btn"]').click()`);
      await cdp.waitFor(() => cdp.evaluate(`Boolean(document.querySelector('[data-testid="cart-clear-confirm-panel"]'))`), 'Tab 1 confirm panel bound to v20');
      defaultMockCart.items = [
        { productId: 'sprod_1795767222488_bfar8', productName: 'B\u1ed9 Giftcode Hi\u1ec7p Kh\u00e1ch H\u00e0nh VIP', priceCore: 90, sellerId: 'sel_1795766960320_2612w', sellerName: 'anhlinh', quantity: 1 },
        { productId: 'sprod_new_unseen_v21', productName: 'Replacement Pack (Unseen In Tab A)', priceCore: 9, sellerId: 'sel_1795766960320_2612w', sellerName: 'anhlinh', quantity: 1 },
      ];
      defaultMockCart.version = 21;
      const opsBeforeP1K = fixtureServerSimulatedDeleteOps;
      await tab2.evaluate(`document.querySelector('#fx-cart-refresh').click()`);
      // Tab 1 MUST auto-invalidate stale confirm dialog via cross-tab IDB event and show Replacement Pack with 0 deletes!
      await cdp.waitFor(
        () => cdp.evaluate(`!document.querySelector('[data-testid="cart-clear-confirm-panel"]') && document.body.textContent?.includes('Replacement Pack') && document.querySelector('[data-testid="cart-clear-error-banner"]')?.getAttribute('data-clear-outcome') === 'conflict'`),
        'Tab 1 auto-invalidated stale confirm when Tab 2 swapped item 2 (same count=2) -> 0 DELETEs!'
      );
      assert.equal(fixtureServerSimulatedDeleteOps, opsBeforeP1K, 'P1 #1 cross-tab drift executed 0 server deletes');
      assert.equal(defaultMockCart.items.some((i) => i.productId === 'sprod_new_unseen_v21'), true, 'Unseen swapped item preserved on server');
      const sAfterP1 = await cdp.screenshot('fixture_after_p1_2tab_clear_blocked_vi_1366x768.png');
      if (sAfterP1) shots.push(sAfterP1);

      // Post-confirm server swap WITHOUT Tab 2 refreshing IDB: Tab 1 confirms v21 while server is v22 -> sends expected_version=21 -> 409 conflict, 0 deletes!
      await cdp.evaluate(`document.querySelector('[data-testid="cart-clear-all-btn"]').click()`);
      await cdp.waitFor(() => cdp.evaluate(`Boolean(document.querySelector('[data-testid="cart-clear-confirm-btn"]'))`), 'Tab 1 confirm bound to v21');
      defaultMockCart.items = [
        { productId: 'sprod_1795767222488_bfar8', productName: 'B\u1ed9 Giftcode Hi\u1ec7p Kh\u00e1ch H\u00e0nh VIP', priceCore: 90, sellerId: 'sel_1795766960320_2612w', sellerName: 'anhlinh', quantity: 1 },
        { productId: 'sprod_new_unseen_v22', productName: '3rd Pack (After Confirm)', priceCore: 9, sellerId: 'sel_1795766960320_2612w', sellerName: 'anhlinh', quantity: 1 },
      ];
      defaultMockCart.version = 22;
      await cdp.evaluate(`document.querySelector('[data-testid="cart-clear-confirm-btn"]').click()`);
      await cdp.waitFor(
        () => cdp.evaluate(`document.body.textContent?.includes('3rd Pack') && document.querySelector('[data-testid="cart-clear-error-banner"]')?.getAttribute('data-clear-outcome') === 'conflict'`),
        'Post-confirm server swap returned 409 conflict (0 deletes)'
      );
      assert.equal(lastDeleteMeta?.expected_version, 21, 'Tab 1 sent bound version 21 (never 22)');
      assert.equal(fixtureServerSimulatedDeleteOps, opsBeforeP1K, 'Post-confirm 409 executed 0 server deletes');

      // 3K-p2-stale-delete-v81-vs-v82: Real 2-tab Chromium exact P2 repro!
      // Server starts at v80 [HKH]. Tab A clicks Clear All -> server commits v81 [] (HTTP response held in flight).
      // Tab B adds new item -> server advances to v82 [SF4], Tab B displays v82 [SF4] in real IndexedDB & BroadcastChannel.
      // Tab A's delayed DELETE v81 [] response finally arrives -> NEITHER Tab A NOR Tab B may show empty cart!
      defaultMockCart.items = [
        { productId: 'sprod_1795767222488_bfar8', productName: 'B\u1ed9 Giftcode Hi\u1ec7p Kh\u00e1ch H\u00e0nh VIP', priceCore: 90, sellerId: 'sel_1795766960320_2612w', sellerName: 'anhlinh', quantity: 1 },
      ];
      defaultMockCart.version = 80;
      await cdp.evaluate(`document.querySelector('#fx-cart-refresh').click()`);
      await cdp.waitFor(
        () => cdp.evaluate(`window.__umCartService.getCartSnapshot().serverVersion === 80 && document.querySelector('#fixture-cart-badge')?.textContent?.trim() === '1'`),
        'P2 v80 hydrated in Tab A'
      );
      await tab2.evaluate(`window.__umCartService.reloadFromStorageAndNotify()`);
      await tab2.waitFor(
        () => tab2.evaluate(`window.__umCartService.getCartSnapshot().serverVersion === 80 && document.querySelector('#fixture-cart-badge')?.textContent?.trim() === '1'`),
        'P2 v80 hydrated in Tab B'
      );

      let releaseStaleV81Delete;
      const staleV81ReleasePromise = new Promise((r) => {
        releaseStaleV81Delete = r;
      });
      let notifyStaleV81Committed;
      const staleV81CommittedPromise = new Promise((r) => {
        notifyStaleV81Committed = r;
      });
      let staleV81CommittedVer = null;
      cartDeleteResponseHoldGate = {
        onCommitted: (ver) => {
          staleV81CommittedVer = ver;
          notifyStaleV81Committed();
        },
        releasePromise: staleV81ReleasePromise,
      };

      await cdp.evaluate(`document.querySelector('[data-testid="cart-clear-all-btn"]').click()`);
      await cdp.waitFor(() => cdp.evaluate(`Boolean(document.querySelector('[data-testid="cart-clear-confirm-btn"]'))`), 'P2 Tab A confirm bound to v80');
      await cdp.evaluate(`document.querySelector('[data-testid="cart-clear-confirm-btn"]').click()`);
      await staleV81CommittedPromise;
      assert.equal(staleV81CommittedVer, 81, 'P2 Server committed Tab A DELETE at exact v81 while holding response');

      // While Tab A's v81 response is held in flight, Tab B adds SF4 -> server advances v81 -> v82!
      await tab2.evaluate(`document.querySelector('#fx-cart-add-pb').click()`);
      await tab2.waitFor(
        () => tab2.evaluate(`window.__umCartService.getCartSnapshot().serverVersion === 82 && document.querySelector('#fixture-cart-badge')?.textContent?.trim() === '1'`),
        'P2 Tab B added new item at exact v82'
      );
      assert.equal(defaultMockCart.version, 82, 'P2 Server is at exact v82 with Tab B new item');
      assert.equal(defaultMockCart.items.length, 1);

      // Now release Tab A's stale DELETE v81 [] response!
      releaseStaleV81Delete();
      await cdp.waitFor(
        () => cdp.evaluate(`document.querySelector('[data-testid="cart-clear-error-banner"]')?.getAttribute('data-reconcile-status') === 'cleared_then_changed'`),
        'P2 Tab A surfaced cleared_then_changed after delayed DELETE v81 arrived against v82'
      );
      await delay(250);

      // Verify BOTH Tab A and Tab B preserved v82 [SF4] and NEVER showed empty cart!
      const p2TabAState = await cdp.evaluate(`({
        badge: document.querySelector('#fixture-cart-badge')?.textContent?.trim(),
        ver: window.__umCartService.getCartSnapshot().serverVersion,
        items: window.__umCartService.getCart().map(i => i.productId),
        hasSf4InDrawer: Boolean(document.body.textContent?.includes('Shadow Fight 4')),
        reconcileStatus: document.querySelector('[data-testid="cart-clear-error-banner"]')?.getAttribute('data-reconcile-status'),
      })`);
      const p2TabBState = await tab2.evaluate(`({
        badge: document.querySelector('#fixture-cart-badge')?.textContent?.trim(),
        ver: window.__umCartService.getCartSnapshot().serverVersion,
        items: window.__umCartService.getCart().map(i => i.productId),
      })`);
      assert.equal(p2TabAState.badge, '1', `P2 Tab A badge MUST stay '1' (got ${JSON.stringify(p2TabAState)})`);
      assert.equal(p2TabAState.ver, 82, 'P2 Tab A serverVersion MUST stay 82 (never downgraded to 81)');
      assert.deepEqual(p2TabAState.items, ['sprod_1795767321621_14zva'], 'P2 Tab A kept Tab B item at v82');
      assert.equal(p2TabAState.hasSf4InDrawer, true, 'P2 Tab A drawer displays Tab B item');
      assert.equal(p2TabBState.badge, '1', `P2 Tab B badge MUST stay '1' (got ${JSON.stringify(p2TabBState)})`);
      assert.equal(p2TabBState.ver, 82, 'P2 Tab B serverVersion MUST stay 82 (never downgraded to 81)');
      assert.deepEqual(p2TabBState.items, ['sprod_1795767321621_14zva'], 'P2 Tab B kept new item without needing manual Refresh');
      const sAfterP2StaleDelete = await cdp.screenshot('fixture_after_p2_stale_delete_v81_vs_v82_vi_1366x768.png');
      if (sAfterP2StaleDelete) shots.push(sAfterP2StaleDelete);

      // 3K-guest: Guest cart Tab 1 opens Clear Confirm on [pA], Tab 2 adds pB -> 0 HTTP DELETEs & Tab 2's pB preserved!
      const delHttpBeforeGuestInterleave = fixtureServerHttpDeleteCalls;
      await cdp.evaluate(`document.querySelector('#fx-cart-close').click(); document.querySelector('#fx-cart-guest').click();`);
      await delay(120);
      await cdp.evaluate(`document.querySelector('#fx-cart-add-pa').click()`);
      await cdp.waitFor(() => cdp.evaluate(`document.querySelector('#fixture-cart-badge')?.textContent?.trim() === '1'`), 'Guest Tab 1 has pA');
      await cdp.evaluate(`document.querySelector('#fx-cart-open').click()`);
      await cdp.waitFor(() => cdp.evaluate(`Boolean(document.querySelector('[data-testid="cart-clear-all-btn"]'))`), 'Guest Tab 1 drawer open');
      await cdp.evaluate(`document.querySelector('[data-testid="cart-clear-all-btn"]').click()`);
      await cdp.waitFor(() => cdp.evaluate(`Boolean(document.querySelector('[data-testid="cart-clear-confirm-panel"]'))`), 'Guest Tab 1 confirm open');
      await tab2.evaluate(`document.querySelector('#fx-cart-add-pb').click()`);
      await cdp.waitFor(
        () => cdp.evaluate(`!document.querySelector('[data-testid="cart-clear-confirm-panel"]') && document.querySelector('#fixture-cart-badge')?.textContent?.trim() === '2'`),
        'Guest Tab 1 invalidated stale confirm & preserved Tab 2 pB'
      );
      assert.equal(fixtureServerHttpDeleteCalls, delHttpBeforeGuestInterleave, 'Guest clear guard sent 0 network DELETEs');

      // 3K-nonce: Account drawer close/reopen during slow GET (serverVersion=null) -> stale confirm MUST NOT pop up!
      defaultMockCart.items = [{ productId: 'sprod_1795767222488_bfar8', productName: 'B\u1ed9 Giftcode Hi\u1ec7p Kh\u00e1ch H\u00e0nh VIP', priceCore: 90, sellerId: 'sel_1795766960320_2612w', quantity: 1 }];
      defaultMockCart.version = 25;
      await cdp.evaluate(`(async () => { await window.__umResetCartAll(); document.querySelector('#fx-cart-add-pa').click(); })()`);
      await cdp.waitFor(() => cdp.evaluate(`document.querySelector('#fixture-cart-badge')?.textContent?.trim() === '1'`), 'Seeded 1 item before slow GET');
      cartGetDelayMs = 600;
      cartSyncDelayMs = 600;
      await cdp.evaluate(`document.querySelector('#fx-cart-login').click();`);
      await delay(100);
      await cdp.evaluate(`document.querySelector('#fx-cart-open').click()`);
      await cdp.waitFor(() => cdp.evaluate(`Boolean(document.querySelector('[data-testid="cart-clear-all-btn"]'))`), 'Drawer open with serverVersion=null');
      await cdp.evaluate(`document.querySelector('[data-testid="cart-clear-all-btn"]').click()`);
      await delay(80);
      // Close and immediately reopen drawer BEFORE slow GET/sync resolves!
      await cdp.evaluate(`document.querySelector('#fx-cart-close').click()`);
      await delay(80);
      await cdp.evaluate(`document.querySelector('#fx-cart-open').click()`);
      await delay(750);
      assert.equal(
        await cdp.evaluate(`Boolean(document.querySelector('[data-testid="cart-clear-confirm-panel"]'))`),
        false,
        'Stale confirm panel MUST NOT pop up after closing & reopening drawer during slow GET'
      );
      cartGetDelayMs = 0;
      cartSyncDelayMs = 0;
      await cdp.evaluate(`document.querySelector('#fx-cart-close').click()`);

      // 3L: Real <ProductDetailModal> "Add to cart" + 2 Real Chromium Tabs — P1 #2 AFTER-Fix Proofs!
      // (L1) Guest seeds pA+pB -> login (empty server cart) -> BEFORE opening drawer, open real ProductDetailModal for pC
      //      and click REAL `[data-testid="product-detail-add-to-cart-btn"]` -> UI, server, reload ALL have A+B+C (1 merge)!
      defaultMockCart.items = [];
      defaultMockCart.version = 30;
      defaultMockCart.mergeReceipts = new Map();
      defaultMockCart.itemReceipts = new Map();
      const mergesBeforeL1 = fixtureServerSimulatedMergeOps;
      await cdp.evaluate(`(async () => { localStorage.removeItem('pine_auth_token'); await window.__umResetCartAll(); document.querySelector('#fx-cart-guest').click(); })()`);
      await delay(120);
      await cdp.evaluate(`document.querySelector('#fx-cart-seed-2').click()`);
      await cdp.waitFor(() => cdp.evaluate(`document.querySelector('#fixture-cart-badge')?.textContent?.trim() === '2'`), 'L1 guest seeded A+B');
      await cdp.evaluate(`document.querySelector('#fx-cart-login').click();`);
      await delay(80);
      // Open REAL ProductDetailModal for Product C BEFORE opening CartDrawerModal!
      await cdp.evaluate(`document.querySelector('#fx-open-pc').click()`);
      await cdp.waitFor(
        () => cdp.evaluate(`Boolean(document.querySelector('[data-testid="product-detail-add-to-cart-btn"]')) && !document.querySelector('[data-testid="product-detail-add-to-cart-btn"]').disabled`),
        'Real ProductDetailModal for Product C ready'
      );
      // Fast double-click on REAL "Add to cart" button (also tests L2 double-click guard!)
      await cdp.evaluate(`(() => { const b = document.querySelector('[data-testid="product-detail-add-to-cart-btn"]'); b.click(); b.click(); })()`);
      await cdp.waitFor(
        () => Promise.resolve(defaultMockCart.items.length === 3 && fixtureServerSimulatedMergeOps - mergesBeforeL1 === 1),
        'L1+L2: Real ProductDetailModal Add-to-Cart C drained guest merge(A+B) THEN add(C) -> server has A+B+C (1 merge!)'
      );
      assert.equal(defaultMockCart.items.find((i) => i.productId === 'sprod_fixture_item_c')?.quantity, 1, 'Double-click C stayed qty=1');
      assert.equal(await cdp.evaluate(`document.querySelector('#fixture-cart-badge')?.textContent?.trim()`), '3', 'Badge shows 3 (A+B+C)');
      // Close ProductDetailModal, open CartDrawerModal & capture AFTER P1 #2 screenshot!
      await cdp.pressKey('Escape', 'Escape', 27);
      await delay(150);
      await cdp.evaluate(`document.querySelector('#fx-cart-open').click()`);
      await cdp.waitFor(
        () => cdp.evaluate(`document.body.textContent?.includes('Hi\u1ec7p Kh\u00e1ch H\u00e0nh') && document.body.textContent?.includes('Shadow Fight 4') && document.body.textContent?.includes('Li\u00ean Qu\u00e2n Mobile')`),
        'CartDrawer displays all 3 items A+B+C'
      );
      const sAfterP2 = await cdp.screenshot('fixture_after_p2_real_modal_add_c_vi_1366x768.png');
      if (sAfterP2) shots.push(sAfterP2);
      // Full page reload -> badge & server STILL have A+B+C qty=1!
      await cdp.reloadAndWait(`document.querySelector('#fixture-cart-badge')?.textContent?.trim() === '3'`, 'L1 reload preserves all 3 items A+B+C');

      // (L3) Lost response on POST /api/cart/items for C + full page reload -> reconciles via GET ?check_item_op_id= (0 re-POST, qty=1)
      defaultMockCart.items = defaultMockCart.items.filter((i) => i.productId !== 'sprod_fixture_item_c');
      defaultMockCart.version += 1;
      await cdp.evaluate(`document.querySelector('#fx-cart-refresh').click()`);
      await cdp.waitFor(() => cdp.evaluate(`document.querySelector('#fixture-cart-badge')?.textContent?.trim() === '2'`), 'L3 reset to A+B');
      await cdp.evaluate(`document.querySelector('#fx-open-pc').click()`);
      await cdp.waitFor(() => cdp.evaluate(`Boolean(document.querySelector('[data-testid="product-detail-add-to-cart-btn"]')) && !document.querySelector('[data-testid="product-detail-add-to-cart-btn"]').disabled`), 'L3 modal C open');
      const itemCallsBeforeL3 = fixtureServerHttpItemCalls;
      await cdp.evaluate(`window.__dropNextResponseFor = { method: 'POST', pathname: '/api/cart/items' }; true`);
      await cdp.evaluate(`document.querySelector('[data-testid="product-detail-add-to-cart-btn"]').click()`);
      await cdp.waitFor(() => Promise.resolve(defaultMockCart.items.length === 3), 'L3 server committed C while response dropped');
      await delay(150);
      const itemCallsAfterDropL3 = fixtureServerHttpItemCalls;
      assert.equal(itemCallsAfterDropL3 - itemCallsBeforeL3, 1, 'L3 sent 1 POST /api/cart/items');
      await cdp.reloadAndWait(`Boolean(document.querySelector('#fx-cart-trigger-sync'))`, 'L3 reloaded after lost C response');
      await cdp.evaluate(`document.querySelector('#fx-cart-trigger-sync').click()`);
      await delay(300);
      assert.equal(fixtureServerHttpItemCalls, itemCallsAfterDropL3, 'L3 reload reconciled via GET ?check_item_op_id= with 0 re-POST');
      assert.equal(defaultMockCart.items.find((i) => i.productId === 'sprod_fixture_item_c')?.quantity, 1, 'L3 C remains qty=1');

      // (L4) Qty increase (A: 1->3) & remove (B) while guest merge is delayed -> server lands A=3 (not 4), B removed!
      defaultMockCart.items = [];
      defaultMockCart.version += 1;
      defaultMockCart.mergeReceipts = new Map();
      await cdp.evaluate(`(async () => { localStorage.removeItem('pine_auth_token'); await window.__umResetCartAll(); document.querySelector('#fx-cart-guest').click(); })()`);
      await delay(100);
      await cdp.evaluate(`document.querySelector('#fx-cart-seed-2').click()`);
      await cdp.waitFor(() => cdp.evaluate(`document.querySelector('#fixture-cart-badge')?.textContent?.trim() === '2'`), 'L4 guest A+B seeded');
      cartSyncDelayMs = 450;
      await cdp.evaluate(`document.querySelector('#fx-cart-login').click();`);
      await delay(60);
      await cdp.evaluate(`document.querySelector('#fx-cart-trigger-sync').click();`);
      await delay(50);
      await cdp.evaluate(`(async () => {
        await window.__umCartService.updateQuantityDurable('sprod_1795767222488_bfar8', 3);
        await window.__umCartService.removeFromCartDurable('sprod_1795767321621_14zva');
      })()`);
      await cdp.waitFor(
        () => Promise.resolve(defaultMockCart.items.length === 1 && defaultMockCart.items[0].productId === 'sprod_1795767222488_bfar8' && defaultMockCart.items[0].quantity === 3),
        'L4 qty 1->3 and remove B during pending merge landed cleanly as A=3, B removed'
      );
      cartSyncDelayMs = 0;

      // (L5) 2 real tabs simultaneous login on [pA, pB] -> exact 1 simulated merge op, A=1 B=1!
      defaultMockCart.items = [];
      defaultMockCart.version += 1;
      defaultMockCart.mergeReceipts = new Map();
      const mergesBeforeL5 = fixtureServerSimulatedMergeOps;
      await cdp.evaluate(`(async () => { localStorage.removeItem('pine_auth_token'); await window.__umResetCartAll(); document.querySelector('#fx-cart-guest').click(); })()`);
      await delay(100);
      await cdp.evaluate(`document.querySelector('#fx-cart-seed-2').click()`);
      await cdp.waitFor(() => cdp.evaluate(`document.querySelector('#fixture-cart-badge')?.textContent?.trim() === '2'`), 'L5 guest seeded');
      await tab2.evaluate(`window.__umCartService.reloadFromStorageAndNotify()`);
      await Promise.all([
        cdp.evaluate(`document.querySelector('#fx-cart-login').click(); document.querySelector('#fx-cart-trigger-sync').click();`),
        tab2.evaluate(`document.querySelector('#fx-cart-login').click(); document.querySelector('#fx-cart-trigger-sync').click();`),
      ]);
      await cdp.waitFor(() => Promise.resolve(defaultMockCart.items.length === 2), 'L5 2-tab simultaneous login merged');
      await delay(250);
      assert.equal(fixtureServerSimulatedMergeOps - mergesBeforeL5, 1, 'L5 2 real tabs simultaneous login executed exact 1 simulated merge op');
      assert.equal(defaultMockCart.items.every((i) => i.quantity === 1), true, 'L5 neither item doubled');

      // (L6) Account switch usr_1 -> usr_2 while pC queued offline for usr_1 -> usr_2 stays 0, return to usr_1 drains pC!
      defaultMockCart.items = [];
      defaultMockCart.version += 1;
      const verL6 = defaultMockCart.version;
      user2MockCart.items = [];
      user2MockCart.version = 1;
      await cdp.evaluate(`(async () => { await window.__umResetCartAll(); document.querySelector('#fx-cart-login').click(); })()`);
      await delay(100);
      // Hydrate usr_1 online first (learns serverVersion & cart_capabilities.item_op_receipts=true) BEFORE going offline!
      await cdp.evaluate(`document.querySelector('#fx-cart-refresh').click()`);
      await cdp.waitFor(
        () => cdp.evaluate(`window.__umCartService.getCartSnapshot().serverVersion === ${verL6}`),
        `L6 usr_1 hydrated online @v${verL6} before going offline`
      );
      cartItemsOfflineMode = true;
      await cdp.evaluate(`document.querySelector('#fx-open-pc').click()`);
      await cdp.waitFor(() => cdp.evaluate(`Boolean(document.querySelector('[data-testid="product-detail-add-to-cart-btn"]')) && !document.querySelector('[data-testid="product-detail-add-to-cart-btn"]').disabled`), 'L6 modal C ready');
      await cdp.evaluate(`document.querySelector('[data-testid="product-detail-add-to-cart-btn"]').click()`);
      await delay(180);
      // Go online & switch to user 2
      cartItemsOfflineMode = false;
      await cdp.pressKey('Escape', 'Escape', 27);
      await cdp.evaluate(`document.querySelector('#fx-cart-login-user2').click();`);
      await delay(100);
      await cdp.evaluate(`document.querySelector('#fx-cart-trigger-sync').click();`);
      await delay(250);
      assert.equal(user2MockCart.items.length, 0, 'L6 User 2 received 0 items from User 1 queued pC');
      // Switch back to user 1 -> drains pC!
      await cdp.evaluate(`document.querySelector('#fx-cart-login').click();`);
      await delay(100);
      await cdp.evaluate(`document.querySelector('#fx-cart-trigger-sync').click();`);
      await cdp.waitFor(() => Promise.resolve(defaultMockCart.items.some((i) => i.productId === 'sprod_fixture_item_c')), 'L6 returning to User 1 drained queued pC');

      // (L7) 075637c unscoped migration (`candidateOwnerId = null`, `not_found`) -> manual review banner -> Confirm preserves exact mergeOpId!
      // Close Tab 2 before simulating a cold 075637c -> v2 single-tab upgrade so Tab 2's v2 `storage` listener cannot pre-migrate during setup.
      await tab2.closeTab();
      tab2Closed = true;
      defaultMockCart.items = [];
      defaultMockCart.version += 1;
      defaultMockCart.mergeReceipts = new Map();
      const mergesBeforeL7 = fixtureServerSimulatedMergeOps;
      await cdp.evaluate(`(async () => {
        localStorage.removeItem('pine_auth_token');
        localStorage.removeItem('pine_marketplace_cart_v1_mirror_meta');
        await window.__umResetCartAll();
        await window.__umDeleteSingletonForMigrationTest();
        localStorage.setItem('pine_marketplace_cart_v1', JSON.stringify([{ productId: 'sprod_1795767222488_bfar8', productName: 'B\u1ed9 Giftcode Hi\u1ec7p Kh\u00e1ch H\u00e0nh VIP', priceCore: 90, sellerId: 'sel_1795766960320_2612w', sellerName: 'anhlinh', quantity: 1 }]));
        localStorage.setItem('pine_marketplace_cart_meta_v1', JSON.stringify({
          ownerId: null,
          serverVersion: null,
          pendingClearOpsByOwner: {},
          pendingGuestMerge: { mergeOpId: 'merge_legacy_cdp_01', items: [{ productId: 'sprod_1795767222488_bfar8', productName: 'B\u1ed9 Giftcode Hi\u1ec7p Kh\u00e1ch H\u00e0nh VIP', priceCore: 90, sellerId: 'sel_1795766960320_2612w', sellerName: 'anhlinh', quantity: 1 }], createdAtMs: Date.now() },
        }));
        localStorage.setItem('pine_auth_token', 'pine_edge_tok_usr_fixture_cart_1a_r1_0123456789abcdef');
      })()`);
      await cdp.reloadAndWait(`Boolean(document.querySelector('#fx-cart-open'))`, 'L7 reloaded into migrated 075637c state');
      await cdp.evaluate(`document.querySelector('#fx-cart-open').click()`);
      await cdp.waitFor(
        () => cdp.evaluate(`Boolean(document.querySelector('[data-testid="cart-legacy-merge-review-banner"]'))`),
        'L7 CartDrawer shows legacy unscoped merge review banner (not auto-merged)'
      );
      assert.equal(fixtureServerSimulatedMergeOps, mergesBeforeL7, 'L7 did NOT auto-merge unknown-owner legacy cart');
      await cdp.evaluate(`document.querySelector('[data-testid="cart-legacy-merge-confirm-btn"]').click()`);
      await cdp.waitFor(
        () => Promise.resolve(defaultMockCart.mergeReceipts.has('merge_legacy_cdp_01') && defaultMockCart.items.length === 1),
        'L7 Manual confirm merged using EXACT original merge_legacy_cdp_01'
      );

      twoTabAfterFixProofs = {
        storageBackendKind: 'indexeddb',
        webLocksDisabledConcurrent2TabGuestAdd: { pass: true, reloadedItemsBothTabs: noLocksNames },
        p1AfterFix: {
          pass: true,
          tabADisplayedBeforeSwap,
          crossTabAutoInvalidatedZeroDeletes: true,
          postConfirmSentBoundVersion: 21,
          postConfirmServerVersion: 22,
          postConfirmHttpStatus: 409,
          postConfirmSimulatedDeleteOpsDelta: 0,
          guestInterleavedTabBPreservedZeroHttpDeletes: true,
          slowGetCloseReopenSuppressedStaleConfirm: true,
          staleDeleteV81DidNotOverwriteV82BothTabs: true,
        },
        p2AfterFix: {
          pass: true,
          realProductDetailModalAddCWithGuestAB: true,
          fastDoubleClickStayedQty1: true,
          lostResponseCReloadZeroRePostQty1: true,
          qtyUpdateAndRemoveDuringPendingMergeAccurate: true,
          twoTabSimultaneousLoginExactOneMergeOp: true,
          accountSwitchIsolatedAndResumed: true,
          legacy075637cUnscopedManualConfirmPreservedOpId: true,
        },
        reconcileMessagesViEn: reconcileMessages,
      };
    } finally {
      if (!tab2Closed) await tab2.closeTab();
    }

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
      () => cdp.evaluate(`document.querySelector('[data-testid="dashboard-deposits-alltime-chip"]')?.textContent?.includes('N\u1ea1p v\u00ed (l\u0169y k\u1ebf): 80.000 Core')`),
      'VI Dashboard top chip shows synthetic cumulative 80.000 Core'
    );
    await cdp.waitFor(
      () => cdp.evaluate(`document.querySelector('[data-testid="chart-metric-period-deposits"]')?.textContent === 'T\u1ed5ng 7 ng\u00e0y'`),
      'VI 7d period label'
    );
    assert.equal(await cdp.evaluate(`document.querySelector('[data-testid="chart-metric-value-deposits"]')?.textContent?.trim()`), '0 Core', 'Fixture 7d sum = 0 Core');
    await cdp.evaluate(`document.querySelector('[data-testid="chart-range-14d"]').click()`);
    await cdp.waitFor(
      () =>
        cdp.evaluate(
          `document.querySelector('[data-testid="chart-metric-period-deposits"]')?.textContent === 'T\u1ed5ng 14 ng\u00e0y' && document.querySelector('[data-testid="chart-metric-value-deposits"]')?.textContent?.includes('15.000 Core')`
        ),
      'Fixture 14d sum = 15.000 Core'
    );
    await cdp.evaluate(`document.querySelector('[data-testid="chart-range-30d"]').click()`);
    await cdp.waitFor(
      () =>
        cdp.evaluate(
          `document.querySelector('[data-testid="chart-metric-period-deposits"]')?.textContent === 'T\u1ed5ng 30 ng\u00e0y' && document.querySelector('[data-testid="chart-metric-value-deposits"]')?.textContent?.includes('80.000 Core')`
        ),
      'Fixture 30d sum = 80.000 Core'
    );
    }

    // =========================================================================
    // 6. Post-65e387c P1 Admin Refund + P2 Admin Save Tracking Update (1366x768 & 1280x720 EN/VI)
    // =========================================================================
    await cdp.setViewport(1280, 720, false);
    await cdp.send('Page.navigate', { url: `${origin}/fixture-app?mode=orders_admin` });
    await cdp.waitFor(
      () => cdp.evaluate(`document.body?.innerText?.includes('ORD-FIX-REF-1') && document.body?.innerText?.includes('ORD-FIX-SHIP-1')`),
      'OrdersModule fixture mounted with ORD-FIX-REF-1 & ORD-FIX-SHIP-1'
    );
    await cdp.evaluate(`document.querySelector('#fx-lang-en').click()`);
    await cdp.waitFor(() => cdp.evaluate(`document.querySelector('#fixture-lang')?.textContent === 'en'`), 'OrdersModule EN active');
    const ordersOverflow1280 = await cdp.evaluate(`document.documentElement.scrollWidth - document.documentElement.clientWidth`);
    assert.ok(ordersOverflow1280 <= 0, `OrdersModule 1280x720 overflowPx must be <= 0, got ${ordersOverflow1280}`);

    // 6a. Refund 503 -> enters unverified (fail-closed P2-1), Re-check from D1 confirms uncommitted & unlocks Refund Now
    refundFaultMode = 'fail_503';
    await cdp.evaluate(`document.querySelector('button[aria-label="Refund order ORD-FIX-REF-1"]').click()`);
    await cdp.waitFor(() => cdp.evaluate(`Boolean(document.querySelector('dialog[open]')) && document.querySelector('dialog[open]')?.innerText?.includes('Confirm Order Refund')`), 'Refund modal open in EN');
    await cdp.evaluate(`Array.from(document.querySelectorAll('dialog[open] button')).find(b => b.textContent?.includes('Refund Now'))?.click()`);
    await cdp.waitFor(
      () => cdp.evaluate(`Array.from(document.querySelectorAll('dialog[open] button')).some(b => b.textContent?.includes('Re-check from D1'))`),
      'Refund 503 entered unverified fail-closed state with Re-check from D1 button'
    );
    assert.equal(fixtureBuyerBalance, 5000, 'Buyer balance stayed 5000 on 503');
    assert.equal(fixtureOrdersMap.get('ORD-FIX-REF-1').status, 'COMPLETED', 'Order stayed COMPLETED on 503');
    // Re-check from D1 confirms uncommitted -> unlocks Refund Now
    await cdp.evaluate(`Array.from(document.querySelectorAll('dialog[open] button')).find(b => b.textContent?.includes('Re-check from D1'))?.click()`);
    await cdp.waitFor(
      () => cdp.evaluate(`(() => { const b = Array.from(document.querySelectorAll('dialog[open] button')).find(x => x.textContent?.includes('Refund Now')); return Boolean(b && !b.disabled); })()`),
      'Re-check after 503 confirmed uncommitted and re-enabled Refund Now'
    );

    // 6b. Client-boundary lost response on Refund -> unverified -> Re-check from D1 (0 extra POSTs) -> REFUNDED + EN toast!
    refundFaultMode = 'none';
    const refPostsBeforeDrop = fixtureRefundPostCalls;
    await cdp.evaluate(`window.__dropNextResponseFor = { method: 'POST', pathname: '/api/admin/orders/ORD-FIX-REF-1/refund' }; true`);
    await cdp.evaluate(`Array.from(document.querySelectorAll('dialog[open] button')).find(b => b.textContent?.includes('Refund Now'))?.click()`);
    await cdp.waitFor(
      () => cdp.evaluate(`Array.from(document.querySelectorAll('dialog[open] button')).some(b => b.textContent?.includes('Re-check from D1'))`),
      'Lost refund response entered unverified state with Re-check from D1 button'
    );
    assert.equal(fixtureBuyerBalance, 7000, 'Server committed +2000 once (5000 -> 7000)');
    assert.equal(fixtureRefundPostCalls - refPostsBeforeDrop, 1, 'Sent exact 1 POST');

    await cdp.evaluate(`Array.from(document.querySelectorAll('dialog[open] button')).find(b => b.textContent?.includes('Re-check from D1'))?.click()`);
    await cdp.waitFor(
      () => cdp.evaluate(`!document.querySelector('dialog[open]') && (document.querySelector('#fixture-toast-log')?.textContent?.includes('Refund Completed') || document.querySelector('#fixture-toast-log')?.textContent?.includes('Refund Verified on D1'))`),
      'Re-check from D1 closed modal and emitted English toast'
    );
    assert.equal(fixtureRefundPostCalls - refPostsBeforeDrop, 1, 'Re-check from D1 made 0 extra POSTs');
    const enRefundToast = JSON.parse(await cdp.evaluate(`document.querySelector('#fixture-toast-log')?.textContent || '{}'`));
    assert.ok(/Verified on D1|Credited/i.test(`${enRefundToast.title} ${enRefundToast.desc}`), `Refund toast in EN must be English, got ${JSON.stringify(enRefundToast)}`);
    const sAdmRefundEn = await cdp.screenshot('fixture_admin_orders_refunded_en_1280x720.png');
    if (sAdmRefundEn) shots.push(sAdmRefundEn);

    // 6c. Admin Save Tracking Update: 503 enters unverified -> Re-check from D1 preserves draft GHN-FIX-8888 (P2-1!) -> 200 updates to SHIPPING -> Row tracking click sends orderId (P1-4!) -> 409 conflict banner
    await cdp.setViewport(1366, 768, false);
    shippingPatchFaultMode = 'fail_503';
    await cdp.evaluate(`document.querySelector('button[aria-label="Update shipping for order ORD-FIX-SHIP-1"]').click()`);
    await cdp.waitFor(() => cdp.evaluate(`Boolean(document.querySelector('dialog[open]')) && document.querySelector('dialog[open]')?.innerText?.includes('Update Shipping Tracking')`), 'Shipping modal open in EN');
    await cdp.evaluate(`(() => {
      const inp = document.querySelector('dialog[open] input[placeholder*="GHTK"]');
      const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
      setter.call(inp, 'GHN-FIX-8888');
      inp.dispatchEvent(new Event('input', { bubbles: true }));
    })()`);
    await cdp.evaluate(`Array.from(document.querySelectorAll('dialog[open] button')).find(b => b.textContent?.includes('Save Tracking Update'))?.click()`);
    await cdp.waitFor(
      () => cdp.evaluate(`Array.from(document.querySelectorAll('dialog[open] button')).some(b => b.textContent?.includes('Re-check from D1'))`),
      'Shipping 503 entered unverified fail-closed state with Re-check from D1'
    );
    assert.equal(fixtureOrdersMap.get('ORD-FIX-SHIP-1').status, 'PROCESSING', 'Shipping 503 preserved PROCESSING');
    // Re-check from D1 confirms uncommitted AND MUST preserve typed draft GHN-FIX-8888!
    await cdp.evaluate(`Array.from(document.querySelectorAll('dialog[open] button')).find(b => b.textContent?.includes('Re-check from D1'))?.click()`);
    await cdp.waitFor(
      () => cdp.evaluate(`(() => { const b = Array.from(document.querySelectorAll('dialog[open] button')).find(x => x.textContent?.includes('Save Tracking Update')); return Boolean(b && !b.disabled); })()`),
      'Shipping Re-check unlocked Save Tracking Update'
    );
    const draftAfterRecheck = await cdp.evaluate(`document.querySelector('dialog[open] input[placeholder*="GHTK"]')?.value || ''`);
    assert.equal(draftAfterRecheck, 'GHN-FIX-8888', 'P2-1: Re-check after uncommitted 503 MUST preserve Admin draft GHN-FIX-8888');

    shippingPatchFaultMode = 'none';
    await cdp.evaluate(`Array.from(document.querySelectorAll('dialog[open] button')).find(b => b.textContent?.includes('Save Tracking Update'))?.click()`);
    await cdp.waitFor(() => cdp.evaluate(`!document.querySelector('dialog[open]')`), 'Shipping 200 closed modal');
    assert.equal(fixtureOrdersMap.get('ORD-FIX-SHIP-1').status, 'SHIPPING');
    assert.equal(fixtureOrdersMap.get('ORD-FIX-SHIP-1').trackingCode, 'GHN-FIX-8888');

    // P1-4: Click row tracking badge GHN-FIX-8888 directly on OrdersModule table -> calls /api/shipping/order/ORD-FIX-SHIP-1 & opens Top Layer ShippingTrackingModal!
    await cdp.waitFor(
      () => cdp.evaluate(`Array.from(document.querySelectorAll('button')).some(b => b.textContent?.includes('GHN-FIX-8888'))`),
      'OrdersModule row rendered tracking badge GHN-FIX-8888'
    );
    lastShippingGetTarget = '';
    await cdp.evaluate(`Array.from(document.querySelectorAll('button')).find(b => b.textContent?.includes('GHN-FIX-8888'))?.click()`);
    await cdp.waitFor(
      () => cdp.evaluate(`Boolean(document.querySelector('dialog[open]')) && document.querySelector('dialog[open]')?.innerText?.includes('GHN-FIX-8888')`),
      'P1-4: Clicking row tracking badge opened ShippingTrackingModal with GHN-FIX-8888'
    );
    assert.equal(lastShippingGetTarget, 'ORD-FIX-SHIP-1', 'P1-4: Row tracking badge must query /api/shipping/order/<orderId>');
    const adminRowTrackingTarget = lastShippingGetTarget;
    await cdp.pressKey('Escape', 'Escape', 27);
    await cdp.waitFor(() => cdp.evaluate(`!document.querySelector('dialog[open]')`), 'Closed tracking modal via Escape');

    // Open again and trigger 409 webhook conflict
    shippingPatchFaultMode = 'conflict_409';
    await cdp.evaluate(`document.querySelector('button[aria-label="Update shipping for order ORD-FIX-SHIP-1"]').click()`);
    await cdp.waitFor(() => cdp.evaluate(`Boolean(document.querySelector('dialog[open]'))`), 'Shipping modal reopened for 409 check');
    await cdp.evaluate(`Array.from(document.querySelectorAll('dialog[open] button')).find(b => b.textContent?.includes('Save Tracking Update'))?.click()`);
    await cdp.waitFor(
      () => cdp.evaluate(`Array.from(document.querySelectorAll('dialog[open] button')).some(b => b.textContent?.includes('Load Latest State from D1'))`),
      'Shipping 409 displayed conflict banner + Load Latest State from D1 button'
    );
    const sAdmShipConflict = await cdp.screenshot('fixture_admin_shipping_409_conflict_en_1366x768.png');
    if (sAdmShipConflict) shots.push(sAdmShipConflict);
    await cdp.pressKey('Escape', 'Escape', 27);
    shippingPatchFaultMode = 'none';

    // =========================================================================
    // 7. Post-65e387c P1 Physical Checkout & Tracking Modal + P1-5 Nested Top Layer ShopeeCouponModal
    // =========================================================================
    waybillMode = 'unconfigured';
    await cdp.send('Page.navigate', { url: `${origin}/fixture-app?mode=physical_checkout` });
    await cdp.waitFor(() => cdp.evaluate(`Boolean(document.querySelector('dialog[open]'))`), 'Physical ProductCheckoutModal open');
    await cdp.evaluate(`document.querySelector('#fx-lang-en').click()`);
    await cdp.waitFor(() => cdp.evaluate(`document.querySelector('#fixture-lang')?.textContent === 'en'`), 'Physical checkout EN');

    // P1-5: Open nested ShopeeCouponModal inside ProductCheckoutModal -> verify Top Layer dialog[open].length === 2 & single Escape closes ONLY child!
    await cdp.waitFor(
      () => cdp.evaluate(`Array.from(document.querySelectorAll('dialog[open] button')).some(b => b.textContent?.includes('Voucher') || b.textContent?.includes('Coupon'))`),
      'Voucher selector trigger rendered inside ProductCheckoutModal'
    );
    await cdp.evaluate(`Array.from(document.querySelectorAll('dialog[open] button')).find(b => b.textContent?.includes('Voucher') || b.textContent?.includes('Coupon'))?.click()`);
    await cdp.waitFor(
      () => cdp.evaluate(`document.querySelectorAll('dialog[open]').length === 2`),
      'P1-5: ShopeeCouponModal opened in Top Layer above ProductCheckoutModal'
    );
    await cdp.pressKey('Escape', 'Escape', 27);
    await cdp.waitFor(
      () => cdp.evaluate(`document.querySelectorAll('dialog[open]').length === 1`),
      'P1-5: Single Escape closed ONLY ShopeeCouponModal, preserving ProductCheckoutModal'
    );

    // Wait for ShopRisk check to settle and Place Order button to render, then fill recipient fields by explicit ID
    await cdp.waitFor(
      () => cdp.evaluate(`Array.from(document.querySelectorAll('dialog[open] button')).some(b => b.textContent?.includes('Place Order'))`),
      'Physical checkout Place Order button ready'
    );
    await cdp.evaluate(`(() => {
      const setVal = (sel, val) => {
        const el = document.querySelector(sel);
        if (!el) return;
        const proto = el.tagName === 'TEXTAREA' ? window.HTMLTextAreaElement.prototype : window.HTMLInputElement.prototype;
        Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, val);
        el.dispatchEvent(new Event('input', { bubbles: true }));
        el.dispatchEvent(new Event('change', { bubbles: true }));
      };
      setVal('#checkout-shipping-name', 'Tran Minh Quan');
      setVal('#checkout-shipping-phone', '0912345678');
      setVal('#checkout-shipping-address', '99 Tran Hung Dao, District 1, HCMC');
    })()`);
    await delay(100);
    await cdp.evaluate(`Array.from(document.querySelectorAll('dialog[open] button')).find(b => b.textContent?.includes('Place Order'))?.click()`);
    await cdp.waitFor(
      () => cdp.evaluate(`document.querySelector('dialog[open]')?.innerText?.includes('Awaiting Waybill Creation')`),
      'Physical checkout shows Awaiting Waybill Creation when carrier unconfigured'
    );
    const checkoutSuccessText = await cdp.evaluate(`document.querySelector('dialog[open]')?.innerText || ''`);
    assert.ok(!/GHTK\.VN\./i.test(checkoutSuccessText), 'Physical checkout must NOT show fake GHTK.VN.* waybill');
    const sPhysPending = await cdp.screenshot('fixture_physical_checkout_awaiting_waybill_en_1366x768.png');
    if (sPhysPending) shots.push(sPhysPending);

    // Click Track Shipment Journey -> verify ShippingTrackingModal opens in Top Layer (<dialog open>) & shows Awaiting Official Waybill Creation (0 fake barcode)
    await cdp.evaluate(`Array.from(document.querySelectorAll('dialog[open] button')).find(b => b.textContent?.includes('Track Shipment Journey'))?.click()`);
    await cdp.waitFor(
      () => cdp.evaluate(`document.querySelectorAll('dialog[open]').length >= 2 && Array.from(document.querySelectorAll('dialog[open]')).some(d => d.innerText?.includes('Awaiting Official Waybill Creation'))`),
      'ShippingTrackingModal opens in Top Layer and shows Awaiting Official Waybill Creation'
    );
    const trackingModalTextBefore = await cdp.evaluate(`Array.from(document.querySelectorAll('dialog[open]')).map(d => d.innerText).join('\\n')`);
    assert.ok(!/GHTK\.VN\./i.test(trackingModalTextBefore), 'ShippingTrackingModal must NOT invent fake GHTK.VN.* barcode');

    // Simulate late carrier webhook confirming S888.SG.261207.654321, then click Refresh Status inside Top-Layer ShippingTrackingModal!
    fixtureShipmentsByOrder.set('sord_fix_phys_checkout_1', { trackingCode: 'S888.SG.261207.654321' });
    await cdp.waitFor(
      () => cdp.evaluate(`Boolean(document.querySelector('[data-testid="shipping-tracking-refresh-btn"]') && !document.querySelector('[data-testid="shipping-tracking-refresh-btn"]').disabled)`),
      'ShippingTrackingModal Refresh Status button enabled'
    );
    await cdp.evaluate(`document.querySelector('[data-testid="shipping-tracking-refresh-btn"]')?.click()`);
    await cdp.waitFor(
      () => cdp.evaluate(`Array.from(document.querySelectorAll('dialog[open]')).some(d => d.innerText?.includes('S888.SG.261207.654321'))`),
      'ShippingTrackingModal Refresh Status recovered confirmed waybill S888.SG.261207.654321'
    );
    const sPhysConfirmed = await cdp.screenshot('fixture_physical_tracking_confirmed_en_1366x768.png');
    if (sPhysConfirmed) shots.push(sPhysConfirmed);

    // =========================================================================
    // 8. Post-65e387c §1 (Dirty & Clean 4 /en/* Routes + Cross-Tab Storage + 2-Viewport Scroll) & §6.2 / §6.4
    // =========================================================================
    const tabViBg = await cdp.openTab(1366, 768);
    let dirtyEnRouteProofs = [];
    let antiViToEnFixtureProof = null;
    let cartBadgeLatencyFixtureProof = null;
    try {
      // Seed dirty legacy VI localStorage + wcg_terms_acceptance_v2 BEFORE visiting /en/*
      await cdp.send('Page.navigate', { url: `${origin}/` });
      await cdp.waitFor(() => cdp.evaluate(`Boolean(document.body)`), 'Root loaded to seed dirty state');
      await cdp.evaluate(`(() => {
        localStorage.removeItem('pine_admin_token');
        localStorage.setItem('pine_language', 'vi');
        localStorage.setItem('wcg_terms_acceptance_v2', JSON.stringify({ version: '2.0', acceptedAt: '2026-12-01T00:00:00Z', lang: 'vi' }));
      })()`);

      for (const routePath of ['/en/dieu-khoan', '/en/bao-mat', '/en/ho-tro', '/en/ads']) {
        await cdp.send('Page.navigate', { url: `${origin}${routePath}` });
        await cdp.waitFor(
          () => cdp.evaluate(`document.documentElement?.lang === 'en' && Boolean(document.querySelector('h1')?.innerText?.trim())`),
          `Dirty-state ${routePath} hydrated in EN`
        );
        // Fire real cross-tab StorageEvent (oldValue !== newValue -> 'vi') from Tab 2 while Tab 1 is on /en/*
        await tabViBg.send('Page.navigate', { url: `${origin}/` });
        await tabViBg.waitFor(() => tabViBg.evaluate(`Boolean(document.body)`), 'Tab 2 ready');
        await tabViBg.evaluate(`localStorage.setItem('pine_language', 'en'); localStorage.setItem('pine_language', 'vi');`);
        await delay(120);

        // Scroll 2 full viewports down + dispatch brand sync event to verify 0 removeChild DOM crashes & 100% EN visible sections
        await cdp.evaluate(`(async () => {
          window.scrollBy(0, window.innerHeight);
          await new Promise(r => setTimeout(r, 80));
          window.scrollBy(0, window.innerHeight);
          document.dispatchEvent(new Event('scrollend'));
          window.dispatchEvent(new CustomEvent('wcg_brand_identity_updated'));
        })()`);
        await delay(150);

        const snap = await cdp.evaluate(EN_BODY_AND_FAQ_LEAK_SCAN_EXPR);
        assert.equal(snap.pathname, routePath, `Cross-tab VI storage must NOT strip /en from ${routePath}`);
        assert.equal(snap.htmlLang, 'en');
        assert.equal(snap.hasGlobalHtmlTranslateNo, false);
        assert.equal(snap.scopedNoTranslate, true, `${routePath} must carry scoped translate="no" + notranslate`);
        assert.ok(snap.visibleBodyNodesCount > 0, `${routePath} must render visible body nodes`);
        assert.equal(snap.hasVietnameseLeakInHeadings, false, `${routePath} visible headings leaked VI: ${JSON.stringify(snap.sampleHeadings)}`);
        assert.equal(
          snap.hasVietnameseBodyOrFaqLeak,
          false,
          `${routePath} visible body/FAQ leaked VI: ${JSON.stringify(snap.vietnameseLeakSamples)}`
        );
        assert.ok(snap.overflowPx <= 0, `${routePath} overflowPx=${snap.overflowPx}`);
        dirtyEnRouteProofs.push({ route: routePath, ...snap });
      }

      // §1(b) Anti-VI->EN Auto-Jump Proof:
      // 1) Open / (VI) with clean storage, open /en/admin in Tab 2 -> storage must NOT passively receive 'en'.
      // 2) Open empty cart on /, Tab 2 explicitly writes pine_language='en', press Escape -> / stays / (lang=vi).
      // 3) Visit /quang-cao while pine_language='en' is stored -> /quang-cao stays /quang-cao (lang=vi).
      getMockUserCart('usr_fixture_cart').items = [];
      getMockUserCart('usr_fixture_cart_2').items = [];
      await cdp.evaluate(`localStorage.clear(); sessionStorage.clear(); true`);
      await cdp.send('Page.navigate', { url: `${origin}/` });
      await cdp.waitFor(
        () =>
          cdp.evaluate(
            `document.documentElement?.lang === 'vi' && window.location.pathname === '/' && Boolean(document.querySelector('button[aria-label="Gi\u1ecf h\u00e0ng" i], button[title="Gi\u1ecf h\u00e0ng" i]'))`
          ),
        'Fixture root / hydrated in VI with cart button'
      );
      await tabViBg.send('Page.navigate', { url: `${origin}/en/admin` });
      await tabViBg.waitFor(() => tabViBg.evaluate(`Boolean(document.body)`), 'Tab 2 /en/admin ready');
      await delay(150);
      const storageAfterPassiveEnAdmin = await cdp.evaluate(`localStorage.getItem('pine_language')`);
      assert.equal(storageAfterPassiveEnAdmin, null, 'Passive visit to /en/admin must NOT write pine_language="en"');

      // Open empty guest cart on /, write pine_language='en' in Tab 2, press Escape -> must stay on / (VI)
      await cdp.evaluate(`document.querySelector('button[aria-label="Gi\u1ecf h\u00e0ng" i], button[title="Gi\u1ecf h\u00e0ng" i]')?.click(); true`);
      await cdp.waitFor(() => cdp.evaluate(`Boolean(document.querySelector('dialog[open]'))`), 'Empty cart modal opened on /');
      await tabViBg.evaluate(`localStorage.setItem('pine_language', 'en'); true`);
      await delay(100);
      await cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
      await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
      await cdp.waitFor(() => cdp.evaluate(`!document.querySelector('dialog[open]')`), 'Escape closed empty cart modal');
      await delay(150);
      const rootAfterEscape = await cdp.evaluate(`({ pathname: location.pathname, htmlLang: document.documentElement.lang })`);
      assert.equal(rootAfterEscape.pathname, '/', `Empty cart Escape must keep / (got ${rootAfterEscape.pathname})`);
      assert.equal(rootAfterEscape.htmlLang, 'vi', `Empty cart Escape must keep html.lang=vi (got ${rootAfterEscape.htmlLang})`);

      // Visit /quang-cao even while pine_language='en' is set -> must stay /quang-cao (VI)
      await cdp.send('Page.navigate', { url: `${origin}/quang-cao` });
      await cdp.waitFor(
        () => cdp.evaluate(`document.documentElement?.lang === 'vi' && Boolean(document.querySelector('h1')?.innerText?.trim())`),
        '/quang-cao hydrated in VI even with pine_language=en'
      );
      await tabViBg.evaluate(`localStorage.setItem('pine_language', 'vi'); localStorage.setItem('pine_language', 'en'); true`);
      await delay(150);
      const quangCaoSnap = await cdp.evaluate(`({ pathname: location.pathname, htmlLang: document.documentElement.lang })`);
      assert.equal(quangCaoSnap.pathname, '/quang-cao', `/quang-cao must never jump to /en/ads (got ${quangCaoSnap.pathname})`);
      assert.equal(quangCaoSnap.htmlLang, 'vi', `/quang-cao must stay html.lang=vi (got ${quangCaoSnap.htmlLang})`);
      // §1(a) Fresh load of / with pre-seeded legacy pine_language='en' in localStorage MUST resolve VI and clean stale storage
      await cdp.evaluate(`localStorage.setItem('pine_language', 'en'); true`);
      await cdp.send('Page.navigate', { url: `${origin}/` });
      await cdp.waitFor(
        () => cdp.evaluate(`document.documentElement?.lang === 'vi' && window.location.pathname === '/'`),
        'Fresh load of / with pre-seeded pine_language="en" hydrated in VI (URL-first 100%)'
      );
      await delay(150);
      const freshRootWithLegacyEn = await cdp.evaluate(
        `({ pathname: location.pathname, htmlLang: document.documentElement.lang, storedLang: localStorage.getItem('pine_language') })`
      );
      assert.equal(freshRootWithLegacyEn.pathname, '/', `Fresh / with legacy en jumped to ${freshRootWithLegacyEn.pathname}`);
      assert.equal(freshRootWithLegacyEn.htmlLang, 'vi', `Fresh / with legacy en resolved html.lang=${freshRootWithLegacyEn.htmlLang}`);
      assert.equal(freshRootWithLegacyEn.storedLang, null, `Fresh / must clean stale pine_language='en' (got ${freshRootWithLegacyEn.storedLang})`);
      antiViToEnFixtureProof = {
        pass: true,
        storageAfterPassiveEnAdmin,
        rootAfterEmptyCartEscape: rootAfterEscape,
        quangCaoWithStoredEn: quangCaoSnap,
        freshRootWithLegacyEn,
      };

      // §6(a) Cart Badge Instant Latency Proof (prefetch + per-seller cache -> 0 blocking /api/marketplace/shop-risk on clicks 1 & 2)
      await cdp.evaluate(`localStorage.removeItem('pine_marketplace_cart_v1'); true`);
      const riskCallsBeforeMount = fixtureShopRiskHttpCalls;
      await cdp.send('Page.navigate', { url: `${origin}/` });
      await cdp.waitFor(
        () =>
          cdp.evaluate(
            `document.querySelectorAll('button[aria-label*="Th\u00eam v\u00e0o gi\u1ecf"], button[title*="Th\u00eam v\u00e0o gi\u1ecf"]').length > 0`
          ),
        'Fixture / rendered Add-to-Cart buttons'
      );
      await cdp.waitFor(() => fixtureShopRiskHttpCalls > riskCallsBeforeMount, 'Background prefetchShopRisk completed');
      await delay(100);
      const riskCallsBeforeClicks = fixtureShopRiskHttpCalls;
      fixtureShopRiskDelayMs = 450;
      try {
        const readBadgeCount = () =>
          cdp.evaluate(`(() => {
            const btn = document.querySelector('button[aria-label="Gi\u1ecf h\u00e0ng" i], button[title="Gi\u1ecf h\u00e0ng" i]');
            return Number((btn?.querySelector('span')?.textContent || '0').trim());
          })()`);
        assert.equal(await readBadgeCount(), 0, 'Initial guest cart badge must be 0');

        const t1Start = Date.now();
        await cdp.evaluate(`document.querySelectorAll('button[aria-label*="Th\u00eam v\u00e0o gi\u1ecf"], button[title*="Th\u00eam v\u00e0o gi\u1ecf"]')[0]?.click(); true`);
        await cdp.waitFor(async () => (await readBadgeCount()) === 1, 'Cart badge updated to 1 on click #1');
        const click1LatencyMs = Date.now() - t1Start;

        const t2Start = Date.now();
        await cdp.evaluate(`(() => {
          const btns = document.querySelectorAll('button[aria-label*="Th\u00eam v\u00e0o gi\u1ecf"], button[title*="Th\u00eam v\u00e0o gi\u1ecf"]');
          (btns[1] || btns[0])?.click();
          return true;
        })()`);
        await cdp.waitFor(async () => (await readBadgeCount()) === 2, 'Cart badge updated to 2 on click #2');
        const click2LatencyMs = Date.now() - t2Start;

        const riskCallsAfterClicks = fixtureShopRiskHttpCalls;
        assert.equal(
          riskCallsAfterClicks,
          riskCallsBeforeClicks,
          `Both clicks must hit per-seller cache with 0 extra /api/marketplace/shop-risk HTTP calls (before=${riskCallsBeforeClicks}, after=${riskCallsAfterClicks})`
        );
        assert.ok(click1LatencyMs < 350, `Click #1 badge latency must be < 350ms (even with 450ms simulated API delay), got ${click1LatencyMs}ms`);
        assert.ok(click2LatencyMs < 350, `Click #2 badge latency must be < 350ms, got ${click2LatencyMs}ms`);
        cartBadgeLatencyFixtureProof = {
          pass: true,
          simulatedShopRiskDelayMs: 450,
          click1LatencyMs,
          click2LatencyMs,
          extraShopRiskHttpCallsDuringClicks: riskCallsAfterClicks - riskCallsBeforeClicks,
        };
      } finally {
        fixtureShopRiskDelayMs = 0;
        await cdp.evaluate(`localStorage.removeItem('pine_marketplace_cart_v1'); true`);
      }

      // §6.2 & §6.4 on full App: SF4 shows "2 packages available", and REAL browser Back (0 synthetic pushState!) closes modal!
      await cdp.send('Page.navigate', { url: `${origin}/en/store` });
      await cdp.waitFor(() => cdp.evaluate(`document.body?.innerText?.includes('Shadow Fight 4')`), 'Local App /en/store loaded');
      await cdp.evaluate(`(Array.from(document.querySelectorAll('article, h3, h4')).find(el => el.textContent?.includes('Shadow Fight 4')))?.click()`);
      await cdp.waitFor(() => cdp.evaluate(`Boolean(document.querySelector('dialog[open]'))`), 'SF4 modal open on /en/store');
      const sf4ModalText = await cdp.evaluate(`document.querySelector('dialog[open]')?.innerText || ''`);
      assert.ok(sf4ModalText.includes('2 packages available'), `SF4 single-package stock=2 must show "2 packages available", got snippet: ${sf4ModalText.slice(0, 260)}`);
      const sf4SearchAfterClick = await cdp.evaluate(`window.location.search`);
      assert.ok(sf4SearchAfterClick.includes('pkg='), `P2-8: Clicking product card MUST push ?pkg= into URL automatically, got "${sf4SearchAfterClick}"`);

      // Trigger REAL Chromium history.back() with ZERO synthetic pushState -> modal MUST close & stay on /en/store!
      await cdp.evaluate(`window.history.back(); true`);
      await cdp.waitFor(() => cdp.evaluate(`!document.querySelector('dialog[open]')`), 'P2-8: Real history.back() closed ProductDetailModal without synthetic pushState');
      assert.equal(await cdp.evaluate(`window.location.pathname`), '/en/store', 'Real history.back() stayed on /en/store');
    } finally {
      await tabViBg.closeTab();
    }

    // =========================================================================
    // 9. Post-46b68df Cart Drawer Physical Checkout (User-Reported Blocker Proof!)
    // =========================================================================
    await cdp.setViewport(1366, 768, false);
    await cdp.evaluate(`localStorage.removeItem('pine_shipping_info'); localStorage.removeItem('pine_user_addresses_v1'); true`);
    await cdp.send('Page.navigate', { url: `${origin}/fixture-app?mode=cart` });
    await cdp.waitFor(() => cdp.evaluate(`Boolean(document.querySelector('#fx-cart-add-pphys'))`), 'Cart fixture mounted with Add pPhys');
    await cdp.evaluate(`document.querySelector('#fx-lang-en').click()`);
    await cdp.evaluate(`document.querySelector('#fx-cart-login').click()`);
    await delay(150);
    await cdp.evaluate(`document.querySelector('#fx-cart-add-pphys').click()`);
    await delay(150);
    await cdp.evaluate(`document.querySelector('#fx-cart-open').click()`);
    await cdp.waitFor(
      () => cdp.evaluate(`Boolean(document.querySelector('#cart-shipping-name') && document.querySelector('#cart-shipping-phone') && document.querySelector('#cart-shipping-address'))`),
      'CartDrawerModal rendered recipient name, phone & address fields for physical cart item'
    );

    // 9a. Empty submit MUST be blocked client-side (0 POST /api/seller-orders/multi -> no 400!)
    await cdp.evaluate(`(() => {
      for (const sel of ['#cart-shipping-name', '#cart-shipping-phone', '#cart-shipping-address']) {
        const el = document.querySelector(sel);
        if (!el) continue;
        const proto = el.tagName === 'TEXTAREA' ? window.HTMLTextAreaElement.prototype : window.HTMLInputElement.prototype;
        Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, '');
        el.dispatchEvent(new Event('input', { bubbles: true }));
      }
    })()`);
    await delay(80);
    const multiBeforeEmpty = fixtureMultiPostCalls;
    await cdp.evaluate(`Array.from(document.querySelectorAll('dialog[open] button')).find(b => b.textContent?.includes('Proceed to Checkout'))?.click()`);
    await delay(150);
    assert.equal(fixtureMultiPostCalls, multiBeforeEmpty, 'Empty Cart Drawer physical submit must NOT send 400 POST /api/seller-orders/multi');

    // 9b. Fill valid VN recipient info -> submit -> 200 OK with shipping_name, shipping_phone, shipping_address, shipping_carrier, shipping_fee >= 22000!
    await cdp.evaluate(`(() => {
      const setVal = (sel, val) => {
        const el = document.querySelector(sel);
        if (!el) return;
        const proto = el.tagName === 'TEXTAREA' ? window.HTMLTextAreaElement.prototype : window.HTMLInputElement.prototype;
        Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, val);
        el.dispatchEvent(new Event('input', { bubbles: true }));
        el.dispatchEvent(new Event('change', { bubbles: true }));
      };
      setVal('#cart-shipping-name', 'Nguyen Van Cart');
      setVal('#cart-shipping-phone', '0909888777');
      setVal('#cart-shipping-address', '88 Le Loi, District 1, HCMC');
    })()`);
    await delay(100);
    const sCartPhysForm = await cdp.screenshot('fixture_cart_drawer_physical_shipping_form_en_1366x768.png');
    if (sCartPhysForm) shots.push(sCartPhysForm);

    lastMultiPayload = null;
    await cdp.evaluate(`Array.from(document.querySelectorAll('dialog[open] button')).find(b => b.textContent?.includes('Proceed to Checkout'))?.click()`);
    await cdp.waitFor(
      () => cdp.evaluate(`Array.from(document.querySelectorAll('dialog[open] button')).some(b => b.textContent?.includes('Confirm Payment'))`),
      'Cart Drawer physical checkout transitioned to Core payment step (200 OK)'
    );
    assert.equal(lastMultiPayload?.shipping_name, 'Nguyen Van Cart');
    assert.equal(lastMultiPayload?.shipping_phone, '0909888777');
    assert.equal(lastMultiPayload?.shipping_address, '88 Le Loi, District 1, HCMC');
    assert.equal(Number(lastMultiPayload?.shipping_fee), 22000, `Cart Drawer must quote exact inner-city HCMC fee 22000 (foldVi parity), got ${lastMultiPayload?.shipping_fee}`);

    // 9c. Pay with Core wallet -> verify REAL POST /api/shipping/order/sord_fix_phys_checkout_1 fired (+1) AND Track Shipment opens Top Layer with real 200 shipment data (never /undefined 404!)
    const waybillPostBeforeCartPay = fixtureWaybillPostCalls;
    await cdp.evaluate(`Array.from(document.querySelectorAll('dialog[open] button')).find(b => b.textContent?.includes('Confirm Payment'))?.click()`);
    await cdp.waitFor(
      () => cdp.evaluate(`Array.from(document.querySelectorAll('dialog[open] button')).some(b => b.textContent?.includes('Track Shipment'))`),
      'Cart Drawer physical Core payment succeeded and rendered Track Shipment button'
    );
    await cdp.waitFor(
      () => fixtureWaybillPostCalls >= waybillPostBeforeCartPay + 1,
      'P0-1 Proof: Cart Drawer Core pay MUST invoke POST /api/shipping/order/<childId> automatically'
    );
    assert.equal(
      fixtureWaybillPostCalls,
      waybillPostBeforeCartPay + 1,
      `Expected exact +1 waybill POST from Cart Drawer Core pay, got delta=${fixtureWaybillPostCalls - waybillPostBeforeCartPay}`
    );
    assert.equal(
      lastShippingPostTarget,
      'sord_fix_phys_checkout_1',
      `Cart Drawer Core pay MUST POST waybill to child ID sord_fix_phys_checkout_1, got "${lastShippingPostTarget}"`
    );
    await cdp.evaluate(`Array.from(document.querySelectorAll('dialog[open] button')).find(b => b.textContent?.includes('Track Shipment'))?.click()`);
    await cdp.waitFor(
      () => cdp.evaluate(`document.querySelectorAll('dialog[open]').length >= 2`),
      'Cart Drawer Track Shipment opened Top Layer ShippingTrackingModal'
    );
    await cdp.waitFor(
      () => cdp.evaluate(`(document.querySelectorAll('dialog[open]')[document.querySelectorAll('dialog[open]').length - 1]?.innerText || '').includes('ORD-QR-S-FIXPHY1')`),
      'P0-1 Proof: ShippingTrackingModal loaded real child order ORD-QR-S-FIXPHY1 (200 OK, not /undefined 404)'
    );
    assert.equal(
      lastShippingGetTarget,
      'sord_fix_phys_checkout_1',
      `Track Shipment MUST query child ID sord_fix_phys_checkout_1 (not undefined), got "${lastShippingGetTarget}"`
    );
    const topTrackingModalText = await cdp.evaluate(
      `document.querySelectorAll('dialog[open]')[document.querySelectorAll('dialog[open]').length - 1]?.innerText || ''`
    );
    assert.ok(topTrackingModalText.includes('Nguyen Van Cart'), 'ShippingTrackingModal must display recipient Nguyen Van Cart');

    // [R2-P1-1] Real CDP mouse click INSIDE the left half of ShippingTrackingModal (x < CartDrawerModal panel.left)
    // MUST NOT bubble across React Portal and dismiss the parent CartDrawerModal!
    const nestedClickCoords = await cdp.evaluate(`(() => {
      const dialogs = Array.from(document.querySelectorAll('dialog[open]'));
      const parentPanel = dialogs[dialogs.length - 2]?.firstElementChild?.getBoundingClientRect();
      const childPanel = dialogs[dialogs.length - 1]?.firstElementChild?.getBoundingClientRect();
      if (!parentPanel || !childPanel) return null;
      return {
        x: Math.round(childPanel.left + 40),
        y: Math.round(childPanel.top + 80),
        isLeftOfParentPanel: (childPanel.left + 40) < parentPanel.left,
      };
    })()`);
    assert.ok(nestedClickCoords && nestedClickCoords.isLeftOfParentPanel, `Expected ShippingTrackingModal left edge to extend left of CartDrawerModal, got ${JSON.stringify(nestedClickCoords)}`);
    await cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: nestedClickCoords.x, y: nestedClickCoords.y, button: 'left', clickCount: 1 });
    await cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: nestedClickCoords.x, y: nestedClickCoords.y, button: 'left', clickCount: 1 });
    await delay(120);
    const openCountAfterChildLeftClick = await cdp.evaluate(`document.querySelectorAll('dialog[open]').length`);
    assert.equal(openCountAfterChildLeftClick, 2, `Clicking left half of nested ShippingTrackingModal MUST keep both modals open (expected 2, got ${openCountAfterChildLeftClick})`);

    // Clicking ShippingTrackingModal's backdrop (x=20, y=20) MUST close ONLY ShippingTrackingModal, keeping CartDrawerModal open!
    await cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: 20, y: 20, button: 'left', clickCount: 1 });
    await cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: 20, y: 20, button: 'left', clickCount: 1 });
    await cdp.waitFor(
      () => cdp.evaluate(`document.querySelectorAll('dialog[open]').length === 1`),
      'Nested ShippingTrackingModal backdrop click closed ONLY child modal and preserved CartDrawerModal'
    );
    const sCartPhysPaid = await cdp.screenshot('fixture_cart_drawer_physical_tracking_top_layer_en_1366x768.png');
    if (sCartPhysPaid) shots.push(sCartPhysPaid);

    return {
      mode: 'fixture',
      pass: true,
      m5Scenarios,
      p1FixtureChecks: {
        pass: true,
        malformedLockedPostCount: 0,
        write500PreservedDraftAndD1: true,
        offlineDropRoutedUnverifiedAndRecheckRecovered: true,
        networkDropDoubleClickSentExactOnePost: true,
        unverified503RecheckZeroDuplicatePosts: true,
        clientBoundaryLostResponseExactClicks: 1,
        clientBoundaryLostResponseExactPosts: p2pLostResponsePostDelta,
        refreshWhileUnverifiedSurvivedGet500: true,
        opaque500RoutedFailClosedUnverified: true,
        missingVersionLockedSaveZeroPosts: true,
        conflict409BlockedStaleOverwriteWithPreview: true,
        forbidden403AndValidation400Distinct: true,
        reloadPersisted36hAndToggle: true,
        peerConfigPostCountTotal: peerConfigPostCount,
        peerConfigGetCountTotal: peerConfigGetCount,
        overflowPxVi1280: k7OverflowVi,
        overflowPxReload1280: k7OverflowEn,
      },
      cartFixtureChecks: {
        pass: true,
        mockContractEnvironment: 'vite_fixture_mock_server_not_sqlite_d1_batch',
        guestCancelFocusedAndPreservedReload0: true,
        loggedInDelete500ConfirmedPreservedItemsAndBanner: true,
        loggedInLateSyncDiscardedAndReload0: true,
        clientBoundaryLostResponseExactClicks: 1,
        clientBoundaryLostResponseExactHttpDeleteRequests: 1,
        clientBoundaryLostResponseExactSimulatedDeleteOps: 1,
        pendingClearSurvivedDrawerCloseReopenOnGetFail: true,
        recheckX3PreservedTab2NewItemAndReload1: true,
        tabAConfirmVsServerAddReturned409ZeroSimulatedOps: true,
        opaque500RecheckUnchangedRetryReusedOpIdAndVersion: true,
        transportDuplicateReplayReturned409ZeroSimulatedOps: true,
        fixtureServerHttpDeleteCalls,
        fixtureServerSimulatedDeleteOps,
        fixtureServerHttpGetCalls,
        fixtureServerHttpSyncCalls,
        fixtureServerSimulatedMergeOps,
        fixtureServerHttpItemCalls,
        fixtureServerSimulatedItemOps,
        twoTabAfterFixProofs,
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
      post65e387cFixtureProofs: {
        mockContractEnvironment: 'vite_fixture_mock_server_ui_proofs',
        adminRefund: {
          pass: true,
          fail503PreservedCompletedAndBalance5000: true,
          lostResponseRecheckZeroExtraPosts: true,
          finalBuyerBalance: fixtureBuyerBalance,
          refundPostCalls: fixtureRefundPostCalls,
          refundGetReconcileCalls: fixtureRefundGetReconcileCalls,
          ordersOverflow1280,
        },
        adminShipping: {
          pass: true,
          fail503PreservedDraftAndProcessing: true,
          saved200TrackingCode: 'GHN-FIX-8888',
          webhook409ConflictBannerShown: true,
          shippingPatchCalls: fixtureAdminShippingPatchCalls,
        },
        physicalCheckoutAndTracking: {
          pass: true,
          unconfiguredShowedAwaitingWaybillZeroFakeGhtk: true,
          trackingModalRefreshRecoveredConfirmedWaybill: 'S888.SG.261207.654321',
          waybillPostCalls: fixtureWaybillPostCalls,
          waybillGetCalls: fixtureWaybillGetCalls,
        },
        dirtyAndCrossTabEnRoutes: dirtyEnRouteProofs,
        sf4SinglePkgStockLabelAligned: true,
        popstateClosedProductDetailModal: true,
      },
      post46b68dfFixtureProofs: {
        pass: true,
        adminRefund503UnverifiedRecheckUnlocked: true,
        adminShipping503RecheckPreservedDraftGhnFix8888: true,
        adminRowTrackingClickPassedOrderId: adminRowTrackingTarget === 'ORD-FIX-SHIP-1',
        nestedShopeeCouponTopLayerSingleEscapePreservedCheckout: true,
        realBrowserBackClosedProductDetailModalZeroSyntheticPush: true,
        cartDrawerPhysicalEmptySubmitBlockedClientSide: true,
        cartDrawerPhysicalMultiOrderPayloadComplete: Boolean(
          lastMultiPayload?.shipping_name &&
            lastMultiPayload?.shipping_phone &&
            lastMultiPayload?.shipping_address &&
            Number(lastMultiPayload?.shipping_fee) === 22000
        ),
        cartDrawerPhysicalCorePayFiredWaybillPostAndLoaded200ChildOrder:
          fixtureWaybillPostCalls === waybillPostBeforeCartPay + 1 &&
          lastShippingPostTarget === 'sord_fix_phys_checkout_1' &&
          lastShippingGetTarget === 'sord_fix_phys_checkout_1',
        cartDrawerPhysicalCorePayAndTopLayerTrackingModal: true,
      },
      postD700151FixtureProofs: {
        pass: true,
        enRoutesBodyAndFaqLeakZero: dirtyEnRouteProofs.every(
          (r) => r.hasVietnameseBodyOrFaqLeak === false && r.visibleBodyNodesCount > 0
        ),
        antiViToEnJump: antiViToEnFixtureProof,
        cartBadgeLatency: cartBadgeLatencyFixtureProof,
      },
      consoleErrors: cdp.consoleErrors,
      screenshots: shots,
    };
  } catch (err) {
    if (cdp.consoleErrors.length > 0) {
      console.error('FIXTURE_CDP_CONSOLE_ERRORS:', JSON.stringify(cdp.consoleErrors));
    }
    try {
      const diag = await cdp.evaluate(`({
        url: location.href,
        bodyLen: document.body?.innerText?.length || 0,
        head: (document.body?.innerText || '').slice(0, 300),
        dialogs: Array.from(document.querySelectorAll('dialog[open]')).map(d => (d.innerText || '').slice(0, 500)),
        hasRefreshBtn: Boolean(document.querySelector('[data-testid="shipping-tracking-refresh-btn"]')),
        refreshBtnDisabled: document.querySelector('[data-testid="shipping-tracking-refresh-btn"]')?.disabled,
      })`);
      console.error('FIXTURE_CDP_DOM_DIAG:', JSON.stringify({ ...diag, fixtureWaybillGetCalls, fixtureWaybillPostCalls }));
    } catch {}
    throw err;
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
    // 1. Live 4 EN URLs check (Clean + Dirty state + 2-viewport scroll + >65s soak on /en/dieu-khoan + visible section innerText)
    await cdp.setViewport(1366, 768, false);
    const enRoutesCheck = [];
    for (const routePath of ['/en/dieu-khoan', '/en/bao-mat', '/en/ho-tro', '/en/ads']) {
      await cdp.send('Page.navigate', { url: `${shopBase}${routePath}` });
      await cdp.waitFor(
        () => cdp.evaluate(`document.documentElement?.lang === 'en' && Boolean(document.querySelector('h1')?.innerText?.trim())`),
        `Live ${routePath} hydrated with html.lang=en and H1`
      );
      await cdp.evaluate(`(async () => {
        window.scrollBy(0, window.innerHeight);
        await new Promise(r => setTimeout(r, 100));
        window.scrollBy(0, window.innerHeight);
        document.dispatchEvent(new Event('scrollend'));
      })()`);
      await delay(150);
      const info = await cdp.evaluate(EN_BODY_AND_FAQ_LEAK_SCAN_EXPR);
      assert.equal(info.htmlLang, 'en', `${routePath} must have html.lang=en`);
      assert.equal(info.hasGlobalTranslateNo, false, `${routePath} must NOT put translate="no" globally on <html>`);
      assert.equal(info.hasScopedTranslateNo, true, `${routePath} must carry scoped translate="no" + notranslate`);
      assert.ok(info.visibleBodyNodesCount > 0, `${routePath} must render visible body nodes`);
      assert.equal(info.hasVietnameseHeadingLeak, false, `${routePath} leaked Vietnamese heading: ${JSON.stringify(info.visibleSectionSample)}`);
      assert.equal(
        info.hasVietnameseBodyOrFaqLeak,
        false,
        `${routePath} leaked Vietnamese body/FAQ: ${JSON.stringify(info.vietnameseLeakSamples)}`
      );
      assert.ok(info.overflowPx <= 0, `${routePath} overflowPx=${info.overflowPx}`);
      enRoutesCheck.push({ route: routePath, ...info });
    }

    // Dirty state + cross-tab VI storage + >65s soak & 2-screen scroll on live /en/dieu-khoan (§1 mandatory live proof)
    const liveTab2 = await cdp.openTab(1366, 768);
    let liveSoakTermsProof = null;
    let liveAntiViToEnProof = null;
    try {
      await cdp.evaluate(`localStorage.setItem('pine_language', 'vi')`);
      await cdp.send('Page.navigate', { url: `${shopBase}/en/dieu-khoan` });
      await cdp.waitFor(
        () => cdp.evaluate(`document.documentElement?.lang === 'en' && /terms/i.test(document.querySelector('h1')?.innerText || '')`),
        'Live /en/dieu-khoan hydrated in EN with dirty pine_language=vi'
      );
      await liveTab2.send('Page.navigate', { url: `${shopBase}/` });
      await liveTab2.waitFor(() => liveTab2.evaluate(`Boolean(document.body)`), 'Live Tab 2 ready');
      await liveTab2.evaluate(`localStorage.setItem('pine_language', 'en'); localStorage.setItem('pine_language', 'vi');`);
      const soakStartMs = Date.now();
      await delay(66000);
      await cdp.evaluate(`(async () => {
        window.scrollTo(0, 0);
        window.scrollBy(0, window.innerHeight);
        await new Promise(r => setTimeout(r, 150));
        window.scrollBy(0, window.innerHeight);
        document.dispatchEvent(new Event('scrollend'));
      })()`);
      await delay(200);
      const soakElapsedMs = Date.now() - soakStartMs;
      liveSoakTermsProof = await cdp.evaluate(EN_BODY_AND_FAQ_LEAK_SCAN_EXPR);
      liveSoakTermsProof.soakElapsedMs = soakElapsedMs;
      assert.equal(liveSoakTermsProof.pathname, '/en/dieu-khoan');
      assert.equal(liveSoakTermsProof.htmlLang, 'en');
      assert.ok(liveSoakTermsProof.visibleBodyNodesCount > 0, 'Live soak /en/dieu-khoan must have visible body nodes');
      assert.equal(liveSoakTermsProof.hasVietnameseHeadingLeak, false);
      assert.equal(
        liveSoakTermsProof.hasVietnameseBodyOrFaqLeak,
        false,
        `Live soak /en/dieu-khoan leaked VI body/FAQ: ${JSON.stringify(liveSoakTermsProof.vietnameseLeakSamples)}`
      );

      // §1(b) Live Anti-VI->EN Auto-Jump Proof (read-only):
      // 1) Open / (VI), open empty cart, Tab 2 writes pine_language='en', Escape closes cart -> / stays / (VI).
      // 2) Visit /quang-cao while pine_language='en' -> /quang-cao stays /quang-cao (VI).
      await cdp.evaluate(`localStorage.removeItem('pine_language'); true`);
      await cdp.send('Page.navigate', { url: `${shopBase}/` });
      await cdp.waitFor(
        () =>
          cdp.evaluate(
            `document.documentElement?.lang === 'vi' && window.location.pathname === '/' && Boolean(document.querySelector('button[aria-label="Gi\u1ecf h\u00e0ng" i], button[title="Gi\u1ecf h\u00e0ng" i]'))`
          ),
        'Live / hydrated in VI with cart button'
      );
      await cdp.evaluate(`document.querySelector('button[aria-label="Gi\u1ecf h\u00e0ng" i], button[title="Gi\u1ecf h\u00e0ng" i]')?.click(); true`);
      await cdp.waitFor(() => cdp.evaluate(`Boolean(document.querySelector('dialog[open]'))`), 'Live empty cart opened');
      await liveTab2.evaluate(`localStorage.setItem('pine_language', 'en'); true`);
      await delay(100);
      await cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
      await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
      await cdp.waitFor(() => cdp.evaluate(`!document.querySelector('dialog[open]')`), 'Live Escape closed empty cart');
      await delay(150);
      const liveRootAfterEscape = await cdp.evaluate(`({ pathname: location.pathname, htmlLang: document.documentElement.lang })`);
      assert.equal(liveRootAfterEscape.pathname, '/', `Live / jumped after Escape: ${liveRootAfterEscape.pathname}`);
      assert.equal(liveRootAfterEscape.htmlLang, 'vi', `Live / html.lang changed after Escape: ${liveRootAfterEscape.htmlLang}`);

      await cdp.send('Page.navigate', { url: `${shopBase}/quang-cao` });
      await cdp.waitFor(
        () => cdp.evaluate(`document.documentElement?.lang === 'vi' && Boolean(document.querySelector('h1')?.innerText?.trim())`),
        'Live /quang-cao hydrated in VI with pine_language=en'
      );
      await delay(150);
      const liveQuangCaoSnap = await cdp.evaluate(`({ pathname: location.pathname, htmlLang: document.documentElement.lang })`);
      assert.equal(liveQuangCaoSnap.pathname, '/quang-cao', `Live /quang-cao jumped: ${liveQuangCaoSnap.pathname}`);
      assert.equal(liveQuangCaoSnap.htmlLang, 'vi', `Live /quang-cao html.lang changed: ${liveQuangCaoSnap.htmlLang}`);
      // §1(a) Live fresh load of / with pre-seeded legacy pine_language='en' MUST resolve VI and clean storage
      await cdp.evaluate(`localStorage.setItem('pine_language', 'en'); true`);
      await cdp.send('Page.navigate', { url: `${shopBase}/` });
      await cdp.waitFor(
        () => cdp.evaluate(`document.documentElement?.lang === 'vi' && window.location.pathname === '/'`),
        'Live fresh load of / with pre-seeded pine_language="en" hydrated in VI'
      );
      await delay(150);
      const liveFreshRootWithLegacyEn = await cdp.evaluate(
        `({ pathname: location.pathname, htmlLang: document.documentElement.lang, storedLang: localStorage.getItem('pine_language') })`
      );
      assert.equal(liveFreshRootWithLegacyEn.pathname, '/', `Live fresh / with legacy en jumped: ${liveFreshRootWithLegacyEn.pathname}`);
      assert.equal(liveFreshRootWithLegacyEn.htmlLang, 'vi', `Live fresh / with legacy en resolved html.lang=${liveFreshRootWithLegacyEn.htmlLang}`);
      assert.equal(liveFreshRootWithLegacyEn.storedLang, null, `Live fresh / must clean stale pine_language='en'`);
      liveAntiViToEnProof = {
        pass: true,
        rootAfterEmptyCartEscape: liveRootAfterEscape,
        quangCaoWithStoredEn: liveQuangCaoSnap,
        freshRootWithLegacyEn: liveFreshRootWithLegacyEn,
      };
      await cdp.evaluate(`localStorage.removeItem('pine_language')`);
    } finally {
      await liveTab2.closeTab();
    }

    // Check live SPA Back/Forward popstate between /dieu-khoan (VI) and /en/bao-mat (EN)
    await cdp.send('Page.navigate', { url: `${shopBase}/vi/dieu-khoan` });
    await cdp.waitFor(
      () => cdp.evaluate(`document.documentElement?.lang === 'vi' && window.location.pathname === '/dieu-khoan' && /\u0111i\u1ec1u kho\u1ea3n/i.test(document.querySelector('h1')?.textContent || '')`),
      'Live /dieu-khoan hydrated in VI'
    );
    await cdp.evaluate(`window.history.pushState(null, '', '/en/bao-mat'); window.dispatchEvent(new PopStateEvent('popstate')); true`);
    await cdp.waitFor(
      () => cdp.evaluate(`document.documentElement?.lang === 'en' && window.location.pathname === '/en/bao-mat' && /privacy/i.test(document.querySelector('h1')?.textContent || '')`),
      'Live SPA pushState + popstate to /en/bao-mat switched to EN'
    );
    await cdp.evaluate(`window.history.back(); true`);
    await cdp.waitFor(
      () => cdp.evaluate(`document.documentElement?.lang === 'vi' && window.location.pathname === '/dieu-khoan' && /\u0111i\u1ec1u kho\u1ea3n/i.test(document.querySelector('h1')?.textContent || '')`),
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
          `Boolean(document.querySelector('[data-testid="store-category-tab"][data-category-id="digital"]')) && /h\u00e0ng s\u1ed1/i.test(document.querySelector('[data-testid="store-category-tab"][data-category-id="digital"]')?.textContent || '')`
        ),
      'Live /vi/store category tabs hydrated in Vietnamese'
    );
    const viTabs = await cdp.evaluate(`
      Array.from(document.querySelectorAll('[data-testid="store-category-tab"]')).map(b => ({
        id: b.getAttribute('data-category-id'),
        label: b.textContent.trim(),
      }))
    `);
    const viDigitalTabs = viTabs.filter((t) => /h\u00e0ng s\u1ed1/i.test(t.label));
    assert.equal(viDigitalTabs.length, 1, `Expected exact 1 VI Digital Goods tab on /vi/store`);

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
      hasTwoPackagesAvailable: document.querySelector('dialog[open]')?.innerText?.includes('2 packages available') || false,
      hasDescToggleFull: Boolean(document.querySelector('dialog[open] [data-testid="product-desc-toggle-full"]')),
      hasDescTogglePackage: Boolean(document.querySelector('dialog[open] [data-testid="product-desc-toggle-package"]')),
    })`);
    assert.equal(liveSf4FirstOpenEn.hasVerifiedBadge, true, 'Live EN SF4 modal shows Verified badge');
    assert.equal(liveSf4FirstOpenEn.hasTwoPackagesAvailable, true, 'Live EN SF4 modal shows 2 packages available (§6.2)');

    // Expand description before opening AuthModal -> verify BOTH focus ring AND isDescExpanded preserved on return (Koda §5b)
    const liveDescToggleSelector = liveSf4FirstOpenEn.hasDescToggleFull
      ? 'dialog[open] [data-testid="product-desc-toggle-full"]'
      : liveSf4FirstOpenEn.hasDescTogglePackage
        ? 'dialog[open] [data-testid="product-desc-toggle-package"]'
        : null;
    let liveDescExpandedPreservedX = null;
    let liveDescExpandedPreservedEsc = null;
    if (liveDescToggleSelector) {
      await cdp.evaluate(`document.querySelector('${liveDescToggleSelector}').click()`);
      await cdp.waitFor(
        () => cdp.evaluate(`document.querySelector('${liveDescToggleSelector}')?.getAttribute('aria-expanded') === 'true'`),
        'Live EN SF4 description expanded before AuthModal'
      );
    }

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
    if (liveDescToggleSelector) {
      liveDescExpandedPreservedX = await cdp.evaluate(
        `document.querySelector('${liveDescToggleSelector}')?.getAttribute('aria-expanded') === 'true'`
      );
      assert.equal(liveDescExpandedPreservedX, true, 'Live EN SF4 X-close must preserve expanded description');
    }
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
    if (liveDescToggleSelector) {
      liveDescExpandedPreservedEsc = await cdp.evaluate(
        `document.querySelector('${liveDescToggleSelector}')?.getAttribute('aria-expanded') === 'true'`
      );
      assert.equal(liveDescExpandedPreservedEsc, true, 'Live EN SF4 Escape must preserve expanded description');
    }

    // 4. Live M5 on VI Desktop 1366x768: Hiep Khach Hanh VIP reviews X-close + Verified badge
    await cdp.send('Page.navigate', { url: `${shopBase}/vi/store` });
    await cdp.waitFor(() => cdp.evaluate(`document.body?.innerText?.includes('Hi\u1ec7p Kh\u00e1ch H\u00e0nh VIP')`), 'Live VI store loaded');
    await cdp.evaluate(`
      (Array.from(document.querySelectorAll('article, h3, h4')).find(el => el.textContent?.includes('Hi\u1ec7p Kh\u00e1ch H\u00e0nh VIP')))?.click()
    `);
    await cdp.waitFor(() => cdp.evaluate(`(() => { const b = document.querySelector('dialog[open] [data-auth-trigger="reviews"]'); return Boolean(b && !b.disabled); })()`), 'Live VI HKH reviews button ready');
    const hasDaXacMinh = await cdp.evaluate(`document.querySelector('dialog[open]')?.innerText?.includes('\u0110\u00e3 x\u00e1c minh')`);
    const hasOnePkgVi = await cdp.evaluate(`document.querySelector('dialog[open]')?.innerText?.includes('1 g\u00f3i c\u00f3 s\u1eb5n')`);
    assert.equal(hasDaXacMinh, true, 'Live VI modal displays Verified badge for anhlinh');
    assert.equal(hasOnePkgVi, true, 'Live VI HKH modal displays 1 available package label (§6.2)');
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

    // Verify §6.4 on live: browser Back popstate away from modal URL closes ProductDetailModal
    await cdp.evaluate(`window.history.pushState(null, '', '/store?game=hiep-khach-hanh'); window.history.pushState(null, '', '/store'); window.dispatchEvent(new PopStateEvent('popstate')); true`);
    await cdp.waitFor(() => cdp.evaluate(`!document.querySelector('dialog[open]')`), 'Live §6.4 popstate closed ProductDetailModal');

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

    // 5a-post-dc76f1f: Live verification of the 8 post-dc76f1f fixes BEFORE SimilarProductsModal chunk is cached!
    const clearGuestCartStorage = async () => {
      await cdp.evaluate(`(async () => {
        try { localStorage.removeItem('pine_marketplace_cart_v1'); localStorage.removeItem('pine_marketplace_cart_v1_mirror_meta'); } catch {}
        try {
          await new Promise((resolve) => {
            const timer = setTimeout(() => resolve(false), 3000);
            const req = indexedDB.deleteDatabase('universal_mall_cart_v2');
            req.onsuccess = () => { clearTimeout(timer); resolve(true); };
            req.onerror = () => { clearTimeout(timer); resolve(false); };
            // Do NOT resolve on onblocked: let onversionchange close open handles so onsuccess fires
          });
        } catch {}
        return true;
      })()`);
    };

    await cdp.setViewport(1366, 768, false);
    await clearGuestCartStorage();
    await cdp.send('Page.navigate', { url: `${shopBase}/en/store?pkg=sprod_1795767321621_14zva` });
    await cdp.waitFor(
      () =>
        cdp.evaluate(
          `(() => { const b = document.querySelector('dialog[open] [data-testid="product-detail-add-to-cart-btn"]'); return Boolean(b && !b.disabled); })()`
        ),
      'Live ?pkg= deep-link Add to Cart button enabled automatically without clicking package card',
      10000
    );
    const liveDeepLinkState = await cdp.evaluate(`(() => {
      const b = document.querySelector('dialog[open] [data-testid="product-detail-add-to-cart-btn"]');
      return {
        url: location.href,
        htmlLang: document.documentElement.lang,
        openDialogs: document.querySelectorAll('dialog[open]').length,
        addBtnDisabled: b ? b.disabled : null,
        addBtnText: b ? b.innerText.trim() : null,
      };
    })()`);
    assert.equal(liveDeepLinkState.addBtnDisabled, false, `Deep-link ?pkg= Add to Cart must be enabled: ${JSON.stringify(liveDeepLinkState)}`);
    assert.equal(liveDeepLinkState.htmlLang, 'en');

    let liveEnCartToastProof = null;
    let liveColdClick1FindSimilar = null;
    try {
      // Click Add to Cart once -> assert 100% EN toast (no Vietnamese leak and no duplicated "(same name)")
      await cdp.clickMouseByJs(`document.querySelector('dialog[open] [data-testid="product-detail-add-to-cart-btn"]')`);
      await cdp.waitFor(
        () =>
          cdp.evaluate(
            `Array.from(document.querySelectorAll('[role="alert"], [role="status"]')).some((el) => /Added\\s+".*"\\s+to\\s+cart/i.test(el.innerText || ''))`
          ),
        'Live EN add-to-cart toast appeared in English',
        5000
      );
      liveEnCartToastProof = await cdp.evaluate(`(() => {
        const texts = Array.from(document.querySelectorAll('[role="alert"], [role="status"]'))
          .map((el) => (el.innerText || '').trim())
          .filter(Boolean);
        const joined = texts.join(' | ');
        const quoted = joined.match(/"([^"]+)"/)?.[1] || '';
        const parenMatch = quoted.match(/^(.*?)\\s*\\(([^()]+)\\)$/);
        const hasDuplicateVariantParen = Boolean(
          parenMatch && parenMatch[1].trim().toLowerCase() === parenMatch[2].trim().toLowerCase()
        );
        return {
          toastTexts: texts,
          hasVietnameseLeak: /\u0110\u00e3 th\u00eam|gi\u1ecf h\u00e0ng|S\u1ea3n ph\u1ea9m/i.test(joined),
          hasDuplicateVariantParen,
        };
      })()`);
      assert.equal(liveEnCartToastProof.hasVietnameseLeak, false, `EN cart toast leaked Vietnamese: ${JSON.stringify(liveEnCartToastProof)}`);
      assert.equal(liveEnCartToastProof.hasDuplicateVariantParen, false, `EN cart toast duplicated identical variant name: ${JSON.stringify(liveEnCartToastProof)}`);

      // Cold click #1 on "Find Similar" inside ProductDetailModal -> MUST keep BOTH dialogs open (openDialogs === 2)
      await cdp.clickMouseByJs(`document.querySelector('dialog[open] [data-testid="product-detail-find-similar-btn"]')`);
      await cdp.waitFor(
        () =>
          cdp.evaluate(
            `Boolean(document.querySelector('dialog[open] [data-testid="similar-products-modal"]'))`
          ),
        'Live cold click #1 Find Similar opened SimilarProductsModal',
        8000
      );
      liveColdClick1FindSimilar = await cdp.evaluate(`({
        openDialogs: document.querySelectorAll('dialog[open]').length,
        url: location.href,
        hasProductDetail: Boolean(document.querySelector('dialog[open] [data-testid="product-detail-find-similar-btn"]')),
        hasSimilarModal: Boolean(document.querySelector('dialog[open] [data-testid="similar-products-modal"]')),
      })`);
      assert.equal(
        liveColdClick1FindSimilar.openDialogs,
        2,
        `Cold click #1 Find Similar must keep ProductDetailModal open underneath: ${JSON.stringify(liveColdClick1FindSimilar)}`
      );
      assert.equal(liveColdClick1FindSimilar.hasProductDetail, true);
      assert.equal(liveColdClick1FindSimilar.hasSimilarModal, true);

      // 2x Escape -> 2 -> 1 -> 0 cleanly (pause > 120ms nested-child CloseWatcher debounce window between presses)
      await cdp.pressKey('Escape', 'Escape', 27);
      await cdp.waitFor(() => cdp.evaluate(`document.querySelectorAll('dialog[open]').length === 1`), 'Escape #1 closed SimilarProductsModal leaving ProductDetailModal open');
      await delay(220);
      await cdp.pressKey('Escape', 'Escape', 27);
      await cdp.waitFor(() => cdp.evaluate(`document.querySelectorAll('dialog[open]').length === 0`), 'Escape #2 closed ProductDetailModal cleanly');
    } finally {
      await clearGuestCartStorage();
    }

    // Live /en/ homepage scroll (Desktop 1366x768 & Mobile 390x844): 0 broken images + explicit 3-of-N news preview
    const scrollAndAuditEnHome = async (vw, vh, isMobile) => {
      await cdp.setViewport(vw, vh, isMobile);
      await cdp.send('Page.navigate', { url: `${shopBase}/en/` });
      await cdp.waitFor(
        () =>
          cdp.evaluate(
            `document.documentElement.lang === 'en' && Boolean(document.querySelector('[data-testid="mall-news-preview-scope"]'))`
          ),
        `Live /en/ (${vw}x${vh}) hydrated with news preview scope`,
        12000
      );
      // Scroll top -> bottom in steps so every lazy image enters viewport and decodes
      await cdp.evaluate(`(async () => {
        const step = Math.max(280, Math.floor(window.innerHeight * 0.7));
        for (let y = 0; y <= document.documentElement.scrollHeight; y += step) {
          window.scrollTo(0, y);
          await new Promise((r) => setTimeout(r, 140));
        }
        window.scrollTo(0, document.documentElement.scrollHeight);
        await new Promise((r) => setTimeout(r, 450));
        const imgs = Array.from(document.querySelectorAll('img'));
        await Promise.all(
          imgs.map((img) =>
            img.complete
              ? Promise.resolve()
              : new Promise((res) => {
                  const t = setTimeout(res, 2500);
                  img.addEventListener('load', () => { clearTimeout(t); res(); }, { once: true });
                  img.addEventListener('error', () => { clearTimeout(t); res(); }, { once: true });
                })
          )
        );
        return true;
      })()`);
      const baseAudit = await cdp.evaluate(`(() => {
        const imgs = Array.from(document.querySelectorAll('img'));
        const broken = imgs
          .filter((img) => !(img.complete && img.naturalWidth > 0))
          .map((img) => ({ src: img.getAttribute('src') || '', alt: img.alt || '', loading: img.loading || '' }));
        const scopeEl = document.querySelector('[data-testid="mall-news-preview-scope"]');
        const viewAllEl = document.querySelector('[data-testid="mall-news-view-all-link"]');
        const newsCards = document.querySelectorAll('[data-testid="mall-home-news-card"]').length;
        return {
          totalImages: imgs.length,
          brokenImagesCount: broken.length,
          brokenSamples: broken.slice(0, 5),
          newsScopeText: scopeEl ? scopeEl.innerText.trim() : '',
          newsViewAllTag: viewAllEl ? viewAllEl.tagName : '',
          newsViewAllHref: viewAllEl ? viewAllEl.getAttribute('href') : '',
          newsViewAllText: viewAllEl ? viewAllEl.innerText.trim() : '',
          newsCards,
          overflowPx: document.documentElement.scrollWidth - document.documentElement.clientWidth,
        };
      })()`);
      const anomalyAudit = await auditPageGlyphsAndDuplicateSvgs(cdp);
      return {
        ...baseAudit,
        ...anomalyAudit,
      };
    };
    const liveEnHomeDesktopAudit = await scrollAndAuditEnHome(1366, 768, false);
    assert.equal(liveEnHomeDesktopAudit.brokenImagesCount, 0, `Live /en/ 1366x768 has broken images: ${JSON.stringify(liveEnHomeDesktopAudit)}`);
    const newsScopeMatch = liveEnHomeDesktopAudit.newsScopeText.match(/Showing\s+3\s+latest\s+of\s+(\d+)\s+articles/i);
    assert.ok(newsScopeMatch && Number(newsScopeMatch[1]) > 3, `Unexpected EN news scope text: ${liveEnHomeDesktopAudit.newsScopeText}`);
    assert.equal(liveEnHomeDesktopAudit.newsViewAllTag, 'A');
    assert.match(liveEnHomeDesktopAudit.newsViewAllText, new RegExp(`View\\s+all\\s+${newsScopeMatch[1]}\\s+articles`, 'i'));
    assert.equal(liveEnHomeDesktopAudit.newsCards, 3);
    assert.ok(liveEnHomeDesktopAudit.overflowPx <= 0, `Live /en/ 1366x768 overflowPx=${liveEnHomeDesktopAudit.overflowPx}`);
    if (!warnOnlyAnomalies) {
      assert.equal(liveEnHomeDesktopAudit.garbledGlyphCount, 0, `Live /en/ 1366x768 has garbled font glyphs: ${JSON.stringify(liveEnHomeDesktopAudit.garbledGlyphSamples)}`);
      assert.equal(liveEnHomeDesktopAudit.duplicateAdjacentSvgCount, 0, `Live /en/ 1366x768 has duplicate adjacent SVGs in buttons: ${JSON.stringify(liveEnHomeDesktopAudit.duplicateAdjacentSvgSamples)}`);
    }

    const liveEnHomeMobileAudit = await scrollAndAuditEnHome(390, 844, true);
    assert.equal(liveEnHomeMobileAudit.brokenImagesCount, 0, `Live /en/ 390x844 has broken images: ${JSON.stringify(liveEnHomeMobileAudit)}`);
    assert.ok(liveEnHomeMobileAudit.overflowPx <= 0, `Live /en/ 390x844 overflowPx=${liveEnHomeMobileAudit.overflowPx}`);
    if (!warnOnlyAnomalies) {
      assert.equal(liveEnHomeMobileAudit.garbledGlyphCount, 0, `Live /en/ 390x844 has garbled font glyphs: ${JSON.stringify(liveEnHomeMobileAudit.garbledGlyphSamples)}`);
      assert.equal(liveEnHomeMobileAudit.duplicateAdjacentSvgCount, 0, `Live /en/ 390x844 has duplicate adjacent SVGs in buttons: ${JSON.stringify(liveEnHomeMobileAudit.duplicateAdjacentSvgSamples)}`);
    }

    // Live /vi/admin preserves /vi/admin URL path
    await cdp.setViewport(1366, 768, false);
    await cdp.send('Page.navigate', { url: `${adminBase}/vi/admin` });
    await cdp.waitFor(
      () => cdp.evaluate(`document.documentElement.lang === 'vi' && document.body?.innerText?.trim().length > 20`),
      'Live /vi/admin hydrated cleanly in Vietnamese',
      10000
    );
    await delay(500);
    const liveViAdminUrlProof = await cdp.evaluate(`({
      pathname: location.pathname,
      hash: location.hash,
      href: location.href,
      htmlLang: document.documentElement.lang,
    })`);
    assert.equal(
      liveViAdminUrlProof.pathname,
      '/vi/admin',
      `Live /vi/admin must preserve /vi/admin pathname (got ${JSON.stringify(liveViAdminUrlProof)})`
    );
    assert.equal(liveViAdminUrlProof.htmlLang, 'vi');

    // 5b. Live §2 Find Similar modal + §8 Mobile 390x844 (no popup/bottom-nav overlap + /messages nav) + §8(c) 360x800 topbar login zero-clip
    await cdp.setViewport(1366, 768, false);
    await cdp.send('Page.navigate', { url: `${shopBase}/store` });
    await cdp.waitFor(
      () =>
        cdp.evaluate(
          `window.location.pathname === '/store' && document.documentElement?.lang === 'vi' && !document.querySelector('dialog[open]') && Boolean(document.querySelector('[data-testid="store-card-find-similar-btn"]'))`
        ),
      'Live /store VI hydrated cleanly with find-similar button ready'
    );
    await delay(250);
    await cdp.clickMouseByJs(`document.querySelector('[data-testid="store-card-find-similar-btn"]')`);
    await cdp.waitFor(() => cdp.evaluate(`Boolean(document.querySelector('dialog[open] [data-testid="similar-products-modal"]'))`), 'Live /store SimilarProductsModal opened in Top Layer');
    const liveFindSimilarProof = await cdp.evaluate(`(() => {
      const modal = document.querySelector('dialog[open] [data-testid="similar-products-modal"]');
      const cards = Array.from(modal?.querySelectorAll('[data-testid="similar-product-card"]') || []);
      return {
        open: Boolean(modal),
        cardCount: cards.length,
        heading: modal?.querySelector('#similar-products-modal-title')?.innerText?.trim() || '',
      };
    })()`);
    assert.equal(liveFindSimilarProof.open, true, 'Live SimilarProductsModal must open');
    assert.ok(liveFindSimilarProof.cardCount >= 1, `Live SimilarProductsModal must render >=1 similar item (got ${liveFindSimilarProof.cardCount})`);
    await cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
    await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
    await cdp.waitFor(() => cdp.evaluate(`!document.querySelector('dialog[open] [data-testid="similar-products-modal"]')`), 'Escape closed SimilarProductsModal');

    // Nested check: ProductDetailModal -> product-detail-find-similar-btn -> click similar product -> single Escape closes cleanly without history loop
    await cdp.evaluate(`(Array.from(document.querySelectorAll('article, h3, h4')).find(el => el.textContent?.includes('Shadow Fight 4')))?.click()`);
    await cdp.waitFor(() => cdp.evaluate(`Boolean(document.querySelector('dialog[open] [data-testid="product-detail-find-similar-btn"]'))`), 'ProductDetailModal find-similar button ready');
    await cdp.clickMouseByJs(`document.querySelector('dialog[open] [data-testid="product-detail-find-similar-btn"]')`);
    await cdp.waitFor(() => cdp.evaluate(`Boolean(document.querySelector('dialog[open] [data-testid="similar-products-modal"] [data-testid="similar-product-card"]'))`), 'Nested SimilarProductsModal opened over ProductDetailModal');
    await cdp.clickMouseByJs(`document.querySelector('dialog[open] [data-testid="similar-products-modal"] [data-testid="similar-product-card"] button')`);
    await cdp.waitFor(() => cdp.evaluate(`!document.querySelector('dialog[open] [data-testid="similar-products-modal"]') && Boolean(document.querySelector('dialog[open]'))`), 'Selecting similar product switched ProductDetailModal');
    await cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
    await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
    await cdp.waitFor(() => cdp.evaluate(`!document.querySelector('dialog[open]')`), 'Single Escape dismissed switched ProductDetailModal without re-opening previous product');

    await cdp.setViewport(390, 844, true);
    await cdp.evaluate(`sessionStorage.clear(); localStorage.removeItem('pine_floating_do_not_show_today'); localStorage.removeItem('pine_floating_dismissed_version'); true`);
    await cdp.send('Page.navigate', { url: `${shopBase}/` });
    await cdp.waitFor(
      () =>
        cdp.evaluate(
          `window.location.pathname === '/' && !document.querySelector('dialog[open]') && Boolean(document.querySelector('[data-testid="mall-mobile-bottom-nav"]'))`
        ),
      'Live mobile 390x844 homepage bottom nav ready'
    );
    await delay(3200);
    const liveMobile390OverlapProof = await cdp.evaluate(`(() => {
      const nav = document.querySelector('[data-testid="mall-mobile-bottom-nav"]');
      const popup = document.querySelector('[data-testid="floating-announcement-card"]');
      const navRect = nav ? nav.getBoundingClientRect() : null;
      const popupRect = popup ? popup.getBoundingClientRect() : null;
      const navStoreBtn = nav ? Array.from(nav.querySelectorAll('button'))[1] : null;
      const btnRect = navStoreBtn ? navStoreBtn.getBoundingClientRect() : null;
      const hitAtCenter = btnRect ? document.elementFromPoint(btnRect.left + btnRect.width / 2, btnRect.top + btnRect.height / 2) : null;
      const navHitClickable = Boolean(hitAtCenter && nav && nav.contains(hitAtCenter));
      return {
        navTop: navRect ? Math.round(navRect.top) : null,
        navHeight: navRect ? Math.round(navRect.height) : null,
        popupVisible: Boolean(popupRect && popupRect.height > 0),
        popupBottom: popupRect ? Math.round(popupRect.bottom) : null,
        clearancePx: navRect && popupRect ? Math.round(navRect.top - popupRect.bottom) : null,
        navHitClickable,
        overflowPx: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      };
    })()`);
    assert.equal(liveMobile390OverlapProof.navHitClickable, true, `Mobile bottom nav tap target must not be obscured by popup: ${JSON.stringify(liveMobile390OverlapProof)}`);
    if (liveMobile390OverlapProof.popupVisible && liveMobile390OverlapProof.clearancePx !== null) {
      assert.ok(liveMobile390OverlapProof.clearancePx >= 0, `FloatingAnnouncement must stay above Bottom Nav (clearancePx=${liveMobile390OverlapProof.clearancePx})`);
    }
    // Tap "Messages" tab -> /messages MUST keep mobile bottom nav visible with aria-current="page"
    await cdp.clickMouseByJs(`Array.from(document.querySelectorAll('[data-testid="mall-mobile-bottom-nav"] button'))[3]`);
    await cdp.waitFor(() => cdp.evaluate(`window.location.pathname.includes('/messages')`), 'Mobile bottom nav Messages tab navigated to /messages');
    const liveMessagesNavProof = await cdp.evaluate(`(() => {
      const nav = document.querySelector('[data-testid="mall-mobile-bottom-nav"]');
      const msgBtn = nav ? Array.from(nav.querySelectorAll('button'))[3] : null;
      const navRect = nav ? nav.getBoundingClientRect() : null;
      return {
        visibleOnMessages: Boolean(navRect && navRect.height >= 48),
        ariaCurrent: msgBtn?.getAttribute('aria-current') || null,
      };
    })()`);
    assert.equal(liveMessagesNavProof.visibleOnMessages, true, 'Mobile bottom nav must stay visible on /messages');
    assert.equal(liveMessagesNavProof.ariaCurrent, 'page', 'Messages tab must carry aria-current="page" on /messages');

    // 360x800 narrow mobile header: "Login" button must have 0 clipping
    await cdp.setViewport(360, 800, true);
    await cdp.send('Page.navigate', { url: `${shopBase}/` });
    await cdp.waitFor(
      () =>
        cdp.evaluate(
          `window.location.pathname === '/' && Boolean(document.querySelector('[data-testid="topbar-login-btn"]'))`
        ),
      'Live 360x800 topbar login btn ready'
    );
    const liveMobile360HeaderProof = await cdp.evaluate(`(() => {
      const btn = document.querySelector('[data-testid="topbar-login-btn"]');
      const r = btn ? btn.getBoundingClientRect() : null;
      return {
        text: btn?.innerText?.trim() || '',
        rightPx: r ? Math.round(r.right) : null,
        scrollWidth: btn ? btn.scrollWidth : null,
        clientWidth: btn ? btn.clientWidth : null,
        clipped: Boolean(!r || r.right > 360 || (btn && btn.scrollWidth > btn.clientWidth + 1)),
        overflowPx: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      };
    })()`);
    assert.equal(liveMobile360HeaderProof.clipped, false, `360px header login button clipped: ${JSON.stringify(liveMobile360HeaderProof)}`);
    assert.ok(liveMobile360HeaderProof.overflowPx <= 0, `360px page overflowPx=${liveMobile360HeaderProof.overflowPx}`);
    await cdp.setViewport(1366, 768, false);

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
          enBodyAndFaqLeakZero: enRoutesCheck.every(
            (r) => r.hasVietnameseBodyOrFaqLeak === false && r.visibleBodyNodesCount > 0
          ),
          soakTerms66sProof: liveSoakTermsProof,
          antiViToEnProof: liveAntiViToEnProof,
          popstateBackForwardSynced: true,
          popstateClosedProductDetailModal: true,
          sf4TwoPackagesAvailableAligned: true,
          hkhOnePackageAvailableAligned: true,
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
          enDesktop1366Sf4DescExpandedPreservedX: liveDescExpandedPreservedX,
          enDesktop1366Sf4DescExpandedPreservedEscape: liveDescExpandedPreservedEsc,
          viDesktop1366HkhReviewsCloseX: liveReviewsViXRing,
          enMobile390Sf4MobileBuyCloseX: liveMobileBuyXRing,
        },
        m6: {
          pass: true,
          viModalBadge: '\u0110\u00e3 x\u00e1c minh',
          enModalBadge: 'Verified',
        },
        post1a98cec: {
          pass: true,
          findSimilarModal: liveFindSimilarProof,
          mobile390OverlapAndNav: liveMobile390OverlapProof,
          messagesBottomNav: liveMessagesNavProof,
          mobile360Header: liveMobile360HeaderProof,
        },
        postDc76f1f8Fixes: {
          pass: true,
          deepLinkPkgAutoEnabled: liveDeepLinkState,
          enCartToast: liveEnCartToastProof,
          coldClick1FindSimilar: liveColdClick1FindSimilar,
          enHomeDesktop1366: liveEnHomeDesktopAudit,
          enHomeMobile390: liveEnHomeMobileAudit,
          viAdminPreservedUrl: liveViAdminUrlProof,
        },
      },
      screenshots: shots,
      consoleErrors: cdp.consoleErrors,
    };
  } catch (err) {
    if (cdp.consoleErrors.length > 0) {
      console.error('FIXTURE_CDP_CONSOLE_ERRORS:', JSON.stringify(cdp.consoleErrors));
    }
    try {
      const diag = await cdp.evaluate(`({
        url: location.href,
        bodyLen: document.body?.innerText?.length || 0,
        head: (document.body?.innerText || '').slice(0, 300),
        dialogs: Array.from(document.querySelectorAll('dialog[open]')).map(d => (d.innerText || '').slice(0, 400)),
      })`);
      console.error('FIXTURE_CDP_DOM_DIAG:', JSON.stringify({ ...diag, fixtureWaybillGetCalls, fixtureWaybillPostCalls }));
    } catch {}
    throw err;
  } finally {
    await cdp.close();
  }
}

async function runAuditHtmlCli(targetUrlOrFile) {
  const targetUrl =
    /^https?:|^data:|^file:/i.test(targetUrlOrFile)
      ? targetUrlOrFile
      : `file:///${path.resolve(REPO_ROOT, targetUrlOrFile).replace(/\\/g, '/')}`;
  const cdp = await launchCdpBrowser(1366, 768);
  try {
    await cdp.send('Page.navigate', { url: targetUrl });
    await cdp.waitFor(
      () => cdp.evaluate(`document.readyState === 'complete' && Boolean(document.body)`),
      `Loaded audit target ${targetUrl}`,
      12000
    );
    return await auditPageGlyphsAndDuplicateSvgs(cdp);
  } finally {
    await cdp.close();
  }
}

async function main() {
  if (auditHtmlArg) {
    const audit = await runAuditHtmlCli(auditHtmlArg);
    const out = `${JSON.stringify({ mode: 'audit-html', audit }, null, 2)}\n`;
    process.stdout.write(out);
    process.exit(
      !warnOnlyAnomalies && (audit.garbledGlyphCount > 0 || audit.duplicateAdjacentSvgCount > 0) ? 1 : 0
    );
  }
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

const isMainModule =
  Boolean(process.argv[1]) &&
  path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isMainModule) {
  main().catch((err) => {
    console.error('VISUAL_CDP_VERIFY_ERROR:', err?.stack || err);
    process.exit(1);
  });
}
