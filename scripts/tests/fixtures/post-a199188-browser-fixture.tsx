import React, { useCallback, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import '../../../src/index.css';
import { LanguageProvider, useLanguage } from '../../../src/context/LanguageContext';
import { ProductDetailModal } from '../../../src/components/ProductDetailModal';
import { AuthModal } from '../../../src/components/AuthModal';
import { StoreView } from '../../../src/components/StoreView';
import { PeerMarketModule } from '../../../src/admin/modules/PeerMarketModule';
import { DashboardModule } from '../../../src/admin/modules/DashboardModule';
import {
  createAuthReturnController,
  type ProductAuthTriggerSlot,
  type ProductRestoreFocusRequest,
} from '../../../src/utils/authReturnContext';
import type { StoreProduct, UserProfile } from '../../../src/types/game';

const FIXTURE_PRODUCTS: Record<string, StoreProduct> = {
  pA: {
    id: 'sprod_1795767222488_bfar8',
    title: 'Bộ Giftcode Hiệp Khách Hành VIP',
    game_slug: 'hiep-khach-hanh',
    game_name: 'Hiệp Khách Hành',
    category: 'digital',
    category_label: 'Hàng số',
    current_price: 90,
    original_price: 99,
    stock_quantity: 5,
    is_active: true,
    seller_id: 'sel_1795766960320_2612w',
    seller_name: 'anhlinh',
    seller_slug: 'anhlinh',
    seller_status: 'ACTIVE',
    seller_verified: true,
    is_official: false,
    product_type: 'digital',
    fulfillment_mode: 'AUTO_VAULT',
    packages: [
      { id: 'pkg_1', name: 'Gói Cơ Bản (90)', price: 90, original_price: 99, stock_quantity: 5 },
      { id: 'pkg_2', name: 'Gói VIP Plus (180)', price: 180, original_price: 199, stock_quantity: 4 },
    ],
  } as any,
  pB: {
    id: 'sprod_1795767321621_14zva',
    title: 'Bộ Giftcode Shadow Fight 4: Arena-VTC Game VIP',
    game_slug: 'shadow-fight-4',
    game_name: 'Shadow Fight 4',
    category: 'digital',
    category_label: 'Hàng số',
    current_price: 9,
    original_price: 99,
    stock_quantity: 2,
    is_active: true,
    seller_id: 'sel_1795766960320_2612w',
    seller_name: 'anhlinh',
    seller_slug: 'anhlinh',
    seller_status: 'ACTIVE',
    seller_verified: true,
    is_official: false,
    product_type: 'digital',
    fulfillment_mode: 'AUTO_VAULT',
    packages: [
      { id: 'sf_pkg_1', name: 'Gói Arena VIP (9)', price: 9, original_price: 99, stock_quantity: 2 },
    ],
  } as any,
};

function AppFixture() {
  const { language, setLanguage } = useLanguage();
  const params = new URLSearchParams(window.location.search);
  const initialMode = (params.get('mode') || 'm5') as 'm5' | 'k7' | 'a6' | 'a7';
  const [mode, setMode] = useState<'m5' | 'k7' | 'a6' | 'a7'>(initialMode);

  const [currentUser, setCurrentUser] = useState<UserProfile | null>(null);
  const [selectedProduct, setSelectedProduct] = useState<StoreProduct | null>(
    initialMode === 'm5' ? FIXTURE_PRODUCTS.pA : null
  );
  const [selectedPkgId, setSelectedPkgId] = useState<string | null>('pkg_2');
  const [restoreReq, setRestoreReq] = useState<ProductRestoreFocusRequest | null>(null);
  const [isAuthOpen, setIsAuthOpen] = useState(false);

  const authCtrlRef = useRef(createAuthReturnController<StoreProduct>());
  const nonceRef = useRef(0);

  const openAuthFromProduct = useCallback(
    (ctx?: { product: any; packageId: string | null; triggerSlot: ProductAuthTriggerSlot }) => {
      if (ctx?.product) {
        authCtrlRef.current.captureFromProduct({
          product: ctx.product as StoreProduct,
          packageId: ctx.packageId ?? null,
          triggerSlot: ctx.triggerSlot,
        });
      }
      setRestoreReq(null);
      setSelectedProduct(null);
      setSelectedPkgId(null);
      setIsAuthOpen(true);
    },
    []
  );

  const handleAuthSuccess = useCallback((u: UserProfile) => {
    setCurrentUser(u);
    const ctx = authCtrlRef.current.consumeOnSuccess();
    if (ctx?.source === 'product_detail') {
      nonceRef.current += 1;
      setSelectedProduct(ctx.product);
      setSelectedPkgId(ctx.packageId);
      setRestoreReq({
        productId: String(ctx.product?.id || ''),
        slot: ctx.triggerSlot,
        nonce: nonceRef.current,
        outcome: 'success',
      });
    }
  }, []);

  const handleAuthClose = useCallback((reason: 'cancel' | 'success' = 'cancel') => {
    setIsAuthOpen(false);
    const ctx = authCtrlRef.current.consumeOnClose(reason);
    if (ctx?.source === 'product_detail') {
      nonceRef.current += 1;
      setSelectedProduct(ctx.product);
      setSelectedPkgId(ctx.packageId);
      setRestoreReq({
        productId: String(ctx.product?.id || ''),
        slot: ctx.triggerSlot,
        nonce: nonceRef.current,
        outcome: 'cancel',
      });
    }
  }, []);

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-white p-4">
      <div className="flex flex-wrap items-center gap-2 mb-3 text-xs">
        <output id="fixture-lang">{language}</output>
        <button id="fx-lang-vi" type="button" onClick={() => setLanguage('vi')}>VI</button>
        <button id="fx-lang-en" type="button" onClick={() => setLanguage('en')}>EN</button>
        <button id="fx-mode-m5" type="button" onClick={() => setMode('m5')}>M5</button>
        <button id="fx-mode-k7" type="button" onClick={() => setMode('k7')}>K7</button>
        <button id="fx-mode-a6" type="button" onClick={() => setMode('a6')}>A6</button>
        <button id="fx-mode-a7" type="button" onClick={() => setMode('a7')}>A7</button>
        <button
          id="fx-open-pa"
          type="button"
          onClick={() => {
            setRestoreReq(null);
            setSelectedProduct(FIXTURE_PRODUCTS.pA);
            setSelectedPkgId('pkg_2');
          }}
        >
          Open pA
        </button>
        <button
          id="fx-open-pb"
          type="button"
          onClick={() => {
            setRestoreReq(null);
            setSelectedProduct(FIXTURE_PRODUCTS.pB);
            setSelectedPkgId('sf_pkg_1');
          }}
        >
          Open pB
        </button>
        <button
          id="fx-logout"
          type="button"
          onClick={() => {
            localStorage.removeItem('pine_auth_token');
            setCurrentUser(null);
          }}
        >
          Logout
        </button>
        <button
          id="fx-sim-login-success"
          type="button"
          onClick={() => {
            localStorage.setItem('pine_auth_token', 'fixture_jwt_token');
            const fakeUser: UserProfile = {
              id: 'usr_fixture_buyer',
              username: 'fixturebuyer',
              email: 'buyer@example.com',
              name: 'Fixture Buyer',
              role: 'member',
              wallet_balance: 500,
            } as any;
            handleAuthSuccess(fakeUser);
            handleAuthClose('success');
          }}
        >
          Simulate Login Success
        </button>
      </div>

      {mode === 'm5' && (
        <div>
          {selectedProduct && (
            <ProductDetailModal
              product={selectedProduct}
              initialPackageId={selectedPkgId || undefined}
              currentUser={currentUser}
              onOpenAuth={openAuthFromProduct}
              restoreFocusRequest={restoreReq}
              onRestoreFocusApplied={() => setRestoreReq(null)}
              onClose={() => {
                setRestoreReq(null);
                setSelectedProduct(null);
                setSelectedPkgId(null);
              }}
              onBuyNow={(prod, pkg) => {
                if (!currentUser) {
                  openAuthFromProduct({
                    product: prod,
                    packageId: pkg?.id || null,
                    triggerSlot: 'desktop-buy',
                  });
                }
              }}
              onShowToast={() => {}}
            />
          )}
          <AuthModal
            isOpen={isAuthOpen}
            onClose={handleAuthClose}
            onSuccess={(u) => {
              handleAuthSuccess(u);
              handleAuthClose('success');
            }}
            onShowToast={() => {}}
          />
        </div>
      )}

      {mode === 'k7' && <PeerMarketModule onShowToast={() => {}} />}

      {mode === 'a6' && (
        <StoreView
          onSelectProduct={(p) => setSelectedProduct(p)}
          onShowToast={() => {}}
          currentUser={currentUser}
        />
      )}

      {mode === 'a7' && <DashboardModule onNavigate={() => {}} onShowToast={() => {}} />}
    </div>
  );
}

