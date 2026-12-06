import { ensureSchemaUpgrades } from '../../services/d1_service';
import { authenticateCaller, getSigningSecret } from '../../services/auth_service';
import {
  syncCartForUser,
  isValidCartOpId,
  isValidCartVersion,
  ClientCartItem,
  SyncCartMergeIntent,
} from '../../services/cart_service';
import { filterLiveClientCartItems, pruneAndHydrateCartSummary } from './index';

interface Env {
  DB: D1Database;
  JWT_SECRET?: string;
}

const CORS_HEADERS = {
  'Content-Type': 'application/json',
  'Cache-Control': 'no-store, no-cache, must-revalidate, max-age=0',
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization',
};

export const onRequestOptions: PagesFunction = async () => {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
};

/**
 * POST /api/cart/sync: Đồng bộ hoặc gộp giỏ khách có chủ đích vào D1 theo phiên bản máy chủ (không phụ thuộc đồng hồ client)
 */
export const onRequestPost: PagesFunction<Env> = async (context) => {
  const { request, env } = context;

  try {
    if (!env.DB) {
      return new Response(JSON.stringify({ success: false, message: 'D1 Database chưa cấu hình.' }), {
        status: 500,
        headers: CORS_HEADERS,
      });
    }

    await ensureSchemaUpgrades(env.DB);

    const authHeader = request.headers.get('Authorization') || '';
    const token = authHeader.replace(/^Bearer\s+/i, '').trim();

    if (!token) {
      return new Response(
        JSON.stringify({ success: false, message: 'Yêu cầu đăng nhập để đồng bộ giỏ hàng.' }),
        { status: 401, headers: CORS_HEADERS }
      );
    }

    const signingSecret = getSigningSecret(env);
    const authRes = await authenticateCaller(env.DB, token, signingSecret);

    if (!authRes.authenticated || !authRes.member) {
      return new Response(
        JSON.stringify({ success: false, message: 'Phiên đăng nhập không hợp lệ.' }),
        { status: 401, headers: CORS_HEADERS }
      );
    }

    let body: {
      items?: ClientCartItem[];
      base_version?: unknown;
      merge_intent?: unknown;
      merge_op_id?: unknown;
      client_started_at_ms?: number;
    } = {};
    try {
      body = await request.json();
    } catch {
      body = { items: [] };
    }

    const clientItems = Array.isArray(body.items) ? body.items : [];
    const mergeIntent: SyncCartMergeIntent = body.merge_intent === 'guest_login' ? 'guest_login' : 'sync';
    const mergeOpId = typeof body.merge_op_id === 'string' ? body.merge_op_id.trim() : undefined;

    if (mergeIntent === 'guest_login' && clientItems.length > 0 && !isValidCartOpId(mergeOpId)) {
      return new Response(
        JSON.stringify({
          success: false,
          error_code: 'CART_MERGE_OP_ID_REQUIRED',
          message: 'Gộp giỏ khách khi đăng nhập yêu cầu merge_op_id hợp lệ.',
        }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    let baseVersion: number | null | undefined = undefined;
    if (body.base_version !== undefined && body.base_version !== null) {
      const parsedVer = typeof body.base_version === 'number' ? body.base_version : Number(body.base_version);
      if (!isValidCartVersion(parsedVer)) {
        return new Response(
          JSON.stringify({
            success: false,
            error_code: 'CART_SYNC_INVALID_VERSION',
            message: 'base_version phải là số nguyên không âm.',
          }),
          { status: 400, headers: CORS_HEADERS }
        );
      }
      baseVersion = parsedVer;
    }

    const liveClientItems = await filterLiveClientCartItems(env.DB, clientItems);
    const rawSummary = await syncCartForUser(env.DB, authRes.member.id, liveClientItems, {
      baseVersion,
      mergeIntent,
      mergeOpId,
    });
    const summary = await pruneAndHydrateCartSummary(env.DB, authRes.member.id, rawSummary);

    return new Response(
      JSON.stringify({
        success: true,
        message: 'Đồng bộ giỏ hàng thành công.',
        cart_version: summary.cartVersion,
        last_clear_version: summary.lastClearVersion,
        owner_id: authRes.member.id,
        stale_sync_discarded: Boolean(summary.staleSyncDiscarded),
        reconciliation_required: Boolean(summary.reconciliationRequired),
        unmerged_client_items_count: summary.unmergedClientItemsCount || 0,
        merge_already_applied: Boolean(summary.mergeAlreadyApplied),
        batch_executed: Boolean(summary.batchExecuted),
        items: summary.items,
        groups: summary.groups,
        totalCount: summary.totalCount,
        subtotal: summary.subtotal,
      }),
      { status: 200, headers: CORS_HEADERS }
    );
  } catch (err: any) {
    return new Response(JSON.stringify({ success: false, message: err?.message || 'Lỗi đồng bộ giỏ hàng.' }), {
      status: 500,
      headers: CORS_HEADERS,
    });
  }
};
