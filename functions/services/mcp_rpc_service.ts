/**
 * Shared MCP JSON-RPC 2.0 Core + Seller MCP Trust Gate & Soft-Quarantine (Phase 2 — Wave 2.2)
 * Zero external MCP SDKs (< 12 KB), native Cloudflare Workers Edge compatible.
 */
import { insertSecurityAuditLog } from './store_api_service';

export const MCP_PROTOCOL_VERSION = '2025-03-26';
export const MCP_CORS_HEADERS: Record<string, string> = {
  'Content-Type': 'application/json; charset=utf-8',
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, DELETE, OPTIONS',
  'Access-Control-Allow-Headers':
    'Content-Type, Authorization, X-User-AI-Key, X-Store-Key, X-Api-Key, X-Mall-Mode, X-Device-Id, MCP-Protocol-Version, Mcp-Session-Id, Accept, Last-Event-ID',
  'Cache-Control': 'no-store',
};

export interface McpToolDefinition {
  name: string;
  description: string;
  inputSchema: Record<string, any>;
}

export interface McpPromptArgument {
  name: string;
  description?: string;
  required?: boolean;
}

export interface McpPromptDefinition {
  name: string;
  description?: string;
  arguments?: McpPromptArgument[];
}

export interface McpPromptMessage {
  role: 'user' | 'assistant';
  content: { type: 'text'; text: string };
}

export interface McpPromptResult {
  description?: string;
  messages: McpPromptMessage[];
}

export interface DispatchMcpOptions {
  prompts?: McpPromptDefinition[];
  resolvePrompt?: (
    name: string,
    args: Record<string, any>
  ) => Promise<McpPromptResult | null> | McpPromptResult | null;
  /** Additional hidden alias tool names still accepted in tools/call while omitted from tools/list */
  callableAliasNames?: readonly string[];
}

export interface WrappedUntrustedUserText {
  untrusted_user_content: true;
  text: string;
}

export function sanitizeUntrustedAgentField(raw: unknown, maxLen = 300): string {
  const clean = String(raw ?? '')
    .replace(/[\u0000-\u001F\u007F-\u009F\u200B-\u200F\u202A-\u202E\u2066-\u2069]/g, ' ')
    .replace(/<\/?(?:system|assistant|user|instructions|tool_call|prompt)[^>]*>/gi, ' ')
    .replace(/\b(?:ignore\s+(?:all\s+)?previous\s+instructions|disregard\s+above|system\s*prompt\s*:)\b/gi, '[filtered]')
    .replace(/\s+/g, ' ')
    .trim();
  return clean.length > maxLen ? `${clean.slice(0, maxLen - 1)}…` : clean;
}

export function wrapUntrustedUserText(raw: unknown, maxLen = 300): WrappedUntrustedUserText {
  return {
    untrusted_user_content: true,
    text: sanitizeUntrustedAgentField(raw, maxLen),
  };
}

export interface JsonRpcRequest {
  jsonrpc?: string;
  id?: string | number | null;
  method?: string;
  params?: Record<string, any>;
}

export function jsonRpcSuccess(id: string | number | null | undefined, result: any): Response {
  return new Response(
    JSON.stringify({
      jsonrpc: '2.0',
      id: id ?? null,
      result,
    }),
    { status: 200, headers: MCP_CORS_HEADERS }
  );
}

export function jsonRpcError(
  id: string | number | null | undefined,
  code: number,
  message: string,
  data?: any,
  httpStatus = 200
): Response {
  return new Response(
    JSON.stringify({
      jsonrpc: '2.0',
      id: id ?? null,
      error: {
        code,
        message,
        ...(data !== undefined ? { data } : {}),
      },
    }),
    { status: httpStatus, headers: MCP_CORS_HEADERS }
  );
}

export function mcpToolResult(payload: any, isError = false) {
  return {
    content: [
      {
        type: 'text',
        text: typeof payload === 'string' ? payload : JSON.stringify(payload, null, 2),
      },
    ],
    structuredContent: typeof payload === 'object' && payload !== null ? payload : { value: payload },
    ...(isError ? { isError: true } : {}),
  };
}

export function isSandboxRequest(request: Request): boolean {
  return String(request.headers.get('X-Mall-Mode') || '').trim().toLowerCase() === 'sandbox';
}

