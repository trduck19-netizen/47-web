/**
 * Scamer OpenAPI 3.1.0 Specification & External AI Agent System Prompt Generator
 * - Publicly readable metadata (zero secrets, Rule 10 compliant placeholders only)
 * - Enables 1-click plug-and-play integration with ChatGPT Custom Actions, Claude/MCP,
 *   Cursor, n8n, Make, Dify, and custom Python/Node.js automation tools.
 */

import { ALL_SCAMER_API_SCOPES, type ScamerApiScope } from './api_key_service';

export interface ScopeEndpointRow {
  scope: ScamerApiScope;
  endpoints: string[];
  summaryVi: string;
  summaryEn: string;
}

export const SCAMER_SCOPE_ENDPOINT_MATRIX: readonly ScopeEndpointRow[] = [
  {
    scope: 'LOOKUP_READ',
    endpoints: ['GET /api/v1/lookup?q=...&bank=...&type=...'],
    summaryVi: 'Tra cứu 10 loại định danh (STK 76 ngân hàng NAPAS, SĐT, Web, MXH, Crypto) & gợi ý che sao.',
    summaryEn: 'Query 10 identifier types (76 NAPAS banks, phone, web, social, crypto) & masked hints.',
  },
  {
    scope: 'GDV_READ',
    endpoints: ['GET /api/v1/gdv?category=...&page=1'],
    summaryVi: 'Đọc danh sách và thông tin chính chủ Giao Dịch Viên / Quỹ Bảo Hiểm.',
    summaryEn: 'Read verified Escrow Admins / Insurance Fund profiles and official channels.',
  },
  {
    scope: 'REPORTS_INGEST',
    endpoints: ['POST /api/v1/ingest'],
    summaryVi: 'Đẩy lô hồ sơ tố cáo từ AI/Bot đối tác vào bộ lọc chống trùng lặp kèm nguồn trích dẫn.',
    summaryEn: 'Push structured scam report batches with source citations into deduplication pipeline.',
  },
  {
    scope: 'ADMIN_MODERATION',
    endpoints: [
      'GET /api/admin/dashboard',
      'GET /api/admin/reports',
      'POST /api/admin/reports',
      'POST /api/admin/reports/{id}/moderate',
      'GET /api/admin/identifiers',
      'PATCH /api/admin/identifiers/{id}',
      'GET|POST /api/admin/gdv',
      'PUT|DELETE /api/admin/gdv/{id}',
      'GET /api/admin/disputes',
      'POST /api/admin/disputes/{id}/resolve',
    ],
    summaryVi: 'Duyệt/từ chối/ẩn/xóa mềm đơn tố cáo, gắn cờ CONFIRMED_SCAM / CLEARED, quản lý GDV & khiếu nại.',
    summaryEn: 'Moderate reports, flag CONFIRMED_SCAM / CLEARED identifiers, manage GDVs and resolve disputes.',
  },
  {
    scope: 'ADMIN_SYNC',
    endpoints: [
      'GET /api/admin/dashboard',
      'GET /api/admin/sources',
      'POST /api/admin/sources/sync-all',
      'POST /api/admin/sources/{sourceKey}/sync',
      'POST /api/admin/sources/{sourceKey}/probe',
      'POST /api/admin/import/smart-parse',
      'POST /api/admin/import',
    ],
    summaryVi: 'Kích hoạt quét nguồn, Backfill theo con trỏ trang, bóc tách Smart Paste & nạp CSV/JSON.',
    summaryEn: 'Trigger source crawls, paginated backfill loops, Smart Paste parsing, and CSV/JSON imports.',
  },
  {
    scope: 'SOURCES_MANAGE',
    endpoints: [
      'POST /api/admin/sources/detect',
      'POST /api/admin/sources/preview',
      'POST /api/admin/sources',
      'PUT|PATCH|DELETE /api/admin/sources/{sourceKey}',
    ],
    summaryVi: 'Tự nhận diện cấu trúc web, quét thử 3 mẫu, tạo mới, cấu hình & xóa nguồn quét động.',
    summaryEn: 'Auto-detect site structure, preview 3 items, create, edit, and delete dynamic crawl sources.',
  },
  {
    scope: 'ADMIN_SETTINGS',
    endpoints: [
      'GET|POST /api/admin/warnings',
      'PUT|DELETE /api/admin/warnings/{id}',
      'GET|PUT /api/admin/settings',
      'GET /api/admin/telegram',
      'POST /api/admin/telegram/register-webhook',
      'GET /api/admin/audit-logs',
    ],
    summaryVi: 'Đăng/sửa/xóa Bản tin cảnh báo CMS, đổi thương hiệu & chế độ che PII, đọc Audit Logs.',
    summaryEn: 'Manage Warnings CMS, update brand config & PII masking mode, and inspect Audit Logs.',
  },
  {
    scope: 'ADMIN_FULL',
    endpoints: [
      'GET|POST /api/admin/api-keys',
      'PATCH|DELETE /api/admin/api-keys/{id}',
      'GET|POST /api/admin/admins',
      'ALL /api/v1/* & /api/admin/*',
    ],
    summaryVi: 'Toàn quyền quản trị toàn diện hệ thống (bao gồm mọi quyền trên + quản lý Khóa API & Admin).',
    summaryEn: 'Full platform management across all scopes above plus API keys and admin accounts.',
  },
] as const;

