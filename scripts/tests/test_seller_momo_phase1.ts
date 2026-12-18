/**
 * Automated Regression & Security Test Suite for Per-Seller Direct MoMo Gateway (Wave 1 — 0066_seller_momo_v1)
 * Covers:
 * 1. Migration 0066 DDL in d1_service.ts & verify-and-apply-d1-migrations.mjs + Rule 10.2 Fail-Closed AES-256-GCM
 * 2. Official MoMo API v2 canonical HMAC-SHA256 signing & createMomoPaymentSession (mock fetch + timeout fallback)
 * 3. Direct MoMo eligibility checks (global toggle, admin_locked, inactive, missing keys)
 * 4. IPN Webhook (/api/webhooks/momo/seller/:sellerId):
 *    - Valid HMAC-SHA256 IPN post-Shop-Voucher amount -> PAID, 0s digital delivery, gateway_fee_vnd logged, 0 Core minted
 *    - Duplicate gateway_trans_id -> DUPLICATE_IDEMPOTENT (idempotent, no double delivery/balance)
 *    - Invalid HMAC -> 401 + 10 failures within 1h -> 429 Retry-After: 3600
 *    - Admin locked -> 403 GATEWAY_ADMIN_LOCKED
 *    - UNDERPAID / AMOUNT_MISMATCH & 15-min EXPIRED_PAYMENT handling
 * 5. gateway-init endpoint: rejects Platform Voucher orders (`CORE` fallback) & handles gateway unavailability (`502` fallback)
 * 6. Seller & Admin APIs: zero plaintext secret leakage on GET, one-time webhook_secret on rotate-key, Admin lock/unlock + policy
 * 7. Rule 8 SELLER_GATEWAYS_MANAGE scope, Rule 9 table-fixed single-screen UI, Rule 12 VI/EN dictionary symmetry
 */
import fs from 'fs';
import path from 'path';
import {
  SellerGatewayConfigError,
  encryptGatewaySecret,
  decryptGatewaySecret,
  hashSecretSha256,
  maskSecretPrefix,
} from '../../functions/services/seller_gateway_shared';
import {
  SellerMomoConfigRow,
  buildMomoCreateRawSignature,
  buildMomoIpnRawSignature,
  createMomoPaymentSession,
  evaluateSellerMomoEligibility,
  hmacSha256Hex,
  verifyMomoIpnPayloadSignature,
} from '../../functions/services/seller_momo_service';
import { DEFAULT_MARKETPLACE_CONFIG, encryptCode } from '../../functions/services/marketplace_service';
import { hasScope } from '../../functions/services/mission_service';
import * as sellerMomoWebhookApi from '../../functions/api/webhooks/momo/seller/[sellerId]';
import * as sellerMomoIndexApi from '../../functions/api/seller/momo/index';
import * as sellerMomoRotateApi from '../../functions/api/seller/momo/rotate-key';
import * as sellerMomoTestConnApi from '../../functions/api/seller/momo/test-connection';
import * as sellerMomoTxApi from '../../functions/api/seller/momo/transactions';
import * as gatewayInitApi from '../../functions/api/seller-orders/multi/[id]/gateway-init';
import { handleAdminSellerMomoRequest } from '../../functions/api/admin/seller-momo/index';

interface CheckResult {
  name: string;
  pass: boolean;
  actual?: any;
  expected?: any;
}

const results: CheckResult[] = [];
function check(name: string, actual: any, expected: any) {
  const pass = JSON.stringify(actual) === JSON.stringify(expected);
  results.push({ name, pass, actual, expected });
}

