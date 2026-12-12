/**
 * Script Rào Chắn Tự Động Đa Ngôn Ngữ (Automated i18n Guard Scanner)
 * Mô phỏng tiêu chuẩn máy kiểm của Excel / Word:
 * Quét toàn bộ file giao diện của Web Khách và Bảng Quản Trị thuộc phạm vi đa ngôn ngữ.
 * Phát hiện bất kỳ chuỗi tiếng Việt ghi cứng nào không đi qua hàm dịch t() hoặc nhánh song ngữ.
 * Tự động dừng build/deploy với exit code 1 khi có vi phạm.
 */

const fs = require('fs');
const path = require('path');

const VIETNAMESE_ACCENT_REGEX = /[àáạảãâầấậẩẫăằắặẳẵèéẹẻẽêềếệểễìíịỉĩòóọỏõôồốộổỗơờớợởỡùúụủũưừứựửữỳýỵỷỹđÀÁẠẢÃÂẦẤẬẨẪĂẰẮẶẲẴÈÉẸẺẼÊỀẾỆỂỄÌÍỊỈĨÒÓỌỎÕÔỒỐỘỔỖƠỜỚỢỞỠÙÚỤỦŨƯỪỨỰỬỮỲÝỴỶỸĐ]/;

// Danh mục các file giao diện cốt lõi của Web Khách & Bảng Quản Trị (In-scope files)
const IN_SCOPE_UI_FILES = [
  'src/App.tsx',
  'src/components/app/AppSecondaryModals.tsx',
  'src/components/FloatingAnnouncement.tsx',
  'src/components/MarketingNotificationToast.tsx',
  'src/components/mall/UniversalMallView.tsx',
  'src/components/seller/SellerCenterView.tsx',
  'src/admin/AdminApp.tsx',
  'src/admin/components/AdminSidebar.tsx',
  'src/admin/components/AdminTopbar.tsx',
  'src/admin/components/MultiLineAnalyticsChart.tsx',
  'src/admin/components/RecentBalanceChangesWidget.tsx',
  'src/admin/components/ui/DataTable.tsx',
  'src/admin/modules/DashboardModule.tsx',
  'src/admin/modules/OrdersModule.tsx',
  'src/admin/modules/MembersModule.tsx',
  'src/admin/modules/HomepageSectionsModule.tsx',
  'src/components/ProductDetailModal.tsx',
  'src/components/ProductCheckoutModal.tsx',
  'src/components/shipping/ShippingTrackingModal.tsx',
  'src/components/voucher/ShopeeCouponModal.tsx',
  'src/components/PackageShareModal.tsx',
  'src/components/ProductReviewsSection.tsx',
  'src/components/AuthModal.tsx',
  'src/admin/modules/SupplierConnectorsModule.tsx',
  'src/admin/modules/InterShopAffiliateModule.tsx',
  'src/admin/modules/SellerSepayGatewayModule.tsx',
  'src/admin/modules/BrandIdentityModule.tsx',
  'src/components/seller/SellerAffiliateManager.tsx',
  'src/components/seller/SellerSepayManager.tsx',
  'src/components/seller/SellerPortalApp.tsx',
  'src/components/seller/SellerPortalSidebar.tsx',
  'src/components/seller/SellerPortalTopbar.tsx',
  'src/components/seller/SellerOnboardingLanding.tsx',
  'src/components/seller/PublicStoreView.tsx',
  'src/components/seller/SellerStorefrontStudio.tsx',
  'src/components/seller/SellerProductGalleryUploader.tsx',
  'src/components/seller/SellerProductEditorModal.tsx',
  'src/components/seller/SellerVouchersManager.tsx',
  'src/components/cart/CartDrawerModal.tsx',
  'src/components/chat/ChatThreadPane.tsx',
  'src/components/chat/ChatSettingsPopover.tsx',
  'src/components/chat/ConversationContextPanel.tsx',
  'src/components/chat/MessagesCenterView.tsx',
  'src/components/chat/QuickChatWidget.tsx',
  'src/components/seller/SellerMessagesTab.tsx',
  'src/components/seller/SellerDailyBillingManager.tsx',
  'src/admin/modules/MessagesModule.tsx',
  'src/admin/modules/AdminDailyBillingSubPanel.tsx',
  'src/admin/modules/ScamRiskModule.tsx',
  'src/admin/modules/AdminMomoGatewayPanel.tsx',
  'src/components/seller/SellerMomoPanel.tsx',
  'src/admin/components/AdminTrustDrawer.tsx',
  'src/components/ShopRiskBanner.tsx',
  'src/components/peer-market/PeerMarketView.tsx',
  'src/components/peer-market/PeerOfferChatCard.tsx',
  'src/admin/modules/PeerMarketModule.tsx',
  'src/components/legal/TermsOfServiceView.tsx',
  'src/components/legal/LegalDocumentShell.tsx',
  'src/components/legal/SellerRulesView.tsx',
  'src/components/legal/PrivacyPolicyView.tsx',
  'src/components/legal/SupportCenterView.tsx',
  'src/components/legal/LegalEntityIdentityBlock.tsx',
  'src/components/legal/CommercePolicyView.tsx',
  'src/components/sponsored/ExternalSponsoredLeaveDialog.tsx',
  'src/components/sponsored/FeaturedStoresStrip.tsx',
  'src/components/sponsored/SponsoredSlotCard.tsx',
  'src/components/sponsored/SponsoredAdsPortalView.tsx',
  'src/admin/modules/SponsoredSlotsModule.tsx',
  'src/components/seller/SellerSponsoredManager.tsx',
  'src/components/mall/MallFooter.tsx',
  'src/components/mall/SafeShoppingStepsStrip.tsx',
  'src/admin/modules/DigitalFeaturesModule.tsx',
  'src/components/digital/OfferComparePanel.tsx',
  'src/components/digital/DigitalWatchModal.tsx',
  'src/components/digital/PickBundleModal.tsx',
  'src/components/seller/SellerDigitalBundlesPanel.tsx',
  'src/components/seller/SellerTelegramBotManager.tsx',
  'src/admin/modules/AdminSellerTelegramBotsModule.tsx',
  'src/admin/components/AiTraceLogsModal.tsx',
  'src/admin/modules/AiControlCenterModule.tsx',
  'src/admin/modules/AutomationCenterModule.tsx',
  'src/admin/modules/D1BillingGuardCard.tsx',
  'src/components/deal-hunter/DealHunterPageView.tsx',
  'src/components/deal-hunter/DealHunterWorkspace.tsx',
  'src/components/seller/SellerDealHunterManager.tsx',
  'src/admin/modules/AdminDealHunterModule.tsx',
  // Post-00a5647 audit (P2-3): storefront & admin files touched on 11/12 must stay 100% t()-driven
  'src/components/StoreView.tsx',
  'src/components/ProductCard.tsx',
  'src/admin/modules/SellerMarketplaceConfigPanel.tsx',
  'src/components/UserProfileModal.tsx',
  'src/components/seller/SellerPromoExtensionPanel.tsx',
  'src/admin/modules/AdminPromoExtensionsPanel.tsx',
  'src/admin/modules/AdminCryptoGatewayPanel.tsx',
  'src/admin/modules/AdminAlipayGatewayPanel.tsx',
  'src/components/seller/SellerCryptoPanel.tsx',
  'src/components/seller/SellerAlipayPanel.tsx',
];

