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
import { OrdersModule } from '../../../src/admin/modules/OrdersModule';
import { ProductCheckoutModal } from '../../../src/components/ProductCheckoutModal';
import { cartService } from '../../../src/services/cartService';
import {
  CART_IDB_DB_NAME,
  CART_IDB_SINGLETON_KEY,
  CART_IDB_STORE_NAME,
  IndexedDbCartStorage,
  createEmptyAtomicCartRecord,
} from '../../../src/services/cartStorage';
import {
  createAuthReturnController,
  type ProductAuthTriggerSlot,
  type ProductRestoreFocusRequest,
} from '../../../src/utils/authReturnContext';
import type { StoreProduct, UserProfile } from '../../../src/types/game';

const FIXTURE_CART_USER_TOKEN = 'pine_edge_tok_usr_fixture_cart_1a_r1_0123456789abcdef';
const FIXTURE_CART_USER2_TOKEN = 'pine_edge_tok_usr_fixture_cart_2_1b_r2_fedcba9876543210';

if (typeof window !== 'undefined') {
  (window as any).__umCartService = cartService;
  (window as any).__umResetCartAll = async () => {
    try {
      localStorage.removeItem('pine_marketplace_cart_v1');
      localStorage.removeItem('pine_marketplace_cart_meta_v1');
      localStorage.removeItem('pine_marketplace_cart_v1_mirror_meta');
    } catch {}
    const storage = new IndexedDbCartStorage(CART_IDB_DB_NAME);
    await storage.runTransaction(false, () => ({
      next: createEmptyAtomicCartRecord(),
      result: true,
      changed: true,
    }));
    storage.close();
    cartService.setStorageBackendForTest(new IndexedDbCartStorage(CART_IDB_DB_NAME));
    await cartService.ready();
    await cartService.reloadFromStorageAndNotify();
  };
  (window as any).__umDeleteSingletonForMigrationTest = async () => {
    await new Promise<void>((resolve, reject) => {
      const req = indexedDB.open(CART_IDB_DB_NAME, 1);
      req.onupgradeneeded = () => {
        if (!req.result.objectStoreNames.contains(CART_IDB_STORE_NAME)) {
          req.result.createObjectStore(CART_IDB_STORE_NAME);
        }
      };
      req.onsuccess = () => {
        const db = req.result;
        const tx = db.transaction([CART_IDB_STORE_NAME], 'readwrite');
        tx.objectStore(CART_IDB_STORE_NAME).delete(CART_IDB_SINGLETON_KEY);
        tx.oncomplete = () => {
          db.close();
          resolve();
        };
        tx.onerror = () => {
          db.close();
          reject(tx.error);
        };
      };
      req.onerror = () => reject(req.error);
    });
  };
}

// Deterministic client-boundary response drop hook for CDP lost-response tests:
// lets the real HTTP request reach and commit on the mock server, then drops the
// response at the client boundary so exact 1 click = 1 HTTP request is measured.
if (typeof window !== 'undefined' && !(window as any).__umFetchDropInstalled) {
  const nativeFetch = window.fetch.bind(window);
  (window as any).__umFetchDropInstalled = true;
  (window as any).__droppedResponseCount = 0;
  (window as any).__dropNextResponseFor = null;
  window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const method = String(
      init?.method || (typeof input !== 'string' && !(input instanceof URL) ? input.method : 'GET') || 'GET'
    ).toUpperCase();
    const rawUrl = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    let pathname = rawUrl;
    try {
      pathname = new URL(rawUrl, window.location.origin).pathname;
    } catch {}
    const dropRule = (window as any).__dropNextResponseFor;
    const shouldDrop =
      Boolean(dropRule) &&
      String(dropRule.method || '').toUpperCase() === method &&
      String(dropRule.pathname || '') === pathname;
    if (shouldDrop) {
      (window as any).__dropNextResponseFor = null;
    }
    const res = await nativeFetch(input, init);
    if (shouldDrop) {
      try {
        await res.text();
      } catch {}
      (window as any).__droppedResponseCount = Number((window as any).__droppedResponseCount || 0) + 1;
      throw new TypeError('Failed to fetch (simulated client-boundary drop after server commit)');
    }
    return res;
  };
}

