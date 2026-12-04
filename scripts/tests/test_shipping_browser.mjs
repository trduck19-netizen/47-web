import assert from 'node:assert/strict';
import { chromium } from '@playwright/test';
import { build } from 'esbuild';
import { readFileSync, readdirSync } from 'node:fs';

const assets = 'dist/assets/';
const css = readdirSync(assets).filter(f => f.endsWith('.css')).map(f => readFileSync(assets + f, 'utf8')).join('\n');
const {outputFiles} = await build({stdin: {contents: `
  import React from 'react';
  import {createRoot} from 'react-dom/client';
  import {LanguageProvider} from './src/context/LanguageContext';
  import {ShippingTrackingModal} from './src/components/shipping/ShippingTrackingModal';
  createRoot(document.querySelector('#root')).render(React.createElement(LanguageProvider, null,
    React.createElement(ShippingTrackingModal, {isOpen: true, trackingCode: 'SAMPLE-TRACK', onClose() {}})));
  `, resolveDir: process.cwd()}, bundle: true, write: false, define: {'process.env.NODE_ENV': '"production"'}});
const origin = 'http://localhost';
const browser = await chromium.launch({channel: 'chrome', headless: true, timeout: 12000});
try {
  for (const [width, height] of [[1280, 720], [1366, 768], [390, 844]]) {
    for (const lang of ['vi', 'en']) {
      const context = await browser.newContext({ viewport: { width, height }, serviceWorkers: 'block' });
      try {
        const page = await context.newPage();
        await page.route('**/*', async route => {
          const url = new URL(route.request().url());
          if (url.origin !== new URL(origin).origin) return route.abort();
          if (url.pathname.includes('/api/shipping/')) return route.fulfill({json: {
            success: true, data: {carrier: 'GHN', current_status: 'IN_TRANSIT', updated_at: '2026-01-01'}
          }});
          if (url.pathname.startsWith('/api/')) return route.fulfill({json: {}});
          if (route.request().isNavigationRequest()) return route.fulfill({ contentType: 'text/html', body:
            '<meta name="viewport" content="width=device-width"><div id="root"></div>' });
          return route.abort();
        });
        await page.goto(new URL(lang === 'en' ? '/en/' : '/', origin).href);
        await page.addStyleTag({content: css});
        await page.addScriptTag({content: outputFiles[0].text});
        await page.getByText(lang === 'en' ? 'In transit' : 'Đang vận chuyển', {exact: true}).waitFor({timeout: 10000});
        assert.equal(await page.getByText('SAMPLE-TRACK').count(), 1);
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true);
        console.log('PASS shipping dialog', lang, width, height);
      } finally { await context.close(); }
    }
  }
} finally { await browser.close(); }
