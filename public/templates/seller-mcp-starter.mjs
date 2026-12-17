/**
 * PINE UNIVERSAL MALL — REMOTE MCP SERVER STARTER FOR SELLERS (v2.0.2)
 * Zero external dependencies — Runs on Cloudflare Workers (with D1 duplicate-sale protection) or Node.js 18+/24+ (VPS).
 *
 * OPTION A — DEPLOY TO CLOUDFLARE WORKERS (DURABLE WITH FREE D1 SQLITE):
 *   1. Create a D1 database: `npx wrangler d1 create my-shop-mcp-db` and run SQL to create 4 tables:
 *      CREATE TABLE IF NOT EXISTS shop_products (sku TEXT PRIMARY KEY, mode TEXT NOT NULL DEFAULT 'STATIC_CODES', max_concurrent_leases INTEGER NOT NULL DEFAULT 50, instructions TEXT);
 *      CREATE TABLE IF NOT EXISTS shop_codes (id INTEGER PRIMARY KEY AUTOINCREMENT, sku TEXT NOT NULL, code TEXT NOT NULL, instructions TEXT, status TEXT NOT NULL DEFAULT 'IN_STOCK', order_id TEXT);
 *      CREATE TABLE IF NOT EXISTS shop_leases (lease_key TEXT PRIMARY KEY, order_id TEXT NOT NULL, sku TEXT NOT NULL, token TEXT NOT NULL, instructions TEXT, expires_at INTEGER, remaining_calls INTEGER DEFAULT NULL);
 *      CREATE TABLE IF NOT EXISTS shop_idempotency (idem_key TEXT PRIMARY KEY, response_json TEXT NOT NULL, created_at INTEGER NOT NULL);
 *   2. Declare the `SHOP_D1` binding in `wrangler.toml`, and configure `MALL_SIGNING_SECRET` and `MALL_SELLER_ID`.
 *   3. Deploy: `npx wrangler deploy seller-mcp-starter.mjs`
 *
 * OPTION B — RUN ON A NODE.JS 18+/24+ VPS (SINGLE PROCESS, AUTO-PERSISTS STATE FILE TO DISK):
 *   `MALL_SIGNING_SECRET="your_seller_portal_secret" MALL_SELLER_ID="seller_xxx" node seller-mcp-starter.mjs`
 */

const DEMO_INVENTORY = {
  sf4_vip: {
    type: "STATIC_CODES",
    instructions: "Redeem this code under Events -> Redeem Giftcode.",
    codes: ["SF4-VIP-2026-AAAA", "SF4-VIP-2026-BBBB", "SF4-VIP-2026-CCCC"],
  },
  ai_tool_1h: {
    type: "DYNAMIC_LEASE",
    maxConcurrentLeases: 50,
    activeLeases: new Map(),
    instructions: "Attach this token in the Authorization: Bearer <token> header when calling the API.",
  },
};

const DEMO_IDEMPOTENCY = new Map();
const MAX_CLOCK_SKEW_SECONDS = 300;
const textEncoder = new TextEncoder();

const MCP_TOOLS = [
  {
    name: "mall_verify_endpoint",
    description: "Verify Remote MCP endpoint ownership between the marketplace and the seller server.",
    inputSchema: {
      type: "object",
      properties: { challenge: { type: "string", minLength: 16, maxLength: 256 } },
      required: ["challenge"],
    },
  },
  {
    name: "mall_pull_inventory",
    description: "Synchronize real-time inventory counts for the seller's SKU list.",
    inputSchema: {
      type: "object",
      properties: { skus: { type: "array", items: { type: "string" } } },
    },
  },
  {
    name: "mall_check_liveness",
    description: "Check whether a digital code is still valid before delivery without transmitting the raw code over the network.",
    inputSchema: {
      type: "object",
      properties: {
        sku: { type: "string" },
        code_id: { type: "string" },
        code_sha256: { type: "string" },
      },
      required: ["sku", "code_sha256"],
    },
  },
  {
    name: "mall_provision_item",
    description: "Issue a digital code or generate a time-limited lease token immediately after order payment.",
    inputSchema: {
      type: "object",
      properties: {
        order_id: { type: "string" },
        sku: { type: "string" },
        quantity: { type: "integer", minimum: 1, maximum: 100 },
        expires_at: { type: "integer" },
      },
      required: ["order_id", "sku", "quantity"],
    },
  },
  {
    name: "mall_revoke_item",
    description: "Revoke access or lease tokens when a lease expires or an order is refunded.",
    inputSchema: {
      type: "object",
      properties: {
        order_id: { type: "string" },
        sku: { type: "string" },
        reason: { type: "string" },
      },
      required: ["order_id", "sku"],
    },
  },
];

