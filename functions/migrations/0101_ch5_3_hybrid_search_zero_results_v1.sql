-- Migration 0101: Chặng 5 Đợt 5.3 — Zero-Result Search Demand Stats (Hybrid Search @cf/baai/bge-m3 + Vectorize Optional Bindings)
-- Tuân thủ ISSUE-410 & Rule 15 ($0 optional bindings).

CREATE TABLE IF NOT EXISTS zero_result_search_stats (
  query_hash TEXT PRIMARY KEY,
  query_clean TEXT NOT NULL,
  category_hint TEXT DEFAULT NULL,
  hit_count INTEGER NOT NULL DEFAULT 1,
  last_searched_at TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_zrss_hits_recent
  ON zero_result_search_stats(hit_count DESC, last_searched_at DESC);

INSERT OR IGNORE INTO schema_migrations (id) VALUES ('0101_ch5_3_hybrid_search_zero_results_v1');
