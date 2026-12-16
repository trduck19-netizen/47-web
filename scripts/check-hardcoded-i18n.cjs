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
  'src/components/mall/ExternalLinkConfirmDialog.tsx',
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
  'src/components/checkout/UniversalQrPaymentBox.tsx',
  'src/components/seller/SellerUniversalQrPanel.tsx',
  'src/admin/modules/AdminUniversalQrPanel.tsx',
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
  'src/components/seller/SellerDiscordBotManager.tsx',
  'src/admin/modules/AdminSellerTelegramBotsModule.tsx',
  'src/admin/components/AdminSellerDiscordBotsPanel.tsx',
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
  'src/admin/modules/SecurityLogsModule.tsx',
  'src/components/bounty/BuyerBountyModal.tsx',
  'src/components/seller/SellerBountyProposalsPanel.tsx',
  'src/components/seller/SellerRemoteMcpCard.tsx',
  'src/components/seller/SellerR2ReleasesPanel.tsx',
  'src/components/shared/ZeroResultDemandCard.tsx',
  'src/admin/components/AiMarketplaceKpiCard.tsx',
  'src/components/shared/WebPushToggleCard.tsx',
  'src/components/seller/SellerSaasProCard.tsx',
  // Wave 3 (16/12): 100% 6-language Storefront UI & Modals lock (25 formerly-baseline files)
  'src/components/AdminView.tsx',
  'src/components/AllUpcomingGamesModal.tsx',
  'src/components/BookmarkDrawer.tsx',
  'src/components/CodePlaygroundModal.tsx',
  'src/components/DownloadAppModal.tsx',
  'src/components/GameEventsList.tsx',
  'src/components/GiveawaysView.tsx',
  'src/components/GrowthCenterModal.tsx',
  'src/components/LuckyWheelSection.tsx',
  'src/components/MissionDetailModal.tsx',
  'src/components/MissionsView.tsx',
  'src/components/MyReceivedCodesModal.tsx',
  'src/components/ProductModal.tsx',
  'src/components/ShareModal.tsx',
  'src/components/StorefrontView.tsx',
  'src/components/SubmitCodeModal.tsx',
  'src/components/TelegramHomeBanner.tsx',
  'src/components/TelegramView.tsx',
  'src/components/TodayCodesView.tsx',
  'src/components/UtilitiesView.tsx',
  'src/components/countdown/EventCountdownBadge.tsx',
  'src/components/game/GameDownloadSection.tsx',
  'src/components/notification/EmailSubscriptionModal.tsx',
  'src/components/showcase/PlatformSolutionsView.tsx',
  'src/components/showcase/PlatformFeaturesView.tsx',
  'src/components/solutions/PlatformSolutionsView.tsx',

  // Wave 4A (16/12): 100% 6-language Admin Portal lock (47 additional Admin files)
  'src/admin/components/AdminLayout.tsx',
  'src/admin/components/AdminLoginGuard.tsx',
  'src/admin/components/AdminModuleSkeleton.tsx',
  'src/admin/components/ErrorBoundary.tsx',
  'src/admin/components/LuckyWheelAdminManager.tsx',
  'src/admin/components/TemporaryAuditTokenManager.tsx',
  'src/admin/components/UniversalTemplateModal.tsx',
  'src/admin/components/VirtualLayerAnalytics.tsx',
  'src/admin/components/ui/ConfirmModal.tsx',
  'src/admin/components/ui/DuplicateCodesModal.tsx',
  'src/admin/components/ui/FormModal.tsx',
  'src/admin/components/ui/ImageUploadInput.tsx',
  'src/admin/components/ui/PackageManagerSection.tsx',
  'src/admin/components/ui/ProductGalleryUpload.tsx',
  'src/admin/components/ui/QuickFomoAdjustModal.tsx',
  'src/admin/components/ui/SearchableGameSelect.tsx',
  'src/admin/components/ui/StatCard.tsx',
  'src/admin/components/ui/StatusBadge.tsx',
  'src/admin/components/ui/Step2VerificationModal.tsx',
  'src/admin/modules/AdminGameEventsSubModule.tsx',
  'src/admin/modules/ApiKeysModule.tsx',
  'src/admin/modules/CodeInventoryModule.tsx',
  'src/admin/modules/ContentCMSModule.tsx',
  'src/admin/modules/CrawlerModule.tsx',
  'src/admin/modules/EmailNotificationModule.tsx',
  'src/admin/modules/EventSchedulerModule.tsx',
  'src/admin/modules/FirstPurchaseModule.tsx',
  'src/admin/modules/FloatingNotificationModule.tsx',
  'src/admin/modules/FreeCodesModule.tsx',
  'src/admin/modules/GamesModule.tsx',
  'src/admin/modules/GiftcodesModerationModule.tsx',
  'src/admin/modules/GrowthModule.tsx',
  'src/admin/modules/MarketingModule.tsx',
  'src/admin/modules/MissionsModule.tsx',
  'src/admin/modules/NewsModule.tsx',
  'src/admin/modules/PlatformLeadsModule.tsx',
  'src/admin/modules/PrivateCodesModule.tsx',
  'src/admin/modules/ProductsModule.tsx',
  'src/admin/modules/ProfileModule.tsx',
  'src/admin/modules/SePayModule.tsx',
  'src/admin/modules/SellerModerationModule.tsx',
  'src/admin/modules/TelegramModule.tsx',
  'src/admin/modules/TranslationsModule.tsx',
  'src/admin/modules/UpcomingGamesSection.tsx',
  'src/admin/modules/UtilitiesModule.tsx',
  'src/admin/modules/VouchersModule.tsx',
  'src/admin/modules/WalletModule.tsx',
  // v1.2 Final: 10 Digital Categories & Payment Country Flags (SVG flags + Seller config card)
  'src/components/common/CountryFlagSvg.tsx',
  'src/components/common/PaymentCountryBadge.tsx',
  'src/components/seller/SellerPaymentCountryCard.tsx',
  'src/components/LanguageSelector.tsx',
];