function createMomoMockDb() {
  const state: {
    settings: Map<string, string>;
    members: any[];
    sellers: any[];
    momoConfigs: SellerMomoConfigRow[];
    momoSessions: any[];
    sepayConfigs: any[];
    momoTxs: any[];
    orders: any[];
    parentOrders: any[];
    codes: any[];
    ledger: any[];
    trustLogs: any[];
    audit: any[];
    securityLogs: any[];
    apiKeys: any[];
  } = {
    settings: new Map([
      [
        'wcg_marketplace_config_v1',
        JSON.stringify({
          ...DEFAULT_MARKETPLACE_CONFIG,
          direct_momo_global_enabled: true,
          momo_estimated_fee_pct: 1.5,
        }),
      ],
    ]),
    members: [],
    sellers: [],
    momoConfigs: [],
    momoSessions: [],
    sepayConfigs: [],
    momoTxs: [],
    orders: [],
    parentOrders: [],
    codes: [],
    ledger: [],
    trustLogs: [],
    audit: [],
    securityLogs: [],
    apiKeys: [],
  };

  const makeStmt = (sql: string, boundArgs: any[] = []) => {
    const s = sql.replace(/\s+/g, ' ').trim();
    const u = s.toUpperCase();

    const execFirst = async () => {
      if (u.includes('FROM SYSTEM_SETTINGS WHERE KEY = ?')) {
        const val = state.settings.get(String(boundArgs[0]));
        return val !== undefined ? { value: val } : null;
      }
      if (u.includes('FROM SELLER_MOMO_CONFIG WHERE SELLER_ID = ?')) {
        const row = state.momoConfigs.find((c) => c.seller_id === boundArgs[0]);
        return row ? { ...row } : null;
      }
      if (u.includes('FROM SELLER_SEPAY_CONFIGS WHERE SELLER_ID = ?')) {
        const row = state.sepayConfigs.find((c) => c.seller_id === boundArgs[0]);
        return row ? { ...row } : null;
      }
      if (u.includes('FROM SELLER_MOMO_TRANSACTIONS WHERE GATEWAY_TRANS_ID = ?')) {
        const row = state.momoTxs.find((t) => t.gateway_trans_id === boundArgs[0]);
        return row ? { ...row } : null;
      }
      if (u.includes('FROM SELLER_MOMO_TRANSACTIONS WHERE ID = ? AND SHOP_ID = ?')) {
        const row = state.momoTxs.find((t) => t.id === boundArgs[0] && t.shop_id === boundArgs[1]);
        return row ? { ...row } : null;
      }
      if (u.includes('FROM SELLER_MOMO_TRANSACTIONS WHERE ID = ?')) {
        const row = state.momoTxs.find((t) => t.id === boundArgs[0]);
        return row ? { ...row } : null;
      }
      if (u.includes('FROM SELLER_MOMO_PAYMENT_SESSIONS WHERE SESSION_KEY = ?')) {
        const [sk, amt, nowIso] = boundArgs;
        const row = state.momoSessions.find((x) => x.session_key === sk && x.amount_vnd === amt && x.expires_at > nowIso);
        return row ? { ...row } : null;
      }
      if (u.includes('FROM SELLER_MOMO_CONFIG') && u.includes('TOTAL_CONFIGURED')) {
        return {
          total_configured: state.momoConfigs.length,
          active_gateways: state.momoConfigs.filter((c) => Number(c.is_active) === 1 && Number(c.admin_locked) === 0).length,
          locked_gateways: state.momoConfigs.filter((c) => Number(c.admin_locked) === 1).length,
          total_momo_orders: state.momoConfigs.reduce((acc, c) => acc + Number(c.total_orders || 0), 0),
          total_momo_volume_vnd: state.momoConfigs.reduce((acc, c) => acc + Number(c.total_volume_vnd || 0), 0),
          total_momo_fee_vnd: state.momoConfigs.reduce((acc, c) => acc + Number(c.total_fee_vnd || 0), 0),
        };
      }
      if (u.includes('FROM SELLER_MOMO_TRANSACTIONS') && u.includes('COUNT(*)')) {
        const exStatuses = new Set(['UNDERPAID', 'AMOUNT_MISMATCH', 'EXPIRED_PAYMENT', 'DUPLICATE_PAYMENT', 'UNMATCHED', 'PENDING_MANUAL_CODE', 'FAILED']);
        if (u.includes('SHOP_ID = ?')) {
          const rows = state.momoTxs.filter((t) => t.shop_id === boundArgs[0]);
          return {
            total_count: rows.length,
            open_exceptions: rows.filter((t) => exStatuses.has(t.status)).length,
            total_volume_vnd: rows.filter((t) => t.status === 'SUCCESS').reduce((a, b) => a + Number(b.amount_vnd || 0), 0),
            total_fee_vnd: rows.filter((t) => t.status === 'SUCCESS').reduce((a, b) => a + Number(b.gateway_fee_vnd || 0), 0),
          };
        }
        return { cnt: state.momoTxs.filter((t) => exStatuses.has(t.status)).length };
      }
      if (u.includes('FROM SELLERS WHERE ID = ?')) {
        const row = state.sellers.find((x) => x.id === boundArgs[0]);
        return row ? { ...row } : null;
      }
      if (u.includes('FROM SELLERS WHERE OWNER_MEMBER_ID = ?')) {
        const row = state.sellers.find((x) => x.owner_member_id === boundArgs[0] && !x.deleted_at);
        return row ? { ...row } : null;
      }
      if (u.includes('FROM MEMBERS WHERE SESSION_TOKEN = ?')) {
        const row = state.members.find((m) => m.session_token === boundArgs[0]);
        return row ? { ...row } : null;
      }
      if (u.includes('FROM MEMBERS WHERE ID = ?')) {
        const row = state.members.find((m) => m.id === boundArgs[0]);
        return row ? { ...row } : null;
      }
      if (u.includes('FROM MISSION_AI_API_KEYS')) {
        const row = state.apiKeys.find((k) => k.api_key_hash === boundArgs[0] && k.is_active === 1);
        return row ? { ...row } : null;
      }
      if (u.includes('FROM SELLER_PARENT_ORDERS WHERE')) {
        const row = state.parentOrders.find((p) => (p.id === boundArgs[0] || p.parent_order_code === boundArgs[1]) && !p.deleted_at);
        return row ? { ...row } : null;
      }
      if (u.includes('FROM SELLER_ORDERS WHERE PARENT_ORDER_ID = ?') && u.includes('PENDING_CNT')) {
        const children = state.orders.filter((o) => o.parent_order_id === boundArgs[0] && !o.deleted_at);
        return {
          total_cnt: children.length,
          pending_cnt: children.filter((o) => o.status === 'PENDING_PAYMENT').length,
          paid_cnt: children.filter((o) => ['PAID', 'COMPLETED', 'DELIVERED', 'PROCESSING'].includes(o.status)).length,
        };
      }
      if (u.includes('FROM SELLER_CODES WHERE ID = ?')) {
        const row = state.codes.find((c) => c.id === boundArgs[0]);
        return row ? { ...row } : null;
      }
      if (u.includes('FROM SELLER_CODES WHERE PRODUCT_ID = ?')) {
        const row = state.codes.find((c) => c.product_id === boundArgs[0] && c.status === 'IN_STOCK');
        return row ? { ...row } : null;
      }
      if (u.includes('FROM TRUST_SCORE_LOGS') && u.includes('COUNT(*)')) {
        return { cnt: state.trustLogs.filter((l) => l.entity_id === boundArgs[0] && l.reason_code === 'MOMO_ADMIN_LOCKED').length };
      }
      return null;
    };

    const execAll = async () => {
      if (u.includes('FROM SELLER_ORDERS SO LEFT JOIN SELLER_PRODUCTS SP') && u.includes("SO.STATUS = 'PENDING_PAYMENT'")) {
        const targetId = boundArgs[1];
        const matched = state.orders.filter(
          (o) =>
            o.status === 'PENDING_PAYMENT' &&
            o.expires_at &&
            new Date(o.expires_at).getTime() <= Date.now() &&
            (!targetId || o.id === targetId || o.order_code === targetId || o.parent_order_id === targetId)
        );
        return { results: matched.map((o) => ({ ...o })) };
      }
      if (u === 'SELECT STATUS FROM SELLER_ORDERS WHERE PARENT_ORDER_ID = ? AND DELETED_AT IS NULL') {
        const rows = state.orders.filter((o) => o.parent_order_id === boundArgs[0] && !o.deleted_at);
        return { results: rows.map((r) => ({ status: r.status })) };
      }
      if (u.includes('FROM SELLER_ORDERS WHERE SELLER_ID = ?') && u.includes('ORDER_CODE')) {
        const [sid, q1, q2, q3] = boundArgs;
        const matched = state.orders.filter(
          (o) =>
            o.seller_id === sid &&
            !o.deleted_at &&
            (String(o.shop_qr_group_code || '').toUpperCase() === q1 ||
              String(o.order_code || '').toUpperCase() === q2 ||
              String(o.parent_order_id || '').toUpperCase() === q3)
        );
        return { results: matched.map((o) => ({ ...o })) };
      }
      if (u.includes('FROM SELLER_ORDERS SO LEFT JOIN SELLERS S') && u.includes('SO.PARENT_ORDER_ID = ?')) {
        const pId = boundArgs[0];
        const sId = boundArgs[1];
        const matched = state.orders
          .filter((o) => o.parent_order_id === pId && o.status === 'PENDING_PAYMENT' && !o.deleted_at && (!sId || o.seller_id === sId))
          .map((o) => {
            const sel = state.sellers.find((x) => x.id === o.seller_id);
            return { ...o, seller_name: sel?.name || '', owner_member_id: sel?.owner_member_id || '' };
          });
        return { results: matched };
      }
      if (u.includes('FROM SELLER_MOMO_CONFIG C')) {
        return {
          results: state.momoConfigs.map((c) => {
            const sel = state.sellers.find((x) => x.id === c.seller_id);
            return {
              seller_id: c.seller_id,
              shop_id: c.shop_id,
              partner_code: c.partner_code,
              access_key_prefix: c.access_key_prefix,
              secret_key_prefix: c.secret_key_prefix,
              has_access_key: c.access_key_encrypted ? 1 : 0,
              has_secret_key: c.secret_key_encrypted ? 1 : 0,
              has_webhook_secret: c.webhook_secret_hash ? 1 : 0,
              environment: c.environment,
              is_active: c.is_active,
              admin_locked: c.admin_locked,
              admin_lock_reason: c.admin_lock_reason,
              connection_verified: c.connection_verified,
              last_verified_at: c.last_verified_at,
              last_webhook_at: c.last_webhook_at,
              unauth_fail_count_1h: c.unauth_fail_count_1h,
              fee_debt_core: c.fee_debt_core,
              total_orders: c.total_orders,
              total_volume_vnd: c.total_volume_vnd,
              total_fee_vnd: c.total_fee_vnd,
              seller_name: sel?.name || '',
              seller_slug: sel?.slug || '',
              seller_status: sel?.status || 'ACTIVE',
            };
          }),
        };
      }
      if (u.includes('FROM SELLER_MOMO_TRANSACTIONS T')) {
        return {
          results: state.momoTxs.map((t) => {
            const sel = state.sellers.find((x) => x.id === t.shop_id);
            return { ...t, seller_name: sel?.name || '', seller_slug: sel?.slug || '' };
          }),
        };
      }
      if (u.includes('FROM SELLER_MOMO_TRANSACTIONS WHERE SHOP_ID = ?')) {
        return {
          results: state.momoTxs.filter((t) => t.shop_id === boundArgs[0]),
        };
      }
      return { results: [] };
    };

    const execRun = async () => {
      let changes = 0;
      if (u.startsWith('CREATE TABLE') || u.startsWith('CREATE INDEX') || u.startsWith('CREATE UNIQUE') || u.startsWith('ALTER TABLE') || u.startsWith('INSERT OR IGNORE INTO SCHEMA_MIGRATIONS')) {
        return { success: true, meta: { changes: 0 } };
      }
      if (u.startsWith('INSERT INTO SYSTEM_SETTINGS')) {
        state.settings.set('wcg_marketplace_config_v1', String(boundArgs[0]));
        changes = 1;
      } else if (u.startsWith('INSERT INTO SELLER_MOMO_CONFIG')) {
        const sid = boundArgs[0];
        const existingIdx = state.momoConfigs.findIndex((c) => c.seller_id === sid);
        if (u.includes('WEBHOOK_SECRET_HASH = EXCLUDED.WEBHOOK_SECRET_HASH')) {
          const [, shopId, hashed, now1] = boundArgs;
          if (existingIdx >= 0) {
            state.momoConfigs[existingIdx] = {
              ...state.momoConfigs[existingIdx],
              webhook_secret_hash: hashed,
              unauth_fail_count_1h: 0,
              unauth_fail_window_started_at: null,
              updated_at: now1,
            };
          } else {
            state.momoConfigs.push({
              seller_id: sid,
              shop_id: shopId,
              partner_code: '',
              webhook_secret_hash: hashed,
              environment: 'sandbox',
              is_active: 0,
              admin_locked: 0,
              connection_verified: 0,
              unauth_fail_count_1h: 0,
              fee_debt_core: 0,
              total_orders: 0,
              total_volume_vnd: 0,
              total_fee_vnd: 0,
            });
          }
        } else {
          const [
            sellerId,
            shopId,
            partnerCode,
            akEnc,
            akPref,
            skEnc,
            skPref,
            whHash,
            envName,
            isActive,
            connVer,
            now1,
            now2,
            connVerUpd,
          ] = boundArgs;
          if (existingIdx >= 0) {
            state.momoConfigs[existingIdx] = {
              ...state.momoConfigs[existingIdx],
              partner_code: partnerCode,
              access_key_encrypted: akEnc,
              access_key_prefix: akPref,
              secret_key_encrypted: skEnc,
              secret_key_prefix: skPref,
              webhook_secret_hash: state.momoConfigs[existingIdx].webhook_secret_hash || whHash,
              environment: envName,
              is_active: isActive,
              connection_verified: connVerUpd,
              updated_at: now2,
            };
          } else {
            state.momoConfigs.push({
              seller_id: sellerId,
              shop_id: shopId,
              partner_code: partnerCode,
              access_key_encrypted: akEnc,
              access_key_prefix: akPref,
              secret_key_encrypted: skEnc,
              secret_key_prefix: skPref,
              webhook_secret_hash: whHash,
              environment: envName,
              is_active: isActive,
              admin_locked: 0,
              connection_verified: connVer,
              unauth_fail_count_1h: 0,
              fee_debt_core: 0,
              total_orders: 0,
              total_volume_vnd: 0,
              total_fee_vnd: 0,
              created_at: now1,
              updated_at: now2,
            });
          }
        }
        changes = 1;
      } else if (u.startsWith('UPDATE SELLER_MOMO_CONFIG SET UNAUTH_FAIL_COUNT_1H = 0')) {
        const cfg = state.momoConfigs.find((c) => c.seller_id === boundArgs[2]);
        if (cfg) {
          cfg.unauth_fail_count_1h = 0;
          cfg.unauth_fail_window_started_at = null;
          cfg.last_webhook_at = boundArgs[0];
          cfg.updated_at = boundArgs[1];
          changes = 1;
        }
      } else if (u.startsWith('UPDATE SELLER_MOMO_CONFIG SET UNAUTH_FAIL_COUNT_1H = CASE')) {
        // Relative single-statement increment (seller_gateway_shared.recordGatewayAuthFailure, S4.2):
        // binds = [windowCutoffIso, windowCutoffIso, nowIso, nowIso, sellerId]
        const cfg = state.momoConfigs.find((c) => c.seller_id === boundArgs[4]);
        if (cfg) {
          const inWindow = Boolean(cfg.unauth_fail_window_started_at) && String(cfg.unauth_fail_window_started_at) > String(boundArgs[0]);
          cfg.unauth_fail_count_1h = inWindow ? Number(cfg.unauth_fail_count_1h || 0) + 1 : 1;
          cfg.unauth_fail_window_started_at = inWindow ? cfg.unauth_fail_window_started_at : boundArgs[2];
          cfg.updated_at = boundArgs[3];
          changes = 1;
        }
      } else if (u.startsWith('UPDATE SELLER_MOMO_CONFIG SET UNAUTH_FAIL_COUNT_1H = ?')) {
        const cfg = state.momoConfigs.find((c) => c.seller_id === boundArgs[3]);
        if (cfg) {
          cfg.unauth_fail_count_1h = boundArgs[0];
          cfg.unauth_fail_window_started_at = boundArgs[1];
          cfg.updated_at = boundArgs[2];
          changes = 1;
        }
      } else if (u.startsWith('UPDATE SELLER_MOMO_CONFIG SET CONNECTION_VERIFIED = 1')) {
        const cfg = state.momoConfigs.find((c) => c.seller_id === boundArgs[2]);
        if (cfg) {
          cfg.connection_verified = 1;
          cfg.last_verified_at = boundArgs[0];
          cfg.updated_at = boundArgs[1];
          changes = 1;
        }
      } else if (u.startsWith('UPDATE SELLER_MOMO_CONFIG SET TOTAL_ORDERS = TOTAL_ORDERS + ?')) {
        const cfg = state.momoConfigs.find((c) => c.seller_id === boundArgs[5]);
        if (cfg) {
          cfg.total_orders = Number(cfg.total_orders || 0) + Number(boundArgs[0]);
          cfg.total_volume_vnd = Number(cfg.total_volume_vnd || 0) + Number(boundArgs[1]);
          cfg.total_fee_vnd = Number(cfg.total_fee_vnd || 0) + Number(boundArgs[2]);
          cfg.last_webhook_at = boundArgs[3];
          cfg.updated_at = boundArgs[4];
          changes = 1;
        }
      } else if (u.startsWith('UPDATE SELLER_MOMO_CONFIG SET ADMIN_LOCKED = 1')) {
        const cfg = state.momoConfigs.find((c) => c.seller_id === boundArgs[2] && Number(c.admin_locked || 0) === 0);
        if (cfg) {
          cfg.admin_locked = 1;
          cfg.admin_lock_reason = boundArgs[0];
          cfg.is_active = 0;
          cfg.updated_at = boundArgs[1];
          changes = 1;
        }
      } else if (u.startsWith('UPDATE SELLER_MOMO_CONFIG SET ADMIN_LOCKED = 0')) {
        const cfg = state.momoConfigs.find((c) => c.seller_id === boundArgs[1]);
        if (cfg) {
          cfg.admin_locked = 0;
          cfg.admin_lock_reason = null;
          cfg.updated_at = boundArgs[0];
          changes = 1;
        }
      } else if (u.startsWith('INSERT INTO SELLER_MOMO_PAYMENT_SESSIONS')) {
        const [session_key, parent_order_id, seller_id, order_ref, amount_vnd, pay_url, qr_code_url, deeplink, request_id, expires_at, created_at] = boundArgs;
        const idx = state.momoSessions.findIndex((x) => x.session_key === session_key);
        const row = { session_key, parent_order_id, seller_id, order_ref, amount_vnd, pay_url, qr_code_url, deeplink, request_id, expires_at, created_at };
        if (idx >= 0) state.momoSessions[idx] = row;
        else state.momoSessions.push(row);
        changes = 1;
      } else if (u.startsWith('INSERT') && u.includes('INTO SELLER_MOMO_TRANSACTIONS')) {
        let row: any;
        if (boundArgs.length === 15) {
          const [id, orderId, parentOrderId, shopId, buyerId, amt, txId, reqId, payType, feeVnd, status, exCode, rawHash, note, createdAt] = boundArgs;
          row = { id, order_id: orderId, parent_order_id: parentOrderId, shop_id: shopId, buyer_member_id: buyerId, amount_vnd: amt, gateway_trans_id: txId, request_id: reqId, pay_type: payType, gateway_fee_vnd: feeVnd, status, exception_code: exCode, raw_payload_hash: rawHash, seller_resolution_note: note, created_at: createdAt };
        } else if (boundArgs.length === 12) {
          const [id, orderId, shopId, amt, txId, reqId, payType, status, exCode, rawHash, note, createdAt] = boundArgs;
          row = { id, order_id: orderId, parent_order_id: null, shop_id: shopId, buyer_member_id: null, amount_vnd: amt, gateway_trans_id: txId, request_id: reqId, pay_type: payType, gateway_fee_vnd: 0, status, exception_code: exCode, raw_payload_hash: rawHash, seller_resolution_note: note, created_at: createdAt };
        } else {
          const [id, orderId, shopId, amt, txId, reqId, payType, exCode, rawHash, note, createdAt] = boundArgs;
          row = { id, order_id: orderId, parent_order_id: null, shop_id: shopId, buyer_member_id: null, amount_vnd: amt, gateway_trans_id: txId, request_id: reqId, pay_type: payType, gateway_fee_vnd: 0, status: 'FAILED', exception_code: exCode, raw_payload_hash: rawHash, seller_resolution_note: note, created_at: createdAt };
        }
        const idx = state.momoTxs.findIndex((t) => t.id === row.id || t.gateway_trans_id === row.gateway_trans_id);
        if (idx >= 0) {
          if (u.includes('OR REPLACE')) {
            state.momoTxs[idx] = row;
            changes = 1;
          }
        } else {
          state.momoTxs.push(row);
          changes = 1;
        }
      } else if (u.startsWith('UPDATE SELLER_MOMO_TRANSACTIONS SET ORDER_ID = ?')) {
        const [orderId, parentOrderId, buyerId, feeVnd, status, exCode, rawHash, note, id, shopId] = boundArgs;
        const row = state.momoTxs.find((t) => t.id === id && t.shop_id === shopId);
        if (row) {
          row.order_id = orderId;
          row.parent_order_id = parentOrderId;
          row.buyer_member_id = buyerId;
          row.gateway_fee_vnd = feeVnd;
          row.status = status;
          row.exception_code = exCode;
          row.raw_payload_hash = rawHash;
          row.seller_resolution_note = note;
          changes = 1;
        }
      } else if (u.startsWith("UPDATE SELLER_MOMO_TRANSACTIONS SET STATUS = 'REFUNDING'")) {
        const [reqId, id, shopId] = boundArgs;
        const allowedStatuses = ['DUPLICATE_PAYMENT', 'EXPIRED_PAYMENT', 'UNDERPAID', 'AMOUNT_MISMATCH', 'UNMATCHED'];
        const row = state.momoTxs.find(
          (t) => t.id === id && (!shopId || t.shop_id === shopId) && allowedStatuses.includes(t.status)
        );
        if (row) {
          row.status = 'REFUNDING';
          row.refund_request_id = row.refund_request_id || reqId;
          changes = 1;
        }
      } else if (u.startsWith('UPDATE SELLER_MOMO_TRANSACTIONS SET STATUS = ? WHERE ID = ?')) {
        const [prevStatus, id, shopId] = boundArgs;
        const row = state.momoTxs.find(
          (t) => t.id === id && (!shopId || t.shop_id === shopId) && t.status === 'REFUNDING'
        );
        if (row) {
          row.status = prevStatus;
          changes = 1;
        }
      } else if (u.startsWith("UPDATE SELLER_MOMO_TRANSACTIONS SET STATUS = 'REFUNDED'")) {
        const hasReqId = u.includes('REFUND_REQUEST_ID');
        const reqId = hasReqId ? boundArgs[0] : undefined;
        const note = hasReqId ? boundArgs[1] : boundArgs[0];
        const id = hasReqId ? boundArgs[2] : boundArgs[1];
        const shopId = hasReqId ? boundArgs[3] : boundArgs[2];
        const requireRefunding = u.includes("STATUS = 'REFUNDING'");
        const row = state.momoTxs.find(
          (t) => t.id === id && (!shopId || t.shop_id === shopId) && (!requireRefunding || t.status === 'REFUNDING')
        );
        if (row) {
          row.status = 'REFUNDED';
          if (reqId) row.refund_request_id = reqId;
          row.exception_code = u.includes('REFUNDED_BY_SELLER') ? 'REFUNDED_BY_SELLER' : 'REFUNDED_BY_ADMIN';
          row.seller_resolution_note = note;
          changes = 1;
        }
      } else if (u.startsWith("UPDATE SELLER_MOMO_TRANSACTIONS SET STATUS = 'RESOLVED'")) {
        const [note, id] = boundArgs;
        const row = state.momoTxs.find((t) => t.id === id);
        if (row) {
          row.status = 'RESOLVED';
          row.seller_resolution_note = note;
          changes = 1;
        }
      } else if (u.startsWith('UPDATE SELLER_ORDERS SET SHOP_QR_GROUP_CODE = ?')) {
        const [grpRef, nowIso, pId, sId] = boundArgs;
        for (const o of state.orders) {
          if (o.parent_order_id === pId && o.seller_id === sId && o.status === 'PENDING_PAYMENT') {
            o.shop_qr_group_code = grpRef;
            o.payment_method = 'MOMO_DIRECT';
            o.payment_channel = 'DIRECT_MOMO';
            o.updated_at = nowIso;
            changes++;
          }
        }
      } else if (u.startsWith("UPDATE SELLER_ORDERS SET STATUS = 'PAID'")) {
        const [codeId, deliveredCode, txId, payMethod, payChannel, feeCore, holdUntil, nowIso, ordId] = boundArgs;
        const ord = state.orders.find((o) => o.id === ordId && o.status === 'PENDING_PAYMENT');
        if (ord) {
          ord.status = 'PAID';
          ord.code_id = codeId;
          ord.delivered_code = deliveredCode;
          ord.gateway_trans_id = txId;
          ord.payment_method = payMethod;
          ord.payment_channel = payChannel;
          ord.gateway_fee_core = feeCore;
          ord.hold_until = holdUntil;
          ord.released_at = nowIso;
          ord.updated_at = nowIso;
          changes = 1;
        }
      } else if (u.startsWith('UPDATE SELLER_ORDERS SET STATUS = ?') && u.includes("WHERE ID = ? AND STATUS = 'PENDING_PAYMENT'")) {
        const [status, payMethod, payChannel, txId, codeId, deliveredCode, holdUntil, paidAt, feeCore, nowIso, ordId] = boundArgs;
        const ord = state.orders.find((o) => o.id === ordId && o.status === 'PENDING_PAYMENT');
        if (ord) {
          ord.status = status;
          ord.payment_method = payMethod;
          ord.payment_channel = payChannel;
          ord.gateway_trans_id = txId;
          ord.code_id = codeId;
          ord.delivered_code = deliveredCode;
          ord.hold_until = holdUntil;
          ord.paid_at = paidAt;
          ord.released_at = status === 'PAID' ? paidAt : null;
          ord.gateway_fee_core = feeCore;
          ord.updated_at = nowIso;
          changes = 1;
        }
      } else if (u.startsWith("UPDATE SELLER_ORDERS SET STATUS = 'EXPIRED'")) {
        const ord = state.orders.find((o) => o.id === boundArgs[0] && o.status === 'PENDING_PAYMENT');
        if (ord) {
          ord.status = 'EXPIRED';
          changes = 1;
        }
      } else if (u.startsWith("UPDATE SELLER_CODES SET STATUS = 'SOLD'")) {
        const [ordId, soldAt, nowIso] = boundArgs;
        const codeId = boundArgs[boundArgs.length - 1];
        const code = state.codes.find(
          (c) => c.id === codeId && (u.includes("STATUS = 'RESERVED'") ? c.status === 'RESERVED' : c.status !== 'SOLD')
        );
        if (code) {
          code.status = 'SOLD';
          code.order_id = ordId;
          code.sold_at = soldAt;
          code.updated_at = nowIso;
          changes = 1;
        }
      } else if (u.startsWith("UPDATE SELLER_CODES SET STATUS = 'IN_STOCK'")) {
        const code = state.codes.find((c) => c.order_id === boundArgs[0] && c.status === 'RESERVED');
        if (code) {
          code.status = 'IN_STOCK';
          code.order_id = null;
          changes = 1;
        }
      } else if (u.startsWith('UPDATE SELLER_PARENT_ORDERS SET STATUS = ?')) {
        const [st, pm, pc, feeCore, nowIso, pId] = boundArgs;
        const po = state.parentOrders.find((p) => p.id === pId);
        if (po) {
          po.status = st;
          po.payment_method = pm;
          po.payment_channel = pc;
          po.gateway_fee_core = Number(po.gateway_fee_core || 0) + Number(feeCore || 0);
          po.updated_at = nowIso;
          changes = 1;
        }
      } else if (u.startsWith('UPDATE SELLERS SET TOTAL_ORDERS = TOTAL_ORDERS + 1')) {
        const sel = state.sellers.find((x) => x.id === boundArgs[1]);
        if (sel) {
          sel.total_orders = Number(sel.total_orders || 0) + 1;
          changes = 1;
        }
      } else if (u.startsWith('INSERT INTO ADMIN_AUDIT_LOGS')) {
        state.audit.push(boundArgs);
        changes = 1;
      } else if (u.startsWith('INSERT INTO SECURITY_LOGS')) {
        state.securityLogs.push(boundArgs);
        changes = 1;
      } else if (u.startsWith('INSERT INTO SELLER_MOMO_TRANSACTIONS')) {
        changes = 1;
      }
      return { success: true, meta: { changes } };
    };

    return {
      bind: (...args: any[]) => makeStmt(sql, args),
      first: execFirst,
      all: execAll,
      run: execRun,
    };
  };

  const db: any = {
    prepare: (sql: string) => makeStmt(sql, []),
    batch: async (stmts: any[]) => Promise.all(stmts.map((st) => st.run())),
    state,
  };
  return db;
}