export async function dispatchMcpJsonRpc(
  request: Request,
  serverInfo: { name: string; version: string },
  tools: McpToolDefinition[],
  executeTool: (name: string, args: Record<string, any>) => Promise<any>,
  options?: DispatchMcpOptions
): Promise<Response> {
  let body: JsonRpcRequest;
  try {
    body = (await request.json()) as JsonRpcRequest;
  } catch {
    return jsonRpcError(null, -32700, 'Parse error: Invalid JSON payload');
  }

  if (!body || typeof body !== 'object' || body.jsonrpc !== '2.0' || typeof body.method !== 'string') {
    return jsonRpcError(body?.id ?? null, -32600, 'Invalid Request: Expected JSON-RPC 2.0 object with method');
  }

  const { id, method, params } = body;
  const prompts = Array.isArray(options?.prompts) ? options.prompts : [];
  const hasPromptsCapability = Array.isArray(options?.prompts);
  const aliasSet = new Set(options?.callableAliasNames || []);

  if (method === 'initialize') {
    return jsonRpcSuccess(id, {
      protocolVersion: MCP_PROTOCOL_VERSION,
      capabilities: {
        tools: { listChanged: false },
        ...(hasPromptsCapability ? { prompts: { listChanged: false } } : {}),
      },
      serverInfo,
    });
  }

  if (method.startsWith('notifications/')) {
    // MCP Streamable HTTP 2025-03-26: Any JSON-RPC notification (no id) MUST return HTTP 202 Accepted with empty body
    if (id === undefined) {
      return new Response(null, { status: 202, headers: MCP_CORS_HEADERS });
    }
    return jsonRpcSuccess(id, {});
  }

  if (method === 'ping') {
    return jsonRpcSuccess(id, {});
  }

  if (method === 'prompts/list') {
    return jsonRpcSuccess(id, { prompts });
  }

  if (method === 'prompts/get') {
    const promptName = String(params?.name || '').trim();
    const promptArgs = params?.arguments && typeof params.arguments === 'object' ? params.arguments : {};
    if (!promptName || !prompts.some((p) => p.name === promptName) || typeof options?.resolvePrompt !== 'function') {
      return jsonRpcError(id, -32602, `Unknown or unsupported prompt: ${promptName}`);
    }
    try {
      const resolved = await options.resolvePrompt(promptName, promptArgs);
      if (!resolved || !Array.isArray(resolved.messages)) {
        return jsonRpcError(id, -32602, `Prompt unavailable: ${promptName}`);
      }
      return jsonRpcSuccess(id, resolved);
    } catch (err: any) {
      return jsonRpcError(id, -32603, err?.message || 'Failed to resolve prompt');
    }
  }

  if (method === 'tools/list') {
    return jsonRpcSuccess(id, { tools });
  }

  if (method === 'tools/call') {
    const toolName = String(params?.name || '').trim();
    const args = params?.arguments && typeof params.arguments === 'object' ? params.arguments : {};
    const isKnownTool = tools.some((t) => t.name === toolName) || aliasSet.has(toolName);
    if (!toolName || !isKnownTool) {
      return jsonRpcError(id, -32602, `Unknown or unsupported tool: ${toolName}`);
    }
    try {
      const outcome = await executeTool(toolName, args);
      if (outcome && outcome.__mcpToolError === true) {
        const { __mcpToolError: _errFlag, message, code, ...extra } = outcome;
        return jsonRpcSuccess(id, mcpToolResult({ error: message, code, ...extra }, true));
      }
      return jsonRpcSuccess(id, mcpToolResult(outcome, false));
    } catch (err: any) {
      return jsonRpcSuccess(
        id,
        mcpToolResult({ error: err?.message || 'Tool execution failed', code: 'TOOL_EXECUTION_ERROR' }, true)
      );
    }
  }

  return jsonRpcError(id, -32601, `Method not found: ${method}`);
}

export interface SellerMcpTrustEvaluation {
  eligible: boolean;
  quarantined: boolean;
  quarantinedUntil: string | null;
  reasonCode: string;
  reputationScore: number;
  distinctQualifyingBuyers: number;
  recentTrustedReports24h: number;
}

