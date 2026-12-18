import { CORS_HEADERS, Env } from '../../services/mission_service';
import { ensureSchemaUpgrades } from '../../services/d1_service';
import { validatePlatformVoucher } from '../../services/voucher_helper';
import { authenticateCaller } from '../../services/auth_service';

export const onRequestOptions: PagesFunction = async () => {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
};

/**
 * POST /api/vouchers/verify
 * Validate a Platform Voucher (digital-product optimized) against the original pre-discount price.
 */
export const onRequestPost: PagesFunction<Env> = async (context) => {
  const { request, env } = context;

  try {
    if (!env.DB) {
      return new Response(
        JSON.stringify({ success: false, message: 'D1 Database is not configured.' }),
        { status: 500, headers: CORS_HEADERS }
      );
    }

    await ensureSchemaUpgrades(env.DB);

    const body: any = await request.json().catch(() => ({}));
    const { code, order_amount = 0, is_physical = false, product_category } = body;

    // Per-user eligibility is derived ONLY from a verified session (catalog S2.5):
    // a body-supplied member_id must never let anonymous callers probe another member's usage.
    let memberId: string | null = null;
    const bearer = String(request.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '').trim();
    if (bearer) {
      try {
        const caller = await authenticateCaller(env.DB, bearer, (env as any).JWT_SECRET);
        if (caller?.authenticated && caller.member?.id) memberId = String(caller.member.id);
      } catch {
        memberId = null;
      }
    }

    if (!code || typeof code !== 'string') {
      return new Response(
        JSON.stringify({ success: false, message: 'Please provide a voucher code to verify.' }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    const result = await validatePlatformVoucher(env.DB, {
      code,
      memberId,
      grossAmountCore: Number(order_amount) || 0,
      isPhysical: Boolean(is_physical),
      productCategory: product_category ? String(product_category) : null,
    });

    if (!result.valid || !result.voucher) {
      return new Response(
        JSON.stringify({
          success: false,
          valid: false,
          message: result.error || 'Invalid voucher code.',
        }),
        { status: 200, headers: CORS_HEADERS }
      );
    }

    const voucher = result.voucher;
    return new Response(
      JSON.stringify({
        success: true,
        valid: true,
        message: 'Platform voucher applied successfully!',
        data: {
          id: voucher.id,
          code: voucher.code,
          title: voucher.title || null,
          voucher_type: voucher.voucher_type || 'platform',
          discount_type: voucher.discount_type,
          discount_value: Number(voucher.discount_value) || 0,
          discount_amount: result.discountCore,
          min_order_amount: Number(voucher.min_order_amount) || 0,
          max_discount_amount: voucher.max_discount_amount,
          scope_type: voucher.scope_type || 'digital_only',
          per_user_limit: Number(voucher.per_user_limit || 1),
        },
      }),
      { status: 200, headers: CORS_HEADERS }
    );
  } catch (error: any) {
    return new Response(
      JSON.stringify({ success: false, message: error?.message || 'Error verifying voucher.' }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};