const FIXTURE_PRODUCTS: Record<string, StoreProduct> = {
  pA: {
    id: 'sprod_1795767222488_bfar8',
    title: 'B\u1ed9 Giftcode Hi\u1ec7p Kh\u00e1ch H\u00e0nh VIP',
    game_slug: 'hiep-khach-hanh',
    game_name: 'Hi\u1ec7p Kh\u00e1ch H\u00e0nh',
    category: 'digital',
    category_label: 'H\u00e0ng s\u1ed1',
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
    description:
      'B\u1ed9 Giftcode Hi\u1ec7p Kh\u00e1ch H\u00e0nh VIP ph\u00e1t h\u00e0nh ch\u00ednh h\u00e3ng, giao t\u1ef1 \u0111\u1ed9ng ngay sau khi thanh to\u00e1n th\u00e0nh c\u00f4ng qua Kho Vault Universal Mall. Bao g\u1ed3m g\u00f3i t\u00e0i nguy\u00ean t\u00e2n th\u1ee7, trang b\u1ecb hi\u1ebfm, phi\u1ebfu t\u0103ng l\u1ef1c v\u00e0 h\u01b0\u1edbng d\u1eabn k\u00edch ho\u1ea1t t\u1eebng b\u01b0\u1edbc chi ti\u1ebft tr\u00ean m\u1ecdi m\u00e1y ch\u1ee7 \u0111ang ho\u1ea1t \u0111\u1ed9ng.',
    packages: [
      { id: 'pkg_1', name: 'G\u00f3i C\u01a1 B\u1ea3n (90)', price: 90, original_price: 99, stock_quantity: 5, note: 'G\u00f3i n\u1ea1p game' },
      { id: 'pkg_2', name: 'G\u00f3i VIP Plus (180)', price: 180, original_price: 199, stock_quantity: 4, note: 'X\u1eed l\u00fd ti\u00eau chu\u1ea9n' },
    ],
  } as any,
  pB: {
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
    is_official: false,
    product_type: 'digital',
    fulfillment_mode: 'AUTO_VAULT',
    description:
      'Shadow Fight 4: Arena-VTC Game VIP Vault Bundle with instant automated delivery after checkout. Includes arena chest rewards, upgrade coins, hero shards, and full redemption instructions verified for official VTC servers with 24/7 escrow protection.',
    packages: [
      {
        id: 'sf_pkg_1',
        name: 'G\u00f3i Arena VIP (9)',
        price: 9,
        original_price: 99,
        stock_quantity: 2,
        note: 'G\u00f3i n\u1ea1p game',
      },
    ],
  } as any,
  pC: {
    id: 'sprod_fixture_item_c',
    title: 'B\u1ed9 Giftcode Li\u00ean Qu\u00e2n Mobile VIP (G\u00f3i C)',
    game_slug: 'lien-quan-mobile',
    game_name: 'Li\u00ean Qu\u00e2n Mobile',
    category: 'digital',
    category_label: 'H\u00e0ng s\u1ed1',
    current_price: 120,
    original_price: 150,
    stock_quantity: 10,
    is_active: true,
    seller_id: 'sel_1795766960320_2612w',
    seller_name: 'anhlinh',
    seller_slug: 'anhlinh',
    seller_status: 'ACTIVE',
    seller_verified: true,
    is_official: false,
    product_type: 'digital',
    fulfillment_mode: 'AUTO_VAULT',
    description: 'B\u1ed9 Giftcode Li\u00ean Qu\u00e2n Mobile VIP giao t\u1ef1 \u0111\u1ed9ng 0 gi\u00e2y qua Kho Vault Universal Mall.',
    packages: [
      {
        id: 'lq_pkg_1',
        name: 'G\u00f3i Qu\u00e2n Huy VIP (120)',
        price: 120,
        original_price: 150,
        stock_quantity: 10,
        note: 'G\u00f3i n\u1ea1p game',
      },
    ],
  } as any,
  pPhys: {
    id: 'sprod_fixture_phys_gear',
    title: 'B\u00e0n Ph\u00edm C\u01a1 Kh\u00f4ng D\u00e2y Pro 84 Ph\u00edm',
    game_slug: 'gaming-gear',
    game_name: 'Gaming Gear',
    category: 'physical',
    category_label: 'Ph\u1ee5 ki\u1ec7n',
    current_price: 150000,
    original_price: 190000,
    stock_quantity: 5,
    is_active: true,
    seller_id: 'sel_1795766960320_2612w',
    seller_name: 'anhlinh',
    seller_slug: 'anhlinh',
    seller_status: 'ACTIVE',
    seller_verified: true,
    is_official: false,
    product_type: 'physical',
    shipping_fee: 22000,
    description: 'B\u00e0n ph\u00edm c\u01a1 kh\u00f4ng d\u00e2y 3 ch\u1ebf \u0111\u1ed9 k\u1ebft n\u1ed1i, b\u1ea3o h\u00e0nh 12 th\u00e1ng, \u0111\u00f3ng g\u00f3i ti\u00eau chu\u1ea9n.',
    packages: [
      {
        id: 'phys_pkg_1',
        name: 'B\u1ea3n Brown Switch',
        price: 150000,
        original_price: 190000,
        stock_quantity: 5,
        note: 'Giao t\u1eadn n\u01a1i',
      },
    ],
  } as any,
};