export function buildScamerOpenApiSpec(origin: string) {
  const cleanOrigin = String(origin || 'https://scamer.pages.dev').replace(/\/+$/, '');

  return {
    openapi: '3.1.0',
    info: {
      title: 'Scamer Anti-Scam Hub — External AI & Automation Management API',
      version: '2.1.0',
      description:
        'Comprehensive REST JSON API enabling external AI agents (ChatGPT Actions, Claude MCP, n8n, Make, Cursor, custom bots) to look up identifiers, ingest cited scam reports, moderate queues, manage dynamic crawlers, publish warnings, and configure platform settings. Authenticate with `Authorization: Bearer CHANGE_ME_SCM_API_KEY` (sample format: `scm_sample_00000000000000000000000000000000`).',
    },
    servers: [
      {
        url: cleanOrigin,
        description: 'Scamer Cloudflare Edge Server',
      },
    ],
    components: {
      securitySchemes: {
        ScamerBearerKey: {
          type: 'http',
          scheme: 'bearer',
          bearerFormat: 'ScamerScopedKey',
          description:
            'Scoped SHA-256 API Key issued in Admin `#/botApi`. Pass `Authorization: Bearer <YOUR_SCM_KEY>`.',
        },
      },
    },
    security: [{ ScamerBearerKey: [] }],
    'x-scamer-scopes': ALL_SCAMER_API_SCOPES,
    'x-scope-matrix': SCAMER_SCOPE_ENDPOINT_MATRIX,
    paths: {
      '/api/v1/lookup': {
        get: {
          operationId: 'lookupIdentifier',
          summary: 'Look up a bank account, phone, website, social handle, or crypto wallet',
          'x-required-scope': 'LOOKUP_READ',
          parameters: [
            { name: 'q', in: 'query', required: true, schema: { type: 'string' }, description: 'Identifier value to check' },
            { name: 'bank', in: 'query', required: false, schema: { type: 'string' }, description: 'Optional NAPAS bank BIN or shortName (e.g. MBBank, VCB)' },
            { name: 'type', in: 'query', required: false, schema: { type: 'string' }, description: 'Optional BANK_ACCOUNT | PHONE | WEBSITE | FACEBOOK | ZALO | TELEGRAM | TIKTOK | CRYPTO | EMAIL' },
          ],
          responses: { '200': { description: 'Risk verdict, matched reports with source citations, linked graph, and masked hints' } },
        },
      },
      '/api/v1/gdv': {
        get: {
          operationId: 'listTrustedGdvs',
          summary: 'List verified Escrow / Insurance Fund Admins (GDV)',
          'x-required-scope': 'GDV_READ',
          parameters: [
            { name: 'category', in: 'query', required: false, schema: { type: 'string' } },
            { name: 'page', in: 'query', required: false, schema: { type: 'integer', default: 1 } },
          ],
          responses: { '200': { description: 'Paginated verified GDV list' } },
        },
      },
      '/api/v1/ingest': {
        post: {
          operationId: 'ingestScamReportsBatch',
          summary: 'Push batch scam reports with source citation into deduplication pipeline',
          'x-required-scope': 'REPORTS_INGEST',
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  required: ['rows'],
                  properties: {
                    sourceKey: { type: 'string', default: 'CHECKSCAM_VN' },
                    dryRun: { type: 'boolean', default: false },
                    rows: {
                      type: 'array',
                      items: {
                        type: 'object',
                        properties: {
                          title: { type: 'string' },
                          accusedName: { type: 'string' },
                          bankAccount: { type: 'string' },
                          bankName: { type: 'string' },
                          phone: { type: 'string' },
                          website: { type: 'string' },
                          facebook: { type: 'string' },
                          zalo: { type: 'string' },
                          telegram: { type: 'string' },
                          amountVnd: { type: 'integer' },
                          description: { type: 'string' },
                          sourceUrl: { type: 'string', description: 'Original source URL for citation' },
                        },
                      },
                    },
                  },
                },
              },
            },
          },
          responses: { '200': { description: 'Batch import summary (inserted, dedupMerged, skipped)' } },
        },
      },
      '/api/admin/dashboard': {
        get: {
          operationId: 'getAdminDashboardStats',
          summary: 'Get platform KPIs, source breakdown, daily lookup telemetry, and recent sync runs',
          'x-required-scope': 'ADMIN_MODERATION | ADMIN_SYNC',
          responses: { '200': { description: 'Dashboard KPIs and source status' } },
        },
      },
      '/api/admin/reports': {
        get: {
          operationId: 'listAdminReports',
          summary: 'List and filter scam reports across all statuses and verification states',
          'x-required-scope': 'ADMIN_MODERATION',
          parameters: [
            { name: 'status', in: 'query', schema: { type: 'string', enum: ['PENDING', 'APPROVED', 'REJECTED', 'NEED_MORE_INFO', 'HIDDEN'] } },
            { name: 'source', in: 'query', schema: { type: 'string' } },
            { name: 'verification', in: 'query', schema: { type: 'string' } },
            { name: 'q', in: 'query', schema: { type: 'string' } },
            { name: 'page', in: 'query', schema: { type: 'integer', default: 1 } },
            { name: 'limit', in: 'query', schema: { type: 'integer', default: 20 } },
          ],
          responses: { '200': { description: 'Paginated admin reports list' } },
        },
        post: {
          operationId: 'createAdminReport',
          summary: 'Create a normalized scam report directly as Admin / AI moderator',
          'x-required-scope': 'ADMIN_MODERATION',
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  required: ['title', 'description', 'identifiers'],
                  properties: {
                    sourceKey: { type: 'string', default: 'SCAMER_COMMUNITY' },
                    sourceUrl: { type: 'string' },
                    category: { type: 'string', default: 'BANK_SCAM' },
                    title: { type: 'string' },
                    accusedName: { type: 'string' },
                    amountVnd: { type: 'integer' },
                    description: { type: 'string' },
                    status: { type: 'string', enum: ['APPROVED', 'PENDING'], default: 'APPROVED' },
                    identifiers: {
                      type: 'array',
                      items: {
                        type: 'object',
                        required: ['idType', 'value'],
                        properties: {
                          idType: { type: 'string' },
                          value: { type: 'string' },
                          bankHint: { type: 'string' },
                        },
                      },
                    },
                  },
                },
              },
            },
          },
          responses: { '201': { description: 'Created report ID and trackingCode' } },
        },
      },
      '/api/admin/reports/{id}/moderate': {
        post: {
          operationId: 'moderateScamReport',
          summary: 'Approve, reject, request info, hide, or soft-delete a scam report',
          'x-required-scope': 'ADMIN_MODERATION',
          parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  required: ['decision'],
                  properties: {
                    decision: { type: 'string', enum: ['APPROVED', 'REJECTED', 'NEED_MORE_INFO', 'HIDDEN', 'SOFT_DELETED'] },
                    note: { type: 'string' },
                  },
                },
              },
            },
          },
          responses: { '200': { description: 'Moderation applied and identifier risk scores recomputed' } },
        },
      },
      '/api/admin/identifiers': {
        get: {
          operationId: 'listAdminIdentifiers',
          summary: 'Search unified deduplicated identifiers and risk scores',
          'x-required-scope': 'ADMIN_MODERATION',
          parameters: [
            { name: 'type', in: 'query', schema: { type: 'string' } },
            { name: 'risk_status', in: 'query', schema: { type: 'string' } },
            { name: 'q', in: 'query', schema: { type: 'string' } },
            { name: 'page', in: 'query', schema: { type: 'integer', default: 1 } },
          ],
          responses: { '200': { description: 'Paginated identifiers list' } },
        },
      },
      '/api/admin/identifiers/{id}': {
        patch: {
          operationId: 'updateIdentifierRiskStatus',
          summary: 'Flag an identifier CONFIRMED_SCAM, HIGH, CAUTION, CLEARED, or merge duplicates',
          'x-required-scope': 'ADMIN_MODERATION',
          parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    risk_status: { type: 'string', enum: ['CAUTION', 'HIGH', 'CONFIRMED_SCAM', 'CLEARED'] },
                    cleared_note: { type: 'string' },
                    merge_target_id: { type: 'string' },
                  },
                },
              },
            },
          },
          responses: { '200': { description: 'Identifier updated' } },
        },
      },
      '/api/admin/sources': {
        get: {
          operationId: 'listCrawlSources',
          summary: 'List all built-in and dynamic crawl sources plus recent sync runs',
          'x-required-scope': 'ADMIN_SYNC',
          responses: { '200': { description: 'Sources and sync run logs' } },
        },
        post: {
          operationId: 'createCrawlSource',
          summary: 'Register a new dynamic crawl source (6 supported adapters)',
          'x-required-scope': 'SOURCES_MANAGE',
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  required: ['sourceKey', 'baseUrl', 'adapterType'],
                  properties: {
                    sourceKey: { type: 'string' },
                    displayName: { type: 'string' },
                    displayNameEn: { type: 'string' },
                    baseUrl: { type: 'string' },
                    listUrl: { type: 'string' },
                    adapterType: { type: 'string', enum: ['WP_REST_API', 'RSS_ATOM', 'SITEMAP_HTML', 'HTML_LIST_DETAIL', 'JSON_API', 'IMPORT_ONLY'] },
                    enabled: { type: 'boolean', default: true },
                    rateLimitMs: { type: 'integer', default: 2000 },
                    maxItemsPerRun: { type: 'integer', default: 15 },
                    config: { type: 'object' },
                  },
                },
              },
            },
          },
          responses: { '201': { description: 'Dynamic source created' } },
        },
      },
      '/api/admin/sources/{sourceKey}/sync': {
        post: {
          operationId: 'triggerSourceSyncOrBackfill',
          summary: 'Run live sync, paginated historical backfill, GDV sync, or warning drafts sync',
          'x-required-scope': 'ADMIN_SYNC',
          parameters: [{ name: 'sourceKey', in: 'path', required: true, schema: { type: 'string' } }],
          requestBody: {
            required: false,
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    mode: { type: 'string', enum: ['NORMAL', 'BACKFILL', 'GDV', 'WARNINGS'], default: 'NORMAL' },
                    dryRun: { type: 'boolean', default: false },
                    cursor: { type: 'string', description: 'Optional page cursor override for controlled loop backfill' },
                    maxItems: { type: 'integer', description: 'Optional max items per batch (1..35)' },
                  },
                },
              },
            },
          },
          responses: { '200': { description: 'Sync run metrics and nextCursor' } },
        },
      },
      '/api/admin/import/smart-parse': {
        post: {
          operationId: 'parseSmartPasteText',
          summary: 'Extract structured bank accounts, phones, loss amounts, and titles from raw pasted text',
          'x-required-scope': 'ADMIN_SYNC',
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  required: ['rawText'],
                  properties: {
                    rawText: { type: 'string' },
                    sourceKey: { type: 'string', default: 'CHECKSCAM_VN' },
                  },
                },
              },
            },
          },
          responses: { '200': { description: 'Structured preview rows' } },
        },
      },
      '/api/admin/import': {
        post: {
          operationId: 'executeBatchImport',
          summary: 'Import structured rows (from Smart Paste, CSV, or JSON) with deduplication',
          'x-required-scope': 'ADMIN_SYNC',
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  required: ['rows'],
                  properties: {
                    sourceKey: { type: 'string', default: 'CHECKSCAM_VN' },
                    format: { type: 'string', enum: ['SMART_PASTE', 'CSV', 'JSON'] },
                    defaultStatus: { type: 'string', enum: ['APPROVED', 'PENDING'], default: 'APPROVED' },
                    dryRun: { type: 'boolean', default: false },
                    rows: { type: 'array', items: { type: 'object' } },
                  },
                },
              },
            },
          },
          responses: { '200': { description: 'Import result metrics' } },
        },
      },
      '/api/admin/warnings': {
        get: {
          operationId: 'listAdminWarnings',
          summary: 'List all warning articles and handbook guides (including DRAFT)',
          'x-required-scope': 'ADMIN_SETTINGS',
          responses: { '200': { description: 'Warnings CMS items' } },
        },
        post: {
          operationId: 'createWarningArticle',
          summary: 'Publish or draft a bilingual anti-scam warning article with optional source citation',
          'x-required-scope': 'ADMIN_SETTINGS',
          responses: { '201': { description: 'Created warning article' } },
        },
      },
      '/api/admin/settings': {
        get: {
          operationId: 'getPlatformSettings',
          summary: 'Read PII masking mode, brand configuration, and security fingerprints',
          'x-required-scope': 'ADMIN_SETTINGS',
          responses: { '200': { description: 'Platform settings' } },
        },
        put: {
          operationId: 'updatePlatformSettings',
          summary: 'Update PII display mode (MASKED_LIST_EXACT_MATCH | FULL_PUBLIC) or dynamic branding',
          'x-required-scope': 'ADMIN_SETTINGS',
          responses: { '200': { description: 'Updated settings' } },
        },
      },
    },
  };
}

