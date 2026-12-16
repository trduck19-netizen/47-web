/**
 * Explicit Router for Universal QR Payment Core (Chặng 8.3)
 * Mounted inside seller_gateways_routes.ts (+0 lines added to functions/_worker.ts) BEFORE catch-all /api* 404.
 */
import * as adminSellerQrGatewaysApi from '../api/admin/seller-qr-gateways/index';
import * as sellerQrGatewaysIdApi from '../api/seller/qr-gateways/[id]';
import * as sellerQrGatewaysIndexApi from '../api/seller/qr-gateways/index';
import * as sellerOrdersVerifyQrSlipApi from '../api/seller-orders/multi/[id]/verify-qr-slip';
import * as qrWebhookApi from '../api/webhooks/qr/[slug]/seller/[sellerId]';
import { methodNotAllowedText, type WorkerRouteContext } from './route_types';

export async function handleUniversalQrRoutes(routeCtx: WorkerRouteContext): Promise<Response | null> {
  const { context, pathname, method } = routeCtx;
  const ctxAny = context as any;

  // 1. Public single-valued webhook: /api/webhooks/qr/:slug/seller/:sellerId
  const matchWebhook = pathname.match(/^\/api\/webhooks\/qr\/([^/]+)\/seller\/([^/]+)$/);
  if (matchWebhook) {
    context.params = { ...(context.params || {}), slug: matchWebhook[1], sellerId: matchWebhook[2] };
    if (method === 'OPTIONS') return await qrWebhookApi.onRequestOptions(ctxAny);
    if (method === 'GET') return await qrWebhookApi.onRequestGet(ctxAny);
    if (method === 'POST') return await qrWebhookApi.onRequestPost(ctxAny);
    return methodNotAllowedText();
  }

  // 2. Seller Universal QR CRUD & test-preview: /api/seller/qr-gateways & /api/seller/qr-gateways/:id
  if (pathname === '/api/seller/qr-gateways') {
    if (method === 'OPTIONS') return await sellerQrGatewaysIndexApi.onRequestOptions(ctxAny);
    if (method === 'GET') return await sellerQrGatewaysIndexApi.onRequestGet(ctxAny);
    if (method === 'POST') return await sellerQrGatewaysIndexApi.onRequestPost(ctxAny);
    return methodNotAllowedText();
  }

  const matchSellerGwId = pathname.match(/^\/api\/seller\/qr-gateways\/([^/]+)$/);
  if (matchSellerGwId) {
    context.params = { ...(context.params || {}), id: matchSellerGwId[1] };
    if (method === 'OPTIONS') return await sellerQrGatewaysIdApi.onRequestOptions(ctxAny);
    if (method === 'PUT') return await sellerQrGatewaysIdApi.onRequestPut(ctxAny);
    if (method === 'POST') return await sellerQrGatewaysIdApi.onRequestPost(ctxAny);
    if (method === 'DELETE') return await sellerQrGatewaysIdApi.onRequestDelete(ctxAny);
    return methodNotAllowedText();
  }

  // 3. Admin Universal QR Gateways moderation: /api/admin/seller-qr-gateways
  if (pathname === '/api/admin/seller-qr-gateways') {
    if (method === 'OPTIONS') return await adminSellerQrGatewaysApi.onRequestOptions(ctxAny);
    if (method === 'GET') return await adminSellerQrGatewaysApi.onRequestGet(ctxAny);
    if (method === 'PUT') return await adminSellerQrGatewaysApi.onRequestPut(ctxAny);
    return methodNotAllowedText();
  }

  // 4. Buyer slip OCR & manual proof submission: /api/seller-orders/multi/:id/verify-qr-slip
  const matchVerifySlip = pathname.match(/^\/api\/seller-orders\/multi\/([^/]+)\/verify-qr-slip$/);
  if (matchVerifySlip) {
    context.params = { ...(context.params || {}), id: matchVerifySlip[1] };
    if (method === 'OPTIONS') return await sellerOrdersVerifyQrSlipApi.onRequestOptions(ctxAny);
    if (method === 'POST') return await sellerOrdersVerifyQrSlipApi.onRequestPost(ctxAny);
    return methodNotAllowedText();
  }

  return null;
}