type FixtureMode = 'm5' | 'k7' | 'a6' | 'a7' | 'cart' | 'orders_admin' | 'physical_checkout';

function AppFixture() {
  const { language, setLanguage } = useLanguage();
  const params = new URLSearchParams(window.location.search);
  const initialMode = (params.get('mode') || 'm5') as FixtureMode;
  const [mode, setMode] = useState<FixtureMode>(initialMode);

  const [currentUser, setCurrentUser] = useState<UserProfile | null>(() => {
    try {
      const tok = localStorage.getItem('pine_auth_token') || sessionStorage.getItem('pine_auth_token');
      if (tok && tok.startsWith('pine_edge_tok_usr_fixture_cart_2_')) {
        return {
          id: 'usr_fixture_cart_2',
          username: 'fixturecart2',
          email: 'cart2@example.com',
          name: 'Fixture Cart User 2',
          role: 'member',
          wallet_balance: 500,
          session_token: tok,
        } as any;
      }
      if (tok && tok.startsWith('pine_edge_tok_usr_fixture_cart_')) {
        return {
          id: 'usr_fixture_cart',
          username: 'fixturecart',
          email: 'cart@example.com',
          name: 'Fixture Cart User',
          role: 'member',
          wallet_balance: initialMode === 'physical_checkout' ? 500000 : 500,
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
  const [selectedDescExpanded, setSelectedDescExpanded] = useState<boolean>(false);
  const [restoreReq, setRestoreReq] = useState<ProductRestoreFocusRequest | null>(null);
  const [isAuthOpen, setIsAuthOpen] = useState(false);
  const [isCartOpen, setIsCartOpen] = useState(false);
  const [isPhysCheckoutOpen, setIsPhysCheckoutOpen] = useState(initialMode === 'physical_checkout');
  const [lastToastJson, setLastToastJson] = useState<string>('');
  const [cartBadgeCount, setCartBadgeCount] = useState<number>(() => cartService.getCartCount());

  const recordToast = useCallback((title: string, desc?: string, type?: string) => {
    setLastToastJson(JSON.stringify({ title, desc: desc || '', type: type || 'info' }));
  }, []);

  const authCtrlRef = useRef(createAuthReturnController<StoreProduct>());
  const nonceRef = useRef(0);

  useEffect(() => {
    let cancelled = false;
    cartService
      .setActiveAccountDurable(currentUser?.id ?? null, currentUser?.session_token)
      .then(() => {
        if (!cancelled) setCartBadgeCount(cartService.getCartCount());
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [currentUser?.id, currentUser?.session_token]);

  useEffect(() => {
    cartService.ready().then(() => setCartBadgeCount(cartService.getCartCount())).catch(() => {});
    const onCartUpdate = () => setCartBadgeCount(cartService.getCartCount());
    window.addEventListener('pine_cart_updated', onCartUpdate);
    return () => window.removeEventListener('pine_cart_updated', onCartUpdate);
  }, []);

  const openAuthFromProduct = useCallback(
    (ctx?: { product: any; packageId: string | null; triggerSlot: ProductAuthTriggerSlot; descExpanded?: boolean }) => {
      if (ctx?.product) {
        authCtrlRef.current.captureFromProduct({
          product: ctx.product as StoreProduct,
          packageId: ctx.packageId ?? null,
          triggerSlot: ctx.triggerSlot,
          descExpanded: Boolean(ctx.descExpanded),
        });
      }
      setRestoreReq(null);
      setSelectedProduct(null);
      setSelectedPkgId(null);
      setSelectedDescExpanded(false);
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
      setSelectedDescExpanded(Boolean(ctx.descExpanded));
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
      setSelectedDescExpanded(Boolean(ctx.descExpanded));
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
        <output id="fixture-toast-log" data-testid="fixture-toast-log">{lastToastJson}</output>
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
        <button id="fx-mode-orders-admin" type="button" onClick={() => setMode('orders_admin')}>OrdersAdmin</button>
        <button
          id="fx-mode-phys-checkout"
          type="button"
          onClick={() => {
            localStorage.setItem('pine_auth_token', FIXTURE_CART_USER_TOKEN);
            const buyerUser: UserProfile = {
              id: 'usr_fixture_cart',
              username: 'fixturecart',
              email: 'cart@example.com',
              name: 'Fixture Physical Buyer',
              role: 'member',
              wallet_balance: 500000,
              session_token: FIXTURE_CART_USER_TOKEN,
            } as any;
            setCurrentUser(buyerUser);
            setMode('physical_checkout');
            setIsPhysCheckoutOpen(true);
          }}
        >
          PhysCheckout
        </button>
        <button
          id="fx-open-pa"
          type="button"
          onClick={() => {
            setRestoreReq(null);
            setSelectedDescExpanded(false);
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
            setSelectedDescExpanded(false);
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
            localStorage.setItem('pine_auth_token', 'pine_edge_tok_usr_fixture_buyer_1a_r1_0123456789abcdef');
            const fakeUser: UserProfile = {
              id: 'usr_fixture_buyer',
              username: 'fixturebuyer',
              email: 'buyer@example.com',
              name: 'Fixture Buyer',
              role: 'member',
              wallet_balance: 500,
              session_token: 'pine_edge_tok_usr_fixture_buyer_1a_r1_0123456789abcdef',
            } as any;
            handleAuthSuccess(fakeUser);
            handleAuthClose('success');
          }}
        >
          Simulate Login Success
        </button>
        <button
          id="fx-open-pc"
          type="button"
          onClick={() => {
            setRestoreReq(null);
            setSelectedDescExpanded(false);
            setSelectedProduct(FIXTURE_PRODUCTS.pC);
            setSelectedPkgId('lq_pkg_1');
          }}
        >
          Open pC
        </button>
        <button
          id="fx-cart-guest"
          type="button"
          onClick={async () => {
            localStorage.removeItem('pine_auth_token');
            sessionStorage.removeItem('pine_auth_token');
            setCurrentUser(null);
            await cartService.setActiveAccountDurable(null);
            await cartService.clearCartVerified();
            setCartBadgeCount(cartService.getCartCount());
          }}
        >
          Cart Guest
        </button>
        <button
          id="fx-cart-login"
          type="button"
          onClick={async () => {
            localStorage.setItem('pine_auth_token', FIXTURE_CART_USER_TOKEN);
            setCurrentUser({
              id: 'usr_fixture_cart',
              username: 'fixturecart',
              email: 'cart@example.com',
              name: 'Fixture Cart User',
              role: 'member',
              wallet_balance: 500000,
              session_token: FIXTURE_CART_USER_TOKEN,
            } as any);
            await cartService.setActiveAccountDurable('usr_fixture_cart', FIXTURE_CART_USER_TOKEN);
            setCartBadgeCount(cartService.getCartCount());
          }}
        >
          Cart Login
        </button>
        <button
          id="fx-cart-login-user2"
          type="button"
          onClick={async () => {
            localStorage.setItem('pine_auth_token', FIXTURE_CART_USER2_TOKEN);
            setCurrentUser({
              id: 'usr_fixture_cart_2',
              username: 'fixturecart2',
              email: 'cart2@example.com',
              name: 'Fixture Cart User 2',
              role: 'member',
              wallet_balance: 500,
              session_token: FIXTURE_CART_USER2_TOKEN,
            } as any);
            await cartService.setActiveAccountDurable('usr_fixture_cart_2', FIXTURE_CART_USER2_TOKEN);
            setCartBadgeCount(cartService.getCartCount());
          }}
        >
          Cart Login User 2
        </button>
        <button
          id="fx-cart-add-pa"
          type="button"
          onClick={async () => {
            await cartService.addToCartDurable({
              productId: FIXTURE_PRODUCTS.pA.id,
              productName: FIXTURE_PRODUCTS.pA.title,
              priceCore: 90,
              sellerId: 'sel_1795766960320_2612w',
              sellerName: 'anhlinh',
              sellerSlug: 'anhlinh',
              quantity: 1,
              productType: 'digital',
            });
            setCartBadgeCount(cartService.getCartCount());
          }}
        >
          Add pA
        </button>
        <button
          id="fx-cart-add-pb"
          type="button"
          onClick={async () => {
            await cartService.addToCartDurable({
              productId: FIXTURE_PRODUCTS.pB.id,
              productName: FIXTURE_PRODUCTS.pB.title,
              priceCore: 9,
              sellerId: 'sel_1795766960320_2612w',
              sellerName: 'anhlinh',
              sellerSlug: 'anhlinh',
              quantity: 1,
              productType: 'digital',
            });
            setCartBadgeCount(cartService.getCartCount());
          }}
        >
          Add pB
        </button>
        <button
          id="fx-cart-add-pphys"
          type="button"
          onClick={async () => {
            await cartService.addToCartDurable({
              productId: FIXTURE_PRODUCTS.pPhys.id,
              productName: FIXTURE_PRODUCTS.pPhys.title,
              priceCore: 150000,
              sellerId: 'sel_1795766960320_2612w',
              sellerName: 'anhlinh',
              sellerSlug: 'anhlinh',
              quantity: 1,
              productType: 'physical',
            });
            setCartBadgeCount(cartService.getCartCount());
          }}
        >
          Add pPhys
        </button>
        <button
          id="fx-cart-seed-2"
          type="button"
          onClick={async () => {
            await cartService.addToCartDurable({
              productId: FIXTURE_PRODUCTS.pA.id,
              productName: FIXTURE_PRODUCTS.pA.title,
              priceCore: 90,
              sellerId: 'sel_1795766960320_2612w',
              sellerName: 'anhlinh',
              sellerSlug: 'anhlinh',
              quantity: 1,
              productType: 'digital',
            });
            await cartService.addToCartDurable({
              productId: FIXTURE_PRODUCTS.pB.id,
              productName: FIXTURE_PRODUCTS.pB.title,
              priceCore: 9,
              sellerId: 'sel_1795766960320_2612w',
              sellerName: 'anhlinh',
              sellerSlug: 'anhlinh',
              quantity: 1,
              productType: 'digital',
            });
            setCartBadgeCount(cartService.getCartCount());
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
          id="fx-cart-close"
          type="button"
          onClick={() => setIsCartOpen(false)}
        >
          Close Cart
        </button>
        <button
          id="fx-cart-refresh"
          type="button"
          onClick={() => {
            cartService
              .refreshFromServer({
                memberId: currentUser?.id,
                token: currentUser?.session_token || FIXTURE_CART_USER_TOKEN,
              })
              .then(() => setCartBadgeCount(cartService.getCartCount()))
              .catch(() => {});
          }}
        >
          Refresh Cart
        </button>
        <button
          id="fx-cart-trigger-sync"
          type="button"
          onClick={() => {
            cartService
              .syncWithServer({
                memberId: currentUser?.id,
                token: currentUser?.session_token || FIXTURE_CART_USER_TOKEN,
              })
              .catch(() => {});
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
              initialDescExpanded={selectedDescExpanded}
              currentUser={currentUser}
              onOpenAuth={openAuthFromProduct}
              restoreFocusRequest={restoreReq}
              onRestoreFocusApplied={() => setRestoreReq(null)}
              onClose={() => {
                setRestoreReq(null);
                setSelectedProduct(null);
                setSelectedPkgId(null);
                setSelectedDescExpanded(false);
              }}
              onBuyNow={(prod, pkg) => {
                if (!currentUser) {
                  openAuthFromProduct({
                    product: prod,
                    packageId: pkg?.id || null,
                    triggerSlot: 'desktop-buy',
                    descExpanded: selectedDescExpanded,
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

      {mode === 'orders_admin' && <OrdersModule onShowToast={recordToast} />}

      {mode === 'physical_checkout' && (
        <ProductCheckoutModal
          isOpen={isPhysCheckoutOpen}
          onClose={() => setIsPhysCheckoutOpen(false)}
          product={FIXTURE_PRODUCTS.pPhys}
          currentUser={
            ({
              ...(currentUser || {}),
              id: 'usr_fixture_cart',
              username: 'fixturecart',
              email: 'cart@example.com',
              name: 'Fixture Physical Buyer',
              role: 'member',
              wallet_balance: 500000,
              session_token: FIXTURE_CART_USER_TOKEN,
            }) as any
          }
          onShowToast={recordToast}
        />
      )}

      {mode === 'cart' && (
        <>
          <CartDrawerModal
            isOpen={isCartOpen}
            onClose={() => setIsCartOpen(false)}
            currentUser={currentUser}
            onOpenLogin={() => {}}
            onOpenWallet={() => {}}
            onOpenReceivedCodes={() => {}}
          />
          {selectedProduct && (
            <ProductDetailModal
              product={selectedProduct}
              initialPackageId={selectedPkgId || undefined}
              currentUser={currentUser}
              onOpenAuth={openAuthFromProduct}
              onClose={() => {
                setSelectedProduct(null);
                setSelectedPkgId(null);
              }}
              onBuyNow={() => {}}
              onShowToast={() => {}}
            />
          )}
        </>
      )}
    </div>
  );
}

// Seed deterministic 9-tab StoreView fixture ('all' + 8 canonical categories) in localStorage before mount
const EIGHT_STORE_CATEGORIES = [
  { id: 'pack', label: 'G\u00f3i n\u1ea1p', icon: '📦', isSystem: true },
  { id: 'monthly', label: 'Th\u1ebb th\u00e1ng / Pass', icon: '🎫', isSystem: true },
  { id: 'gift', label: 'Code VIP', icon: '🎁', isSystem: true },
  { id: 'account', label: 'T\u00e0i kho\u1ea3n', icon: '🎮', isSystem: true },
  { id: 'digital', label: 'H\u00e0ng s\u1ed1', icon: '⚡', isSystem: false },
  { id: 'fashion', label: 'Th\u1eddi trang & Ph\u1ee5 ki\u1ec7n', icon: '👕', isSystem: false },
  { id: 'digital_service', label: 'D\u1ecbch v\u1ee5 s\u1ed1', icon: '🛠️', isSystem: false },
  { id: 'entertainment', label: 'Gi\u1ea3i tr\u00ed s\u1ed1 & Th\u1ebb n\u1ea1p', icon: '🎬', isSystem: false },
];
localStorage.setItem('wcg_admin_store_categories_v4', JSON.stringify(EIGHT_STORE_CATEGORIES));
localStorage.setItem('pine_admin_store_categories_v1', JSON.stringify(EIGHT_STORE_CATEGORIES));
localStorage.setItem(
  'pine_store_products_v4',
  JSON.stringify([FIXTURE_PRODUCTS.pA, FIXTURE_PRODUCTS.pB, FIXTURE_PRODUCTS.pC, FIXTURE_PRODUCTS.pPhys])
);
{
  const initMode = new URLSearchParams(window.location.search).get('mode') || 'm5';
  if (initMode === 'a7' || initMode === 'k7' || initMode === 'orders_admin') {
    localStorage.setItem('pine_admin_token', 'fixture_admin_jwt_token');
  }
  if (initMode === 'physical_checkout') {
    localStorage.setItem('pine_auth_token', FIXTURE_CART_USER_TOKEN);
    localStorage.setItem(
      'pine_current_user',
      JSON.stringify({
        id: 'usr_fixture_cart',
        username: 'fixturecart',
        email: 'cart@example.com',
        displayName: 'Fixture Physical Buyer',
        wallet_balance: 500000,
        session_token: FIXTURE_CART_USER_TOKEN,
      })
    );
  }
}

createRoot(document.getElementById('root')!).render(
  <LanguageProvider>
    <AppFixture />
  </LanguageProvider>
);