// Danh mục toàn bộ các thư mục giao diện UI (khi chạy ở chế độ audit toàn sàn --all)
const ALL_SCAN_PATHS = [
  path.join(__dirname, '..', 'src', 'App.tsx'),
  path.join(__dirname, '..', 'src', 'admin', 'AdminApp.tsx'),
  path.join(__dirname, '..', 'src', 'admin', 'components'),
  path.join(__dirname, '..', 'src', 'admin', 'modules'),
  path.join(__dirname, '..', 'src', 'components'),
];

// Whitelist các từ khóa hợp lệ (tên game bản quyền, tên thương hiệu, mã đơn, công nghệ, ngân hàng)
const ALLOWED_KEYWORDS = [
  'Pine Universal Mall',
  'Pine Mall',
  'Universal Mall',
  'Shopee',
  'Garena',
  'GHTK',
  'GHN',
  'Viettel Post',
  'VNPost',
  'VietQR',
  'SePay',
  'Telegram',
  'Võ Lâm',
  'Liên Quân',
  'Genshin',
  'Honkai',
  'Hiệp Khách',
  'Tây Du',
  'Kiếm Hiệp',
  'NAPAS',
  'TPBank',
  'MBBank',
  'MALL50K',
  'FREESHIP',
  'ORD-',
  'SPX',
  'Ahamove',
  'Core',
];