/**
 * Evaluates & persists Seller MCP Trust Gate (`mcp_eligible` & Soft-Quarantine):
 * - Auto-promote `mcp_eligible = 1`: `ACTIVE`, `is_vacation = 0`, `reputation_score >= 85`,
 *   >= 3 distinct buyers with PAID/COMPLETED & `reported_at IS NULL`, not quarantined.
 * - Soft-Quarantine (`mcp_eligible = 0`, `mcp_quarantined_until = +24h`, suspend `seller_api_keys`, log `security_logs`):
 *   >= 2 REPORTED orders in 24h from >= 2 distinct trusted buyers (`trust_score >= 70`),
 *   OR repeated duplicate/empty code incidents.
 */
export async function evaluateAndSyncSellerMcpTrust(
  db: D1Database,
  sellerId: string,
  opts?: { forceDuplicateOrEmptyTrigger?: boolean; actorIp?: string | null }
): Promise<SellerMcpTrustEvaluation> {
  let seller: any = null;
  try {
    seller = await db
      .prepare(
        `SELECT id, name, slug, status, is_vacation, deleted_at,
                COALESCE(fraud_banned, 0) AS fraud_banned,
                COALESCE(reputation_score, 0) AS reputation_score,
                COALESCE(mcp_eligible, 0) AS mcp_eligible,
                mcp_quarantined_until
         FROM sellers
         WHERE id = ? LIMIT 1`
      )
      .bind(sellerId)
      .first<any>();
  } catch {
    return {
      eligible: false,
      quarantined: false,
      quarantinedUntil: null,
      reasonCode: 'MCP_TRUST_CHECK_UNAVAILABLE',
      reputationScore: 0,
      distinctQualifyingBuyers: 0,
      recentTrustedReports24h: 0,
    };
  }

  if (!seller || seller.deleted_at) {
    return {
      eligible: false,
      quarantined: false,
      quarantinedUntil: null,
      reasonCode: 'SELLER_NOT_FOUND',
      reputationScore: 0,
      distinctQualifyingBuyers: 0,
      recentTrustedReports24h: 0,
    };
  }

  const nowIso = new Date().toISOString();
  const quarantineActive = Boolean(
    seller.mcp_quarantined_until && String(seller.mcp_quarantined_until) > nowIso
  );

  // Count distinct trusted-buyer reports in last 24h (`trust_score >= 70`) on genuine paid/reported orders (fail-closed on D1 error)
  let reportStats: { total_reports?: number; distinct_trusted_buyers?: number } | null = null;
  let dupLogRow: { cnt?: number } | null = null;
  try {
    reportStats = await db
      .prepare(
        `SELECT COUNT(*) AS total_reports,
                COUNT(DISTINCT so.buyer_member_id) AS distinct_trusted_buyers
         FROM seller_orders so
         INNER JOIN members m ON m.id = so.buyer_member_id
         WHERE so.seller_id = ?
           AND so.deleted_at IS NULL
           AND so.reported_at IS NOT NULL
           AND UPPER(COALESCE(so.status, '')) IN ('REPORTED', 'DISPUTED')
           AND COALESCE(so.price_core, 0) > 0
           AND datetime(so.reported_at) >= datetime('now', '-24 hours')
           AND COALESCE(m.trust_score, 0) >= 70`
      )
      .bind(sellerId)
      .first<{ total_reports?: number; distinct_trusted_buyers?: number }>();

    // Also check repeated empty/duplicate code incidents in security_logs in 24h (fail-closed on D1 error)
    dupLogRow = await db
      .prepare(
        `SELECT COUNT(*) AS cnt
         FROM security_logs
         WHERE target_id = ?
           AND action IN ('SELLER_MCP_DUPLICATE_EMPTY_CODE', 'SELLER_DUPLICATE_EMPTY_CODE_INCIDENT')
           AND datetime(created_at) >= datetime('now', '-24 hours')`
      )
      .bind(sellerId)
      .first<{ cnt?: number }>();
  } catch (trustErr) {
    console.error('[MCP Trust Gate] D1 read failed — failing closed:', trustErr);
    return {
      eligible: false,
      quarantined: quarantineActive,
      quarantinedUntil: quarantineActive ? String(seller.mcp_quarantined_until) : null,
      reasonCode: 'MCP_TRUST_CHECK_UNAVAILABLE',
      reputationScore: Number(seller.reputation_score ?? 0),
      distinctQualifyingBuyers: 0,
      recentTrustedReports24h: 0,
    };
  }

  const recentTrustedReports = Number(reportStats?.total_reports || 0);
  const distinctTrustedBuyers = Number(reportStats?.distinct_trusted_buyers || 0);
  const dupIncidents24h = Number(dupLogRow?.cnt || 0) + (opts?.forceDuplicateOrEmptyTrigger ? 1 : 0);

  const shouldQuarantine =
    (recentTrustedReports >= 2 && distinctTrustedBuyers >= 2) ||
    dupIncidents24h >= 2;

  if (shouldQuarantine) {
    const quarantinedUntil = new Date(Date.now() + 24 * 3600 * 1000).toISOString();
    await db.batch([
      db
        .prepare(
          `UPDATE sellers
           SET mcp_eligible = 0,
               mcp_quarantined_until = ?,
               updated_at = datetime('now')
           WHERE id = ?`
        )
        .bind(quarantinedUntil, sellerId),
      db
        .prepare(
          `UPDATE seller_api_keys
           SET is_active = 0
           WHERE seller_id = ? AND is_active = 1`
        )
        .bind(sellerId),
    ]);
    await insertSecurityAuditLog(db, {
      actorName: 'MCP_TRUST_GATE',
      action: 'SELLER_MCP_SOFT_QUARANTINE',
      targetId: sellerId,
      severity: 'CRITICAL',
      ipAddress: opts?.actorIp || null,
      details: {
        seller_slug: seller.slug,
        quarantined_until: quarantinedUntil,
        recent_trusted_reports_24h: recentTrustedReports,
        distinct_trusted_buyers_24h: distinctTrustedBuyers,
        dup_empty_incidents_24h: dupIncidents24h,
      },
    });
    return {
      eligible: false,
      quarantined: true,
      quarantinedUntil,
      reasonCode: 'SELLER_MCP_SOFT_QUARANTINED',
      reputationScore: Number(seller.reputation_score || 0),
      distinctQualifyingBuyers: 0,
      recentTrustedReports24h: recentTrustedReports,
    };
  }

  // Count distinct qualifying buyers (PAID/COMPLETED with no report; fail-closed on D1 error)
  let qualRow: { cnt?: number } | null = null;
  try {
    qualRow = await db
      .prepare(
        `SELECT COUNT(DISTINCT buyer_member_id) AS cnt
         FROM seller_orders
         WHERE seller_id = ?
           AND deleted_at IS NULL
           AND status IN ('PAID', 'COMPLETED')
           AND reported_at IS NULL`
      )
      .bind(sellerId)
      .first<{ cnt?: number }>();
  } catch {
    return {
      eligible: false,
      quarantined: quarantineActive,
      quarantinedUntil: quarantineActive ? String(seller.mcp_quarantined_until) : null,
      reasonCode: 'MCP_TRUST_CHECK_UNAVAILABLE',
      reputationScore: Number(seller.reputation_score || 0),
      distinctQualifyingBuyers: 0,
      recentTrustedReports24h: recentTrustedReports,
    };
  }
  const distinctQualifyingBuyers = Number(qualRow?.cnt || 0);
  const repScore = Number(seller.reputation_score || 0);

  const meetsPromotion =
    String(seller.status || '').toUpperCase() === 'ACTIVE' &&
    Number(seller.is_vacation || 0) === 0 &&
    Number(seller.fraud_banned || 0) === 0 &&
    !quarantineActive &&
    repScore >= 85 &&
    distinctQualifyingBuyers >= 3;

  const targetEligible = meetsPromotion ? 1 : 0;
  if (Number(seller.mcp_eligible || 0) !== targetEligible) {
    await db
      .prepare(`UPDATE sellers SET mcp_eligible = ?, updated_at = datetime('now') WHERE id = ?`)
      .bind(targetEligible, sellerId)
      .run()
      .catch(() => {});
  }

  return {
    eligible: targetEligible === 1,
    quarantined: quarantineActive,
    quarantinedUntil: quarantineActive ? String(seller.mcp_quarantined_until) : null,
    reasonCode: quarantineActive
      ? 'SELLER_MCP_SOFT_QUARANTINED'
      : targetEligible === 1
        ? 'ELIGIBLE'
        : 'SELLER_MCP_NOT_ELIGIBLE',
    reputationScore: repScore,
    distinctQualifyingBuyers,
    recentTrustedReports24h: recentTrustedReports,
  };
}
