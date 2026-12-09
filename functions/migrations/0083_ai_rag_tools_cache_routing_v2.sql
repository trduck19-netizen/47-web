-- Migration 0083: AI Production Wave 2 (Steps 4, 5, 9, 10)
-- Additive-only: RAG Knowledge Chunks table + 4 observability columns on ai_automation_logs
-- Fully backward-compatible with pre-0083 code and existing historical rows.

CREATE TABLE IF NOT EXISTS ai_knowledge_chunks (
  id TEXT PRIMARY KEY,
  source_doc TEXT NOT NULL,
  section_code TEXT NOT NULL DEFAULT '',
  canonical_path_vi TEXT NOT NULL,
  canonical_path_en TEXT NOT NULL,
  title_vi TEXT NOT NULL,
  title_en TEXT NOT NULL,
  content_vi TEXT NOT NULL,
  content_en TEXT NOT NULL,
  keywords_ascii TEXT NOT NULL DEFAULT '',
  priority INTEGER NOT NULL DEFAULT 50,
  is_active INTEGER NOT NULL DEFAULT 1,
  is_custom INTEGER NOT NULL DEFAULT 0,
  content_hash TEXT NOT NULL DEFAULT '',
  updated_by TEXT DEFAULT 'system',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_ai_kb_active_doc
  ON ai_knowledge_chunks(is_active, source_doc, priority DESC);

ALTER TABLE ai_automation_logs ADD COLUMN routing_tier TEXT DEFAULT NULL;
ALTER TABLE ai_automation_logs ADD COLUMN tools_used TEXT DEFAULT NULL;
ALTER TABLE ai_automation_logs ADD COLUMN rag_sources TEXT DEFAULT NULL;
ALTER TABLE ai_automation_logs ADD COLUMN cache_mode TEXT DEFAULT NULL;

CREATE INDEX IF NOT EXISTS idx_ai_logs_routing_tier
  ON ai_automation_logs(routing_tier, created_at DESC);

INSERT OR IGNORE INTO schema_migrations (id)
VALUES ('0083_ai_rag_tools_cache_routing_v2');
