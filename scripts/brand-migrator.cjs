/**
 * brand-migrator.cjs
 * Automated brand scan and migration toolkit: CodeGame -> Pine Universal Mall
 * Applies to:
 *   - Storefront: https://universal-mall-shop.pages.dev/
 *   - Admin Portal: https://admin-universal-mall.pages.dev/admin
 */

const fs = require('fs');
const path = require('path');

const ROOT_DIR = path.resolve(__dirname, '..');

// Historical preservation list (DO NOT MODIFY)
const HISTORICAL_EXCLUSIONS = [
  'CHANGELOG.md',
  'KNOWN_ISSUES.md',
  'PROJECT_MEMORY.md',
  'AGENTS.md',
  'GEMINI.md',
  'GIT_WORKFLOW.md',
  'docs',
  '.git',
  'node_modules',
  'dist',
  'scratch',
  '.system_generated',
  'scripts/brand-migrator.cjs',
  'scripts/extract.cjs',
  'scripts/extract_15334.cjs',
  'scripts/find_user_inputs.cjs'
];

function isExcluded(filePath) {
  const rel = path.relative(ROOT_DIR, filePath).replace(/\\/g, '/');
  return HISTORICAL_EXCLUSIONS.some(ex => rel === ex || rel.startsWith(ex + '/'));
}

function getAllFiles(dir, fileList = []) {
  const items = fs.readdirSync(dir);
  for (const item of items) {
    if (['node_modules', '.git', 'dist', '.gemini', 'scratch'].includes(item)) continue;
    const fullPath = path.join(dir, item);
    const stat = fs.statSync(fullPath);
    if (stat.isDirectory()) {
      getAllFiles(fullPath, fileList);
    } else {
      fileList.push(fullPath);
    }
  }
  return fileList;
}

// Scan and count brand occurrences
function runScan() {
  const allFiles = getAllFiles(ROOT_DIR);
  const scanResults = {
    historical: { files: 0, matches: 0 },
    activeBrandUrls: { count: 0, files: [] },
    activeBrandNames: { count: 0, files: [] },
    activeWcgStorage: { count: 0, files: [] },
    preservedGenericCodeGame: { count: 0, samples: [] }
  };

  for (const file of allFiles) {
    const rel = path.relative(ROOT_DIR, file).replace(/\\/g, '/');
    const ext = path.extname(file).toLowerCase();
    if (['.png', '.webp', '.jpg', '.jpeg', '.ico', '.gif', '.woff', '.woff2', '.ttf'].includes(ext)) {
      continue;
    }

    let content = '';
    try {
      content = fs.readFileSync(file, 'utf8');
    } catch {
      continue;
    }

    if (isExcluded(file)) {
      const histMatches = (content.match(/codegame|code\s*game|wcg/gi) || []).length;
      if (histMatches > 0) {
        scanResults.historical.files++;
        scanResults.historical.matches += histMatches;
      }
      continue;
    }

    // Count legacy brand URLs
    const urlMatches = content.match(/https?:\/\/(?:www\.)?(?:codegame\.shop|codegame\.store|web-code-game\.pages\.dev|admin-code-game-shop\.pages\.dev|test-code-game-shop\.pages\.dev|admin\.codegame\.shop)/gi) || [];
    if (urlMatches.length > 0) {
      scanResults.activeBrandUrls.count += urlMatches.length;
      scanResults.activeBrandUrls.files.push({ file: rel, count: urlMatches.length });
    }

    // Count legacy brand names (excluding generic giftcode/code game terms)
    const brandMatches = content.match(/\bCodeGame(?:\.shop|\.Shop|\.store|\.Store)?\b|S\u00e0n CodeGame Mall|CodeGame Mall|CodeGame Admin/g) || [];
    if (brandMatches.length > 0) {
      scanResults.activeBrandNames.count += brandMatches.length;
      scanResults.activeBrandNames.files.push({ file: rel, count: brandMatches.length });
    }

    // Count wcg_ prefixes (excluding preserved D1 tables wcg_virtual_aggregates & wcg_virtual_events)
    if (rel.startsWith('src/')) {
      const wcgAll = content.match(/wcg_[a-zA-Z0-9_]+/g) || [];
      const wcgFiltered = wcgAll.filter(k => k !== 'wcg_virtual_aggregates' && k !== 'wcg_virtual_events');
      if (wcgFiltered.length > 0) {
        scanResults.activeWcgStorage.count += wcgFiltered.length;
        scanResults.activeWcgStorage.files.push({ file: rel, count: wcgFiltered.length });
      }
    }

    // Count generic game giftcode terms (proves no accidental overwrites)
    const genericMatches = content.match(/(?:m\u00e3|nh\u1eadp|danh s\u00e1ch|kho|t\u1ed5ng h\u1ee3p|tra c\u1ee9u|h\u01b0\u1edbng d\u1eabn|chia s\u1ebb|s\u0103n|qu\u1ea3n l\u00fd|t\u00ecm|h\u1ed7 tr\u1ee3)\s+code\s+game|giftcode\s+game|code\s+game\s+(?:m\u1edbi nh\u1ea5t|mi\u1ec5n ph\u00ed|mobile|g1)/gi) || [];
    if (genericMatches.length > 0) {
      scanResults.preservedGenericCodeGame.count += genericMatches.length;
      if (scanResults.preservedGenericCodeGame.samples.length < 8) {
        scanResults.preservedGenericCodeGame.samples.push(`${rel}: "${genericMatches[0]}"`);
      }
    }
  }

  return scanResults;
}

