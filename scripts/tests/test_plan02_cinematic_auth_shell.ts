/**
 * Suite #124 — PLAN-02: ECHOID Cinematic Fullscreen Login Synced with Admin Brand Identity
 *
 * Verifies:
 * 1. Self-hosted .woff2 fonts in public/fonts/ (total <= 120 KB), zero Google Fonts CDN links.
 * 2. Byte-exact CSP sync between STANDARD_HTML_CSP and public/_headers including media-src CloudFront.
 * 3. CinematicAuthShell & cinematicAuth.css ECHOID visual tokens, reduced-motion, mobile card & menu.
 * 4. AuthModal (Storefront) & AdminLoginGuard (Admin) contracts, a11y anchors, Turnstile/Passkey/OAuth.
 * 5. Direct /login & /dang-nhap route wiring across App, useAppRouteAndProductActions & appRoutingHelpers.
 * 6. 6-language symmetry for cinematicAuth keys across storefront-* & admin-core-* locale packs.
 * 7. Zero Vietnamese diacritics in all newly authored PLAN-02 code files.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { STANDARD_HTML_CSP } from '../../functions/services/html_security_headers';

const REPO_ROOT = process.cwd();
const readRepo = (rel: string): string => fs.readFileSync(path.join(REPO_ROOT, rel), 'utf8');

const VI_DIACRITIC_RE =
  /[\u00c0-\u00c3\u00c8-\u00ca\u00cc-\u00cd\u00d2-\u00d5\u00d9-\u00da\u00dd\u00e0-\u00e3\u00e8-\u00ea\u00ec-\u00ed\u00f2-\u00f5\u00f9-\u00fa\u00fd\u0102-\u0103\u0110-\u0111\u0128-\u0129\u0168-\u0169\u01a0-\u01a1\u01af-\u01b0\u1ea0-\u1ef9]/;

let passed = 0;
let failed = 0;

function runCheck(name: string, fn: () => void): void {
  try {
    fn();
    console.log(`  PASS: ${name}`);
    passed++;
  } catch (err) {
    console.error(`  FAIL: ${name}`);
    console.error(err);
    failed++;
  }
}

console.log('=== Suite #124: PLAN-02 ECHOID Cinematic Auth Shell ===');

runCheck('T1: Self-hosted Sora & JetBrains Mono .woff2 fonts exist (<= 120 KB total) with zero Google Fonts', () => {
  const expectedFonts = [
    'public/fonts/sora-200.woff2',
    'public/fonts/sora-300.woff2',
    'public/fonts/sora-400.woff2',
    'public/fonts/jetbrains-mono-300.woff2',
    'public/fonts/jetbrains-mono-400.woff2',
    'public/fonts/jetbrains-mono-400-vi.woff2',
    'public/fonts/jetbrains-mono-500.woff2',
  ];
  let totalBytes = 0;
  for (const rel of expectedFonts) {
    const abs = path.join(REPO_ROOT, rel);
    assert.ok(fs.existsSync(abs), `Missing self-hosted font: ${rel}`);
    const size = fs.statSync(abs).size;
    assert.ok(size > 1000, `Font file looks empty/corrupt: ${rel} (${size} B)`);
    totalBytes += size;
  }
  assert.ok(
    totalBytes <= 120 * 1024,
    `Self-hosted fonts total ${totalBytes} B exceeds 120 KB budget`
  );

  const indexHtml = readRepo('index.html');
  const cssSrc = readRepo('src/components/auth/cinematicAuth.css');
  assert.ok(!/fonts\.googleapis\.com|fonts\.gstatic\.com/i.test(indexHtml), 'index.html must not load Google Fonts');
  assert.ok(!/fonts\.googleapis\.com|fonts\.gstatic\.com/i.test(cssSrc), 'cinematicAuth.css must not load Google Fonts');
});

runCheck('T2: STANDARD_HTML_CSP and public/_headers match byte-for-byte with CloudFront media-src & self font-src', () => {
  assert.ok(
    STANDARD_HTML_CSP.includes("media-src 'self' https://d8j0ntlcm91z4.cloudfront.net;"),
    'STANDARD_HTML_CSP must allow CloudFront video media-src'
  );
  assert.ok(
    STANDARD_HTML_CSP.includes("font-src 'self' data:;"),
    'STANDARD_HTML_CSP must keep self-hosted font-src'
  );

  const headersFile = readRepo('public/_headers');
  const cspMatch = headersFile.match(/^\s*Content-Security-Policy:\s*(.+)$/m);
  assert.ok(cspMatch, 'public/_headers must define Content-Security-Policy');
  assert.equal(
    cspMatch[1].trim(),
    STANDARD_HTML_CSP,
    'public/_headers CSP must match STANDARD_HTML_CSP byte-for-byte'
  );
});

runCheck('T3: CinematicAuthShell & cinematicAuth.css implement ECHOID visuals, Brand Identity sync, reduced-motion & mobile glass card', () => {
  const shellSrc = readRepo('src/components/auth/CinematicAuthShell.tsx');
  const cssSrc = readRepo('src/components/auth/cinematicAuth.css');

  assert.ok(
    shellSrc.includes('https://d8j0ntlcm91z4.cloudfront.net/user_38xzZboKViGWJOttwIXH07lWA1P/hf_20260806_133255_956f653f-5d80-4b06-abd5-0f46c98b60fa.mp4'),
    'CinematicAuthShell must reference exact CloudFront MP4 URL'
  );
  assert.ok(
    shellSrc.includes('https://d8j0ntlcm91z4.cloudfront.net/user_38xzZboKViGWJOttwIXH07lWA1P/hf_20260806_132328_5f9029c8-218f-4489-82b6-29ff2849920e.png'),
    'CinematicAuthShell must reference exact CloudFront poster URL'
  );
  assert.ok(shellSrc.includes('useBrand()'), 'CinematicAuthShell must consume Admin Brand Identity via useBrand()');
  for (const accent of ['orange:', 'blue:', 'red:', 'green:', 'purple:']) {
    assert.ok(shellSrc.includes(accent), `BRAND_ACCENT_HEX_MAP must map ${accent}`);
  }
  assert.ok(shellSrc.includes('prefers-reduced-motion: reduce'), 'CinematicAuthShell must support prefers-reduced-motion');
  assert.ok(shellSrc.includes('onDarkSurface'), 'CinematicAuthShell must render LanguageSelector with onDarkSurface');

  assert.ok(cssSrc.includes('min(34vw, 620px)'), 'Desktop form panel must use min(34vw, 620px)');
  assert.ok(cssSrc.includes('margin-block: auto'), 'Mobile card must center vertically with margin-block: auto');
  assert.ok(cssSrc.includes('margin-inline: 20px'), 'Mobile card must keep 20px horizontal margin');
  assert.ok(cssSrc.includes('border-radius: 0'), 'ECHOID controls must keep sharp 0px border-radius');
  assert.ok(cssSrc.includes('clamp(16px,'), 'Inputs must stay >= 16px to prevent iOS Safari zoom');
  assert.ok(cssSrc.includes('clip-path: circle('), 'Mobile menu overlay must use clip-path circle animation');
  assert.ok(cssSrc.includes('70ms'), 'Mobile menu items must animate with 70ms stagger');
  assert.ok(cssSrc.includes('max-height: 640px'), 'CSS must support compact short-viewport mode');
  assert.ok(cssSrc.includes('@media (prefers-reduced-motion: reduce)'), 'CSS must respect prefers-reduced-motion');
  assert.ok(
    cssSrc.includes('grid-template-columns: minmax(0, 1fr)'),
    'cinematic-auth-shell must constrain grid column to minmax(0, 1fr) to prevent mobile overflow'
  );
  assert.ok(
    cssSrc.includes('.cinematic-auth-shell header.cinematic-auth-nav') &&
      cssSrc.includes('background: transparent') &&
      cssSrc.includes('border-bottom: 0'),
    'cinematic-auth-nav must explicitly reset global header background & border-bottom in Dark/Light modes'
  );
  assert.ok(
    cssSrc.includes('.cinematic-auth-shell header.cinematic-auth-nav a.cinematic-auth-brand') &&
      cssSrc.includes('.cinematic-auth-shell header.cinematic-auth-nav .cinematic-auth-nav-link'),
    'cinematic-auth-brand and nav-link must beat html.light header a:first-child specificity to stay light on dark canvas'
  );
  assert.ok(
    shellSrc.includes('/bao-mat') && !shellSrc.includes('/chinh-sach-bao-mat'),
    'CinematicAuthShell privacy footer must link to live /bao-mat route (not broken /chinh-sach-bao-mat)'
  );
});

runCheck('T4: AuthModal & AdminLoginGuard wrap CinematicAuthShell while preserving all security & a11y contracts', () => {
  const authSrc = readRepo('src/components/AuthModal.tsx');
  assert.ok(authSrc.includes('<AccessibleModalShell'), 'AuthModal must stay inside AccessibleModalShell');
  assert.ok(authSrc.includes('<CinematicAuthShell'), 'AuthModal must render CinematicAuthShell');
  assert.ok(authSrc.includes('titleId="auth-modal-title"'), 'AuthModal must preserve auth-modal-title anchor');
  assert.ok(authSrc.includes('data-testid="auth-forgot-password-btn"'), 'AuthModal must keep forgot-password test ID');
  assert.ok(authSrc.includes('/dieu-khoan'), 'AuthModal must keep clickable Terms of Service link');
  assert.ok(authSrc.includes('isTurnstileConfigLoading'), 'AuthModal must gate submit on Turnstile config load');
  assert.ok(authSrc.includes('IS_GOOGLE_OAUTH_ENABLED'), 'AuthModal must preserve Google OAuth gate');
  assert.ok(authSrc.includes('passkeySupported'), 'AuthModal must preserve WebAuthn Passkey login');
  assert.ok(
    authSrc.includes('autoComplete="username webauthn"'),
    'AuthModal login identifier must annotate webauthn autocomplete token'
  );
  assert.ok(
    authSrc.includes("compact={tab === 'register'}") && authSrc.includes('panelAccentMode={tab}'),
    'AuthModal must enable compact single-viewport register layout and highlighted panel mode'
  );

  const webauthnSrc = readRepo('src/utils/webauthnClient.ts');
  assert.ok(
    webauthnSrc.includes("residentKey: 'required'") && webauthnSrc.includes('requireResidentKey: true'),
    'webauthnClient must request discoverable resident keys'
  );
  assert.ok(
    webauthnSrc.includes('signalUnknownCredential'),
    'webauthnClient must feature-detect WebAuthn Signal API cleanup'
  );

  const adminSrc = readRepo('src/admin/components/AdminLoginGuard.tsx');
  assert.ok(adminSrc.includes('<CinematicAuthShell'), 'AdminLoginGuard must render CinematicAuthShell');
  assert.ok(adminSrc.includes('mode="admin"'), 'AdminLoginGuard must pass mode="admin"');
  assert.ok(adminSrc.includes('htmlFor="admin-login-identifier"'), 'AdminLoginGuard must preserve identifier label');
  assert.ok(adminSrc.includes('htmlFor="admin-login-password"'), 'AdminLoginGuard must preserve password label');
  assert.ok(adminSrc.includes('aria-pressed={showPassword}'), 'AdminLoginGuard must preserve password toggle aria-pressed');
  assert.ok(adminSrc.includes('touch-target-44') && adminSrc.includes('min-w-[40px] min-h-[40px]'), 'AdminLoginGuard must preserve >= 40px touch target');
  assert.ok(adminSrc.includes('scope="admin"'), 'AdminLoginGuard must pass scope="admin" to TurnstileWidget');
  assert.ok(adminSrc.includes('navLinks={[]}'), 'AdminLoginGuard must pass empty navLinks so backToClient CTA is not duplicated');
  assert.ok(
    adminSrc.includes("wordBreak: 'normal'"),
    'AdminLoginGuard security notice must override mobile .font-mono word-break: break-all'
  );
});

runCheck('T5: Direct /login and /dang-nhap routes are wired in routing helpers, route resolver & App.tsx', () => {
  const helperSrc = readRepo('src/utils/appRoutingHelpers.ts');
  const hookSrc = readRepo('src/hooks/useAppRouteAndProductActions.ts');
  const appSrc = readRepo('src/App.tsx');

  assert.ok(helperSrc.includes("'/login'") && helperSrc.includes("'/dang-nhap'"), 'appRoutingHelpers must preserve /login and /dang-nhap');
  assert.ok(hookSrc.includes('onOpenLoginRoute'), 'useAppInitialRouteResolver must support onOpenLoginRoute');
  assert.ok(hookSrc.includes("'/login'") && hookSrc.includes("'/dang-nhap'"), 'useAppRouteAndProductActions must resolve & clean /login and /dang-nhap');
  assert.ok(appSrc.includes('onOpenLoginRoute: openAuthModalStandalone'), 'App.tsx must connect onOpenLoginRoute to openAuthModalStandalone');
});

runCheck('T6: 6-language parity for cinematicAuth namespace across all 12 storefront & admin-core packs', () => {
  const langs = ['vi', 'en', 'zh', 'lo', 'th', 'ru'] as const;
  const expectedKeys = [
    'navAriaLabel',
    'navStore',
    'navSeller',
    'navTerms',
    'openMenu',
    'closeMenu',
    'mobileMenuLabel',
    'adminGateChip',
    'memberGateChip',
    'footerPrivacy',
    'footerTerms',
  ];

  for (const prefix of ['storefront', 'admin-core'] as const) {
    for (const lang of langs) {
      const rel = `src/locales/packs/${prefix}-${lang}.json`;
      const data = JSON.parse(readRepo(rel)) as Record<string, unknown>;
      const block = data.cinematicAuth as Record<string, string> | undefined;
      assert.ok(block && typeof block === 'object', `${rel} missing cinematicAuth object`);
      for (const k of expectedKeys) {
        assert.ok(
          typeof block[k] === 'string' && block[k].trim().length > 0,
          `${rel} missing non-empty key cinematicAuth.${k}`
        );
      }
    }
  }

  for (const lang of langs) {
    const rel = `src/locales/packs/storefront-${lang}.json`;
    const data = JSON.parse(readRepo(rel)) as Record<string, unknown>;
    const passkeyUi = data.passkeyUi as Record<string, string> | undefined;
    assert.ok(passkeyUi && typeof passkeyUi === 'object', `${rel} missing passkeyUi object`);
    for (const k of [
      'errCancelledOrEmpty',
      'errNotFoundOnServer',
      'errAdminForbidden',
      'errAlreadyRegistered',
      'errSecurityContext',
    ]) {
      assert.ok(
        typeof passkeyUi[k] === 'string' && passkeyUi[k].trim().length > 0,
        `${rel} missing non-empty key passkeyUi.${k}`
      );
    }
  }
});

runCheck('T7: Zero Vietnamese diacritics in newly created PLAN-02 code files', () => {
  const newFiles = [
    'src/components/auth/CinematicAuthShell.tsx',
    'src/components/auth/cinematicAuth.css',
    'scripts/tests/test_plan02_cinematic_auth_shell.ts',
  ];
  for (const rel of newFiles) {
    const content = readRepo(rel);
    assert.ok(!VI_DIACRITIC_RE.test(content), `Unexpected Vietnamese diacritic found in new PLAN-02 file: ${rel}`);
  }
});

console.log(`Suite #124 summary: ${passed} passed, ${failed} failed`);
if (failed > 0) {
  process.exit(1);
}