// Danh mục toàn bộ thư mục mã nguồn giao diện UI (quét 100% src/**/*.{tsx,jsx})
const ALL_SCAN_PATHS = [
  path.join(__dirname, '..', 'src'),
];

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
  // Wave 2 (16/12): 100% 6-language Seller Portal lock (20 files, 17 tabs)
  'src/components/seller/PublicStoreView.tsx',
  'src/components/seller/SellerAffiliateManager.tsx',
  'src/components/seller/SellerAlipayPanel.tsx',
  'src/components/seller/SellerBountyProposalsPanel.tsx',
  'src/components/seller/SellerCenterView.tsx',
  'src/components/seller/SellerCryptoPanel.tsx',
  'src/components/seller/SellerDailyBillingManager.tsx',
  'src/components/seller/SellerDealHunterManager.tsx',
  'src/components/seller/SellerDigitalBundlesPanel.tsx',
  'src/components/seller/SellerMessagesTab.tsx',
  'src/components/seller/SellerMomoPanel.tsx',
  'src/components/seller/SellerOnboardingLanding.tsx',
  'src/components/seller/SellerPortalApp.tsx',
  'src/components/seller/SellerPortalSidebar.tsx',
  'src/components/seller/SellerPortalTopbar.tsx',
  'src/components/seller/SellerProductEditorModal.tsx',
  'src/components/seller/SellerPromoExtensionPanel.tsx',
  'src/components/seller/SellerR2ReleasesPanel.tsx',
  'src/components/seller/SellerRemoteMcpCard.tsx',
  'src/components/seller/SellerSaasProCard.tsx',
  'src/components/seller/SellerSepayManager.tsx',
  'src/components/seller/SellerSponsoredManager.tsx',
  'src/components/seller/SellerStorefrontStudio.tsx',
  'src/components/seller/SellerTelegramBotManager.tsx',
  'src/components/seller/SellerVouchersManager.tsx',
  // Wave 3 (16/12): 100% 6-language Storefront lock
  'src/App.tsx',
  'src/components/AdminView.tsx',
  'src/components/AllUpcomingGamesModal.tsx',
  'src/components/BookmarkDrawer.tsx',
  'src/components/CodePlaygroundModal.tsx',
  'src/components/DownloadAppModal.tsx',
  'src/components/GameEventsList.tsx',
  'src/components/GiveawaysView.tsx',
  'src/components/GrowthCenterModal.tsx',
  'src/components/LuckyWheelSection.tsx',
  'src/components/MissionDetailModal.tsx',
  'src/components/MissionsView.tsx',
  'src/components/MyReceivedCodesModal.tsx',
  'src/components/ProductModal.tsx',
  'src/components/ShareModal.tsx',
  'src/components/StorefrontView.tsx',
  'src/components/SubmitCodeModal.tsx',
  'src/components/TelegramHomeBanner.tsx',
  'src/components/TelegramView.tsx',
  'src/components/TodayCodesView.tsx',
  'src/components/UtilitiesView.tsx',
  'src/components/countdown/EventCountdownBadge.tsx',
  'src/components/game/GameDownloadSection.tsx',
  'src/components/notification/EmailSubscriptionModal.tsx',
  'src/components/showcase/PlatformSolutionsView.tsx',
  'src/components/showcase/PlatformFeaturesView.tsx',
  'src/components/solutions/PlatformSolutionsView.tsx',
  'src/components/mall/UniversalMallView.tsx',
  'src/components/mall/MallFooter.tsx',
  'src/components/MarketingNotificationToast.tsx',
  'src/components/peer-market/PeerMarketView.tsx',
  'src/components/peer-market/PeerOfferChatCard.tsx',
  'src/components/sponsored/SponsoredAdsPortalView.tsx',
  'src/components/legal/SupportCenterView.tsx',
  'src/components/legal/LegalDocumentShell.tsx',
  'src/components/seo/LanguageSeoHead.tsx',
  'src/components/TurnstileWidget.tsx',

  // Wave 4A (16/12): 100% 6-language Admin Portal zero-ternary lock (77 files)
  'src/admin/AdminApp.tsx',
  'src/admin/components/AdminLayout.tsx',
  'src/admin/components/AdminLoginGuard.tsx',
  'src/admin/components/AdminModuleSkeleton.tsx',
  'src/admin/components/AdminTopbar.tsx',
  'src/admin/components/AdminTrustDrawer.tsx',
  'src/admin/components/AiMarketplaceKpiCard.tsx',
  'src/admin/components/AiTraceLogsModal.tsx',
  'src/admin/components/ErrorBoundary.tsx',
  'src/admin/components/LuckyWheelAdminManager.tsx',
  'src/admin/components/MultiLineAnalyticsChart.tsx',
  'src/admin/components/RecentBalanceChangesWidget.tsx',
  'src/admin/components/TemporaryAuditTokenManager.tsx',
  'src/admin/components/UniversalTemplateModal.tsx',
  'src/admin/components/VirtualLayerAnalytics.tsx',
  'src/admin/components/ui/ConfirmModal.tsx',
  'src/admin/components/ui/DataTable.tsx',
  'src/admin/components/ui/DuplicateCodesModal.tsx',
  'src/admin/components/ui/FormModal.tsx',
  'src/admin/components/ui/ImageUploadInput.tsx',
  'src/admin/components/ui/PackageManagerSection.tsx',
  'src/admin/components/ui/ProductGalleryUpload.tsx',
  'src/admin/components/ui/QuickFomoAdjustModal.tsx',
  'src/admin/components/ui/SearchableGameSelect.tsx',
  'src/admin/components/ui/StatCard.tsx',
  'src/admin/components/ui/StatusBadge.tsx',
  'src/admin/components/ui/Step2VerificationModal.tsx',
  'src/admin/modules/AdminAlipayGatewayPanel.tsx',
  'src/admin/modules/AdminCryptoGatewayPanel.tsx',
  'src/admin/modules/AdminDailyBillingSubPanel.tsx',
  'src/admin/modules/AdminDealHunterModule.tsx',
  'src/admin/modules/AdminGameEventsSubModule.tsx',
  'src/admin/modules/AdminMomoGatewayPanel.tsx',
  'src/admin/modules/AdminPromoExtensionsPanel.tsx',
  'src/admin/modules/AdminSellerTelegramBotsModule.tsx',
  'src/admin/modules/AiControlCenterModule.tsx',
  'src/admin/modules/ApiKeysModule.tsx',
  'src/admin/modules/BrandIdentityModule.tsx',
  'src/admin/modules/CodeInventoryModule.tsx',
  'src/admin/modules/ContentCMSModule.tsx',
  'src/admin/modules/CrawlerModule.tsx',
  'src/admin/modules/DashboardModule.tsx',
  'src/admin/modules/DigitalFeaturesModule.tsx',
  'src/admin/modules/EmailNotificationModule.tsx',
  'src/admin/modules/EventSchedulerModule.tsx',
  'src/admin/modules/FirstPurchaseModule.tsx',
  'src/admin/modules/FloatingNotificationModule.tsx',
  'src/admin/modules/FreeCodesModule.tsx',
  'src/admin/modules/GamesModule.tsx',
  'src/admin/modules/GiftcodesModerationModule.tsx',
  'src/admin/modules/GrowthModule.tsx',
  'src/admin/modules/HomepageSectionsModule.tsx',
  'src/admin/modules/InterShopAffiliateModule.tsx',
  'src/admin/modules/MarketingModule.tsx',
  'src/admin/modules/MembersModule.tsx',
  'src/admin/modules/MessagesModule.tsx',
  'src/admin/modules/MissionsModule.tsx',
  'src/admin/modules/NewsModule.tsx',
  'src/admin/modules/OrdersModule.tsx',
  'src/admin/modules/PeerMarketModule.tsx',
  'src/admin/modules/PlatformLeadsModule.tsx',
  'src/admin/modules/PrivateCodesModule.tsx',
  'src/admin/modules/ProductsModule.tsx',
  'src/admin/modules/ProfileModule.tsx',
  'src/admin/modules/ScamRiskModule.tsx',
  'src/admin/modules/SePayModule.tsx',
  'src/admin/modules/SecurityLogsModule.tsx',
  'src/admin/modules/SellerModerationModule.tsx',
  'src/admin/modules/SellerSepayGatewayModule.tsx',
  'src/admin/modules/SponsoredSlotsModule.tsx',
  'src/admin/modules/SupplierConnectorsModule.tsx',
  'src/admin/modules/TelegramModule.tsx',
  'src/admin/modules/TranslationsModule.tsx',
  'src/admin/modules/UpcomingGamesSection.tsx',
  'src/admin/modules/UtilitiesModule.tsx',
  'src/admin/modules/VouchersModule.tsx',
  'src/admin/modules/WalletModule.tsx',
  // v1.2 Final: 10 Digital Categories & Payment Country Flags (SVG flags + Seller config card)
  'src/components/common/CountryFlagSvg.tsx',
  'src/components/seller/SellerPaymentCountryCard.tsx',
];