// Execute brand replacements
function runMigration() {
  console.log('>>> STARTING AUTOMATED BRAND MIGRATION <<<\n');
  const allFiles = getAllFiles(ROOT_DIR);
  let modifiedFilesCount = 0;
  const modifiedList = [];

  for (const file of allFiles) {
    if (isExcluded(file)) continue;

    const rel = path.relative(ROOT_DIR, file).replace(/\\/g, '/');
    const ext = path.extname(file).toLowerCase();
    if (['.png', '.webp', '.jpg', '.jpeg', '.ico', '.gif', '.woff', '.woff2', '.ttf'].includes(ext)) {
      continue;
    }

    let original = '';
    try {
      original = fs.readFileSync(file, 'utf8');
    } catch {
      continue;
    }

    let modified = original;

    // ==========================================
    // GROUP 1: DISPLAY BRANDING
    // ==========================================
    if (rel === 'index.html') {
      modified = modified.replace(
        /<title>.*CodeGame.*<\/title>/i,
        '<title>Pine Universal Mall - Si\u00eau Th\u1ecb Tr\u1ef1c Tuy\u1ebfn & C\u1ed5ng Tra C\u1ee9u To\u00e0n Di\u1ec7n</title>'
      );
      modified = modified.replace(
        /<meta name="apple-mobile-web-app-title" content="[^"]*" \/>/i,
        '<meta name="apple-mobile-web-app-title" content="Pine Mall" />'
      );
      modified = modified.replace(
        /<meta name="description" content="[^"]*" \/>/i,
        '<meta name="description" content="Pine Universal Mall - S\u00e0n th\u01b0\u01a1ng m\u1ea1i \u0111i\u1ec7n t\u1eed \u0111a ng\u00e0nh h\u00e0ng \u0111\u1ea7u, cung c\u1ea5p h\u00e0ng ng\u00e0n s\u1ea3n ph\u1ea9m ch\u1ea5t l\u01b0\u1ee3ng cao, voucher \u0111\u1ed9c quy\u1ec1n, giftcode mi\u1ec5n ph\u00ed v\u00e0 ti\u1ec7n \u00edch tr\u1ef1c tuy\u1ebfn 24/7." />'
      );
      modified = modified.replace(
        /<meta name="keywords" content="[^"]*" \/>/i,
        '<meta name="keywords" content="pine universal mall, pine mall, sieu thi truc tuyen, san thuong mai dien tu, mua sam online, giftcode game, voucher khuyen mai" />'
      );
      modified = modified.replace(
        /<link rel="canonical" href="https:\/\/codegame\.shop\/" \/>/g,
        '<link rel="canonical" href="https://universal-mall-shop.pages.dev/" />'
      );
      modified = modified.replace(
        /<link rel="alternate" hreflang="vi" href="https:\/\/codegame\.shop\/" \/>/g,
        '<link rel="alternate" hreflang="vi" href="https://universal-mall-shop.pages.dev/" />'
      );
      modified = modified.replace(
        /<link rel="alternate" hreflang="x-default" href="https:\/\/codegame\.shop\/" \/>/g,
        '<link rel="alternate" hreflang="x-default" href="https://universal-mall-shop.pages.dev/" />'
      );
      modified = modified.replace(/<meta property="og:site_name" content="[^"]*" \/>/g, '<meta property="og:site_name" content="Pine Universal Mall" />');
      modified = modified.replace(/<meta property="og:url" content="https:\/\/codegame\.shop\/" \/>/g, '<meta property="og:url" content="https://universal-mall-shop.pages.dev/" />');
      modified = modified.replace(/<meta property="og:title" content="[^"]*" \/>/g, '<meta property="og:title" content="Pine Universal Mall - Si\u00eau Th\u1ecb Tr\u1ef1c Tuy\u1ebfn & C\u1ed5ng Tra C\u1ee9u To\u00e0n Di\u1ec7n" />');
      modified = modified.replace(/<meta property="og:description" content="[^"]*" \/>/g, '<meta property="og:description" content="Pine Universal Mall - S\u00e0n th\u01b0\u01a1ng m\u1ea1i \u0111i\u1ec7n t\u1eed \u0111a ng\u00e0nh h\u00e0ng \u0111\u1ea7u, cung c\u1ea5p h\u00e0ng ng\u00e0n s\u1ea3n ph\u1ea9m ch\u1ea5t l\u01b0\u1ee3ng cao, voucher \u0111\u1ed9c quy\u1ec1n, giftcode mi\u1ec5n ph\u00ed v\u00e0 ti\u1ec7n \u00edch tr\u1ef1c tuy\u1ebfn 24/7." />');
      modified = modified.replace(/<meta property="og:image" content="https:\/\/codegame\.shop\/og-image\.jpg" \/>/g, '<meta property="og:image" content="https://universal-mall-shop.pages.dev/og-image.jpg" />');
      
      modified = modified.replace(/<meta name="twitter:domain" content="[^"]*" \/>/g, '<meta name="twitter:domain" content="universal-mall-shop.pages.dev" />');
      modified = modified.replace(/<meta name="twitter:url" content="https:\/\/codegame\.shop\/" \/>/g, '<meta name="twitter:url" content="https://universal-mall-shop.pages.dev/" />');
      modified = modified.replace(/<meta name="twitter:title" content="[^"]*" \/>/g, '<meta name="twitter:title" content="Pine Universal Mall - Si\u00eau Th\u1ecb Tr\u1ef1c Tuy\u1ebfn & C\u1ed5ng Tra C\u1ee9u To\u00e0n Di\u1ec7n" />');
      modified = modified.replace(/<meta name="twitter:description" content="[^"]*" \/>/g, '<meta name="twitter:description" content="Pine Universal Mall - S\u00e0n th\u01b0\u01a1ng m\u1ea1i \u0111i\u1ec7n t\u1eed \u0111a ng\u00e0nh h\u00e0ng \u0111\u1ea7u, cung c\u1ea5p h\u00e0ng ng\u00e0n s\u1ea3n ph\u1ea9m ch\u1ea5t l\u01b0\u1ee3ng cao, voucher \u0111\u1ed9c quy\u1ec1n, giftcode mi\u1ec5n ph\u00ed v\u00e0 ti\u1ec7n \u00edch tr\u1ef1c tuy\u1ebfn 24/7." />');
      modified = modified.replace(/<meta name="twitter:image" content="https:\/\/codegame\.shop\/og-image\.jpg" \/>/g, '<meta name="twitter:image" content="https://universal-mall-shop.pages.dev/og-image.jpg" />');

      modified = modified.replace(/"name":\s*"CodeGame\.shop"/g, '"name": "Pine Universal Mall"');
      modified = modified.replace(/https:\/\/codegame\.shop\/?/g, 'https://universal-mall-shop.pages.dev/');
      modified = modified.replace(/"description":\s*"C\u1ed5ng tra c\u1ee9u giftcode game mobile v\u00e0 webgame s\u1ed1 1 Vi\u1ec7t Nam"/g, '"description": "S\u00e0n th\u01b0\u01a1ng m\u1ea1i \u0111i\u1ec7n t\u1eed \u0111a ng\u00e0nh & C\u1ed5ng ti\u1ec7n \u00edch tr\u1ef1c tuy\u1ebfn Pine Universal Mall"');

      // Storage migration inline loop
      if (!modified.includes('pine_storage_migrated_v1')) {
        const migrationSnippet = `
        // Storage Migration: wcg_* -> pine_*
        try {
          for (var k in localStorage) {
            if (k.indexOf('wcg_') === 0 && k.indexOf('wcg_virtual_') !== 0) {
              var nk = 'pine_' + k.slice(4);
              if (localStorage.getItem(nk) === null) {
                localStorage.setItem(nk, localStorage.getItem(k));
              }
              localStorage.removeItem(k);
            }
          }
        } catch(e) {}
        `;
        modified = modified.replace('(function() {', '(function() {' + migrationSnippet);
      }
      modified = modified.replace('Qu\u1ea3n Tr\u1ecb H\u1ec7 Th\u1ed1ng | Universal Mall', 'Qu\u1ea3n Tr\u1ecb H\u1ec7 Th\u1ed1ng | Pine Universal Mall');
    }

    if (rel === 'public/manifest.json') {
      modified = modified.replace(/"name":\s*"CodeGame[^"]*"/g, '"name": "Pine Universal Mall - Si\u00eau Th\u1ecb Tr\u1ef1c Tuy\u1ebfn & C\u1ed5ng Ti\u1ec7n \u00cdch \u0110a Ng\u00e0nh"');
      modified = modified.replace(/"short_name":\s*"CodeGame"/g, '"short_name": "Pine Mall"');
      modified = modified.replace(
        /"description":\s*"Kho t\u1ed5ng h\u1ee3p m\u00e3 giftcode game mobile & PC mi\u1ec5n ph\u00ed m\u1edbi nh\u1ea5t 2026[^"]*"/g,
        '"description": "S\u00e0n th\u01b0\u01a1ng m\u1ea1i \u0111i\u1ec7n t\u1eed \u0111a ng\u00e0nh Pine Universal Mall - mua s\u1eafm tr\u1ef1c tuy\u1ebfn, ti\u1ec7n \u00edch s\u1ed1, voucher khuy\u1ebfn m\u00e3i v\u00e0 qu\u00e0 t\u1eb7ng 24/7."'
      );
      modified = modified.replace(/"short_name":\s*"Code Game"/g, '"short_name": "Giftcode"');
    }

    if (rel === 'src/locales/vi.json') {
      modified = modified.replace(/"To\u00e0n b\u1ed9 b\u1ea3n quy\u1ec1n thu\u1ed9c v\u1ec1 CodeGame\.shop\."/g, '"To\u00e0n b\u1ed9 b\u1ea3n quy\u1ec1n thu\u1ed9c v\u1ec1 Pine Universal Mall."');
      modified = modified.replace(/"Trang Ch\u1ee7 S\u00e0n CodeGame Mall"/g, '"Trang Ch\u1ee7 Pine Universal Mall"');
      modified = modified.replace(/"V\u1ec1 \u0110\u1ea7u Trang S\u00e0n CodeGame Mall"/g, '"V\u1ec1 \u0110\u1ea7u Trang Pine Universal Mall"');
    }
    if (rel === 'src/locales/en.json') {
      modified = modified.replace(/"All rights reserved by CodeGame\.shop\."/g, '"All rights reserved by Pine Universal Mall."');
    }
    if (rel === 'src/locales/th.json') {
      modified = modified.replace(/"CodeGame Mall"/g, '"Pine Universal Mall"');
      modified = modified.replace(/"เกี่ยวกับ CodeGame Mall"/g, '"เกี่ยวกับ Pine Universal Mall"');
    }

    if (rel === 'src/admin/components/AdminSidebar.tsx') {
      modified = modified.replace(/CodeGame Admin/g, 'Pine Universal Mall');
    }
    if (rel === 'src/admin/components/AdminTopbar.tsx') {
      modified = modified.replace(/CodeGame Management System/g, 'Pine Universal Mall Management System');
      modified = modified.replace(/H\u1ec7 th\u1ed1ng qu\u1ea3n l\u00fd CodeGame/g, 'H\u1ec7 th\u1ed1ng qu\u1ea3n l\u00fd Pine Universal Mall');
    }
    if (rel === 'src/admin/components/AdminLoginGuard.tsx') {
      modified = modified.replace(/email:\s*res\.user\.email\s*\|\|\s*'admin@codegame\.shop'/g, "email: res.user.email || ''");
    }
    if (rel === 'src/admin/AdminApp.tsx') {
      modified = modified.replace(/email:\s*data\.user\.email\s*\|\|\s*'admin@codegame\.shop'/g, "email: data.user.email || ''");
      modified = modified.replace(
        /const target = isEn \? 'https:\/\/codegame\.shop\/en\/' : 'https:\/\/codegame\.shop\/';/g,
        "const clientOrigin = (import.meta.env.VITE_SITE_URL || 'https://universal-mall-shop.pages.dev').replace(/\\/$/, '');\n        const target = isEn ? `${clientOrigin}/en/` : `${clientOrigin}/`;"
      );
      modified = modified.replace(/hostname\.includes\('admin-code-game-shop'\)/g, "hostname.includes('admin-universal-mall') || hostname.includes('admin-code-game-shop')");
    }

    // UI Components brand references
    if (rel === 'src/components/DownloadAppModal.tsx') {
      modified = modified.replace(/CodeGame App/g, 'Pine Universal Mall App');
      modified = modified.replace(/C\u00e0i \u0110\u1eb7t App CodeGame/g, 'C\u00e0i \u0110\u1eb7t App Pine Universal Mall');
      modified = modified.replace(/B\u1ea1n c\u00f3 th\u1ec3 m\u1edf CodeGame/g, 'B\u1ea1n c\u00f3 th\u1ec3 m\u1edf Pine Universal Mall');
      modified = modified.replace(/Icon CodeGame/g, 'Icon Pine Universal Mall');
      modified = modified.replace(/href="\/download\/codegame\.apk"/g, 'href="/download/pine-universal-mall.apk"');
      modified = modified.replace(/download="CodeGame-v1\.0\.apk"/g, 'download="PineUniversalMall-v1.0.apk"');
      modified = modified.replace(/T\u1ea3i File CodeGame\.apk \(2\.8 MB\)/g, 'T\u1ea3i File PineUniversalMall.apk (2.8 MB)');
      modified = modified.replace(/m\u1edf app CodeGame tr\u1ea3i nghi\u1ec7m/g, 'm\u1edf app Pine Universal Mall tr\u1ea3i nghi\u1ec7m');
      modified = modified.replace(/alt="M\u00e3 QR C\u00e0i \u0110\u1eb7t App CodeGame"/g, 'alt="M\u00e3 QR C\u00e0i \u0110\u1eb7t App Pine Universal Mall"');
    }
    if (rel === 'src/components/Footer.tsx') {
      modified = modified.replace(/C\u00e0i \u0110\u1eb7t App CodeGame/g, 'C\u00e0i \u0110\u1eb7t App Pine Mall');
      modified = modified.replace(/T\u1ea3i App CodeGame/g, 'T\u1ea3i App Pine Mall');
    }
    if (rel === 'src/components/Header.tsx') {
      modified = modified.replace(/C\u00e0i \u0111\u1eb7t App CodeGame l\u00ean \u0111i\u1ec7n tho\u1ea1i/g, 'C\u00e0i \u0111\u1eb7t App Pine Universal Mall l\u00ean \u0111i\u1ec7n tho\u1ea1i');
    }
    if (rel === 'src/components/UserProfileModal.tsx') {
      modified = modified.replace(/Telegram CodeGame/g, 'Telegram Pine Universal Mall');
      modified = modified.replace(/Bot Telegram CodeGame/g, 'Bot Telegram Pine Universal Mall');
    }
    if (rel === 'src/components/shipping/ShippingTrackingModal.tsx') {
      modified = modified.replace(/CodeGame Logistics Center/g, 'Pine Universal Mall Logistics Center');
    }
    if (rel === 'src/components/NewsView.tsx') {
      modified = modified.replace(/alt="CodeGame"/g, 'alt="Pine Universal Mall"');
    }
    if (rel === 'src/admin/modules/NewsModule.tsx') {
      modified = modified.replace(/author:\s*'CodeGame Editorial'/g, "author: 'Pine Universal Mall Editorial'");
      modified = modified.replace(/alt="CodeGame"/g, 'alt="Pine Universal Mall"');
    }
    if (rel === 'src/admin/modules/TelegramModule.tsx') {
      modified = modified.replace(/\[CodeGame Admin Test\]/g, '[Pine Universal Mall Admin Test]');
    }

    // ==========================================
    // GROUP 2: HARDCODED URLS & DOMAINS IN CODE
    // ==========================================
    if (rel === 'src/services/crossOriginSync.ts') {
      modified = modified.replace(
        /if \(hostname\.includes\('admin-code-game-shop'\)\) {\s*this\.targetOrigin = 'https:\/\/codegame\.shop';\s*} else if \(hostname\.includes\('web-code-game'\) \|\| hostname\.includes\('codegame\.shop'\)\) {\s*this\.targetOrigin = 'https:\/\/admin-code-game-shop\.pages\.dev';\s*}/g,
        `if (hostname.includes('admin-universal-mall') || hostname.includes('admin-code-game-shop')) {
      this.targetOrigin = (import.meta.env.VITE_SITE_URL || 'https://universal-mall-shop.pages.dev').replace(/\\/$/, '');
    } else if (hostname.includes('universal-mall-shop') || hostname.includes('web-code-game')) {
      this.targetOrigin = 'https://admin-universal-mall.pages.dev';
    }`
      );
    }

    if (rel === 'src/services/dataService.ts') {
      modified = modified.replace(/'https:\/\/codegame\.shop\/api\/sync'/g, "'/api/sync'");
      modified = modified.replace(/'https:\/\/codegame\.shop\/api\/giveaways\/claim'/g, "'/api/giveaways/claim'");
      modified = modified.replace(/'https:\/\/codegame\.shop\/api\/orders\/create'/g, "'/api/orders/create'");
      modified = modified.replace(/'guest@webcodegame\.vn'/g, "'guest@universal-mall-shop.pages.dev'");
      modified = modified.replace(/`${user\.username}@webcodegame\.vn`/g, "`${user.username}@universal-mall-shop.pages.dev`");
      modified = modified.replace(/'member@webcodegame\.vn'/g, "'member@universal-mall-shop.pages.dev'");
      modified = modified.replace(/'user@webcodegame\.vn'/g, "'user@universal-mall-shop.pages.dev'");
      modified = modified.replace(
        /const endpoint = isLocalhost \? 'https:\/\/codegame\.shop\/api\/auth\/me' : '\/api\/auth\/me';/g,
        "const endpoint = '/api/auth/me';"
      );
      modified = modified.replace(/if \(!host\.includes\('codegame\.shop'\) && !host\.includes\('localhost'\)\)/g, "if (!host.includes('universal-mall-shop.pages.dev') && !host.includes('codegame.shop') && !host.includes('localhost'))");
      modified = modified.replace(/\.\.\.\(currentOrigin && currentOrigin\.includes\('codegame\.shop'\) \? \[\] : \['https:\/\/codegame\.shop\/api\/orders\/create'\]\)/g, "...[]");
      modified = modified.replace(/siteTitle:\s*'CodeGame\.Shop'/g, "siteTitle: 'Pine Universal Mall'");
      modified = modified.replace(/bankAccount:\s*isDummy\s*\?\s*'CODE GAME SHOP'\s*:\s*\(parsed\.bankAccount \|\| 'CODE GAME SHOP'\)/g, "bankAccount: isDummy ? 'PINE UNIVERSAL MALL' : (parsed.bankAccount || 'PINE UNIVERSAL MALL')");
      modified = modified.replace(/bankAccount:\s*'CODE GAME SHOP'/g, "bankAccount: 'PINE UNIVERSAL MALL'");
    }

    if (rel === 'src/services/shippingService.ts') {
      modified = modified.replace(/https:\/\/codegame\.shop\/shipping-label\//g, '/shipping-label/');
      modified = modified.replace(/Kho T\u1ed5ng Trung T\u00e2m S\u00e0n CodeGame/g, 'Kho T\u1ed5ng Trung T\u00e2m Pine Universal Mall');
      modified = modified.replace(/CodeGame Mall Official Store/g, 'Pine Universal Mall Official Store');
      modified = modified.replace(/Kho V\u1eadn Trung T\u00e2m CodeGame/g, 'Kho V\u1eadn Trung T\u00e2m Pine Universal Mall');
    }

    if (rel === 'src/services/newsService.ts') {
      modified = modified.replace(/CodeGame\.shop/gi, 'Pine Universal Mall');
      modified = modified.replace(/CodeGame\.store/gi, 'Pine Universal Mall');
      modified = modified.replace(/author:\s*incoming\.author \|\| existing\.author \|\| 'CodeGame'/g, "author: incoming.author || existing.author || 'Pine Universal Mall'");
      modified = modified.replace(/author:\s*articleData\.author \|\| 'CodeGame Editorial'/g, "author: articleData.author || 'Pine Universal Mall Editorial'");
      modified = modified.replace(/author:\s*'CodeGame Editorial'/g, "author: 'Pine Universal Mall Editorial'");
      modified = modified.replace(/author:\s*'CodeGame'/g, "author: 'Pine Universal Mall'");
    }

    if (rel === 'src/components/seo/LanguageSeoHead.tsx') {
      modified = modified.replace(/CodeGame\.shop - Kho Giftcode Game Mobile & S\u00e0n TM\u0110T \u0110a Ng\u00e0nh #1 Vi\u1ec7t Nam/g, 'Pine Universal Mall - Si\u00eau Th\u1ecb Tr\u1ef1c Tuy\u1ebfn & C\u1ed5ng Tra C\u1ee9u To\u00e0n Di\u1ec7n');
      modified = modified.replace(/CodeGame\.shop - Latest Verified Game Giftcodes & Universal E-Commerce Platform/g, 'Pine Universal Mall - Leading Multi-Industry Shopping & Verified Services');
      modified = modified.replace(/Tra c\u1ee9u giftcode game mobile, webgame b\u1ea3n quy\u1ec1n ch\u00ednh h\u00e3ng ABEI\/G1 t\u1ea1i Vi\u1ec7t Nam\. N\u1ec1n t\u1ea3ng th\u01b0\u01a1ng m\u1ea1i \u0111i\u1ec7n t\u1eed \u0111a ng\u00e0nh/g, 'Pine Universal Mall - S\u00e0n th\u01b0\u01a1ng m\u1ea1i \u0111i\u1ec7n t\u1eed \u0111a ng\u00e0nh h\u00e0ng \u0111\u1ea7u, mua s\u1eafm tr\u1ef1c tuy\u1ebfn ch\u1ea5t l\u01b0\u1ee3ng cao');
    }

    if (rel === 'functions/_worker.ts') {
      modified = modified.replace(
        /\(url\.hostname === 'web-code-game\.pages\.dev' \|\| url\.hostname === 'www\.codegame\.shop'\) &&\s*redirectUrl\.hostname = 'codegame\.shop';/g,
        `// Canonical domain check
        if (url.hostname === 'web-code-game.pages.dev' || url.hostname === 'www.codegame.shop') {
          redirectUrl.hostname = 'universal-mall-shop.pages.dev';
        }`
      );
      modified = modified.replace(/const BASE_URL = 'https:\/\/codegame\.shop';/g, "const BASE_URL = (env?.SITE_URL || 'https://universal-mall-shop.pages.dev').replace(/\\/$/, '');");
      modified = modified.replace(/const origin = 'https:\/\/codegame\.shop';/g, "const origin = (env?.SITE_URL || 'https://universal-mall-shop.pages.dev').replace(/\\/$/, '');");
      modified = modified.replace(/CodeGame\.shop/g, 'Pine Universal Mall');
      modified = modified.replace(/CodeGame\.Shop/g, 'Pine Universal Mall');
      modified = modified.replace(/CodeGame/g, 'Pine Universal Mall');
    }

    // Email & Notification helpers
    if (rel.startsWith('functions/api/notifications/')) {
      modified = modified.replace(/notifications@codegame\.shop/g, 'notifications@universal-mall-shop.pages.dev');
      modified = modified.replace(/contact@codegame\.shop/g, 'contact@universal-mall-shop.pages.dev');
      modified = modified.replace(/no-reply@codegame\.shop/g, 'no-reply@universal-mall-shop.pages.dev');
      modified = modified.replace(/const origin = 'https:\/\/codegame\.shop';/g, "const origin = (env?.SITE_URL || 'https://universal-mall-shop.pages.dev').replace(/\\/$/, '');");
      modified = modified.replace(/https:\/\/codegame\.shop/g, 'https://universal-mall-shop.pages.dev');
      modified = modified.replace(/<strong>codegame\.shop<\/strong>/g, '<strong>Pine Universal Mall</strong>');
      modified = modified.replace(/Quay V\u1ec1 Trang Ch\u1ee7 CodeGame\.shop/g, 'Quay V\u1ec1 Trang Ch\u1ee7 Pine Universal Mall');
      modified = modified.replace(/CodeGame Alert/g, 'Pine Universal Mall Alert');
      modified = modified.replace(/TH\u00d4NG B\u00c1O T\u1eea CODEGAME\.SHOP/g, 'TH\u00d4NG B\u00c1O T\u1eea PINE UNIVERSAL MALL');
      modified = modified.replace(/\bCODEGAME\.SHOP\b/g, 'PINE UNIVERSAL MALL');
    }

    // Crawler API services & proxies
    if (rel === 'functions/api/crawler/ingest-codes.ts') {
      modified = modified.replace(/service:\s*'CodeGame Crawler & Bot Ingestion API \(Muse Integration\)'/g, "service: 'Pine Universal Mall Crawler & Bot Ingestion API (Muse Integration)'");
      modified = modified.replace(
        /const allowedHosts = \['codegame\.shop', 'web-code-game\.pages\.dev', 'admin-code-game-shop\.pages\.dev', 'localhost'\];/g,
        "const allowedHosts = ['universal-mall-shop.pages.dev', 'admin-universal-mall.pages.dev', 'codegame.shop', 'localhost'];"
      );
    }
    if (rel === 'functions/api/crawler/marketing.ts') {
      modified = modified.replace(/service:\s*'CodeGame Marketing & FOMO Independent Audit API \(Muse Integration\)'/g, "service: 'Pine Universal Mall Marketing & FOMO Independent Audit API (Muse Integration)'");
    }
    if (rel === 'functions/api/game-icon.ts') {
      modified = modified.replace(/'X-Image-Proxy-By':\s*'CodeGame-/g, "'X-Image-Proxy-By': 'Pine-");
    }
    if (rel === 'functions/api/telegram/admin.ts') {
      modified = modified.replace(/website codegame\.shop/g, 'website Pine Universal Mall (universal-mall-shop.pages.dev)');
      modified = modified.replace(/For CodeGame Administrator/g, 'For Pine Universal Mall Administrator');
    }
    if (rel === 'public/download/README.txt') {
      modified = modified.replace(/CodeGame App v1\.0\.0/g, 'Pine Universal Mall App v1.0.0');
    }

    // Replace legacy URLs across code and templates
    modified = modified.replace(/https:\/\/web-code-game\.pages\.dev/g, 'https://universal-mall-shop.pages.dev');
    modified = modified.replace(/https:\/\/admin-code-game-shop\.pages\.dev/g, 'https://admin-universal-mall.pages.dev');
    modified = modified.replace(/https:\/\/test-code-game-shop\.pages\.dev/g, 'https://universal-mall-shop.pages.dev');
    modified = modified.replace(/https:\/\/admin\.codegame\.shop/g, 'https://admin-universal-mall.pages.dev');
    modified = modified.replace(/https:\/\/www\.codegame\.shop/g, 'https://universal-mall-shop.pages.dev');
    modified = modified.replace(/https:\/\/codegame\.store/g, 'https://universal-mall-shop.pages.dev');
    modified = modified.replace(/https:\/\/codegame\.shop/g, 'https://universal-mall-shop.pages.dev');
    modified = modified.replace(/codegame\.shop\/store/g, 'universal-mall-shop.pages.dev/store');
    modified = modified.replace(/codegame\.shop\/game\//g, 'universal-mall-shop.pages.dev/game/');

    // Replace remaining specific brand strings
    modified = modified.replace(/CodeGame\.shop/g, 'Pine Universal Mall');
    modified = modified.replace(/CodeGame\.Shop/g, 'Pine Universal Mall');
    modified = modified.replace(/CodeGame\.store/g, 'Pine Universal Mall');
    modified = modified.replace(/CodeGame Store/g, 'Pine Mall Store');
    modified = modified.replace(/S\u00e0n CodeGame Mall/g, 'S\u00e0n Pine Universal Mall');
    modified = modified.replace(/CodeGame Mall/g, 'Pine Universal Mall');

    // ==========================================
    // GROUP 3: JSON DATA & SEED FILES
    // ==========================================
    if (
      rel === 'src/data/crawled_codes_188.json' ||
      rel === 'public/data/crawled_codes_188.json' ||
      rel === 'public/data/codes_database.json' ||
      rel === 'src/data/seedNews.ts' ||
      rel === 'src/data/canonical_backup_state.json' ||
      rel === 'functions/data/canonical_backup_state.json' ||
      rel === 'public/sitemap.xml' ||
      rel === '.agents/skills/game-code-crawler-sync/SKILL.md'
    ) {
      modified = modified.replace(/https:\/\/codegame\.shop/g, 'https://universal-mall-shop.pages.dev');
      modified = modified.replace(/https:\/\/www\.codegame\.shop/g, 'https://universal-mall-shop.pages.dev');
      modified = modified.replace(/codegame\.shop/g, 'universal-mall-shop.pages.dev');
      modified = modified.replace(/CodeGame Store/g, 'Pine Mall Store');
      modified = modified.replace(/"author":\s*"CodeGame"/g, '"author": "Pine Universal Mall"');
      modified = modified.replace(/C\u00f9ng CodeGame t\u1ed5ng h\u1ee3p/g, 'C\u00f9ng Pine Universal Mall t\u1ed5ng h\u1ee3p');
      modified = modified.replace(/Codegame\.shop s\u1ebd c\u1eadp nh\u1eadt/gi, 'Pine Universal Mall s\u1ebd c\u1eadp nh\u1eadt');
      modified = modified.replace(/tr\u00ean codegame\.shop \u0111ang c\u00f3/gi, 'tr\u00ean Pine Universal Mall \u0111ang c\u00f3');
      modified = modified.replace(/Sau ng\u00e0y ra m\u1eaft, codegame\.shop s\u1ebd c\u1eadp nh\u1eadt/gi, 'Sau ng\u00e0y ra m\u1eaft, Pine Universal Mall s\u1ebd c\u1eadp nh\u1eadt');
      modified = modified.replace(/"CodeGame"/g, '"Pine Universal Mall"');
    }

    // ==========================================
    // GROUP 4: INTERNAL IDENTIFIERS (LOCALSTORAGE, CSS, TOKENS)
    // ==========================================
    if (rel === 'src/main.tsx') {
      modified = modified.replace(/import '\.\/codegame-shop-buttons\.css';/g, "import './pine-mall-buttons.css';");
      if (!modified.includes('migrateStoragePrefixes')) {
        modified = "import { migrateStoragePrefixes } from './utils/storageMigration';\nmigrateStoragePrefixes();\n" + modified;
      }
      modified = modified.replace(/wcg_vite_preload_error_reload/g, 'pine_vite_preload_error_reload');
    }

    // Migrate token prefixes
    if (rel === 'src/utils/cryptoUtils.ts') {
      modified = modified.replace(/`wcg_tok_\${userId}_\${timestamp}_\${randomPart}`/g, "`pine_tok_${userId}_${timestamp}_${randomPart}`");
    }
    if (rel === 'functions/services/auth_service.ts') {
      modified = modified.replace(
        /return `wcg_edge_tok_\${userId}_\${timestamp}_\${random}_\${sig}`;/g,
        "return `pine_edge_tok_${userId}_${timestamp}_${random}_${sig}`;"
      );
      modified = modified.replace(
        /if \(token\.startsWith\('wcg_edge_tok_'\)\) {\s*const raw = token\.replace\('wcg_edge_tok_', ''\);/g,
        `if (token.startsWith('pine_edge_tok_') || token.startsWith('wcg_edge_tok_')) {
    const raw = token.startsWith('pine_edge_tok_') ? token.replace('pine_edge_tok_', '') : token.replace('wcg_edge_tok_', '');`
      );
    }
    if (rel === 'functions/api/sync.ts' || rel === 'functions/api/giveaways/simulate.ts') {
      modified = modified.replace(
        /if \(token\.startsWith\('wcg_edge_tok_'\)\)/g,
        "if (token.startsWith('pine_edge_tok_') || token.startsWith('wcg_edge_tok_'))"
      );
    }

    // Migrate remaining internal prefixes in src/ (excluding 2 preserved D1 tables wcg_virtual_aggregates & wcg_virtual_events)
    if (rel.startsWith('src/')) {
      // LocalStorage keys:
      modified = modified.replace(/wcg_reported_codes_/g, 'pine_reported_codes_');
      modified = modified.replace(/wcg_search_overlay/g, 'pine_search_overlay');
      modified = modified.replace(/wcg_chunk_retry_/g, 'pine_chunk_retry_');
      modified = modified.replace(/wcg_otp_/g, 'pine_otp_');
      modified = modified.replace(/wcg_cart_updated/g, 'pine_cart_updated');
      
      // Cookie names:
      modified = modified.replace(/wcg_auth_user/g, 'pine_auth_user');
      modified = modified.replace(/wcg_auth_token/g, 'pine_auth_token');

      // Key placeholders:
      modified = modified.replace(/wcg_muse_\.\.\./g, 'pine_muse_...');
      modified = modified.replace(/wcg_ev_\.\.\./g, 'pine_ev_...');
      modified = modified.replace(/wcg_ev_•+/g, 'pine_ev_••••••••••••••••••••');
      modified = modified.replace(/wcg_gw_\.\.\./g, 'pine_gw_...');
      modified = modified.replace(/wcg_sk_YOUR_STORE_API_KEY_HERE/g, 'pine_sk_YOUR_STORE_API_KEY_HERE');
      modified = modified.replace(/`wcg_tg_\${generateRandomHex\(24\)}`/g, "`pine_tg_${generateRandomHex(24)}`");
    }

    if (rel === 'src/admin/modules/CrawlerModule.tsx') {
      modified = modified.replace(/const newKey = `wcg_muse_\${randomHex}`;/g, "const newKey = `pine_muse_${randomHex}`;");
    }

    // Persist file if changed
    if (modified !== original) {
      fs.writeFileSync(file, modified, 'utf8');
      modifiedFilesCount++;
      modifiedList.push(rel);
    }
  }

  // Rename physical stylesheet: src/codegame-shop-buttons.css -> src/pine-mall-buttons.css
  const oldCssPath = path.join(ROOT_DIR, 'src/codegame-shop-buttons.css');
  const newCssPath = path.join(ROOT_DIR, 'src/pine-mall-buttons.css');
  if (fs.existsSync(oldCssPath)) {
    fs.renameSync(oldCssPath, newCssPath);
    console.log('✓ Renamed src/codegame-shop-buttons.css -> src/pine-mall-buttons.css');
  }

  console.log(`✓ Successfully updated ${modifiedFilesCount} files.`);
  return modifiedList;
}

// Run according to CLI argument
const args = process.argv.slice(2);
const mode = args[0] || 'count';

if (mode === 'migrate') {
  const before = runScan();
  console.log('=== PRE-MIGRATION STATS ===');
  console.log('- Legacy URLs in code:', before.activeBrandUrls.count);
  console.log('- Legacy brand names in code:', before.activeBrandNames.count);
  console.log('- wcg_* keys in src:', before.activeWcgStorage.count);
  console.log('- Preserved historical matches (unchanged):', before.historical.matches);
  console.log('- Preserved generic giftcode terms (unchanged):', before.preservedGenericCodeGame.count);

  const modifiedList = runMigration();

  const after = runScan();
  console.log('\n=== POST-MIGRATION STATS ===');
  console.log('- Remaining legacy URLs in code:', after.activeBrandUrls.count);
  if (after.activeBrandUrls.count > 0) {
    console.log('  Remaining URL details:', after.activeBrandUrls.files.slice(0, 10));
  }
  console.log('- Remaining legacy brand names in code:', after.activeBrandNames.count);
  if (after.activeBrandNames.count > 0) {
    console.log('  Remaining brand name details:', after.activeBrandNames.files.slice(0, 15));
  }
  console.log('- Remaining wcg_* keys in src:', after.activeWcgStorage.count);
  if (after.activeWcgStorage.count > 0) {
    console.log('  Remaining wcg_* details in src:', after.activeWcgStorage.files.slice(0, 10));
  }
  console.log('- Preserved historical matches (unchanged):', after.historical.matches);
  console.log('- Preserved generic giftcode terms (unchanged):', after.preservedGenericCodeGame.count);
  console.log('\nSample preserved generic giftcode phrases:');
  after.preservedGenericCodeGame.samples.forEach(s => console.log('  *', s));
} else {
  const current = runScan();
  console.log('=== CURRENT SCAN ===');
  console.log('- Legacy URLs in code:', current.activeBrandUrls.count);
  console.log('- Legacy brand names in code:', current.activeBrandNames.count);
  console.log('- wcg_* keys in src:', current.activeWcgStorage.count);
  console.log('- Preserved historical matches (unchanged):', current.historical.matches);
  console.log('- Preserved generic giftcode terms:', current.preservedGenericCodeGame.count);
}
