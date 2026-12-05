import { verifyMemberAuth } from '../../services/mission_service';
import { readJsonBodyWithLimit } from '../../services/security_utils';

interface Env {
  DB?: D1Database;
  JWT_SECRET?: string;
}

const CORS_HEADERS = {
  'Content-Type': 'application/json; charset=utf-8',
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization',
};

const DOC_ACTION_MAP: Record<string, { action: string; prefix: string }> = {
  terms: { action: 'TERMS_ACCEPTED', prefix: 'terms_acc' },
  seller_rules: { action: 'SELLER_RULES_ACCEPTED', prefix: 'rules_acc' },
  privacy: { action: 'PRIVACY_POLICY_ACCEPTED', prefix: 'priv_acc' },
  pricing: { action: 'PRICING_POLICY_ACCEPTED', prefix: 'price_acc' },
  payment: { action: 'PAYMENT_POLICY_ACCEPTED', prefix: 'pay_acc' },
  delivery_refund: { action: 'DELIVERY_REFUND_POLICY_ACCEPTED', prefix: 'deliv_acc' },
  complaint: { action: 'COMPLAINT_POLICY_ACCEPTED', prefix: 'comp_acc' },
  service_restrictions: { action: 'SERVICE_RESTRICTIONS_ACCEPTED', prefix: 'restr_acc' },
};

function generateCryptoId(prefix: string): string {
  const bytes = new Uint8Array(10);
  crypto.getRandomValues(bytes);
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${prefix}_${hex}`;
}

export const onRequestOptions: PagesFunction = async () =>
  new Response(null, { status: 204, headers: CORS_HEADERS });

/**
 * Authenticated member Legal Document acceptance audit recorder.
 * Supports `doc_type: 'terms' | 'seller_rules' | 'privacy'` (defaults to `'terms'`).
 * Writes an audit entry into existing `security_logs` table (no new D1 migration needed).
 */
export const onRequestPost: PagesFunction<Env> = async (context) => {
  const { request, env } = context;

  try {
    const auth = await verifyMemberAuth(request, env as any);
    if (!auth.authorized || !auth.member) {
      return new Response(
        JSON.stringify({
          success: false,
          code: 'UNAUTHORIZED',
          error: 'Vui lòng đăng nhập để ghi nhận chấp nhận điều khoản.',
        }),
        { status: 401, headers: { ...CORS_HEADERS, 'Cache-Control': 'no-store' } }
      );
    }

    const bodyRead = await readJsonBodyWithLimit(request, 4096);
    if (!bodyRead.ok) {
      return new Response(
        JSON.stringify({
          success: false,
          code: bodyRead.status === 413 ? 'PAYLOAD_TOO_LARGE' : 'INVALID_JSON',
          error: bodyRead.error,
        }),
        { status: bodyRead.status, headers: { ...CORS_HEADERS, 'Cache-Control': 'no-store' } }
      );
    }

    const payload = (
      bodyRead.data && typeof bodyRead.data === 'object' ? bodyRead.data : {}
    ) as Record<string, unknown>;
    const rawDocType = String(payload.doc_type || 'terms').trim().toLowerCase();
    const docType = Object.prototype.hasOwnProperty.call(DOC_ACTION_MAP, rawDocType)
      ? rawDocType
      : 'terms';
    const docSpec = DOC_ACTION_MAP[docType];

    const version =
      String(payload.version || 'v2.0')
        .replace(/[<>]/g, '')
        .trim()
        .slice(0, 32) || 'v2.0';
    const effectiveDate = String(payload.effectiveDate || '')
      .replace(/[<>]/g, '')
      .trim()
      .slice(0, 32);
    const lang = payload.lang === 'en' ? 'en' : 'vi';
    const acceptedAt = new Date().toISOString();

    if (!env.DB) {
      return new Response(
        JSON.stringify({ success: false, error: 'Database unavailable.' }),
        { status: 503, headers: { ...CORS_HEADERS, 'Cache-Control': 'no-store' } }
      );
    }

    const logId = generateCryptoId(docSpec.prefix);
    const clientIp =
      request.headers.get('cf-connecting-ip') ||
      request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ||
      'unknown';

    await env.DB.prepare(
      `INSERT INTO security_logs (id, actor_name, actor_email, action, target_id, ip_address, severity, details, created_at)
       VALUES (?, ?, ?, ?, ?, ?, 'INFO', ?, ?)`
    )
      .bind(
        logId,
        String(auth.member.display_name || auth.member.username || auth.member.id).slice(0, 120),
        String(auth.member.email || '').slice(0, 160),
        docSpec.action,
        String(auth.member.id).slice(0, 120),
        clientIp.slice(0, 64),
        JSON.stringify({ docType, version, effectiveDate, lang, acceptedAt }),
        acceptedAt
      )
      .run();

    return new Response(
      JSON.stringify({
        success: true,
        recorded: true,
        id: logId,
        doc_type: docType,
        action: docSpec.action,
        version,
        lang,
        accepted_at: acceptedAt,
      }),
      { status: 200, headers: { ...CORS_HEADERS, 'Cache-Control': 'no-store' } }
    );
  } catch (err: any) {
    return new Response(
      JSON.stringify({
        success: false,
        error: 'Không thể ghi nhận xác nhận điều khoản lúc này.',
        detail: err?.message ? String(err.message).slice(0, 160) : undefined,
      }),
      { status: 500, headers: { ...CORS_HEADERS, 'Cache-Control': 'no-store' } }
    );
  }
};