const REPO_ROOT = path.join(__dirname, '..');
const DEFAULT_BASELINE_PATH = path.join(__dirname, 'i18n-baseline.json');

function toRepoPosixPath(absOrRelPath, rootDir = REPO_ROOT) {
  const rel = path.isAbsolute(absOrRelPath) ? path.relative(rootDir, absOrRelPath) : absOrRelPath;
  return String(rel || '').replace(/\\/g, '/').replace(/^\.\//, '');
}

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
  const content = fs.readFileSync(filePath, 'utf-8').replace(/\r\n?/g, '\n');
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

function loadI18nBaseline(baselinePath = DEFAULT_BASELINE_PATH) {
  if (!fs.existsSync(baselinePath)) return null;
  const parsed = JSON.parse(fs.readFileSync(baselinePath, 'utf8'));
  const normalizedByFile = {};
  for (const [k, v] of Object.entries(parsed?.byFile || {})) {
    const cleanKey = toRepoPosixPath(k);
    if (cleanKey && typeof v === 'number' && v >= 0) {
      normalizedByFile[cleanKey] = v;
    }
  }
  return {
    schemaVersion: parsed?.schemaVersion || 1,
    updatedAt: parsed?.updatedAt || null,
    totalScannedFiles: parsed?.totalScannedFiles ?? null,
    filesWithDebtCount: Object.keys(normalizedByFile).length,
    maxTotalViolations: typeof parsed?.maxTotalViolations === 'number' ? parsed.maxTotalViolations : 0,
    byFile: normalizedByFile,
  };
}

function scanStrictNoTernary(absPath) {
  if (!fs.existsSync(absPath)) return [];
  const lines = fs.readFileSync(absPath, 'utf8').replace(/\r\n?/g, '\n').split('\n');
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
  return ternaryViolations;
}

function evaluateRepoI18nRatchet({
  inScopeFiles = IN_SCOPE_UI_FILES,
  strictNoTernaryFiles = STRICT_NO_TERNARY_FILES,
  currentByFile = {},
  strictTernaryByFile = {},
  baseline = null,
}) {
  const inScopeSet = new Set(inScopeFiles.map((f) => toRepoPosixPath(f)));
  const strictTernarySet = new Set(strictNoTernaryFiles.map((f) => toRepoPosixPath(f)));

  const sortedCurrent = {};
  let totalViolations = 0;
  for (const rawKey of Object.keys(currentByFile).sort()) {
    const rel = toRepoPosixPath(rawKey);
    const count = Number(currentByFile[rawKey] || 0);
    sortedCurrent[rel] = count;
    totalViolations += count;
  }

  const inScopeRegressions = [];
  for (const rel of inScopeSet) {
    const cnt = sortedCurrent[rel] || 0;
    if (cnt > 0) {
      inScopeRegressions.push({ file: rel, current: cnt, allowed: 0, delta: cnt });
    }
  }

  const ternaryRegressions = [];
  for (const rel of strictTernarySet) {
    const cnt = Number(strictTernaryByFile[rel] || 0);
    if (cnt > 0) {
      ternaryRegressions.push({ file: rel, current: cnt, allowed: 0, delta: cnt });
    }
  }

  const baselineMap = baseline?.byFile || {};
  const perFileRegressions = [];
  let canRatchetDown = false;

  for (const [rel, cnt] of Object.entries(sortedCurrent)) {
    const allowed = inScopeSet.has(rel) ? 0 : (baseline ? (baselineMap[rel] ?? 0) : 0);
    if (cnt > allowed) {
      perFileRegressions.push({
        file: rel,
        current: cnt,
        allowed,
        delta: cnt - allowed,
        isNewOrCleanFile: !Object.prototype.hasOwnProperty.call(baselineMap, rel),
      });
    } else if (baseline && cnt < allowed) {
      canRatchetDown = true;
    }
  }
  for (const [rel, allowed] of Object.entries(baselineMap)) {
    if ((sortedCurrent[rel] || 0) < allowed) {
      canRatchetDown = true;
    }
  }

  const maxTotalViolations = baseline ? baseline.maxTotalViolations : 0;
  const totalCeilingExceeded = baseline ? totalViolations > maxTotalViolations : totalViolations > 0;
  if (baseline && totalViolations < maxTotalViolations) {
    canRatchetDown = true;
  }

  const passed =
    Boolean(baseline) &&
    inScopeRegressions.length === 0 &&
    ternaryRegressions.length === 0 &&
    perFileRegressions.length === 0 &&
    !totalCeilingExceeded;

  return {
    passed,
    totalFilesScanned: Object.keys(sortedCurrent).length,
    filesWithDebtCount: Object.values(sortedCurrent).filter((n) => n > 0).length,
    totalViolations,
    maxTotalViolations,
    totalCeilingExceeded,
    inScopeRegressions,
    ternaryRegressions,
    perFileRegressions,
    canRatchetDown,
  };
}

function buildBaselinePayload(currentByFile, totalFilesScanned) {
  const byFile = {};
  let total = 0;
  for (const rawKey of Object.keys(currentByFile).sort()) {
    const rel = toRepoPosixPath(rawKey);
    const cnt = Number(currentByFile[rawKey] || 0);
    if (cnt > 0) {
      byFile[rel] = cnt;
      total += cnt;
    }
  }
  return {
    schemaVersion: 1,
    updatedAt: new Date().toISOString(),
    totalScannedFiles: totalFilesScanned,
    filesWithDebtCount: Object.keys(byFile).length,
    maxTotalViolations: total,
    byFile,
  };
}

function runScanner() {
  const argv = process.argv.slice(2);
  const isStrictAll = argv.includes('--strict-all');
  const isInitBaseline = argv.includes('--init-baseline');
  const isUpdateBaseline = argv.includes('--update-baseline');
  const isVerboseAll = argv.includes('--all');
  const baselineArg = argv.find((a) => a.startsWith('--baseline='));
  const baselinePath = baselineArg ? path.resolve(REPO_ROOT, baselineArg.slice('--baseline='.length)) : DEFAULT_BASELINE_PATH;

  console.log('🛡️  [I18N GUARD SCANNER] Khởi chạy máy kiểm tự động đa ngôn ngữ toàn sàn (IN_SCOPE + src/**/*.{tsx,jsx} ratchet)...');
  const nowUtc = new Date().toISOString();
  console.log(`   Timestamp: ${nowUtc}`);

  const viJsonPath = path.join(REPO_ROOT, 'src', 'locales', 'vi.json');
  const enJsonPath = path.join(REPO_ROOT, 'src', 'locales', 'en.json');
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

  const allRepoFiles = collectUiFiles(ALL_SCAN_PATHS).sort();
  const inScopeSet = new Set(IN_SCOPE_UI_FILES.map((f) => toRepoPosixPath(f)));

  // Scan 100% src/**/*.{tsx,jsx} (plus ensure every IN_SCOPE file is included even if renamed/external)
  const fileMap = new Map();
  for (const f of allRepoFiles) {
    fileMap.set(toRepoPosixPath(f), f);
  }
  for (const rel of IN_SCOPE_UI_FILES) {
    const abs = path.join(REPO_ROOT, rel);
    if (fs.existsSync(abs)) fileMap.set(toRepoPosixPath(rel), abs);
  }

  const currentByFile = {};
  const detailsByFile = {};
  for (const [rel, abs] of [...fileMap.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
    const violations = scanUiFile(abs);
    currentByFile[rel] = violations.length;
    if (violations.length > 0) {
      detailsByFile[rel] = violations;
    }
  }

  const strictTernaryByFile = {};
  const strictTernaryDetails = {};
  for (const rel of STRICT_NO_TERNARY_FILES) {
    const abs = path.join(REPO_ROOT, rel);
    const tv = scanStrictNoTernary(abs);
    strictTernaryByFile[toRepoPosixPath(rel)] = tv.length;
    if (tv.length > 0) {
      strictTernaryDetails[toRepoPosixPath(rel)] = tv;
    }
  }

  const totalFilesScanned = Object.keys(currentByFile).length;

  if (isInitBaseline) {
    const evalInit = evaluateRepoI18nRatchet({
      inScopeFiles: IN_SCOPE_UI_FILES,
      strictNoTernaryFiles: STRICT_NO_TERNARY_FILES,
      currentByFile,
      strictTernaryByFile,
      baseline: buildBaselinePayload(currentByFile, totalFilesScanned),
    });
    if (evalInit.inScopeRegressions.length > 0 || evalInit.ternaryRegressions.length > 0) {
      console.error('🚨 [I18N BASELINE INIT FAILED] IN_SCOPE_UI_FILES hoặc STRICT_NO_TERNARY_FILES đang có vi phạm, phải bằng 0 trước khi chốt baseline.');
      process.exit(1);
    }
    const payload = buildBaselinePayload(currentByFile, totalFilesScanned);
    fs.writeFileSync(baselinePath, JSON.stringify(payload, null, 2) + '\n', 'utf8');
    console.log(
      `✅ [I18N BASELINE INITIALIZED] ${toRepoPosixPath(baselinePath)} | scanned=${payload.totalScannedFiles} debtFiles=${payload.filesWithDebtCount} maxTotalViolations=${payload.maxTotalViolations}`
    );
    return;
  }

  const existingBaseline = isStrictAll ? null : loadI18nBaseline(baselinePath);
  if (!isStrictAll && !existingBaseline) {
    console.error(`🚨 [I18N BASELINE MISSING] Không tìm thấy tệp bánh cóc ${toRepoPosixPath(baselinePath)}. Chạy --init-baseline trước.`);
    process.exit(1);
  }

  const evalRes = evaluateRepoI18nRatchet({
    inScopeFiles: IN_SCOPE_UI_FILES,
    strictNoTernaryFiles: STRICT_NO_TERNARY_FILES,
    currentByFile,
    strictTernaryByFile,
    baseline: isStrictAll ? { maxTotalViolations: 0, byFile: {} } : existingBaseline,
  });

  console.log(
    `   [PHẠM VI ĐA NGÔN NGỮ CHUẨN] IN_SCOPE_UI_FILES: ${IN_SCOPE_UI_FILES.length}/${IN_SCOPE_UI_FILES.length} tệp (vi phạm=${evalRes.inScopeRegressions.length})`
  );
  console.log(
    `   [RATCHET TOÀN SÀN src/**/*.{tsx,jsx}] Đã quét ${evalRes.totalFilesScanned} tệp | Tệp còn nợ: ${evalRes.filesWithDebtCount} | Tổng vi phạm: ${evalRes.totalViolations} / Trần baseline: ${evalRes.maxTotalViolations} | Hồi quy: ${evalRes.perFileRegressions.length}`
  );

  if (isVerboseAll) {
    console.log(`   [DANH SÁCH NỢ HIỆN TẠI (${evalRes.filesWithDebtCount} tệp)]:`);
    for (const rel of Object.keys(detailsByFile)) {
      const allowed = inScopeSet.has(rel) ? 0 : (existingBaseline?.byFile?.[rel] ?? 0);
      console.log(`      - ${rel}: ${detailsByFile[rel].length} (baseline=${allowed})`);
    }
  }

  if (isUpdateBaseline) {
    if (!evalRes.passed) {
      console.error('🚨 [I18N BASELINE UPDATE REJECTED] Có vi phạm tăng thêm so với baseline hiện tại — từ chối nới trần một chiều!');
      process.exit(1);
    }
    const nextPayload = buildBaselinePayload(currentByFile, totalFilesScanned);
    fs.writeFileSync(baselinePath, JSON.stringify(nextPayload, null, 2) + '\n', 'utf8');
    console.log(
      `✅ [I18N BASELINE RATCHETED] total=${existingBaseline.maxTotalViolations} -> ${nextPayload.maxTotalViolations} (debtFiles=${nextPayload.filesWithDebtCount})`
    );
    return;
  }

  if (!evalRes.passed) {
    console.error('\n' + '='.repeat(80));
    console.error('🚨 [I18N SCANNER FAILED] PHÁT HIỆN HỒI QUY CHUỖI TIẾNG VIỆT GHI CỨNG NGOÀI TỪ ĐIỂN!');
    console.error('   Quy trình Build / Deploy bị CHẶN ĐỨNG theo chuẩn bánh cóc 1 chiều.');
    console.error(
      `   IN_SCOPE lỗi=${evalRes.inScopeRegressions.length} | TERNARY_IS_EN lỗi=${evalRes.ternaryRegressions.length} | Hồi quy toàn sàn=${evalRes.perFileRegressions.length} | Tổng=${evalRes.totalViolations}/${evalRes.maxTotalViolations}\n`
    );

    const filesToReport = new Set([
      ...evalRes.inScopeRegressions.map((r) => r.file),
      ...evalRes.perFileRegressions.map((r) => r.file),
    ]);
    for (const rel of filesToReport) {
      const violations = detailsByFile[rel] || [];
      const reg = evalRes.perFileRegressions.find((r) => r.file === rel);
      const headerMeta = reg ? `current=${reg.current}, allowed=${reg.allowed}` : `strict=0`;
      console.error(`📁 File: ${rel} (${headerMeta}):`);
      violations.slice(0, 25).forEach((v) => {
        console.error(`   • Dòng ${v.line} [${v.type}]: "${v.content}"`);
        console.error(`     Snippet: ${v.snippet}`);
      });
      console.error('');
    }
    for (const tr of evalRes.ternaryRegressions) {
      const violations = strictTernaryDetails[tr.file] || [];
      console.error(`📁 File (STRICT_NO_TERNARY): ${tr.file} (${violations.length} lỗi):`);
      violations.slice(0, 25).forEach((v) => {
        console.error(`   • Dòng ${v.line} [${v.type}]: "${v.content}"`);
        console.error(`     Snippet: ${v.snippet}`);
      });
      console.error('');
    }

    console.error('💡 Hướng dẫn sửa chữa:');
    console.error('   1. Đưa chuỗi vào src/locales/vi.json & en.json (đủ 6 locales).');
    console.error('   2. Dùng hàm dịch t("key") / pickLocaleText(...) thay cho tiếng Việt ghi cứng.');
    console.error('   3. Nếu vừa giảm nợ i18n hợp lệ, chạy `node scripts/check-hardcoded-i18n.cjs --update-baseline` để siết giảm trần.');
    console.error('='.repeat(80) + '\n');
    process.exit(1);
  }

  console.log(
    `✅ [I18N SCANNER PASSED] IN_SCOPE ${IN_SCOPE_UI_FILES.length}/${IN_SCOPE_UI_FILES.length} sạch 0 lỗi & Toàn sàn ${evalRes.totalFilesScanned} tệp đạt chuẩn bánh cóc (${evalRes.totalViolations}/${evalRes.maxTotalViolations} vi phạm, 0 hồi quy).`
  );
  if (evalRes.canRatchetDown) {
    console.log('   📉 Phát hiện nợ i18n đã giảm! Bạn có thể chạy `node scripts/check-hardcoded-i18n.cjs --update-baseline` để khóa trần mới thấp hơn.');
  }
  console.log('');
}

if (require.main === module) {
  runScanner();
}

module.exports = {
  runScanner,
  scanUiFile,
  scanStrictNoTernary,
  collectUiFiles,
  IN_SCOPE_UI_FILES,
  STRICT_NO_TERNARY_FILES,
  DEFAULT_BASELINE_PATH,
  loadI18nBaseline,
  evaluateRepoI18nRatchet,
};