export function buildAiAgentSystemPrompt(origin: string, lang: 'vi' | 'en' = 'vi'): string {
  const cleanOrigin = String(origin || 'https://scamer.pages.dev').replace(/\/+$/, '');
  if (lang === 'en') {
    return [
      `# Scamer Platform — External AI Agent Operations Guide`,
      `Base URL: ${cleanOrigin}`,
      `OpenAPI 3.1 Spec: ${cleanOrigin}/api/v1/openapi.json`,
      `Auth Header: Authorization: Bearer CHANGE_ME_SCM_API_KEY`,
      ``,
      `## Core Capabilities`,
      `1. Lookup Risk & GDV: GET ${cleanOrigin}/api/v1/lookup?q=<STK_PHONE_OR_URL>`,
      `2. Batch Ingest Cited Reports: POST ${cleanOrigin}/api/v1/ingest {"sourceKey":"CHECKSCAM_VN","rows":[...]}`,
      `3. Moderate Queue: GET ${cleanOrigin}/api/admin/reports?status=PENDING -> POST ${cleanOrigin}/api/admin/reports/{id}/moderate {"decision":"APPROVED"}`,
      `4. Crawl & Backfill Sources: POST ${cleanOrigin}/api/admin/sources/ADMIN_VN/sync {"mode":"BACKFILL"}`,
      `5. Manage Dynamic Sources: POST ${cleanOrigin}/api/admin/sources/detect {"baseUrl":"https://..."} -> POST ${cleanOrigin}/api/admin/sources`,
      `6. CMS & PII Settings: GET/PUT ${cleanOrigin}/api/admin/settings & GET/POST ${cleanOrigin}/api/admin/warnings`,
      ``,
      `## Mandatory Safety Rules`,
      `- Always preserve sourceUrl and sourceKey citations when importing external scam reports.`,
      `- Use dryRun: true first when testing bulk imports.`,
      `- Never log or echo raw API keys in public responses.`,
    ].join('\n');
  }

  return [
    `# Hướng Dẫn Vận Hành Toàn Diện Web Scamer Cho AI Agent / Tool Ngoài`,
    `Máy chủ API: ${cleanOrigin}`,
    `Đặc tả OpenAPI 3.1 (tự nhận diện tool): ${cleanOrigin}/api/v1/openapi.json`,
    `Header xác thực: Authorization: Bearer CHANGE_ME_SCM_API_KEY`,
    ``,
    `## Các Nghiệp Vụ Quản Trị Chính`,
    `1. Tra cứu STK / SĐT / Website / MXH: GET ${cleanOrigin}/api/v1/lookup?q=<GIA_TRI>`,
    `2. Nạp lô tố cáo kèm link trích dẫn gốc: POST ${cleanOrigin}/api/v1/ingest {"sourceKey":"CHECKSCAM_VN","rows":[{"title":"...","bankAccount":"...","bankName":"MBBank","sourceUrl":"https://..."}]}`,
    `3. Duyệt / Gỡ đơn tố cáo: GET ${cleanOrigin}/api/admin/reports?status=PENDING -> POST ${cleanOrigin}/api/admin/reports/{id}/moderate {"decision":"APPROVED"}`,
    `4. Điều khiển cào dữ liệu & Backfill trang cũ: POST ${cleanOrigin}/api/admin/sources/ADMIN_VN/sync {"mode":"BACKFILL"}`,
    `5. Tự dò & thêm nguồn quét web mới: POST ${cleanOrigin}/api/admin/sources/detect {"baseUrl":"https://..."} -> POST ${cleanOrigin}/api/admin/sources`,
    `6. Quản trị Bản tin CMS & Chế độ che PII: GET/PUT ${cleanOrigin}/api/admin/settings & GET/POST ${cleanOrigin}/api/admin/warnings`,
    ``,
    `## Nguyên Tắc An Toàn Bắt Buộc`,
    `- Luôn giữ nguyên đường dẫn bài gốc (sourceUrl) và mã nguồn (sourceKey) để hiển thị trích dẫn minh bạch.`,
    `- Ưu tiên chạy thử với "dryRun": true trước khi nạp hàng loạt.`,
    `- Tuyệt đối không in lộ khóa API thô ra kênh chat công khai.`,
  ].join('\n');
}