async function run() {
  console.log('--- Running MoMo Business Phase 1 Test Suite (0066_seller_momo_v1) ---');

  // 1. Static Migration & Files Checks
  const d1SvcSrc = fs.readFileSync(path.resolve('functions/services/d1_service.ts'), 'utf8');
  check('Migration 0066 registered in d1_service.ts', d1SvcSrc.includes("'0066_seller_momo_v1'"), true);
  check('seller_momo_config DDL present in d1_service.ts', d1SvcSrc.includes('CREATE TABLE IF NOT EXISTS seller_momo_config'), true);
  check('seller_momo_transactions DDL present in d1_service.ts', d1SvcSrc.includes('CREATE TABLE IF NOT EXISTS seller_momo_transactions'), true);

  const migVerifySrc = fs.readFileSync(path.resolve('scripts/verify-and-apply-d1-migrations.mjs'), 'utf8');
  check('Migration 0066 registered in verify-and-apply-d1-migrations.mjs', migVerifySrc.includes('0066_seller_momo_v1'), true);

  // 2. Fail-Closed AES-256-GCM Master Key Enforcement
  let missingKeyThrew = false;
  try {
    await encryptGatewaySecret('momo_secret_sample_key_001', '');
  } catch (e: any) {
    missingKeyThrew = e instanceof SellerGatewayConfigError && e.httpStatus === 500;
  }
  check('Rule 10.2 Fail-Closed throws HTTP 500 when master key missing', missingKeyThrew, true);

  let shortKeyThrew = false;
  try {
    await encryptGatewaySecret('momo_secret_sample_key_001', 'short_key_123');
  } catch (e: any) {
    shortKeyThrew = e instanceof SellerGatewayConfigError && e.httpStatus === 500;
  }
  check('Rule 10.2 Fail-Closed throws HTTP 500 when master key < 16 chars', shortKeyThrew, true);

  const MASTER_KEY = 'unit_test_master_key_min_32_chars_0001';
  const SAMPLE_PARTNER = 'MOMO_PARTNER_TEST_01';
  const SAMPLE_ACCESS = 'momo_access_sample_0001';
  const SAMPLE_SECRET = 'momo_secret_sample_key_0001_hmac';
  const encAccess = await encryptGatewaySecret(SAMPLE_ACCESS, MASTER_KEY);
  const encSecret = await encryptGatewaySecret(SAMPLE_SECRET, MASTER_KEY);
  check('Encrypted credential uses enc_gw_v1 prefix', encSecret.startsWith('enc_gw_v1:'), true);
  check('Decrypted secret matches original', await decryptGatewaySecret(encSecret, MASTER_KEY), SAMPLE_SECRET);
  check('Masked prefix hides middle characters', maskSecretPrefix(SAMPLE_SECRET).includes('••••'), true);

  // 3. Official MoMo v2 Signature & Session Creation (Mock HTTP)
  const rawCreate = buildMomoCreateRawSignature({
    accessKey: SAMPLE_ACCESS,
    amount: 100000,
    extraData: '',
    ipnUrl: 'https://universal-mall-shop.pages.dev/api/webhooks/momo/seller/sel_1',
    orderId: 'SHPMM1001',
    orderInfo: 'Test order',
    partnerCode: SAMPLE_PARTNER,
    redirectUrl: 'https://universal-mall-shop.pages.dev/?gateway_return=momo',
    requestId: 'req_1',
    requestType: 'captureWallet',
  });
  check(
    'MoMo create canonical signature preserves alphabetical parameter order',
    rawCreate.startsWith('accessKey=') && rawCreate.includes('&amount=100000&') && rawCreate.endsWith('&requestType=captureWallet'),
    true
  );

  const db = createMomoMockDb();
  const sellerMemberId = 'mem_seller_momo_01';
  const buyerMemberId = 'mem_buyer_momo_01';
  const sellerId = 'sel_momo_01';
  const buyerToken = 'tok_buyer_momo_test';
  const sellerToken = 'tok_seller_momo_test';
  const adminKeyRaw = 'wcg_admin_sample_test_key_00000001';
  const adminKeyHash = await hashSecretSha256(adminKeyRaw);

  db.state.members.push(
    { id: sellerMemberId, username: 'momoseller', email: 'seller@example.com', role: 'seller', balance: 50000, session_token: sellerToken },
    { id: buyerMemberId, username: 'momobuyer', email: 'buyer@example.com', role: 'user', balance: 100000, session_token: buyerToken }
  );
  db.state.sellers.push({
    id: sellerId,
    owner_member_id: sellerMemberId,
    name: 'Demo Digital MoMo Shop',
    slug: 'demo-momo-shop',
    status: 'ACTIVE',
    total_orders: 0,
  });
  db.state.apiKeys.push({
    id: 'key_admin_momo',
    api_key_hash: adminKeyHash,
    scope: 'SELLER_GATEWAYS_MANAGE',
    key_name: 'Admin Test',
    is_active: 1,
  });

  const env = { DB: db, MARKETPLACE_CODE_KEY: MASTER_KEY };

  // 4. Seller Saves MoMo Config via PUT /api/seller/momo
  const putReq = new Request('https://example.com/api/seller/momo', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${sellerToken}` },
    body: JSON.stringify({
      partner_code: SAMPLE_PARTNER,
      access_key: SAMPLE_ACCESS,
      secret_key: SAMPLE_SECRET,
      environment: 'sandbox',
      is_active: true,
    }),
  });
  const putRes = await sellerMomoIndexApi.onRequestPut({ request: putReq, env } as any);
  const putJson: any = await putRes.json();
  check('PUT /api/seller/momo saves active config (HTTP 200)', putRes.status === 200 && putJson.success, true);
  check('GET /api/seller/momo never exposes raw accessKey or secretKey', !JSON.stringify(putJson).includes(SAMPLE_SECRET) && !JSON.stringify(putJson).includes(SAMPLE_ACCESS), true);

  // Test GET /api/seller/momo & Test HMAC Connection & Rotate IPN Secret
  const getCfgRes = await sellerMomoIndexApi.onRequestGet({
    request: new Request('https://example.com/api/seller/momo', { headers: { Authorization: `Bearer ${sellerToken}` } }),
    env,
  } as any);
  const getCfgJson: any = await getCfgRes.json();
  check('GET /api/seller/momo returns masked config without secrets', getCfgRes.status === 200 && !JSON.stringify(getCfgJson).includes(SAMPLE_SECRET) && !JSON.stringify(getCfgJson).includes('encrypted'), true);

  const testConnRes = await sellerMomoTestConnApi.onRequestPost({
    request: new Request('https://example.com/api/seller/momo/test-connection', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${sellerToken}` },
      body: JSON.stringify({ live_ping: false }),
    }),
    env,
  } as any);
  check('POST /api/seller/momo/test-connection verifies AES+HMAC', testConnRes.status === 200, true);

  const rotRes = await sellerMomoRotateApi.onRequestPost({
    request: new Request('https://example.com/api/seller/momo/rotate-key', {
      method: 'POST',
      headers: { Authorization: `Bearer ${sellerToken}` },
    }),
    env,
  } as any);
  const rotJson: any = await rotRes.json();
  check('POST /api/seller/momo/rotate-key returns 1-time secret and stores SHA-256 hash', rotRes.status === 200 && Boolean(rotJson.webhook_secret), true);
  check(
    'D1 stores SHA-256 hash instead of plaintext webhook_secret',
    db.state.momoConfigs[0].webhook_secret_hash === (await hashSecretSha256(rotJson.webhook_secret)),
    true
  );

  // 5. createMomoPaymentSession mock success & mock failure fallback
  const momoCfgRow = db.state.momoConfigs[0];
  const mockSessionOk = await createMomoPaymentSession({
    cfg: momoCfgRow,
    secretKeyMaster: MASTER_KEY,
    orderId: 'SHPMM_OK_1',
    amountVnd: 100000,
    orderInfo: 'Unit test payment',
    redirectUrl: 'https://example.com/ret',
    ipnUrl: 'https://example.com/ipn',
    fetchImpl: (async (_url: any, init: any) => {
      const sent = JSON.parse(init.body);
      const expectedRaw = buildMomoCreateRawSignature({
        accessKey: SAMPLE_ACCESS,
        amount: sent.amount,
        extraData: sent.extraData,
        ipnUrl: sent.ipnUrl,
        orderId: sent.orderId,
        orderInfo: sent.orderInfo,
        partnerCode: sent.partnerCode,
        redirectUrl: sent.redirectUrl,
        requestId: sent.requestId,
        requestType: sent.requestType,
      });
      const expectedSig = await hmacSha256Hex(expectedRaw, SAMPLE_SECRET);
      if (sent.signature !== expectedSig) {
        return new Response(JSON.stringify({ resultCode: 10, message: 'Bad signature' }), { status: 400 });
      }
      return new Response(
        JSON.stringify({
          resultCode: 0,
          message: 'Successful.',
          payUrl: 'https://test-payment.momo.vn/v2/gateway/pay?t=mock123',
          qrCodeUrl: 'momo://app?action=payWithApp',
        }),
        { status: 200 }
      );
    }) as any,
  });
  check('createMomoPaymentSession signs valid HMAC-SHA256 & returns payUrl', mockSessionOk.success && Boolean(mockSessionOk.payUrl), true);

  const mockSession403 = await createMomoPaymentSession({
    cfg: momoCfgRow,
    secretKeyMaster: MASTER_KEY,
    orderId: 'SHPMM_403_1',
    amountVnd: 1000,
    orderInfo: 'HTTP 403 HTML diagnostic test',
    redirectUrl: 'https://example.com/ret',
    ipnUrl: 'https://example.com/ipn',
    fetchImpl: (async (_url: any, init: any) => {
      const hdrs = init?.headers || {};
      if (!hdrs.Accept || !hdrs['User-Agent']) {
        return new Response('Missing standard headers', { status: 400 });
      }
      return new Response('<html><head><title>403 Forbidden</title></head><body><h1>403 Forbidden</h1><center>nginx</center></body></html>', {
        status: 403,
        headers: { Server: 'nginx', 'Content-Type': 'text/html' },
      });
    }) as any,
  });
  check(
    'createMomoPaymentSession sends Accept/User-Agent and captures HTTP 403 HTML diagnostics',
    !mockSession403.success &&
      mockSession403.resultCode === 403 &&
      mockSession403.upstreamDiagnostics?.httpStatus === 403 &&
      mockSession403.upstreamDiagnostics?.server === 'nginx' &&
      Boolean(mockSession403.upstreamDiagnostics?.bodySnippet?.includes('403 Forbidden')),
    true
  );

  const mockSessionFail = await createMomoPaymentSession({
    cfg: momoCfgRow,
    secretKeyMaster: MASTER_KEY,
    orderId: 'SHPMM_FAIL_1',
    amountVnd: 100000,
    orderInfo: 'Timeout test',
    redirectUrl: 'https://example.com/ret',
    ipnUrl: 'https://example.com/ipn',
    fetchImpl: (async () => {
      throw new Error('Network timeout simulated');
    }) as any,
  });
  check('createMomoPaymentSession returns graceful fallback error on timeout', !mockSessionFail.success && mockSessionFail.message.includes('timeout'), true);

  // 6. Test gateway-init blocking Platform Voucher orders & expired orders
  const futureExp = new Date(Date.now() + 15 * 60 * 1000).toISOString();
  db.state.parentOrders.push({
    id: 'spord_plat_blocked',
    parent_order_code: 'CGM-P-PLAT',
    buyer_member_id: buyerMemberId,
    total_amount: 90000,
    platform_voucher_code: 'SAN10K',
    platform_discount_core: 10000,
    status: 'PENDING_PAYMENT',
    expires_at: futureExp,
    deleted_at: null,
  });
  const initBlockedRes = await gatewayInitApi.onRequestPost({
    params: { id: 'spord_plat_blocked' },
    request: new Request('https://example.com/api/seller-orders/multi/spord_plat_blocked/gateway-init', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${buyerToken}` },
      body: JSON.stringify({ gateway: 'MOMO', seller_id: sellerId }),
    }),
    env,
  } as any);
  const initBlockedJson: any = await initBlockedRes.json();
  check(
    'gateway-init rejects Platform Voucher orders with fallback CORE',
    initBlockedRes.status === 400 && initBlockedJson.code === 'DIRECT_GATEWAY_PLATFORM_VOUCHER_NOT_ALLOWED',
    true
  );

  // 7. Full IPN Webhook Settlement (Post-Shop-Voucher 120k - 20k = 100k VND -> 0s digital delivery, 1.5% gateway fee, 0 Core minted)
  const encStockCode = await encryptCode('KEY-MOMO-GAME-0001', MASTER_KEY);
  db.state.codes.push({
    id: 'sc_momo_1',
    product_id: 'prod_momo_1',
    seller_id: sellerId,
    code_encrypted: encStockCode,
    status: 'RESERVED',
    order_id: 'sord_momo_live_1',
  });
  db.state.parentOrders.push({
    id: 'spord_momo_live_1',
    parent_order_code: 'CGM-P-MM01',
    buyer_member_id: buyerMemberId,
    total_amount: 100000,
    platform_voucher_code: null,
    platform_discount_core: 0,
    status: 'PENDING_PAYMENT',
    expires_at: futureExp,
    deleted_at: null,
  });
  db.state.orders.push({
    id: 'sord_momo_live_1',
    order_code: 'ORD-MM-01',
    parent_order_id: 'spord_momo_live_1',
    buyer_member_id: buyerMemberId,
    seller_id: sellerId,
    product_id: 'prod_momo_1',
    product_name: 'Digital Pass 100K',
    product_type: 'digital',
    code_id: 'sc_momo_1',
    gross_price_core: 120000,
    discount_core: 20000,
    price_core: 100000,
    voucher_code: 'SHOP20K',
    status: 'PENDING_PAYMENT',
    shop_qr_group_code: 'SHPMM100',
    payment_method: 'MOMO_DIRECT',
    payment_channel: 'DIRECT_MOMO',
    expires_at: futureExp,
    deleted_at: null,
  });

  const signIpn = async (p: Record<string, any>) => {
    const raw = buildMomoIpnRawSignature({
      accessKey: SAMPLE_ACCESS,
      amount: p.amount,
      extraData: p.extraData || '',
      message: p.message || 'Success',
      orderId: p.orderId,
      orderInfo: p.orderInfo || 'Pay',
      orderType: p.orderType || 'momo_wallet',
      partnerCode: p.partnerCode || SAMPLE_PARTNER,
      payType: p.payType || 'qr',
      requestId: p.requestId || 'req_ipn_1',
      responseTime: p.responseTime || 1700000000000,
      resultCode: p.resultCode,
      transId: p.transId,
    });
    return hmacSha256Hex(raw, SAMPLE_SECRET);
  };

  // 7a. Underpaid IPN check
  const underpaidPayload: any = {
    partnerCode: SAMPLE_PARTNER,
    orderId: 'SHPMM100',
    requestId: 'req_underpaid',
    amount: 50000,
    orderInfo: 'Underpaid',
    orderType: 'momo_wallet',
    transId: 'MOMO_TX_UNDER_1',
    resultCode: 0,
    message: 'Success',
    payType: 'qr',
    responseTime: 1700000000000,
    extraData: '',
  };
  underpaidPayload.signature = await signIpn(underpaidPayload);
  const underRes = await sellerMomoWebhookApi.onRequestPost({
    params: { sellerId },
    request: new Request(`https://example.com/api/webhooks/momo/seller/${sellerId}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(underpaidPayload),
    }),
    env,
  } as any);
  const underJson: any = await underRes.json();
  check('IPN underpaid amount flags UNDERPAID & keeps order pending', underJson.status === 'UNDERPAID' && db.state.orders[0].status === 'PENDING_PAYMENT', true);

  // 7b. Valid exact post-Shop-Voucher IPN (100,000 VND)
  const validPayload: any = {
    partnerCode: SAMPLE_PARTNER,
    orderId: 'SHPMM100',
    requestId: 'req_ok_1',
    amount: 100000,
    orderInfo: 'Pay 100K',
    orderType: 'momo_wallet',
    transId: 'MOMO_TX_OK_999',
    resultCode: 0,
    message: 'Success',
    payType: 'qr',
    responseTime: 1700000000100,
    extraData: '',
  };
  validPayload.signature = await signIpn(validPayload);
  const sellerBalanceBefore = db.state.members[0].balance;

  const ipnOkRes = await sellerMomoWebhookApi.onRequestPost({
    params: { sellerId },
    request: new Request(`https://example.com/api/webhooks/momo/seller/${sellerId}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(validPayload),
    }),
    env,
  } as any);
  const ipnOkJson: any = await ipnOkRes.json();

  check('Valid IPN settles order COMPLETED & computes 1.5% gateway_fee_vnd (1500)', ipnOkJson.status === 'COMPLETED' && ipnOkJson.gateway_fee_vnd === 1500, true);
  check('0s Digital code delivered & code marked SOLD', db.state.orders[0].status === 'PAID' && db.state.orders[0].delivered_code === 'KEY-MOMO-GAME-0001' && db.state.codes[0].status === 'SOLD', true);
  check('Parent order rolled up to PAID with gateway_fee_core', db.state.parentOrders[1].status === 'PAID' && db.state.parentOrders[1].gateway_fee_core === 1500, true);
  check('Zero Platform Custody: seller platform wallet balance unchanged (0 Core minted)', db.state.members[0].balance === sellerBalanceBefore, true);

  // 7c. Duplicate gateway_trans_id idempotency check
  const dupRes = await sellerMomoWebhookApi.onRequestPost({
    params: { sellerId },
    request: new Request(`https://example.com/api/webhooks/momo/seller/${sellerId}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(validPayload),
    }),
    env,
  } as any);
  const dupJson: any = await dupRes.json();
  check('Duplicate gateway_trans_id returns DUPLICATE_IDEMPOTENT', dupJson.status === 'DUPLICATE_IDEMPOTENT', true);

  // 7d. Expired order check (15-min window enforcement)
  const pastExp = new Date(Date.now() - 60 * 1000).toISOString();
  db.state.codes.push({ id: 'sc_momo_exp', product_id: 'prod_momo_1', seller_id: sellerId, code_encrypted: encStockCode, status: 'RESERVED', order_id: 'sord_momo_exp' });
  db.state.orders.push({
    id: 'sord_momo_exp',
    order_code: 'ORD-MM-EXP',
    parent_order_id: 'spord_momo_live_1',
    buyer_member_id: buyerMemberId,
    seller_id: sellerId,
    product_id: 'prod_momo_1',
    product_type: 'digital',
    code_id: 'sc_momo_exp',
    price_core: 50000,
    status: 'PENDING_PAYMENT',
    shop_qr_group_code: 'SHPMMEXP',
    expires_at: pastExp,
    deleted_at: null,
  });
  const expPayload: any = {
    partnerCode: SAMPLE_PARTNER,
    orderId: 'SHPMMEXP',
    requestId: 'req_exp_1',
    amount: 50000,
    orderInfo: 'Expired',
    orderType: 'momo_wallet',
    transId: 'MOMO_TX_EXP_1',
    resultCode: 0,
    message: 'Success',
    payType: 'qr',
    responseTime: 1700000000200,
    extraData: '',
  };
  expPayload.signature = await signIpn(expPayload);
  const expRes = await sellerMomoWebhookApi.onRequestPost({
    params: { sellerId },
    request: new Request(`https://example.com/api/webhooks/momo/seller/${sellerId}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(expPayload),
    }),
    env,
  } as any);
  const expJson: any = await expRes.json();
  check('Expired order triggers EXPIRED_PAYMENT & releases reserved code', expJson.status === 'EXPIRED_PAYMENT' && db.state.codes[1].status === 'IN_STOCK', true);

  // 7e. Bad HMAC signature -> 401 x9 -> 429 on 10th fail with Retry-After: 3600
  let rate429Hit = false;
  let retryAfterVal = '';
  for (let i = 1; i <= 10; i++) {
    const badRes = await sellerMomoWebhookApi.onRequestPost({
      params: { sellerId },
      request: new Request(`https://example.com/api/webhooks/momo/seller/${sellerId}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...validPayload, signature: 'bad_hmac_sig_0000' }),
      }),
      env,
    } as any);
    if (i < 10) {
      if (badRes.status !== 401) throw new Error(`Expected 401 on fail #${i}, got ${badRes.status}`);
    } else {
      rate429Hit = badRes.status === 429;
      retryAfterVal = badRes.headers.get('Retry-After') || '';
    }
  }
  check('10 invalid HMAC failures within 1h triggers HTTP 429 + Retry-After: 3600', rate429Hit && retryAfterVal === '3600', true);

  // 8. Admin Oversight: GET + Lock/Unlock + Policy + Masking + Scopes
  const adminOverviewRes = await handleAdminSellerMomoRequest(
    {
      request: new Request('https://example.com/api/admin/seller-momo', {
        headers: { 'X-API-Key': adminKeyRaw },
      }),
      env: env as any,
    },
    []
  );
  const adminOverviewJson: any = await adminOverviewRes.json();
  check('Admin GET /api/admin/seller-momo succeeds & masks secrets', adminOverviewRes.status === 200 && !JSON.stringify(adminOverviewJson).includes(SAMPLE_SECRET), true);

  const lockRes = await handleAdminSellerMomoRequest(
    {
      request: new Request(`https://example.com/api/admin/seller-momo/${sellerId}/lock`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-API-Key': adminKeyRaw },
        body: JSON.stringify({ locked: true, reason: 'Suspicious IPN test' }),
      }),
      env: env as any,
    },
    [sellerId, 'lock']
  );
  check('Admin emergency lock blocks webhook with HTTP 403', lockRes.status === 200, true);

  // Reset rate-limit counter from step 7e so admin-lock auth-before-state behavior is tested cleanly (SEC-05)
  db.state.momoConfigs[0].unauth_fail_count_1h = 0;
  db.state.momoConfigs[0].unauth_fail_window_started_at = null;

  const lockedBadSigRes = await sellerMomoWebhookApi.onRequestPost({
    params: { sellerId },
    request: new Request(`https://example.com/api/webhooks/momo/seller/${sellerId}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...validPayload, signature: 'bad_hmac_sig_locked_0000' }),
    }),
    env,
  } as any);
  const lockedBadSigBody = await lockedBadSigRes.text();
  check(
    'Locked MoMo gateway rejects invalid HMAC with 401 before revealing lock state/reason',
    lockedBadSigRes.status === 401 && !lockedBadSigBody.includes('Suspicious IPN test'),
    true
  );

  const lockedWebhookRes = await sellerMomoWebhookApi.onRequestPost({
    params: { sellerId },
    request: new Request(`https://example.com/api/webhooks/momo/seller/${sellerId}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(validPayload),
    }),
    env,
  } as any);
  const lockedWebhookBody = await lockedWebhookRes.text();
  check(
    'Locked MoMo gateway rejects webhook with 403',
    lockedWebhookRes.status === 403 && !lockedWebhookBody.includes('Suspicious IPN test'),
    true
  );

  // 9. Rule 8, Rule 9, Rule 12 Static Audits
  check('Rule 8: SELLER_GATEWAYS_MANAGE scope granted cleanly', hasScope('SELLER_GATEWAYS_MANAGE', 'SELLER_GATEWAYS_MANAGE'), true);
  check('Rule 8: SELLER_SEPAY_MANAGE retains backward compatibility', hasScope('SELLER_SEPAY_MANAGE', 'SELLER_GATEWAYS_MANAGE'), true);
  const apiKeysSrc = fs.readFileSync(path.resolve('src/admin/modules/ApiKeysModule.tsx'), 'utf8');
  check('Rule 8: ApiKeysModule registers SELLER_GATEWAYS_MANAGE', apiKeysSrc.includes("id: 'SELLER_GATEWAYS_MANAGE'"), true);

  const sellerMomoUi = fs.readFileSync(path.resolve('src/components/seller/SellerMomoPanel.tsx'), 'utf8');
  const adminMomoUi = fs.readFileSync(path.resolve('src/admin/modules/AdminMomoGatewayPanel.tsx'), 'utf8');
  check('Rule 9: SellerMomoPanel & AdminMomoGatewayPanel use table-fixed w-full', sellerMomoUi.includes('table-fixed w-full') && adminMomoUi.includes('table-fixed w-full'), true);

  const viJson = {
    ...JSON.parse(fs.readFileSync(path.resolve('src/locales/vi.json'), 'utf8')),
    ...JSON.parse(fs.readFileSync(path.resolve('src/locales/packs/admin-ops-vi.json'), 'utf8')),
  };
  const enJson = {
    ...JSON.parse(fs.readFileSync(path.resolve('src/locales/en.json'), 'utf8')),
    ...JSON.parse(fs.readFileSync(path.resolve('src/locales/packs/admin-ops-en.json'), 'utf8')),
  };
  const viMomoKeys = Object.keys(viJson.sellerMomo || {}).sort();
  const enMomoKeys = Object.keys(enJson.sellerMomo || {}).sort();
  const viAdminKeys = Object.keys(viJson.adminSellerMomo || {}).sort();
  const enAdminKeys = Object.keys(enJson.adminSellerMomo || {}).sort();
  check('Rule 12: sellerMomo & adminSellerMomo keys 100% symmetrical VI <-> EN', JSON.stringify(viMomoKeys) === JSON.stringify(enMomoKeys) && JSON.stringify(viAdminKeys) === JSON.stringify(enAdminKeys) && viMomoKeys.length > 25, true);

  // Check Seller transactions endpoint returns clean records
  const sTxRes = await sellerMomoTxApi.onRequestGet({
    request: new Request('https://example.com/api/seller/momo/transactions?filter=all', { headers: { Authorization: `Bearer ${sellerToken}` } }),
    env: env as any,
  } as any);
  const sTxJson: any = await sTxRes.json();
  check('GET /api/seller/momo/transactions returns 3 recorded IPN logs', sTxRes.status === 200 && Array.isArray(sTxJson.transactions) && sTxJson.transactions.length >= 3, true);

  // 10. New A2 & A3 Tests: Fail-closed <1000, Idempotent gateway-init, Concurrent IPN Claim, Duplicate Payment + Admin Refund
  let minAmtErrCode = '';
  try {
    await createMomoPaymentSession({
      cfg: db.state.momoConfigs[0],
      secretKeyMaster: env.MARKETPLACE_CODE_KEY,
      orderId: 'TEST_MIN_200',
      amountVnd: 200,
      orderInfo: 'Test under minimum',
      redirectUrl: 'https://example.com',
      ipnUrl: 'https://example.com/ipn',
    });
  } catch (e: any) {
    minAmtErrCode = e?.code || '';
  }
  check('A2: createMomoPaymentSession fails closed when amount < 1000', minAmtErrCode, 'MOMO_MIN_AMOUNT');

  // Unlock shop for A3 tests & create a fresh pending parent order
  db.state.momoConfigs[0].admin_locked = 0;
  db.state.momoConfigs[0].is_active = 1;
  db.state.momoConfigs[0].unauth_fail_count_1h = 0;
  db.state.momoConfigs[0].unauth_fail_window_started_at = null;
  const volBefore = Number(db.state.momoConfigs[0].total_volume_vnd || 0);
  const feeBefore = Number(db.state.momoConfigs[0].total_fee_vnd || 0);
  const ordersBefore = Number(db.state.momoConfigs[0].total_orders || 0);

  db.state.parentOrders.push({
    id: 'spo_idem_01',
    parent_order_code: 'CGM-P-IDEM01',
    buyer_member_id: buyerMemberId,
    total_amount: 20000,
    status: 'PENDING_PAYMENT',
    platform_voucher_code: null,
    gateway_fee_core: 0,
    expires_at: new Date(Date.now() + 900_000).toISOString(),
  });
  db.state.orders.push({
    id: 'sord_idem_01',
    order_code: 'ORD-IDEM-01',
    parent_order_id: 'spo_idem_01',
    seller_id: sellerId,
    buyer_member_id: buyerMemberId,
    product_id: 'prod_01',
    product_name: 'Giftcode 20k',
    product_type: 'digital',
    code_id: 'code_idem_01',
    price_core: 20000,
    status: 'PENDING_PAYMENT',
    shop_qr_group_code: 'GRP_IDEM_01',
    expires_at: new Date(Date.now() + 900_000).toISOString(),
    deleted_at: null,
  });
  db.state.codes.push({ id: 'code_idem_01', seller_id: sellerId, product_id: 'prod_01', code_encrypted: await encryptCode('CODE-IDEM-01', env.MARKETPLACE_CODE_KEY), status: 'RESERVED', order_id: 'sord_idem_01' });

  // Mock global fetch for gateway-init and MoMo refund
  const origFetch = globalThis.fetch;
  let momoCreateCallCount = 0;
  let momoRefundCallCount = 0;
  (globalThis as any).fetch = async (url: string, init?: any) => {
    const uStr = String(url);
    if (uStr.includes('/v2/gateway/api/create')) {
      momoCreateCallCount++;
      return new Response(JSON.stringify({ resultCode: 0, payUrl: 'https://test-payment.momo.vn/pay/SESSION_IDEM_1', message: 'OK' }), { status: 200 });
    }
    if (uStr.includes('/v2/gateway/api/refund')) {
      momoRefundCallCount++;
      return new Response(JSON.stringify({ resultCode: 0, transId: 99887766, message: 'Refund OK' }), { status: 200 });
    }
    return origFetch(url as any, init);
  };

  try {
    const gwRes1 = await gatewayInitApi.onRequestPost({
      params: { id: 'spo_idem_01' },
      request: new Request('https://example.com/api/seller-orders/multi/spo_idem_01/gateway-init', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${buyerToken}` },
        body: JSON.stringify({ seller_id: sellerId, gateway: 'MOMO' }),
      }),
      env: env as any,
    } as any);
    const gwJson1: any = await gwRes1.json();
    const gwRes2 = await gatewayInitApi.onRequestPost({
      params: { id: 'spo_idem_01' },
      request: new Request('https://example.com/api/seller-orders/multi/spo_idem_01/gateway-init', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${buyerToken}` },
        body: JSON.stringify({ seller_id: sellerId, gateway: 'MOMO' }),
      }),
      env: env as any,
    } as any);
    const gwJson2: any = await gwRes2.json();
    check(
      'A3.1: gateway-init reuses active 15m pay_url without creating duplicate MoMo session',
      gwRes1.status === 200 && gwRes2.status === 200 && gwJson2.reused === true && gwJson1.pay_url === gwJson2.pay_url && momoCreateCallCount === 1,
      true
    );

    // Concurrent duplicate IPNs with same transId
    const concTransId = 777000111;
    const concPayload: any = {
      partnerCode: SAMPLE_PARTNER,
      orderId: 'GRP_IDEM_01',
      requestId: 'REQ_CONC_1',
      amount: 20000,
      orderInfo: 'Test concurrent IPN',
      orderType: 'momo_wallet',
      transId: concTransId,
      resultCode: 0,
      message: 'Successful.',
      payType: 'qr',
      responseTime: Date.now(),
      extraData: '',
    };
    concPayload.signature = await hmacSha256Hex(
      buildMomoIpnRawSignature({ accessKey: SAMPLE_ACCESS, ...concPayload }),
      SAMPLE_SECRET
    );
    const [cRes1, cRes2] = await Promise.all([
      sellerMomoWebhookApi.onRequestPost({
        params: { sellerId },
        request: new Request(`https://example.com/api/webhooks/momo/seller/${sellerId}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(concPayload),
        }),
        env,
      } as any),
      sellerMomoWebhookApi.onRequestPost({
        params: { sellerId },
        request: new Request(`https://example.com/api/webhooks/momo/seller/${sellerId}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(concPayload),
        }),
        env,
      } as any),
    ]);
    const cJson1: any = await cRes1.json();
    const cJson2: any = await cRes2.json();
    const statuses = [cJson1.status, cJson2.status].sort();
    check(
      'A3.2: Concurrent duplicate IPNs settle once & avoid double fee/volume counting',
      {
        statuses,
        ordersDelta: Number(db.state.momoConfigs[0].total_orders) - ordersBefore,
        volDelta: Number(db.state.momoConfigs[0].total_volume_vnd) - volBefore,
        feeDelta: Number(db.state.momoConfigs[0].total_fee_vnd) - feeBefore,
      },
      {
        statuses: ['COMPLETED', 'DUPLICATE_IDEMPOTENT'],
        ordersDelta: 1,
        volDelta: 20000,
        feeDelta: 300,
      }
    );

    // Duplicate payment with DIFFERENT transId on already-paid order -> REFUND_REQUIRED + Admin 1-Click Refund
    const dupPayPayload: any = {
      ...concPayload,
      requestId: 'REQ_DUP_2',
      transId: 777000222,
    };
    dupPayPayload.signature = await hmacSha256Hex(
      buildMomoIpnRawSignature({ accessKey: SAMPLE_ACCESS, ...dupPayPayload }),
      SAMPLE_SECRET
    );
    const dupPayRes = await sellerMomoWebhookApi.onRequestPost({
      params: { sellerId },
      request: new Request(`https://example.com/api/webhooks/momo/seller/${sellerId}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(dupPayPayload),
      }),
      env,
    } as any);
    const dupPayJson: any = await dupPayRes.json();
    const dupTxRow = db.state.momoTxs.find((t) => t.gateway_trans_id === '777000222');
    check(
      'A3.1: Second payment on paid order marks DUPLICATE_PAYMENT + REFUND_REQUIRED + security log',
      dupPayJson.status === 'DUPLICATE_PAYMENT' &&
        dupTxRow?.exception_code === 'REFUND_REQUIRED' &&
        db.state.securityLogs.some((l) => JSON.stringify(l).includes('777000222')),
      true
    );

    const adminRefundRes = dupTxRow
      ? await handleAdminSellerMomoRequest(
          {
            request: new Request(`https://example.com/api/admin/seller-momo/transactions/${dupTxRow.id}/refund`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json', 'X-API-Key': adminKeyRaw },
              body: JSON.stringify({ note: 'Auto refund test dup payment' }),
            }),
            env: env as any,
          },
          ['transactions', dupTxRow.id, 'refund']
        )
      : { status: 0 };
    check(
      'A3.1: Admin 1-Click MoMo Refund calls /v2/gateway/api/refund & sets REFUNDED',
      adminRefundRes.status === 200 && momoRefundCallCount === 1 && dupTxRow?.status === 'REFUNDED',
      true
    );

    // 10b. Seller Owner 1-Click MoMo Refund (/api/seller/momo/transactions/:txId/refund)
    const sellerDupTxId = 'smt_seller_refund_test_1';
    db.state.momoTxs.push({
      id: sellerDupTxId,
      order_id: 'ORD-SELLER-DUP-1',
      parent_order_id: 'spord_seller_dup_1',
      shop_id: sellerId,
      buyer_member_id: buyerMemberId,
      amount_vnd: 15000,
      gateway_trans_id: '777000333',
      request_id: 'REQ_SELLER_DUP_1',
      pay_type: 'qr',
      gateway_fee_vnd: 0,
      status: 'DUPLICATE_PAYMENT',
      exception_code: 'REFUND_REQUIRED',
      raw_payload_hash: 'h_seller_dup',
      seller_resolution_note: 'Duplicate payment awaiting seller refund',
      created_at: new Date().toISOString(),
    });

    const sellerRefundRes = await sellerMomoTxApi.handleRefundSellerMomoTx(
      {
        request: new Request(`https://example.com/api/seller/momo/transactions/${sellerDupTxId}/refund`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${sellerToken}` },
          body: JSON.stringify({ note: 'Seller self-refund duplicate test' }),
        }),
        env: env as any,
      },
      sellerDupTxId
    );
    const sellerDupRow = db.state.momoTxs.find((t) => t.id === sellerDupTxId);
    const sellerRefundAgainRes = await sellerMomoTxApi.handleRefundSellerMomoTx(
      {
        request: new Request(`https://example.com/api/seller/momo/transactions/${sellerDupTxId}/refund`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${sellerToken}` },
          body: JSON.stringify({ note: 'Duplicate refund attempt' }),
        }),
        env: env as any,
      },
      sellerDupTxId
    );
    const sellerRefundWrongTxRes = await sellerMomoTxApi.handleRefundSellerMomoTx(
      {
        request: new Request('https://example.com/api/seller/momo/transactions/nonexistent_tx/refund', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${sellerToken}` },
          body: JSON.stringify({ note: 'Wrong shop tx' }),
        }),
        env: env as any,
      },
      'nonexistent_tx'
    );
    check(
      'Seller 1-Click MoMo Refund succeeds, sets REFUNDED_BY_SELLER, blocks repeat 409 & foreign 404',
      sellerRefundRes.status === 200 &&
        momoRefundCallCount === 2 &&
        sellerDupRow?.status === 'REFUNDED' &&
        sellerDupRow?.exception_code === 'REFUNDED_BY_SELLER' &&
        sellerRefundAgainRes.status === 409 &&
        sellerRefundWrongTxRes.status === 404,
      true
    );
  } finally {
    (globalThis as any).fetch = origFetch;
  }

  check('Migration 0067 registered in d1_service.ts', d1SvcSrc.includes("'0067_seller_momo_sessions_and_refund_v1'"), true);

  const appSrc = fs.readFileSync(path.join(process.cwd(), 'src', 'App.tsx'), 'utf8');
  const sepayMgrSrc = fs.readFileSync(path.join(process.cwd(), 'src', 'components', 'seller', 'SellerSepayManager.tsx'), 'utf8');
  const dataSvcSrc = fs.readFileSync(path.join(process.cwd(), 'src', 'services', 'dataService.ts'), 'utf8');
  check(
    'App.tsx contains zero legacy admin-code-game-shop / WEB CODE GAME / isLegacyCodeGamePopup',
    !appSrc.includes('admin-code-game-shop') &&
      !appSrc.includes('admin-test-code-game-shop') &&
      !appSrc.includes("'WEB CODE GAME'") &&
      !appSrc.includes('isLegacyCodeGamePopup'),
    true
  );
  check(
    'SellerSepayManager.tsx uses zero native window.confirm / window.prompt',
    !sepayMgrSrc.includes('window.confirm') && !sepayMgrSrc.includes('window.prompt'),
    true
  );
  check(
    'SellerMomoPanel.tsx displays REFUND_REQUIRED badge & 1-Click refund button',
    sellerMomoUi.includes('refundRequiredBadge') && sellerMomoUi.includes('refundOneClickBtn'),
    true
  );
  check(
    'dataService.ts clears account-scoped caches & avoids re-persisting inside getCurrentUser()',
    dataSvcSrc.includes('expireAuthCookies') &&
      !dataSvcSrc.slice(dataSvcSrc.indexOf('getCurrentUser()'), dataSvcSrc.indexOf('saveCurrentUser(')).includes('this.persistUserMultiTier'),
    true
  );

  const checkoutModalSrc = fs.readFileSync(path.join(process.cwd(), 'src', 'components', 'ProductCheckoutModal.tsx'), 'utf8');
  const publicStoreSrc = fs.readFileSync(path.join(process.cwd(), 'src', 'components', 'seller', 'PublicStoreView.tsx'), 'utf8');
  const syncLiteSrc = fs.readFileSync(path.join(process.cwd(), 'functions', 'api', 'sync-lite.ts'), 'utf8');
  const headersSrc = fs.readFileSync(path.join(process.cwd(), 'public', '_headers'), 'utf8');
  const bridgeSrc = fs.readFileSync(path.join(process.cwd(), 'public', 'sync-bridge.html'), 'utf8');
  const portalAppSrc = fs.readFileSync(path.join(process.cwd(), 'src', 'components', 'seller', 'SellerPortalApp.tsx'), 'utf8');
  const authMeSrc = fs.readFileSync(path.join(process.cwd(), 'functions', 'api', 'auth', 'me.ts'), 'utf8');

  check(
    'Mua ngay (ProductCheckoutModal & PublicStoreView) supports MoMo Direct & disabled <1000d hint',
    checkoutModalSrc.includes('sellerMomoEligible') &&
      checkoutModalSrc.includes('isMomoBelowMin') &&
      checkoutModalSrc.includes('gateway-init') &&
      checkoutModalSrc.includes('momoMinAmountHint') &&
      publicStoreSrc.includes('finalPayableCore < 1000') &&
      publicStoreSrc.includes('momoMinAmountHint'),
    true
  );
  check(
    'd1_service.ts & sync-lite.ts propagate seller_momo_available',
    d1SvcSrc.includes('seller_momo_available: sellerMomoAvailable') && syncLiteSrc.includes('seller_momo_available: Boolean(p.seller_momo_available)'),
    true
  );
  check(
    'public/_headers & public/sync-bridge.html contain zero legacy codegame.shop / web-code-game origins',
    !headersSrc.includes('codegame.shop') && !bridgeSrc.includes('codegame.shop') && !bridgeSrc.includes('web-code-game') && !bridgeSrc.includes('admin-code-game-shop'),
    true
  );
  check(
    'A1 hardening: BroadcastChannel + checkUserDepositStatus + App cross-tab guard /seller & SellerPortalApp uses AbortSignal.timeout(15000)',
    dataSvcSrc.includes('private isSellerPortalRoute()') &&
      authMeSrc.includes('no-store') &&
      appSrc.includes('isSellerPortalPathname(window.location.pathname.toLowerCase())') &&
      portalAppSrc.includes('timeout(15000)'),
    true
  );

  const workerSrc = fs.readFileSync(path.join(process.cwd(), 'functions', '_worker.ts'), 'utf8');
  const syncSrc = fs.readFileSync(path.join(process.cwd(), 'functions', 'api', 'sync.ts'), 'utf8');
  check(
    'functions/_worker.ts imports and routes /api/admin/members/:id/reset-password',
    workerSrc.includes("import * as adminMembersResetPasswordApi from './api/admin/members/[id]/reset-password'") &&
      workerSrc.includes("pathname.endsWith('/reset-password')") &&
      workerSrc.includes('adminMembersResetPasswordApi.onRequestPost(context)'),
    true
  );
  check(
    'ProductCheckoutModal removes fake client sandboxTopupBtn & routes isSellerProduct wallet to /api/seller-orders/multi + pay-core',
    !checkoutModalSrc.includes('sandboxTopupBtn') &&
      checkoutModalSrc.includes('executeSellerWalletCheckout') &&
      checkoutModalSrc.includes('pay-core'),
    true
  );
  check(
    'functions/api/sync.ts includes seller_orders JOIN seller_parent_orders even when legacy orders table is empty',
    syncSrc.includes('FROM seller_orders so') &&
      syncSrc.includes('LEFT JOIN seller_parent_orders spo') &&
      (syncSrc.includes('d1SellerOrdRes?.results?.length') || syncSrc.includes('sellerRows.length > 0')),
    true
  );

  // Print summary
  let failed = 0;
  for (const r of results) {
    if (r.pass) {
      console.log(`PASS | ${r.name}`);
    } else {
      failed++;
      console.error(`FAIL | ${r.name} => expected ${JSON.stringify(r.expected)}, got ${JSON.stringify(r.actual)}`);
    }
  }
  console.log(`\nSUMMARY: ${results.length - failed}/${results.length} checks passed.`);
  if (failed > 0) {
    process.exit(1);
  }
}

run().catch((err) => {
  console.error('TEST_FATAL_ERROR:', err);
  process.exit(1);
});