async function hmacSha256Hex(secret, message) {
  const key = await crypto.subtle.importKey(
    "raw",
    textEncoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const sig = await crypto.subtle.sign("HMAC", key, textEncoder.encode(message));
  return Array.from(new Uint8Array(sig), (b) => b.toString(16).padStart(2, "0")).join("");
}

async function sha256Hex(message) {
  const digest = await crypto.subtle.digest("SHA-256", textEncoder.encode(message));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

function timingSafeEqualString(a, b) {
  if (typeof a !== "string" || typeof b !== "string" || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

function isRunningOnNode() {
  return typeof process !== "undefined" && Boolean(process.versions?.node);
}

function purgeExpiredDemoLeases(entry) {
  if (!entry || entry.type !== "DYNAMIC_LEASE") return;
  const nowSec = Math.floor(Date.now() / 1000);
  for (const [k, lease] of entry.activeLeases.entries()) {
    if (lease.expires_at && lease.expires_at <= nowSec) entry.activeLeases.delete(k);
  }
}

function getDemoStockCount(entry) {
  if (!entry) return 0;
  if (entry.type === "STATIC_CODES") return entry.codes.length;
  if (entry.type === "DYNAMIC_LEASE") {
    purgeExpiredDemoLeases(entry);
    return Math.max(0, entry.maxConcurrentLeases - entry.activeLeases.size);
  }
  return 0;
}

function jsonRpcSuccess(id, payloadObj) {
  return new Response(
    JSON.stringify({
      jsonrpc: "2.0",
      id,
      result: {
        content: [{ type: "text", text: JSON.stringify(payloadObj) }],
        structuredContent: payloadObj,
      },
    }),
    { status: 200, headers: { "Content-Type": "application/json; charset=utf-8" } }
  );
}

function jsonRpcError(id, code, message, httpStatus = 400) {
  return new Response(
    JSON.stringify({ jsonrpc: "2.0", id: id ?? null, error: { code, message } }),
    { status: httpStatus, headers: { "Content-Type": "application/json; charset=utf-8" } }
  );
}

async function handleMcpRequest(request, env = {}, persistNodeState = null) {
  const url = new URL(request.url);
  if (request.method === "GET" && url.pathname === "/health") {
    return Response.json({
      ok: true,
      service: "pine-mall-seller-mcp",
      version: "2.0.1",
      storage: env.SHOP_D1 ? "D1" : isRunningOnNode() ? "NODE_FILE" : "IN_MEMORY_DEMO",
    });
  }
  if (request.method !== "POST") {
    return jsonRpcError(null, -32600, "Only POST method is accepted for the MCP protocol.", 405);
  }

  const signingSecret = env.MALL_SIGNING_SECRET || "";
  if (!signingSecret || signingSecret.length < 16) {
    return jsonRpcError(null, -32000, "MALL_SIGNING_SECRET is not configured (>= 16 characters).", 500);
  }

  const rawBody = await request.text();
  const timestampHeader = request.headers.get("X-Mall-Timestamp") || "";
  const sellerIdHeader = request.headers.get("X-Mall-Seller-Id") || "";
  const idempotencyKey = request.headers.get("X-Mall-Idempotency-Key") || "";
  const signatureHeader = request.headers.get("X-Mall-Signature") || "";

  if (!sellerIdHeader || !idempotencyKey) {
    return jsonRpcError(null, -32001, "Missing X-Mall-Seller-Id or X-Mall-Idempotency-Key.", 401);
  }
  if (env.MALL_SELLER_ID && sellerIdHeader !== env.MALL_SELLER_ID) {
    return jsonRpcError(null, -32001, "X-Mall-Seller-Id does not match the seller server configuration.", 401);
  }

  const reqTimestamp = Number(timestampHeader);
  const nowSeconds = Math.floor(Date.now() / 1000);
  if (!Number.isFinite(reqTimestamp) || Math.abs(nowSeconds - reqTimestamp) > MAX_CLOCK_SKEW_SECONDS) {
    return jsonRpcError(null, -32001, "X-Mall-Timestamp is missing or skewed by more than +-300 seconds.", 401);
  }

  const canonicalPayload = `${timestampHeader}.${sellerIdHeader}.${idempotencyKey}.${rawBody}`;
  const expectedSig = "sha256=" + (await hmacSha256Hex(signingSecret, canonicalPayload));
  if (!timingSafeEqualString(signatureHeader, expectedSig)) {
    return jsonRpcError(null, -32002, "Invalid X-Mall-Signature.", 401);
  }

  if (env.SHOP_D1) {
    const existing = await env.SHOP_D1.prepare(
      "SELECT response_json FROM shop_idempotency WHERE idem_key = ? LIMIT 1"
    ).bind(idempotencyKey).first();
    if (existing?.response_json) {
      return new Response(existing.response_json, {
        status: 200,
        headers: { "Content-Type": "application/json; charset=utf-8", "X-Idempotent-Replay": "true" },
      });
    }
  } else if (DEMO_IDEMPOTENCY.has(idempotencyKey)) {
    return new Response(DEMO_IDEMPOTENCY.get(idempotencyKey), {
      status: 200,
      headers: { "Content-Type": "application/json; charset=utf-8", "X-Idempotent-Replay": "true" },
    });
  }

  let rpc;
  try {
    rpc = JSON.parse(rawBody);
  } catch {
    return jsonRpcError(null, -32700, "Request body is not valid JSON.", 400);
  }

  const { id, method, params } = rpc || {};

  if (method === "initialize") {
    return Response.json({
      jsonrpc: "2.0",
      id,
      result: {
        protocolVersion: "2025-06-18",
        capabilities: { tools: {} },
        serverInfo: { name: "pine-mall-seller-mcp-starter", version: "2.0.1" },
      },
    });
  }
  if (method === "tools/list") {
    return Response.json({ jsonrpc: "2.0", id, result: { tools: MCP_TOOLS } });
  }
  if (method !== "tools/call") {
    return jsonRpcError(id, -32601, `Unsupported method: ${method}`, 404);
  }

  const toolName = params?.name;
  const args = params?.arguments || {};
  const hasPersistentStore = Boolean(env.SHOP_D1) || isRunningOnNode();
  const allowEphemeralDemo = String(env.ALLOW_IN_MEMORY_DEMO || "").toLowerCase() === "true";
  let responsePayload;

  if (toolName === "mall_verify_endpoint") {
    const challenge = typeof args.challenge === "string" ? args.challenge : "";
    if (challenge.length < 16 || challenge.length > 256) {
      return jsonRpcError(id, -32602, "Challenge parameter must be between 16 and 256 characters.", 400);
    }
    const challengeEcho = await hmacSha256Hex(signingSecret, `${sellerIdHeader}.${challenge}`);
    responsePayload = {
      ok: true,
      challenge_echo: challengeEcho,
      server_version: "2.0.1",
      storage_mode: env.SHOP_D1 ? "D1" : isRunningOnNode() ? "NODE_FILE" : "IN_MEMORY_DEMO",
    };
  } else if (toolName === "mall_pull_inventory") {
    const nowIso = new Date().toISOString();
    if (env.SHOP_D1) {
      const filterSet = Array.isArray(args.skus) && args.skus.length > 0 ? new Set(args.skus.map(String)) : null;
      const stockMap = new Map();
      const staticRows = await env.SHOP_D1.prepare(
        "SELECT sku, COUNT(*) AS stock FROM shop_codes WHERE status = 'IN_STOCK' GROUP BY sku"
      ).all();
      for (const r of staticRows.results || []) {
        stockMap.set(String(r.sku), Number(r.stock || 0));
      }
      try {
        await env.SHOP_D1.prepare(
          "DELETE FROM shop_leases WHERE expires_at IS NOT NULL AND expires_at <= ?"
        ).bind(nowSeconds).run();
        const prodRows = await env.SHOP_D1.prepare(
          "SELECT sku, mode, max_concurrent_leases FROM shop_products"
        ).all();
        for (const p of prodRows.results || []) {
          const pSku = String(p.sku);
          if (String(p.mode || "").toUpperCase() === "DYNAMIC_LEASE") {
            const activeRow = await env.SHOP_D1.prepare(
              "SELECT COUNT(*) AS cnt FROM shop_leases WHERE sku = ?"
            ).bind(pSku).first();
            const maxCap = Math.max(0, Number(p.max_concurrent_leases ?? 50));
            stockMap.set(pSku, Math.max(0, maxCap - Number(activeRow?.cnt || 0)));
          } else if (!stockMap.has(pSku)) {
            stockMap.set(pSku, 0);
          }
        }
      } catch {}
      const items = Array.from(stockMap.entries())
        .filter(([sku]) => !filterSet || filterSet.has(sku))
        .map(([sku, stock]) => ({ sku, stock, updated_at: nowIso }));
      responsePayload = { items };
    } else {
      const filterSkus = Array.isArray(args.skus) && args.skus.length > 0 ? args.skus : Object.keys(DEMO_INVENTORY);
      const items = filterSkus
        .filter((sku) => Object.prototype.hasOwnProperty.call(DEMO_INVENTORY, sku))
        .map((sku) => ({ sku, stock: getDemoStockCount(DEMO_INVENTORY[sku]), updated_at: nowIso }));
      responsePayload = { items };
    }
  } else if (toolName === "mall_check_liveness") {
    const sku = String(args.sku || "");
    const targetHash = String(args.code_sha256 || "").toLowerCase();
    let alive = false;
    if (env.SHOP_D1) {
      const candidates = await env.SHOP_D1.prepare(
        "SELECT code FROM shop_codes WHERE sku = ? AND status = 'IN_STOCK'"
      ).bind(sku).all();
      for (const row of candidates.results || []) {
        if ((await sha256Hex(String(row.code))) === targetHash) {
          alive = true;
          break;
        }
      }
      if (!alive) {
        try {
          const prod = await env.SHOP_D1.prepare(
            "SELECT mode, max_concurrent_leases FROM shop_products WHERE sku = ? LIMIT 1"
          ).bind(sku).first();
          if (String(prod?.mode || "").toUpperCase() === "DYNAMIC_LEASE") {
            const activeRow = await env.SHOP_D1.prepare(
              "SELECT COUNT(*) AS cnt FROM shop_leases WHERE sku = ? AND (expires_at IS NULL OR expires_at > ?)"
            ).bind(sku, nowSeconds).first();
            alive = Number(activeRow?.cnt || 0) < Number(prod?.max_concurrent_leases ?? 50);
          }
        } catch {}
      }
    } else {
      const entry = DEMO_INVENTORY[sku];
      if (entry?.type === "STATIC_CODES") {
        for (const plainCode of entry.codes) {
          if ((await sha256Hex(plainCode)) === targetHash) {
            alive = true;
            break;
          }
        }
      } else if (entry?.type === "DYNAMIC_LEASE") {
        alive = getDemoStockCount(entry) > 0;
      }
    }
    responsePayload = { alive, checked_at: new Date().toISOString() };
  } else if (toolName === "mall_provision_item") {
    if (!hasPersistentStore && !allowEphemeralDemo) {
      return jsonRpcError(
        id,
        -32010,
        "PERSISTENT_STORAGE_REQUIRED: On Cloudflare Workers you must attach the SHOP_D1 binding to prevent duplicate code sales across isolates (or set ALLOW_IN_MEMORY_DEMO=true for sandbox testing only).",
        503
      );
    }
    const orderId = String(args.order_id || "");
    const sku = String(args.sku || "");
    const quantity = Math.max(1, Math.min(100, Math.floor(Number(args.quantity || 1))));
    const expiresAt = args.expires_at ? Number(args.expires_at) : null;
    const isTrial = args.is_trial === true;
    const remainingCalls = isTrial ? Math.max(1, Math.min(50, Math.floor(Number(args.trial_max_calls || 3)))) : null;

    if (env.SHOP_D1) {
      let prodMeta = null;
      try {
        prodMeta = await env.SHOP_D1.prepare(
          "SELECT mode, max_concurrent_leases, instructions FROM shop_products WHERE sku = ? LIMIT 1"
        ).bind(sku).first();
      } catch {}

      if (String(prodMeta?.mode || "").toUpperCase() === "DYNAMIC_LEASE") {
        await env.SHOP_D1.prepare(
          "DELETE FROM shop_leases WHERE sku = ? AND expires_at IS NOT NULL AND expires_at <= ?"
        ).bind(sku, nowSeconds).run();
        const activeRow = await env.SHOP_D1.prepare(
          "SELECT COUNT(*) AS cnt FROM shop_leases WHERE sku = ?"
        ).bind(sku).first();
        const maxCap = Math.max(0, Number(prodMeta?.max_concurrent_leases ?? 50));
        const available = Math.max(0, maxCap - Number(activeRow?.cnt || 0));
        if (available < quantity) {
          return jsonRpcError(id, -32005, `SKU ${sku} has insufficient concurrent lease capacity on SHOP_D1.`, 409);
        }
        const deliverables = [];
        const leaseInstructions = String(prodMeta?.instructions || "");
        for (let i = 0; i < quantity; i++) {
          const randomBytes = crypto.getRandomValues(new Uint8Array(18));
          const leaseToken = "lease_" + Array.from(randomBytes, (b) => b.toString(16).padStart(2, "0")).join("");
          const leaseKey = `${orderId}:${i}`;
          await env.SHOP_D1.prepare(
            "INSERT OR REPLACE INTO shop_leases (lease_key, order_id, sku, token, instructions, expires_at, remaining_calls) VALUES (?, ?, ?, ?, ?, ?, ?)"
          ).bind(leaseKey, orderId, sku, leaseToken, leaseInstructions, expiresAt, remainingCalls).run();
          deliverables.push({
            unit_index: i,
            code_or_token: leaseToken,
            instructions: leaseInstructions,
            expires_at: expiresAt,
            ...(remainingCalls !== null ? { remaining_calls: remainingCalls } : {}),
          });
        }
        responsePayload = {
          status: "PROVISIONED",
          order_id: orderId,
          sku,
          deliverables,
          remaining_stock: Math.max(0, available - quantity),
        };
      } else {
        const deliverables = [];
        const claimedIds = [];
        for (let i = 0; i < quantity; i++) {
          const claimed = await env.SHOP_D1.prepare(
            "UPDATE shop_codes SET status = 'SOLD', order_id = ? WHERE id = (SELECT id FROM shop_codes WHERE sku = ? AND status = 'IN_STOCK' ORDER BY id ASC LIMIT 1) RETURNING id, code, instructions"
          ).bind(orderId, sku).first();
          if (!claimed) {
            // Atomically roll back all partially claimed codes if quantity >= 2 and stock runs out mid-loop
            if (claimedIds.length > 0) {
              const placeholders = claimedIds.map(() => "?").join(",");
              await env.SHOP_D1.prepare(
                `UPDATE shop_codes SET status = 'IN_STOCK', order_id = NULL WHERE id IN (${placeholders}) AND order_id = ?`
              ).bind(...claimedIds, orderId).run();
            }
            return jsonRpcError(id, -32005, `SKU ${sku} has insufficient stock on SHOP_D1.`, 409);
          }
          claimedIds.push(claimed.id);
          deliverables.push({
            unit_index: i,
            code_or_token: String(claimed.code),
            instructions: String(claimed.instructions || prodMeta?.instructions || ""),
            expires_at: expiresAt,
          });
        }
        const leftRow = await env.SHOP_D1.prepare(
          "SELECT COUNT(*) AS stock FROM shop_codes WHERE sku = ? AND status = 'IN_STOCK'"
        ).bind(sku).first();
        responsePayload = {
          status: "PROVISIONED",
          order_id: orderId,
          sku,
          deliverables,
          remaining_stock: Number(leftRow?.stock || 0),
        };
      }
    } else {
      const entry = DEMO_INVENTORY[sku];
      if (!entry) return jsonRpcError(id, -32004, `SKU not found: ${sku}`, 404);
      if (getDemoStockCount(entry) < quantity) {
        return jsonRpcError(id, -32005, `SKU ${sku} has insufficient stock (required ${quantity}).`, 409);
      }
      const deliverables = [];
      if (entry.type === "STATIC_CODES") {
        for (let i = 0; i < quantity; i++) {
          const code = entry.codes.shift();
          deliverables.push({ unit_index: i, code_or_token: code, instructions: entry.instructions });
        }
      } else if (entry.type === "DYNAMIC_LEASE") {
        for (let i = 0; i < quantity; i++) {
          const randomBytes = crypto.getRandomValues(new Uint8Array(18));
          const leaseToken = "lease_" + Array.from(randomBytes, (b) => b.toString(16).padStart(2, "0")).join("");
          entry.activeLeases.set(`${orderId}:${i}`, {
            order_id: orderId,
            token: leaseToken,
            expires_at: expiresAt,
            remaining_calls: remainingCalls,
          });
          deliverables.push({
            unit_index: i,
            code_or_token: leaseToken,
            instructions: entry.instructions,
            expires_at: expiresAt,
            ...(remainingCalls !== null ? { remaining_calls: remainingCalls } : {}),
          });
        }
      }
      responsePayload = {
        status: "PROVISIONED",
        order_id: orderId,
        sku,
        deliverables,
        remaining_stock: getDemoStockCount(entry),
      };
    }
  } else if (toolName === "mall_revoke_item") {
    const orderId = String(args.order_id || "");
    const sku = String(args.sku || "");
    if (env.SHOP_D1) {
      const del = await env.SHOP_D1.prepare("DELETE FROM shop_leases WHERE order_id = ? AND sku = ?").bind(orderId, sku).run();
      const revokedCount = Number(del?.meta?.changes || 0);
      responsePayload = {
        status: revokedCount > 0 ? "REVOKED" : "NOT_APPLICABLE",
        order_id: orderId,
        revoked_count: revokedCount,
        revoked_at: new Date().toISOString(),
      };
    } else {
      const entry = DEMO_INVENTORY[sku];
      if (!entry) return jsonRpcError(id, -32004, `SKU not found: ${sku}`, 404);
      if (entry.type === "STATIC_CODES") {
        responsePayload = { status: "NOT_APPLICABLE", reason: "CANNOT_REVOKE_STATIC_CODE", order_id: orderId, revoked_count: 0 };
      } else {
        let revokedCount = 0;
        const prefix = `${orderId}:`;
        for (const k of Array.from(entry.activeLeases.keys())) {
          if (k === orderId || k.startsWith(prefix)) {
            entry.activeLeases.delete(k);
            revokedCount++;
          }
        }
        responsePayload = { status: "REVOKED", order_id: orderId, revoked_count: revokedCount, revoked_at: new Date().toISOString() };
      }
    }
  } else {
    return jsonRpcError(id, -32601, `Unknown tool: ${toolName}`, 404);
  }

  const res = jsonRpcSuccess(id, responsePayload);
  const serialized = await res.clone().text();
  if (env.SHOP_D1) {
    await env.SHOP_D1.prepare(
      "INSERT OR IGNORE INTO shop_idempotency (idem_key, response_json, created_at) VALUES (?, ?, ?)"
    ).bind(idempotencyKey, serialized, nowSeconds).run();
  } else {
    if (DEMO_IDEMPOTENCY.size >= 2000) DEMO_IDEMPOTENCY.delete(DEMO_IDEMPOTENCY.keys().next().value);
    DEMO_IDEMPOTENCY.set(idempotencyKey, serialized);
    if (typeof persistNodeState === "function") await persistNodeState();
  }
  return res;
}

/**
 * v2.0.2 Helper for seller private APIs: verify and consume 1 call from a lease/trial token.
 * Supports both Cloudflare D1 (`env.SHOP_D1`) and in-memory DEMO_INVENTORY mode.
 */
export async function verifyAndConsumeLeaseToken(env, token) {
  const cleanToken = String(token || "").trim();
  if (!cleanToken) return { ok: false, code: "TOKEN_REQUIRED" };
  const nowSec = Math.floor(Date.now() / 1000);

  if (env && env.SHOP_D1) {
    const row = await env.SHOP_D1.prepare(
      "SELECT lease_key, sku, expires_at, remaining_calls FROM shop_leases WHERE token = ? LIMIT 1"
    ).bind(cleanToken).first();
    if (!row) return { ok: false, code: "TOKEN_NOT_FOUND" };
    if (row.expires_at !== null && row.expires_at !== undefined && Number(row.expires_at) <= nowSec) {
      return { ok: false, code: "TOKEN_EXPIRED" };
    }
    if (row.remaining_calls !== null && row.remaining_calls !== undefined) {
      const upd = await env.SHOP_D1.prepare(
        "UPDATE shop_leases SET remaining_calls = remaining_calls - 1 WHERE lease_key = ? AND remaining_calls > 0"
      ).bind(row.lease_key).run();
      if (Number(upd?.meta?.changes || 0) !== 1) {
        return { ok: false, code: "TRIAL_CALLS_EXHAUSTED" };
      }
      return { ok: true, sku: row.sku, remaining_calls: Math.max(0, Number(row.remaining_calls) - 1) };
    }
    return { ok: true, sku: row.sku, remaining_calls: null };
  }

  for (const [sku, item] of Object.entries(DEMO_INVENTORY)) {
    if (item.type !== "DYNAMIC_LEASE" || !(item.activeLeases instanceof Map)) continue;
    for (const [leaseKey, lease] of item.activeLeases.entries()) {
      if (lease && lease.token === cleanToken) {
        if (lease.expires_at !== null && lease.expires_at !== undefined && Number(lease.expires_at) <= nowSec) {
          item.activeLeases.delete(leaseKey);
          return { ok: false, code: "TOKEN_EXPIRED" };
        }
        if (lease.remaining_calls !== null && lease.remaining_calls !== undefined) {
          if (Number(lease.remaining_calls) <= 0) {
            return { ok: false, code: "TRIAL_CALLS_EXHAUSTED" };
          }
          lease.remaining_calls = Number(lease.remaining_calls) - 1;
          item.activeLeases.set(leaseKey, lease);
          return { ok: true, sku, remaining_calls: lease.remaining_calls };
        }
        return { ok: true, sku, remaining_calls: null };
      }
    }
  }
  return { ok: false, code: "TOKEN_NOT_FOUND" };
}

export default {
  async fetch(request, env) {
    return handleMcpRequest(request, env);
  },
};

if (isRunningOnNode()) {
  const loadNodeBuiltin = (name) => import("node:" + name);
  Promise.all([
    loadNodeBuiltin("url"),
    loadNodeBuiltin("http"),
    loadNodeBuiltin("fs/promises"),
  ]).then(async ([urlMod, http, fs]) => {
    if (!process.argv[1] || import.meta.url !== urlMod.pathToFileURL(process.argv[1]).href) return;
    const stateFile = process.env.SHOP_STATE_FILE || "./shop-mcp-state.json";
    try {
      const saved = JSON.parse(await fs.readFile(stateFile, "utf8"));
      for (const [sku, data] of Object.entries(saved.inventory || {})) {
        if (!DEMO_INVENTORY[sku]) continue;
        if (DEMO_INVENTORY[sku].type === "STATIC_CODES" && Array.isArray(data.codes)) DEMO_INVENTORY[sku].codes = data.codes;
        else if (DEMO_INVENTORY[sku].type === "DYNAMIC_LEASE" && Array.isArray(data.leases)) DEMO_INVENTORY[sku].activeLeases = new Map(data.leases);
      }
      for (const [k, v] of saved.idempotency || []) DEMO_IDEMPOTENCY.set(k, v);
    } catch {}

    const persistNodeState = async () => {
      const snapshot = {
        inventory: Object.fromEntries(
          Object.entries(DEMO_INVENTORY).map(([sku, item]) => [
            sku,
            item.type === "STATIC_CODES" ? { codes: item.codes } : { leases: Array.from(item.activeLeases.entries()) },
          ])
        ),
        idempotency: Array.from(DEMO_IDEMPOTENCY.entries()),
      };
      await fs.writeFile(stateFile, JSON.stringify(snapshot, null, 2), "utf8");
    };

    const port = Number(process.env.PORT || 8788);
    http.createServer(async (req, res) => {
      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      const bodyBuf = Buffer.concat(chunks);
      const fullUrl = `http://${req.headers.host || "localhost"}` + (req.url || "/mcp");
      const webReq = new Request(fullUrl, {
        method: req.method,
        headers: req.headers,
        body: req.method === "GET" || req.method === "HEAD" ? undefined : bodyBuf,
      });
      const webRes = await handleMcpRequest(webReq, process.env, persistNodeState);
      res.writeHead(webRes.status, Object.fromEntries(webRes.headers.entries()));
      res.end(Buffer.from(await webRes.arrayBuffer()));
    }).listen(port, () => {
      console.log(`[Pine Mall Seller MCP v2.0.2] Node 18+/24+ running at http://0.0.0.0:${port}/mcp (State: ${stateFile})`);
    });
  });
}