// Seed deterministic 9-tab StoreView fixture ('all' + 8 canonical categories) in localStorage before mount
const EIGHT_STORE_CATEGORIES = [
  { id: 'pack', label: 'Gói nạp', icon: '📦', isSystem: true },
  { id: 'monthly', label: 'Thẻ tháng / Pass', icon: '🎫', isSystem: true },
  { id: 'gift', label: 'Code VIP', icon: '🎁', isSystem: true },
  { id: 'account', label: 'Tài khoản', icon: '🎮', isSystem: true },
  { id: 'digital', label: 'Hàng số', icon: '⚡', isSystem: false },
  { id: 'fashion', label: 'Thời trang & Phụ kiện', icon: '👕', isSystem: false },
  { id: 'digital_service', label: 'Dịch vụ số', icon: '🛠️', isSystem: false },
  { id: 'entertainment', label: 'Giải trí số & Thẻ nạp', icon: '🎬', isSystem: false },
];
localStorage.setItem('wcg_admin_store_categories_v4', JSON.stringify(EIGHT_STORE_CATEGORIES));
localStorage.setItem('pine_admin_store_categories_v1', JSON.stringify(EIGHT_STORE_CATEGORIES));
localStorage.setItem(
  'pine_store_products_v4',
  JSON.stringify([FIXTURE_PRODUCTS.pA, FIXTURE_PRODUCTS.pB])
);
{
  const initMode = new URLSearchParams(window.location.search).get('mode') || 'm5';
  if (initMode === 'a7' || initMode === 'k7') {
    localStorage.setItem('pine_admin_token', 'fixture_admin_jwt_token');
  }
}

createRoot(document.getElementById('root')!).render(
  <LanguageProvider>
    <AppFixture />
  </LanguageProvider>
);
