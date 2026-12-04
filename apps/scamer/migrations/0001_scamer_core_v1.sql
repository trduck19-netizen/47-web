-- Migration 0001: Scamer Core Schema v1 (Dedicated Independent D1 scamer-db)
-- Tables: 16 core tables supporting multi-source scam aggregation (admin.vn, adminvietnam.vn,
-- checkscam.com.vn, checkscam.vn, community), exact-hash lookup + configurable PII masking,
-- trusted GDV / Insurance Fund (Admin CS), disputes, warnings CMS, Telegram Bot, API keys & audit logs.

CREATE TABLE IF NOT EXISTS schema_migrations (
  id TEXT PRIMARY KEY,
  executed_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- 1. Unified deduplicated identifiers across all sources
CREATE TABLE IF NOT EXISTS scamer_identifiers (
  id TEXT PRIMARY KEY,
  id_type TEXT NOT NULL,                  -- BANK_ACCOUNT | PHONE | WEBSITE | FACEBOOK | ZALO | TELEGRAM | TIKTOK | CRYPTO | EMAIL | NAME_ALIAS
  id_hash TEXT NOT NULL,                  -- SHA-256(id_type + ':' + normalized_value + '|' + PEPPER_SALT)
  account_number_hash TEXT DEFAULT NULL,  -- SHA-256('ANY_BANK:' + account_number + '|' + PEPPER_SALT) for bank-agnostic lookup
  bank_bin TEXT DEFAULT NULL,
  bank_short_name TEXT DEFAULT NULL,
  normalized_value TEXT NOT NULL,
  display_value TEXT NOT NULL,
  masked_value TEXT NOT NULL,
  risk_status TEXT NOT NULL DEFAULT 'CAUTION', -- CAUTION | HIGH | CONFIRMED_SCAM | CLEARED
  risk_score INTEGER NOT NULL DEFAULT 30,
  report_count INTEGER NOT NULL DEFAULT 0,
  source_count INTEGER NOT NULL DEFAULT 0,
  sources_json TEXT NOT NULL DEFAULT '[]',
  total_loss_vnd INTEGER NOT NULL DEFAULT 0,
  merge_target_id TEXT DEFAULT NULL,
  cleared_note TEXT DEFAULT NULL,
  first_reported_at TEXT NOT NULL DEFAULT (datetime('now')),
  last_reported_at TEXT NOT NULL DEFAULT (datetime('now')),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(id_type, id_hash)
);

CREATE INDEX IF NOT EXISTS idx_si_hash ON scamer_identifiers(id_hash);
CREATE INDEX IF NOT EXISTS idx_si_type_hash ON scamer_identifiers(id_type, id_hash);
CREATE INDEX IF NOT EXISTS idx_si_acct_hash ON scamer_identifiers(account_number_hash);
CREATE INDEX IF NOT EXISTS idx_si_risk_reports ON scamer_identifiers(risk_status, report_count DESC, last_reported_at DESC);
CREATE INDEX IF NOT EXISTS idx_si_merge_target ON scamer_identifiers(merge_target_id);

-- 2. Scam reports from 4 external sources + community + official imports
CREATE TABLE IF NOT EXISTS scamer_reports (
  id TEXT PRIMARY KEY,
  tracking_code TEXT NOT NULL UNIQUE,
  slug TEXT NOT NULL UNIQUE,
  source_key TEXT NOT NULL,               -- ADMIN_VN | ADMINVIETNAM_VN | CHECKSCAM_COM_VN | CHECKSCAM_VN | SCAMER_COMMUNITY | OFFICIAL_IMPORT
  source_external_id TEXT DEFAULT NULL,
  source_url TEXT DEFAULT NULL,
  category TEXT NOT NULL DEFAULT 'BANK_SCAM', -- BANK_SCAM | FAKE_WEBSITE | ACCOUNT_BACK | INVESTMENT_JOB | FAKE_ADMIN | OTHER
  title TEXT NOT NULL,
  accused_name TEXT DEFAULT NULL,
  accused_name_masked TEXT DEFAULT NULL,
  amount_vnd INTEGER NOT NULL DEFAULT 0,
  incident_date TEXT DEFAULT NULL,
  description TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'PENDING', -- PENDING | APPROVED | REJECTED | NEED_MORE_INFO | HIDDEN | SOFT_DELETED
  reporter_name TEXT DEFAULT NULL,
  reporter_contact TEXT DEFAULT NULL,     -- NEVER exposed to public APIs
  moderator_id TEXT DEFAULT NULL,
  moderator_name TEXT DEFAULT NULL,
  moderator_note TEXT DEFAULT NULL,
  view_count INTEGER NOT NULL DEFAULT 0,
  reported_at TEXT NOT NULL DEFAULT (datetime('now')),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(source_key, source_external_id)
);

CREATE INDEX IF NOT EXISTS idx_sr_status_reported ON scamer_reports(status, reported_at DESC);
CREATE INDEX IF NOT EXISTS idx_sr_source_status ON scamer_reports(source_key, status, reported_at DESC);
CREATE INDEX IF NOT EXISTS idx_sr_category_status ON scamer_reports(category, status, reported_at DESC);
CREATE INDEX IF NOT EXISTS idx_sr_tracking ON scamer_reports(tracking_code);

-- 3. N-N links between reports and identifiers (powers Linked Identifiers graph)
CREATE TABLE IF NOT EXISTS scamer_report_identifiers (
  report_id TEXT NOT NULL,
  identifier_id TEXT NOT NULL,
  is_primary INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (report_id, identifier_id)
);

CREATE INDEX IF NOT EXISTS idx_sri_identifier ON scamer_report_identifiers(identifier_id);

-- 4. Evidence images stored separately as compressed WebP <= 350 KB
CREATE TABLE IF NOT EXISTS scamer_evidence_images (
  id TEXT PRIMARY KEY,
  report_id TEXT NOT NULL,
  mime_type TEXT NOT NULL DEFAULT 'image/webp',
  size_bytes INTEGER NOT NULL DEFAULT 0,
  image_base64 TEXT NOT NULL,
  caption TEXT DEFAULT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_sei_report ON scamer_evidence_images(report_id, sort_order ASC);

-- 5. Trusted Escrow / Insurance Fund Admins (Quỹ Bảo Hiểm / GDV / Admin CS)
CREATE TABLE IF NOT EXISTS scamer_trusted_admins (
  id TEXT PRIMARY KEY,
  gdv_code TEXT NOT NULL UNIQUE,
  slug TEXT NOT NULL UNIQUE,
  display_name TEXT NOT NULL,
  avatar_url TEXT DEFAULT NULL,
  service_category TEXT NOT NULL DEFAULT 'MULTI_SERVICE', -- GAME_ACCOUNT | SOCIAL_MEDIA | CRYPTO_MMO | DIGITAL_SERVICES | MULTI_SERVICE
  tier TEXT NOT NULL DEFAULT 'SILVER',    -- SILVER | GOLD | DIAMOND
  insurance_fund_vnd INTEGER NOT NULL DEFAULT 0,
  bio_vi TEXT DEFAULT NULL,
  bio_en TEXT DEFAULT NULL,
  source_key TEXT NOT NULL DEFAULT 'SCAMER_FUND',
  source_url TEXT DEFAULT NULL,
  status TEXT NOT NULL DEFAULT 'ACTIVE',  -- ACTIVE | PAUSED | REVOKED
  verified_at TEXT NOT NULL DEFAULT (datetime('now')),
  expires_at TEXT DEFAULT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_sta_status_fund ON scamer_trusted_admins(status, insurance_fund_vnd DESC);
CREATE INDEX IF NOT EXISTS idx_sta_cat_status ON scamer_trusted_admins(service_category, status);

-- 6. Official verified identifiers for each Trusted GDV (anti-Fake Admin verification)
CREATE TABLE IF NOT EXISTS scamer_trusted_identifiers (
  id TEXT PRIMARY KEY,
  trusted_admin_id TEXT NOT NULL,
  id_type TEXT NOT NULL,
  id_hash TEXT NOT NULL,
  account_number_hash TEXT DEFAULT NULL,
  bank_bin TEXT DEFAULT NULL,
  bank_short_name TEXT DEFAULT NULL,
  normalized_value TEXT NOT NULL,
  display_value TEXT NOT NULL,
  is_primary INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(trusted_admin_id, id_type, id_hash)
);

CREATE INDEX IF NOT EXISTS idx_sti_hash ON scamer_trusted_identifiers(id_hash);
CREATE INDEX IF NOT EXISTS idx_sti_acct_hash ON scamer_trusted_identifiers(account_number_hash);
CREATE INDEX IF NOT EXISTS idx_sti_admin ON scamer_trusted_identifiers(trusted_admin_id);

-- 7. Disputes & Takedown / Right-to-Reply requests
CREATE TABLE IF NOT EXISTS scamer_disputes (
  id TEXT PRIMARY KEY,
  dispute_code TEXT NOT NULL UNIQUE,
  report_id TEXT DEFAULT NULL,
  identifier_id TEXT DEFAULT NULL,
  claimant_name TEXT NOT NULL,
  claimant_contact TEXT NOT NULL,
  reason TEXT NOT NULL,
  evidence_links_json TEXT NOT NULL DEFAULT '[]',
  status TEXT NOT NULL DEFAULT 'PENDING', -- PENDING | IN_REVIEW | UPHELD_REMOVED | REJECTED
  sla_deadline_at TEXT NOT NULL,
  admin_id TEXT DEFAULT NULL,
  admin_name TEXT DEFAULT NULL,
  resolution_note TEXT DEFAULT NULL,
  resolved_at TEXT DEFAULT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_sd_status_sla ON scamer_disputes(status, sla_deadline_at ASC);

-- 8. Source connector registry (4 sources + community + official)
CREATE TABLE IF NOT EXISTS scamer_sources (
  source_key TEXT PRIMARY KEY,
  display_name TEXT NOT NULL,
  base_url TEXT NOT NULL,
  sync_mode TEXT NOT NULL DEFAULT 'IMPORT_ONLY', -- AUTO_HTML | AUTO_SITEMAP | IMPORT_ONLY
  enabled INTEGER NOT NULL DEFAULT 1,
  rate_limit_ms INTEGER NOT NULL DEFAULT 2000,
  max_items_per_run INTEGER NOT NULL DEFAULT 25,
  last_cursor TEXT DEFAULT NULL,
  last_status TEXT NOT NULL DEFAULT 'IDLE', -- IDLE | RUNNING | OK | WAF_BLOCKED | RATE_LIMITED | ERROR
  last_run_at TEXT DEFAULT NULL,
  last_success_at TEXT DEFAULT NULL,
  total_imported INTEGER NOT NULL DEFAULT 0,
  last_error TEXT DEFAULT NULL,
  notes TEXT DEFAULT NULL,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- 9. Sync & Batch Import execution logs
CREATE TABLE IF NOT EXISTS scamer_sync_runs (
  id TEXT PRIMARY KEY,
  source_key TEXT NOT NULL,
  trigger_type TEXT NOT NULL, -- CRON | ADMIN_MANUAL | CSV_IMPORT | JSON_IMPORT | API_PUSH
  status TEXT NOT NULL DEFAULT 'RUNNING', -- RUNNING | OK | WAF_BLOCKED | RATE_LIMITED | PARTIAL | ERROR
  fetched_count INTEGER NOT NULL DEFAULT 0,
  inserted_count INTEGER NOT NULL DEFAULT 0,
  dedup_merged_count INTEGER NOT NULL DEFAULT 0,
  skipped_count INTEGER NOT NULL DEFAULT 0,
  error_summary TEXT DEFAULT NULL,
  actor_name TEXT DEFAULT NULL,
  started_at TEXT NOT NULL DEFAULT (datetime('now')),
  finished_at TEXT DEFAULT NULL
);

CREATE INDEX IF NOT EXISTS idx_ssr_source_started ON scamer_sync_runs(source_key, started_at DESC);

-- 10. Scam warning news, emergency banners & guides CMS (bilingual VI/EN)
CREATE TABLE IF NOT EXISTS scamer_warnings (
  id TEXT PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  category TEXT NOT NULL DEFAULT 'SCAM_ALERT', -- SCAM_ALERT | FAKE_WEB_WARNING | GUIDE | POLICY
  title_vi TEXT NOT NULL,
  title_en TEXT NOT NULL,
  summary_vi TEXT NOT NULL,
  summary_en TEXT NOT NULL,
  content_vi TEXT NOT NULL,
  content_en TEXT NOT NULL,
  is_pinned_banner INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'PUBLISHED', -- DRAFT | PUBLISHED | ARCHIVED
  view_count INTEGER NOT NULL DEFAULT 0,
  published_at TEXT NOT NULL DEFAULT (datetime('now')),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_sw_status_pub ON scamer_warnings(status, is_pinned_banner DESC, published_at DESC);

-- 11. Admin accounts (PBKDF2 100k + WebCrypto Salt + PASSWORD_PEPPER + session_version revocation)
CREATE TABLE IF NOT EXISTS scamer_admins (
  id TEXT PRIMARY KEY,
  username TEXT NOT NULL UNIQUE,
  email TEXT NOT NULL UNIQUE,
  display_name TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'MODERATOR', -- SUPER_ADMIN | MODERATOR
  password_hash TEXT NOT NULL,
  password_salt TEXT NOT NULL,
  scopes_json TEXT NOT NULL DEFAULT '[]',
  session_version INTEGER NOT NULL DEFAULT 1,
  is_active INTEGER NOT NULL DEFAULT 1,
  last_login_at TEXT DEFAULT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- 12. Scamer API Keys (SHA-256 key_hash only, zero raw_key storage - Rule 8 & Rule 10)
CREATE TABLE IF NOT EXISTS scamer_api_keys (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  key_prefix TEXT NOT NULL,
  key_hash TEXT NOT NULL UNIQUE,
  scopes_json TEXT NOT NULL DEFAULT '["LOOKUP_READ"]',
  rate_limit_per_min INTEGER NOT NULL DEFAULT 120,
  is_active INTEGER NOT NULL DEFAULT 1,
  last_used_at TEXT DEFAULT NULL,
  total_calls INTEGER NOT NULL DEFAULT 0,
  created_by TEXT DEFAULT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_sak_hash ON scamer_api_keys(key_hash);

-- 13. Dual-Axis Fail-Closed Rate Limits
CREATE TABLE IF NOT EXISTS scamer_rate_limits (
  rate_key TEXT PRIMARY KEY,
  attempts INTEGER NOT NULL DEFAULT 1,
  window_start_ms INTEGER NOT NULL,
  locked_until_ms INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- 14. Immutable Audit Logs (includes server-side snapshot on soft delete)
CREATE TABLE IF NOT EXISTS scamer_audit_logs (
  id TEXT PRIMARY KEY,
  actor_id TEXT DEFAULT NULL,
  actor_name TEXT NOT NULL,
  actor_role TEXT NOT NULL DEFAULT 'ADMIN',
  action TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT DEFAULT NULL,
  details_json TEXT DEFAULT NULL,
  snapshot_json TEXT DEFAULT NULL,
  ip_hash TEXT DEFAULT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_sal_created ON scamer_audit_logs(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_sal_entity ON scamer_audit_logs(entity_type, entity_id);

-- 15. System Settings (Dynamic Brand Name, PII Display Policy, Lookup Counter)
CREATE TABLE IF NOT EXISTS scamer_settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_by TEXT DEFAULT NULL
);

-- 16. Official NAPAS/VietQR Bank Alias Map (76 banks / 329 aliases)
CREATE TABLE IF NOT EXISTS bank_alias_map (
  alias TEXT PRIMARY KEY,
  bank_bin TEXT NOT NULL,
  bank_code TEXT NOT NULL,
  short_name TEXT NOT NULL,
  official_name TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_bam_bin ON bank_alias_map(bank_bin);

-- Lookup telemetry counter (anonymized daily stats, zero PII stored)
CREATE TABLE IF NOT EXISTS scamer_lookup_stats (
  stat_date TEXT PRIMARY KEY,
  total_lookups INTEGER NOT NULL DEFAULT 0,
  scam_hits INTEGER NOT NULL DEFAULT 0,
  gdv_hits INTEGER NOT NULL DEFAULT 0,
  qr_scans INTEGER NOT NULL DEFAULT 0,
  bot_checks INTEGER NOT NULL DEFAULT 0
);

-- Seed 4 external source connectors + community + official
INSERT OR IGNORE INTO scamer_sources (source_key, display_name, base_url, sync_mode, enabled, rate_limit_ms, max_items_per_run, notes)
VALUES
  ('ADMIN_VN', 'admin.vn', 'https://admin.vn', 'AUTO_HTML', 1, 2000, 20, 'Laravel SSR public listing (/scams, /trusted). Respects rate limit & SSRF guard.'),
  ('ADMINVIETNAM_VN', 'adminvietnam.vn', 'https://adminvietnam.vn', 'AUTO_HTML', 1, 2000, 20, 'SSR public listing (/scam-reports, /gdv). Respects robots.txt Content Signals (search index only, zero AI training).'),
  ('CHECKSCAM_COM_VN', 'checkscam.com.vn', 'https://checkscam.com.vn', 'AUTO_SITEMAP', 1, 3500, 15, 'Next.js SSR (/canh-bao, /sitemap.xml). Strict Disallow /quan-tri & /api/; graceful backoff on 403/429.'),
  ('CHECKSCAM_VN', 'checkscam.vn', 'https://checkscam.vn', 'IMPORT_ONLY', 1, 5000, 20, 'Protected by Cloudflare WAF (HTTP 403 on bots). Ingested via Admin CSV/JSON Import or Official Partner API only.'),
  ('SCAMER_COMMUNITY', 'Cộng đồng Scamer', 'https://scamer.pages.dev', 'IMPORT_ONLY', 1, 0, 50, 'Direct community scam reports moderated by Admin.'),
  ('OFFICIAL_IMPORT', 'Cảnh báo Chính thức (NCSC / Cơ quan chức năng)', 'https://khonggianmang.vn', 'IMPORT_ONLY', 1, 0, 50, 'Official curated anti-scam advisories imported by Admin.');

-- Seed default runtime settings
INSERT OR IGNORE INTO scamer_settings (key, value, updated_by)
VALUES
  ('display_pii_mode', '"MASKED_LIST_EXACT_MATCH"', 'system_init'),
  ('brand_config', '{"siteName":"Scamer","taglineVi":"Kiểm tra trước, chuyển tiền sau — Tổng hợp cảnh báo đa nguồn","taglineEn":"Verify before you transfer — Multi-source anti-scam hub","supportEmail":"support@scamer.example.com","telegramBotUsername":"scamer_check_bot","pinnedNoticeVi":"Cảnh giác: Mọi yêu cầu chuyển thêm tiền do sai nội dung chuyển khoản, xác minh tài khoản hoặc mở khóa đơn đều là 100% LỪA ĐẢO!","pinnedNoticeEn":"Warning: Any request to send extra money for wrong transfer memo, account verification, or unlocking an order is 100% SCAM!"}', 'system_init');

-- Seed 3 foundational educational warning articles (bilingual VI/EN, zero fake PII)
INSERT OR IGNORE INTO scamer_warnings (id, slug, category, title_vi, title_en, summary_vi, summary_en, content_vi, content_en, is_pinned_banner, status)
VALUES
  (
    'warn_transfer_memo_scam',
    'canh-bao-lua-dao-sai-noi-dung-chuyen-khoan',
    'SCAM_ALERT',
    'Cảnh báo thủ đoạn yêu cầu chuyển lại tiền vì "sai nội dung chuyển khoản"',
    'Alert: "Wrong transfer memo" refund & re-transfer scam',
    'Kẻ gian giả mạo shop/trung gian báo bạn chuyển khoản sai cú pháp rồi ép chuyển thêm tiền để "xác minh" hoặc "mở khóa lệnh hoàn".',
    'Scammers claim your bank transfer had a wrong memo and demand additional transfers to "verify" or "unlock" your refund.',
    'Mọi yêu cầu chuyển thêm tiền với lý do sai nội dung chuyển khoản, treo lệnh hệ thống, phí xác minh tài khoản hay đóng thuế rút tiền đều là dấu hiệu lừa đảo kinh điển. Khi nhận được yêu cầu này: 1) Ngừng chuyển khoản ngay lập tức; 2) Chụp màn hình hóa đơn + đoạn chat; 3) Tra cứu STK/SĐT trên Scamer và gửi đơn tố cáo để cảnh báo cộng đồng.',
    'Any request to send additional funds claiming a wrong transfer memo, frozen system order, verification fee, or withdrawal tax is a classic scam pattern. If this happens: 1) Stop transferring immediately; 2) Save transfer receipts and chat screenshots; 3) Look up the bank account/phone on Scamer and submit a report to warn others.',
    1,
    'PUBLISHED'
  ),
  (
    'warn_fake_checkscam_domains',
    'nhan-dien-website-va-bot-gia-mao-quy-bao-hiem',
    'FAKE_WEB_WARNING',
    'Cách nhận diện Website, Facebook và Bot Check giả mạo Quỹ Bảo Hiểm (Fake Admin)',
    'How to spot fake CheckScam websites, Fake Admins, and clone Telegram bots',
    'Kẻ lừa đảo thường lập nick giống hệt tên và ảnh đại diện của Giao Dịch Viên có Quỹ Bảo Hiểm rồi kéo nạn nhân vào nhóm chat trung gian giả.',
    'Fraudsters clone the name and avatar of verified Escrow Admins with Insurance Funds and lure victims into fake middleman chat rooms.',
    'Trước khi chuyển tiền giao dịch trung gian (GDTG): 1) Chỉ tra cứu bằng số tài khoản, số điện thoại, UID Facebook hoặc @username Telegram trực tiếp trên hệ thống hoặc Bot chính thức; 2) Đối chiếu 100% từng ký tự STK và chủ tài khoản trong hồ sơ GDV; 3) Tuyệt đối không tin vào ảnh chụp màn hình do đối phương tự gửi.',
    'Before sending money to any middleman/escrow: 1) Always verify the exact bank account number, phone number, Facebook UID, or Telegram @username directly on Scamer or the official bot; 2) Match every single digit of the verified GDV profile; 3) Never trust screenshots provided by the counterparty.',
    0,
    'PUBLISHED'
  ),
  (
    'warn_vietqr_safety_guide',
    'huong-dan-quet-ma-vietqr-kiem-tra-truoc-khi-chuyen',
    'GUIDE',
    'Hướng dẫn quét ảnh mã VietQR để kiểm tra số tài khoản trong 3 giây',
    'How to scan a VietQR transfer image to check an account in 3 seconds',
    'Sử dụng tính năng Quét QR trên Scamer để tách tự động mã ngân hàng NAPAS và số tài khoản từ ảnh chụp QR mà không cần gõ tay.',
    'Use Scamer QR Scanner to decode NAPAS bank BIN and account number directly inside your browser without typing.',
    'Tính năng Quét QR trên Scamer giải mã trực tiếp chuẩn EMVCo/VietQR ngay trên trình duyệt của bạn, tự động nhận diện ngân hàng trong danh sách 76 ngân hàng NAPAS và đối chiếu ngay với kho dữ liệu tổng hợp từ 4 nguồn cộng đồng cùng danh sách Quỹ Bảo Hiểm GDV.',
    'Scamer QR Scanner decodes standard EMVCo/VietQR payloads locally in your browser, identifies the bank across all 76 official NAPAS banks, and instantly checks the account against aggregated multi-source reports and the Verified Escrow Fund directory.',
    0,
    'PUBLISHED'
  );

INSERT OR IGNORE INTO schema_migrations (id) VALUES ('0001_scamer_core_v1');