// Thu thập danh sách file giao diện (.tsx)
function collectUiFiles(targets) {
  const result = [];
  for (const target of targets) {
    if (!fs.existsSync(target)) continue;
    const stat = fs.statSync(target);
    if (stat.isFile()) {
      if (/\.(tsx|jsx)$/.test(target)) result.push(target);
    } else if (stat.isDirectory()) {
      const entries = fs.readdirSync(target);
      for (const entry of entries) {
        const full = path.join(target, entry);
        const subStat = fs.statSync(full);
        if (subStat.isDirectory()) {
          if (!['node_modules', 'dist', 'locales', 'services', 'data', 'types'].includes(entry)) {
            result.push(...collectUiFiles([full]));
          }
        } else if (/\.(tsx|jsx)$/.test(entry) && !entry.includes('.test.') && !entry.includes('.spec.')) {
          result.push(full);
        }
      }
    }
  }
  return [...new Set(result)];
}

/**
 * Quét một file giao diện tìm chuỗi tiếng Việt ghi cứng ngoài từ điển
 */
function scanUiFile(filePath) {
  const content = fs.readFileSync(filePath, 'utf-8');
  const lines = content.split('\n');
  const violations = [];

  let inBlockComment = false;

  for (let idx = 0; idx < lines.length; idx++) {
    const rawLine = lines[idx];
    const lineNum = idx + 1;
    const trimmed = rawLine.trim();

    // 1. Quản lý block comments
    if (inBlockComment) {
      if (trimmed.includes('*/')) inBlockComment = false;
      continue;
    }
    if (trimmed.startsWith('/*')) {
      if (!trimmed.includes('*/')) inBlockComment = true;
      continue;
    }

    // 2. Bỏ qua dòng comment đơn & chỉ thị bỏ qua
    if (trimmed.startsWith('//') || trimmed.startsWith('{/*')) continue;
    if (trimmed.includes('@i18n-ignore') || trimmed.includes('/* i18n-ignore */')) continue;
    if (trimmed.startsWith('import ') || trimmed.startsWith('export type ') || trimmed.startsWith('interface ')) continue;
    if (trimmed.startsWith('console.')) continue;

    // 3. Nếu dòng không có ký tự tiếng Việt có dấu -> Bỏ qua
    if (!VIETNAMESE_ACCENT_REGEX.test(rawLine)) continue;

    // Loại bỏ comment cuối dòng
    const cleanLine = rawLine.replace(/\/\/.*$/, '').replace(/\{\/\*.*?\*\/\}/g, '');

    // 4. Kiểm tra xem dòng có hàm dịch t(...)/tr(...) hoặc toán tử song ngữ không
    const isHandledByI18n =
      /\b(?:t|tr)\s*(\(|\.|\?\.|\bglossary\b)/.test(cleanLine) ||
      /\b(isEn)\b|\blanguage\s*===/ .test(cleanLine) ||
      /\bformat(Currency|DateTime|Number|Vnd|Core)\b/.test(cleanLine);

    if (isHandledByI18n) {
      continue;
    }

    // Kiểm tra thêm xem dòng này có nằm trong nhánh ternary isEn hoặc tr(...) gần đó (trong phạm vi 4 dòng trước)
    let isInsideBilingualTernary = false;
    const lookbackStart = Math.max(0, idx - 4);
    const lookbackWindow = lines.slice(lookbackStart, idx).map((l) => l.trim()).join(' ');
    if (/\b(isEn|language\s*===)\s*(?:['"][^'"]+['"]\s*)?\?|\btr\s*\(/.test(lookbackWindow)) {
      isInsideBilingualTernary = true;
    }
    if (isInsideBilingualTernary) {
      continue;
    }

    // 5. Kiểm tra JSX Text trần: > ... tiếng Việt ... <
    const jsxTextMatches = cleanLine.match(/>([^<>{}]*[àáạảãâầấậẩẫăằắặẳẵèéẹẻẽêềếệểễìíịỉĩòóọỏõôồốộổỗơờớợởỡùúụủũưừứựửữỳýỵỷỹđÀÁẠẢÃÂẦẤẬẨẪĂẰẮẶẲẴÈÉẸẺẼÊỀẾỆỂỄÌÍỊỈĨÒÓỌỎÕÔỒỐỘỔỖƠỜỚỢỞỠÙÚỤỦŨƯỪỨỰỬỮỲÝỴỶỸĐ][^<>{}]*)</g);
    if (jsxTextMatches) {
      for (const m of jsxTextMatches) {
        const textVal = m.slice(1, -1).trim();
        const isWhitelisted = ALLOWED_KEYWORDS.some((kw) => textVal.includes(kw));
        if (!isWhitelisted && VIETNAMESE_ACCENT_REGEX.test(textVal)) {
          violations.push({
            line: lineNum,
            type: 'JSX_TEXT_HARDCODED',
            content: textVal,
            snippet: trimmed,
          });
        }
      }
    }

    // 6. Kiểm tra các thuộc tính JSX tĩnh: title="...", placeholder="...", alt="...", label="..."
    const jsxAttrMatches = cleanLine.match(/\b(title|placeholder|alt|label|aria-label)\s*=\s*(["'])([^"']*[àáạảãâầấậẩẫăằắặẳẵèéẹẻẽêềếệểễìíịỉĩòóọỏõôồốộổỗơờớợởỡùúụủũưừứựửữỳýỵỷỹđÀÁẠẢÃÂẦẤẬẨẪĂẰẮẶẲẴÈÉẸẺẼÊỀẾỆỂỄÌÍỊỈĨÒÓỌỎÕÔỒỐỘỔỖƠỜỚỢỞỠÙÚỤỦŨƯỪỨỰỬỮỲÝỴỶỸĐ][^"']*)\2/g);
    if (jsxAttrMatches) {
      for (const m of jsxAttrMatches) {
        const attrVal = m.replace(/^[a-z-]+\s*=\s*["']|["']$/g, '').trim();
        const isWhitelisted = ALLOWED_KEYWORDS.some((kw) => attrVal.includes(kw));
        if (!isWhitelisted && VIETNAMESE_ACCENT_REGEX.test(attrVal)) {
          violations.push({
            line: lineNum,
            type: 'JSX_ATTR_HARDCODED',
            content: attrVal,
            snippet: trimmed,
          });
        }
      }
    }

    // 7. Kiểm tra Template Literal nằm trực tiếp trong JSX: {`... tiếng Việt ...`}
    const jsxTemplateMatches = cleanLine.match(/\{\s*`([^\`]*[àáạảãâầấậẩẫăằắặẳẵèéẹẻẽêềếệểễìíịỉĩòóọỏõôồốộổỗơờớợởỡùúụủũưừứựửữỳýỵỷỹđÀÁẠẢÃÂẦẤẬẨẪĂẰẮẶẲẴÈÉẸẺẼÊỀẾỆỂỄÌÍỊỈĨÒÓỌỎÕÔỒỐỘỔỖƠỜỚỢỞỠÙÚỤỦŨƯỪỨỰỬỮỲÝỴỶỸĐ][^\`]*)`\s*\}/g);
    if (jsxTemplateMatches) {
      for (const m of jsxTemplateMatches) {
        const tplVal = m.replace(/^\{\s*`|`\s*\}$/g, '').trim();
        const isWhitelisted = ALLOWED_KEYWORDS.some((kw) => tplVal.includes(kw));
        if (!isWhitelisted && VIETNAMESE_ACCENT_REGEX.test(tplVal)) {
          violations.push({
            line: lineNum,
            type: 'JSX_TEMPLATE_LITERAL_HARDCODED',
            content: tplVal,
            snippet: trimmed,
          });
        }
      }
    }
    // 8. Kiểm tra chuỗi tiếng Việt ghi cứng bên trong showToast(...) / onShowToast(...) trên cùng dòng
    const toastHardcodedMatches = cleanLine.match(
      /\b(?:showToast|onShowToast)\s*\([^)]*(['"`])([^'"`]*[àáạảãâầấậẩẫăằắặẳẵèéẹẻẽêềếệểễìíịỉĩòóọỏõôồốộổỗơờớợởỡùúụủũưừứựửữỳýỵỷỹđÀÁẠẢÃÂẦẤẬẨẪĂẰẮẶẲẴÈÉẸẺẼÊỀẾỆỂỄÌÍỊỈĨÒÓỌỎÕÔỒỐỘỔỖƠỜỚỢỞỠÙÚỤỦŨƯỪỨỰỬỮỲÝỴỶỸĐ][^'"`]*)\1/g
    );
    if (toastHardcodedMatches) {
      for (const m of toastHardcodedMatches) {
        const isWhitelisted = ALLOWED_KEYWORDS.some((kw) => m.includes(kw));
        if (!isWhitelisted && VIETNAMESE_ACCENT_REGEX.test(m)) {
          violations.push({
            line: lineNum,
            type: 'TOAST_JS_HARDCODED',
            content: m.trim().slice(0, 120),
            snippet: trimmed,
          });
        }
      }
    }
  }

  // 9. Kiểm tra lời gọi showToast(...) / onShowToast(...) viết nhiều dòng (cân bằng dấu ngoặc, lọc comment, kiểm từng đối số độc lập)
  const toastCallStartRe = /\b(?:showToast|onShowToast)\s*\(/g;
  let tcMatch;
  while ((tcMatch = toastCallStartRe.exec(content)) !== null) {
    const openIdx = tcMatch.index + tcMatch[0].length - 1;
    let depth = 0;
    let inQuote = null;
    let escaped = false;
    let closeIdx = -1;
    for (let i = openIdx; i < Math.min(content.length, openIdx + 1200); i++) {
      const ch = content[i];
      if (escaped) {
        escaped = false;
        continue;
      }
      if (inQuote) {
        if (ch === '\\') escaped = true;
        else if (ch === inQuote) inQuote = null;
        continue;
      }
      if (ch === '/' && content[i + 1] === '/') {
        const nl = content.indexOf('\n', i);
        i = nl === -1 ? content.length : nl;
        continue;
      }
      if (ch === '/' && content[i + 1] === '*') {
        const endC = content.indexOf('*/', i + 2);
        i = endC === -1 ? content.length : endC + 1;
        continue;
      }
      if (ch === "'" || ch === '"' || ch === '`') {
        inQuote = ch;
        continue;
      }
      if (ch === '(') depth++;
      else if (ch === ')') {
        depth--;
        if (depth === 0) {
          closeIdx = i;
          break;
        }
      }
    }
    if (closeIdx <= openIdx) continue;
    const rawArgs = content.slice(openIdx + 1, closeIdx);
    if (!rawArgs.includes('\n')) continue; // single-line already checked above
    if (rawArgs.includes('@i18n-ignore') || rawArgs.includes('/* i18n-ignore */')) continue;

    // Strip line & block comments inside rawArgs before inspecting individual arguments
    const cleanArgs = rawArgs
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/\/\/[^\n]*/g, '');
    if (!VIETNAMESE_ACCENT_REGEX.test(cleanArgs)) continue;

    // Split top-level comma-separated arguments so a translated arg #1 cannot hide a hardcoded Vietnamese arg #2!
    const topArgs = [];
    let argBuf = '';
    let aDepth = 0;
    let aBrace = 0;
    let aBracket = 0;
    let aQuote = null;
    let aEsc = false;
    for (let i = 0; i < cleanArgs.length; i++) {
      const ch = cleanArgs[i];
      if (aEsc) {
        argBuf += ch;
        aEsc = false;
        continue;
      }
      if (aQuote) {
        argBuf += ch;
        if (ch === '\\') aEsc = true;
        else if (ch === aQuote) aQuote = null;
        continue;
      }
      if (ch === "'" || ch === '"' || ch === '`') {
        aQuote = ch;
        argBuf += ch;
        continue;
      }
      if (ch === '(') aDepth++;
      else if (ch === ')') aDepth = Math.max(0, aDepth - 1);
      else if (ch === '{') aBrace++;
      else if (ch === '}') aBrace = Math.max(0, aBrace - 1);
      else if (ch === '[') aBracket++;
      else if (ch === ']') aBracket = Math.max(0, aBracket - 1);
      else if (ch === ',' && aDepth === 0 && aBrace === 0 && aBracket === 0) {
        topArgs.push(argBuf.trim());
        argBuf = '';
        continue;
      }
      argBuf += ch;
    }
    if (argBuf.trim()) topArgs.push(argBuf.trim());

    for (const argExpr of topArgs) {
      if (!VIETNAMESE_ACCENT_REGEX.test(argExpr)) continue;
      // Only skip this specific argument if THIS argument itself uses t()/tr()/isEn/language ===
      if (/\b(?:t|tr|tRef\.current)\s*\(|\b(?:isEn|isEnRef\.current)\b|\blanguage\s*===/.test(argExpr)) continue;
      const beforeStr = content.slice(0, tcMatch.index);
      const callLine = beforeStr.split(/\r?\n/).length;
      violations.push({
        line: callLine,
        type: 'TOAST_JS_MULTILINE_HARDCODED',
        content: argExpr.replace(/\s+/g, ' ').trim().slice(0, 120),
        snippet: (lines[callLine - 1] || '').trim(),
      });
      break;
    }
  }

  return violations;
}

function collectLeafKeys(obj, prefix = '', out = []) {
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) {
    if (prefix) out.push(prefix);
    return out;
  }
  for (const [k, v] of Object.entries(obj)) {
    const next = prefix ? `${prefix}.${k}` : k;
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      collectLeafKeys(v, next, out);
    } else {
      out.push(next);
    }
  }
  return out;
}

function runScanner() {
  const isAll = process.argv.includes('--all');
  console.log('🛡️  [I18N GUARD SCANNER] Khởi chạy máy kiểm tự động chuỗi tiếng Việt ghi cứng...');
  const nowUtc = new Date().toISOString();
  console.log(`   Timestamp: ${nowUtc}`);

  const viJsonPath = path.join(__dirname, '..', 'src', 'locales', 'vi.json');
  const enJsonPath = path.join(__dirname, '..', 'src', 'locales', 'en.json');
  const viObj = JSON.parse(fs.readFileSync(viJsonPath, 'utf8'));
  const enObj = JSON.parse(fs.readFileSync(enJsonPath, 'utf8'));
  const viKeys = collectLeafKeys(viObj);
  const enKeys = collectLeafKeys(enObj);
  const viSet = new Set(viKeys);
  const enSet = new Set(enKeys);
  const missingInEn = viKeys.filter((k) => !enSet.has(k));
  const missingInVi = enKeys.filter((k) => !viSet.has(k));
  const matchedKeys = viKeys.length - missingInEn.length;
  console.log(
    `   [LOCALE_KEY_PARITY] vi=${viKeys.length} en=${enKeys.length} matched=${matchedKeys}/${viKeys.length} missingInEn=${missingInEn.length} missingInVi=${missingInVi.length}`
  );
  if (missingInEn.length > 0 || missingInVi.length > 0) {
    console.error('🚨 [LOCALE PARITY FAILED] Phát hiện lệch khóa giữa vi.json và en.json!');
    if (missingInEn.length > 0) console.error('   Thiếu trong en.json:', missingInEn.slice(0, 20).join(', '));
    if (missingInVi.length > 0) console.error('   Thiếu trong vi.json:', missingInVi.slice(0, 20).join(', '));
    process.exit(1);
  }

  let filesToScan = [];
  if (isAll) {
    filesToScan = collectUiFiles(ALL_SCAN_PATHS);
    console.log(`   [CHẾ ĐỘ AUDIT TOÀN SÀN] Đang quét toàn bộ ${filesToScan.length} file giao diện (.tsx)...`);
  } else {
    filesToScan = IN_SCOPE_UI_FILES.map((rel) => path.join(__dirname, '..', rel));
    console.log(`   [PHẠM VI ĐA NGÔN NGỮ CHUẨN] Đang quét ${filesToScan.length} file giao diện cốt lõi (Web Khách & Bảng Quản Trị)...`);
    console.log(`   [DANH SÁCH FILE QUÉT]: ${IN_SCOPE_UI_FILES.join(', ')}`);
  }

  let totalViolations = 0;
  const violationResults = [];

  for (const f of filesToScan) {
    if (!fs.existsSync(f)) continue;
    const violations = scanUiFile(f);
    if (violations.length > 0) {
      totalViolations += violations.length;
      violationResults.push({ file: f, violations });
    }
  }

  // Strict zero-ternary guard cho các file đã chuẩn hóa 100% sang t()
  const STRICT_NO_TERNARY_FILES = [
    'src/components/Header.tsx',
    'src/components/AuthModal.tsx',
    'src/admin/components/AdminSidebar.tsx',
    'src/components/wishlist/WishlistDrawerModal.tsx',
    'src/admin/modules/AutomationCenterModule.tsx',
  'src/admin/modules/D1BillingGuardCard.tsx',
    'src/components/ProductDetailModal.tsx',
    'src/components/deal-hunter/DealHunterPageView.tsx',
    'src/components/deal-hunter/DealHunterWorkspace.tsx',
    'src/components/StoreView.tsx',
    'src/components/ProductCard.tsx',
    'src/admin/modules/SellerMarketplaceConfigPanel.tsx',
    'src/components/UserProfileModal.tsx',
  ];
  for (const rel of STRICT_NO_TERNARY_FILES) {
    const abs = path.join(__dirname, '..', rel);
    if (!fs.existsSync(abs)) continue;
    const lines = fs.readFileSync(abs, 'utf8').split('\n');
    const ternaryViolations = [];
    lines.forEach((line, idx) => {
      if (/\bisEn\s*\?/.test(line)) {
        ternaryViolations.push({
          line: idx + 1,
          type: 'TERNARY_IS_EN',
          content: 'isEn ? ... : ...',
          snippet: line.trim().slice(0, 120),
        });
      }
    });
    if (ternaryViolations.length > 0) {
      totalViolations += ternaryViolations.length;
      violationResults.push({ file: abs, violations: ternaryViolations });
    }
  }

  if (totalViolations > 0) {
    console.error('\n' + '='.repeat(80));
    console.error('🚨 [I18N SCANNER FAILED] PHÁT HIỆN CHUỖI TIẾNG VIỆT GHI CỨNG NGOÀI TỪ ĐIỂN!');
    console.error('   Quy trình Build / Deploy bị CHẶN ĐỨNG theo tiêu chuẩn đa ngôn ngữ Excel/Word.');
    console.error(`   Tổng số vi phạm: ${totalViolations} chuỗi.\n`);

    violationResults.forEach((res) => {
      const relPath = path.relative(path.join(__dirname, '..'), res.file).replace(/\\/g, '/');
      console.error(`📁 File: ${relPath} (${res.violations.length} lỗi):`);
      res.violations.forEach((v) => {
        console.error(`   • Dòng ${v.line} [${v.type}]: "${v.content}"`);
        console.error(`     Snippet: ${v.snippet}`);
      });
      console.error('');
    });

    console.error('💡 Hướng dẫn sửa chữa:');
    console.error('   1. Đưa chuỗi vào src/locales/vi.json & en.json hoặc glossary.json.');
    console.error('   2. Gọi hiển thị qua hàm dịch: t("key") hoặc {isEn ? "English" : "Tiếng Việt"}.');
    console.error('   3. Với tên riêng/mã đơn ngoại lệ: thêm từ vào ALLOWED_KEYWORDS hoặc ghi chú // @i18n-ignore.');
    console.error('='.repeat(80) + '\n');
    process.exit(1);
  }

  console.log(`✅ [I18N SCANNER PASSED] Đã quét sạch ${filesToScan.length} file giao diện.`);
  console.log('   🎉 0 chuỗi tiếng Việt ghi cứng ngoài từ điển! Sẵn sàng cho quy trình build & deploy.\n');
}

if (require.main === module) {
  runScanner();
}

module.exports = { runScanner, scanUiFile, collectUiFiles, IN_SCOPE_UI_FILES };
