import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import '../../../src/index.css';
import { LanguageProvider, useLanguage } from '../../../src/context/LanguageContext';
import { ProductDetailModal } from '../../../src/components/ProductDetailModal';
import { AuthModal } from '../../../src/components/AuthModal';
import { StoreView } from '../../../src/components/StoreView';
import { LanguageSelector } from '../../../src/components/LanguageSelector';
import { CartDrawerModal } from '../../../src/components/cart/CartDrawerModal';
import { PeerMarketModule } from '../../../src/admin/modules/PeerMarketModule';
import { DashboardModule } from '../../../src/admin/modules/DashboardModule';
import { cartService } from '../../../src/services/cartService';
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
      { id: 'pkg_1', name: 'Gói Cơ Bản (90)', price: 90, original_price: 99, stock_quantity: 5, note: 'Gói nạp game' },
      { id: 'pkg_2', name: 'Gói VIP Plus (180)', price: 180, original_price: 199, stock_quantity: 4, note: 'Xử lý tiêu chuẩn' },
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
      {
        id: 'sf_pkg_1',
        name: 'Gói Arena VIP (9)',
        price: 9,
        original_price: 99,
        stock_quantity: 2,
        note: 'Gói nạp game',
      },
    ],
  } as any,
};

type FixtureMode = 'm5' | 'k7' | 'a6' | 'a7' | 'cart';

function AppFixture() {
  const { language, setLanguage } = useLanguage();
  const params = new URLSearchParams(window.location.search);
  const initialMode = (params.get('mode') || 'm5') as FixtureMode;
  const [mode, setMode] = useState<FixtureMode>(initialMode);

  const [currentUser, setCurrentUser] = useState<UserProfile | null>(() => {
    try {
      const tok = localStorage.getItem('pine_auth_token');
      if (tok === 'fixture_cart_jwt') {
        return {
          id: 'usr_fixture_cart',
          username: 'fixturecart',
          email: 'cart@example.com',
          name: 'Fixture Cart User',
          role: 'member',
          wallet_balance: 500,
          session_token: tok,
        } as any;
      }
    } catch {}
    return null;
  });
  const [selectedProduct, setSelectedProduct] = useState<StoreProduct | null>(
    initialMode === 'm5' ? FIXTURE_PRODUCTS.pA : null
  );
  const [selectedPkgId, setSelectedPkgId] = useState<string | null>('pkg_2');
  const [restoreReq, setRestoreReq] = useState<ProductRestoreFocusRequest | null>(null);
  const [isAuthOpen, setIsAuthOpen] = useState(false);
  const [isCartOpen, setIsCartOpen] = useState(false);
  const [cartBadgeCount, setCartBadgeCount] = useState<number>(() => cartService.getCartCount());

  const authCtrlRef = useRef(createAuthReturnController<StoreProduct>());
  const nonceRef = useRef(0);

  useEffect(() => {
    const onCartUpdate = () => setCartBadgeCount(cartService.getCartCount());
    window.addEventListener('pine_cart_updated', onCartUpdate);
    return () => window.removeEventListener('pine_cart_updated', onCartUpdate);
  }, []);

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
        <output id="fixture-cart-badge" data-testid="fixture-cart-badge">
          {cartBadgeCount}
        </output>
        <LanguageSelector variant="header" />
        <button id="fx-lang-vi" type="button" onClick={() => setLanguage('vi')}>VI</button>
        <button id="fx-lang-en" type="button" onClick={() => setLanguage('en')}>EN</button>
        <button id="fx-mode-m5" type="button" onClick={() => setMode('m5')}>M5</button>
        <button id="fx-mode-k7" type="button" onClick={() => setMode('k7')}>K7</button>
        <button id="fx-mode-a6" type="button" onClick={() => setMode('a6')}>A6</button>
        <button id="fx-mode-a7" type="button" onClick={() => setMode('a7')}>A7</button>
        <button id="fx-mode-cart" type="button" onClick={() => setMode('cart')}>Cart</button>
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
        <button
          id="fx-cart-guest"
          type="button"
          onClick={() => {
            localStorage.removeItem('pine_auth_token');
            setCurrentUser(null);
          }}
        >
          Cart Guest
        </button>
        <button
          id="fx-cart-login"
          type="button"
          onClick={() => {
            localStorage.setItem('pine_auth_token', 'fixture_cart_jwt');
            setCurrentUser({
              id: 'usr_fixture_cart',
              username: 'fixturecart',
              email: 'cart@example.com',
              name: 'Fixture Cart User',
              role: 'member',
              wallet_balance: 500,
              session_token: 'fixture_cart_jwt',
            } as any);
          }}
        >
          Cart Login
        </button>
        <button
          id="fx-cart-seed-2"
          type="button"
          onClick={() => {
            const seeded = [
              {
                productId: FIXTURE_PRODUCTS.pA.id,
                productName: FIXTURE_PRODUCTS.pA.title,
                priceCore: 90,
                sellerId: 'sel_1795766960320_2612w',
                sellerName: 'anhlinh',
                sellerSlug: 'anhlinh',
                quantity: 1,
                productType: 'digital',
                addedAt: new Date().toISOString(),
              },
              {
                productId: FIXTURE_PRODUCTS.pB.id,
                productName: FIXTURE_PRODUCTS.pB.title,
                priceCore: 9,
                sellerId: 'sel_1795766960320_2612w',
                sellerName: 'anhlinh',
                sellerSlug: 'anhlinh',
                quantity: 1,
                productType: 'digital',
                addedAt: new Date().toISOString(),
              },
            ];
            localStorage.setItem('pine_marketplace_cart_v1', JSON.stringify(seeded));
            window.dispatchEvent(new CustomEvent('pine_cart_updated', { detail: { items: seeded, count: seeded.length } }));
          }}
        >
          Seed 2 Cart Items
        </button>
        <button
          id="fx-cart-open"
          type="button"
          onClick={() => setIsCartOpen(true)}
        >
          Open Cart
        </button>
        <button
          id="fx-cart-trigger-sync"
          type="button"
          onClick={() => {
            cartService.syncWithServer().catch(() => {});
          }}
        >
          Trigger Sync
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
          onSelectProduct={(p) => {
            setRestoreReq(null);
            setSelectedProduct(p);
          }}
          onShowToast={() => {}}
          currentUser={currentUser}
        />
      )}

      {mode === 'a6' && selectedProduct && (
        <ProductDetailModal
          product={selectedProduct}
          currentUser={currentUser}
          onOpenAuth={openAuthFromProduct}
          onClose={() => setSelectedProduct(null)}
          onBuyNow={() => {}}
          onShowToast={() => {}}
        />
      )}

      {mode === 'a7' && <DashboardModule onNavigate={() => {}} onShowToast={() => {}} />}

      {mode === 'cart' && (
        <CartDrawerModal
          isOpen={isCartOpen}
          onClose={() => setIsCartOpen(false)}
          currentUser={currentUser}
          onOpenLogin={() => {}}
          onOpenWallet={() => {}}
          onOpenReceivedCodes={() => {}}
        />
      )}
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
