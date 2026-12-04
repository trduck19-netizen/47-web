import React, { useState } from 'react';
import { createRoot } from 'react-dom/client';
import '../../../src/index.css';
import { LanguageProvider, useLanguage } from '../../../src/context/LanguageContext';
import { CartDrawerModal } from '../../../src/components/cart/CartDrawerModal';
import { ProductCheckoutModal } from '../../../src/components/ProductCheckoutModal';

const now = new Date().toISOString();
const user = { id: 'fixture-buyer', wallet_balance: 20000 } as any;
const product = {
  id: 'fixture-high-product',
  seller_id: 'fixture-high',
  seller_name: 'Fixture Shop',
  seller_qr_available: true,
  seller_momo_available: true,
  title: 'Fixture product',
  current_price: 10000,
  original_price: 10000,
  product_type: 'digital',
  stock_quantity: 5,
};

localStorage.setItem('pine_marketplace_cart_v1', JSON.stringify([
  { productId: product.id, sellerId: 'fixture-legacy-seller', sellerName: 'Fixture Shop', productName: 'Fixture item A', quantity: 2, priceCore: 100, addedAt: now },
  { productId: 'fixture-safe-product', sellerId: 'fixture-safe', sellerName: 'Safe Fixture Shop', productName: 'Fixture item B', quantity: 1, priceCore: 60, addedAt: now },
]));

function Fixture() {
  const { language } = useLanguage();
  const [cart, setCart] = useState(true);
  const [buyNow, setBuyNow] = useState(false);
  return <>
    <output id="fixture-language">{language}</output>
    <button id="fixture-toggle-cart" onClick={() => setCart(!cart)}>Toggle cart</button>
    <button id="fixture-toggle-buy-now" onClick={() => setBuyNow(!buyNow)}>Toggle buy now</button>
    <CartDrawerModal
      isOpen={cart} onClose={() => setCart(false)} currentUser={user}
      onOpenLogin={() => {}} onOpenWallet={() => {}} onOpenReceivedCodes={() => {}}
    />
    {buyNow && <ProductCheckoutModal product={product} currentUser={user} onClose={() => setBuyNow(false)} onShowToast={() => {}} />}
  </>;
}

createRoot(document.getElementById('root')!).render(<LanguageProvider><Fixture /></LanguageProvider>);
