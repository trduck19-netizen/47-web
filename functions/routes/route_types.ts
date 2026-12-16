/**
 * Shared types and route dispatcher helpers for modular Cloudflare Edge Worker routes.
 */

export interface R2ObjectBodyLike {
  key: string;
  size: number;
  body: ReadableStream<Uint8Array> | null;
  httpMetadata?: Record<string, string>;
  customMetadata?: Record<string, string>;
  text?: () => Promise<string>;
  arrayBuffer?: () => Promise<ArrayBuffer>;
}

export interface R2UploadedPartLike {
  partNumber: number;
  etag: string;
}

export interface R2MultipartUploadLike {
  uploadPart: (partNumber: number, value: Uint8Array | ArrayBuffer | ReadableStream<Uint8Array>) => Promise<R2UploadedPartLike>;
  complete: (uploadedParts: R2UploadedPartLike[]) => Promise<any>;
  abort: () => Promise<void>;
}

export interface R2BucketLike {
  put: (
    key: string,
    value: ReadableStream<Uint8Array> | Uint8Array | ArrayBuffer | string,
    options?: {
      httpMetadata?: { contentType?: string; contentDisposition?: string; cacheControl?: string };
      customMetadata?: Record<string, string>;
    }
  ) => Promise<any>;
  get: (key: string) => Promise<R2ObjectBodyLike | null>;
  delete: (key: string | string[]) => Promise<void>;
  list?: (options?: { prefix?: string; cursor?: string; limit?: number }) => Promise<any>;
  createMultipartUpload?: (
    key: string,
    options?: {
      httpMetadata?: { contentType?: string; contentDisposition?: string; cacheControl?: string };
      customMetadata?: Record<string, string>;
    }
  ) => Promise<R2MultipartUploadLike>;
}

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
  DIGITAL_ASSETS_BUCKET?: R2BucketLike;
  BACKUP_R2_BUCKET?: R2BucketLike;
  BACKUP_ENCRYPTION_KEY?: string;
  PRODUCT_VECTOR_INDEX?: any;
  AI?: any;
  VAPID_PUBLIC_KEY?: string;
  VAPID_PRIVATE_KEY?: string;
  VAPID_SUBJECT?: string;
  SAAS_OPERATOR_SEPAY_WEBHOOK_SECRET?: string;
  SAAS_BILLING_ENABLED?: string;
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
