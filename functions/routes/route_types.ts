/**
 * Shared types and route dispatcher helpers for modular Cloudflare Edge Worker routes.
 */

export interface Env {
  DB?: D1Database;
  ASSETS: {
    fetch: (request: Request) => Promise<Response>;
  };
  SITE_URL?: string;
  SYNC_SECRET?: string;
  ADMIN_API_KEY?: string;
  CRON_SECRET?: string;
  JWT_SECRET?: string;
  PASSWORD_PEPPER?: string;
  ENVIRONMENT?: string;
  CLOUDFLARE_ZONE_ID?: string;
  CLOUDFLARE_API_TOKEN?: string;
  TELEGRAM_BOT_TOKEN?: string;
  TELEGRAM_GROUP_ID?: string;
  TELEGRAM_BOT_USERNAME?: string;
  TELEGRAM_GROUP_LINK?: string;
  TELEGRAM_WEBHOOK_SECRET?: string;
  TELEGRAM_ADMIN_CHAT_ID?: string;
  TELEGRAM_NOTIFY_KEY?: string;
  D1_GUARD_KV?: KVNamespace;
  D1_GUARD_WORKER_URL?: string;
  D1_GUARD_CRON_SECRET?: string;
  CF_ACCOUNT_ID?: string;
  CF_ANALYTICS_API_TOKEN?: string;
  ENABLE_LEGACY_GAME_PORTAL?: string;
  MARKETPLACE_CODE_KEY?: string;
  RECEIPT_SIGNING_PRIVATE_KEY?: string;
  RECEIPT_SIGNING_KEY_ID?: string;
  MCP_CREDENTIAL_MASTER_KEY?: string;
}

export interface WorkerEventContext {
  request: Request;
  env: Env;
  params: Record<string, string>;
  waitUntil: (promise: Promise<any>) => void;
  next: () => Promise<Response>;
  data: Record<string, any>;
}

export interface WorkerRouteContext {
  request: Request;
  env: Env;
  ctx: ExecutionContext;
  context: WorkerEventContext;
  url: URL;
  pathname: string;
  method: string;
}

export type WorkerRouteHandler = (routeCtx: WorkerRouteContext) => Promise<Response | null>;

export interface SitemapEntry {
  loc: string;
  lastmod: string;
  changefreq: string;
  priority: string;
}

export function methodNotAllowedJson(allow?: string): Response {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'Access-Control-Allow-Origin': '*',
  };
  if (allow) {
    headers['Allow'] = allow;
  }
  return new Response(JSON.stringify({ success: false, error: 'Method Not Allowed' }), {
    status: 405,
    headers,
  });
}

export function methodNotAllowedText(): Response {
  return new Response('Method Not Allowed', { status: 405 });
}
