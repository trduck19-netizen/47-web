-- Migration 0003: Dynamic Multi-Source Crawler Engine, Source Verification Separation,
-- Masked Hints Index (checkscam.com.vn), External GDV Origin Tagging & Draft Warning Attribution

-- 1. Extend scamer_sources for dynamic custom sources & 6-adapter configuration
ALTER TABLE scamer_sources ADD COLUMN display_name_en TEXT DEFAULT NULL;
ALTER TABLE scamer_sources ADD COLUMN adapter_type TEXT NOT NULL DEFAULT 'IMPORT_ONLY';
ALTER TABLE scamer_sources ADD COLUMN list_url TEXT DEFAULT NULL;
ALTER TABLE scamer_sources ADD COLUMN connector_config_json TEXT NOT NULL DEFAULT '{}';
ALTER TABLE scamer_sources ADD COLUMN is_builtin INTEGER NOT NULL DEFAULT 0;
ALTER TABLE scamer_sources ADD COLUMN is_archived INTEGER NOT NULL DEFAULT 0;

-- 2. Extend scamer_reports to strictly separate Verified vs Unverified external source reports
ALTER TABLE scamer_reports ADD COLUMN source_verification TEXT NOT NULL DEFAULT 'SOURCE_VERIFIED';
CREATE INDEX IF NOT EXISTS idx_sr_status_verif ON scamer_reports(status, source_verification, reported_at DESC);

-- 3. Extend scamer_trusted_admins to separate Internal Insurance Fund vs External Source GDVs
ALTER TABLE scamer_trusted_admins ADD COLUMN origin_type TEXT NOT NULL DEFAULT 'INTERNAL_FUND';
CREATE INDEX IF NOT EXISTS idx_sta_origin_status ON scamer_trusted_admins(origin_type, status, insurance_fund_vnd DESC);

-- 4. Extend scamer_warnings for external draft articles attribution & deduplication
ALTER TABLE scamer_warnings ADD COLUMN source_key TEXT NOT NULL DEFAULT 'SCAMER_OFFICIAL';
ALTER TABLE scamer_warnings ADD COLUMN source_url TEXT DEFAULT NULL;
CREATE INDEX IF NOT EXISTS idx_sw_source_url ON scamer_warnings(source_url);

-- 5. Masked Identifier Hints (prefix + suffix matching for masked sources like checkscam.com.vn)
CREATE TABLE IF NOT EXISTS scamer_masked_hints (
  id TEXT PRIMARY KEY,
  report_id TEXT NOT NULL,
  source_key TEXT NOT NULL,
  source_url TEXT DEFAULT NULL,
  id_type TEXT NOT NULL,
  bank_short_name TEXT DEFAULT NULL,
  prefix_val TEXT NOT NULL,
  suffix_val TEXT NOT NULL,
  masked_display TEXT NOT NULL,
  accused_hint TEXT DEFAULT NULL,
  amount_vnd INTEGER NOT NULL DEFAULT 0,
  source_verification TEXT NOT NULL DEFAULT 'SOURCE_VERIFIED',
  is_public INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(report_id, id_type, masked_display)
);

CREATE INDEX IF NOT EXISTS idx_smh_lookup ON scamer_masked_hints(is_public, id_type, prefix_val, suffix_val);
CREATE INDEX IF NOT EXISTS idx_smh_report ON scamer_masked_hints(report_id);

-- 6. Upgrade the 6 built-in sources with bilingual names, exact adapter types, and rich configs
UPDATE scamer_sources
SET display_name = 'Source: admin.vn',
    display_name_en = 'Source: admin.vn',
    adapter_type = 'BUILTIN_ADMIN_VN',
    sync_mode = 'AUTO_HTML',
    list_url = 'https://admin.vn/scams?page={page}',
    connector_config_json = '{"defaultStatus":"APPROVED","pagesPerRun":2,"maxBackfillPages":6,"syncGdvEnabled":true,"syncWarningsDraft":true}',
    is_builtin = 1,
    is_archived = 0
WHERE source_key = 'ADMIN_VN';

UPDATE scamer_sources
SET display_name = 'Source: adminvietnam.vn',
    display_name_en = 'Source: adminvietnam.vn',
    adapter_type = 'BUILTIN_ADMINVIETNAM',
    sync_mode = 'AUTO_JSON',
    list_url = 'https://adminvietnam.vn/api/content.php?action=bootstrap',
    connector_config_json = '{"defaultStatus":"APPROVED","gdvApiUrl":"https://adminvietnam.vn/api/gdv.php?action=list","syncGdvEnabled":true,"syncWarningsDraft":true}',
    is_builtin = 1,
    is_archived = 0
WHERE source_key = 'ADMINVIETNAM_VN';

UPDATE scamer_sources
SET display_name = 'Source: checkscam.com.vn',
    display_name_en = 'Source: checkscam.com.vn',
    adapter_type = 'BUILTIN_CHECKSCAM_COM_VN',
    sync_mode = 'AUTO_SITEMAP',
    list_url = 'https://checkscam.com.vn/canh-bao',
    connector_config_json = '{"defaultStatus":"APPROVED","includePendingAsUnverified":true,"syncWarningsDraft":true}',
    is_builtin = 1,
    is_archived = 0
WHERE source_key = 'CHECKSCAM_COM_VN';

UPDATE scamer_sources
SET display_name = 'Source: checkscam.vn',
    display_name_en = 'Source: checkscam.vn',
    adapter_type = 'IMPORT_ONLY',
    sync_mode = 'IMPORT_ONLY',
    list_url = 'https://checkscam.vn',
    connector_config_json = '{"defaultStatus":"APPROVED","wafProtected":true}',
    is_builtin = 1,
    is_archived = 0
WHERE source_key = 'CHECKSCAM_VN';

UPDATE scamer_sources
SET display_name = 'Scamer Community',
    display_name_en = 'Scamer Community',
    adapter_type = 'IMPORT_ONLY',
    sync_mode = 'IMPORT_ONLY',
    is_builtin = 1,
    is_archived = 0
WHERE source_key = 'SCAMER_COMMUNITY';

UPDATE scamer_sources
SET display_name = 'Official Advisory (NCSC)',
    display_name_en = 'Official Advisory (NCSC)',
    adapter_type = 'IMPORT_ONLY',
    sync_mode = 'IMPORT_ONLY',
    is_builtin = 1,
    is_archived = 0
WHERE source_key = 'OFFICIAL_IMPORT';

INSERT OR IGNORE INTO schema_migrations (id) VALUES ('0003_dynamic_crawl_sources');
