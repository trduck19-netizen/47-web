-- Migration 0082: AI Production Observability & Guardrails Wave 1 (Steps 2, 3, 7, 8)
-- Additive columns with safe defaults (100% backward compatible with existing ai_automation_logs rows)

ALTER TABLE ai_automation_logs ADD COLUMN trace_id TEXT DEFAULT NULL;
ALTER TABLE ai_automation_logs ADD COLUMN prompt_tokens INTEGER NOT NULL DEFAULT 0;
ALTER TABLE ai_automation_logs ADD COLUMN output_tokens INTEGER NOT NULL DEFAULT 0;
ALTER TABLE ai_automation_logs ADD COLUMN cached_tokens INTEGER NOT NULL DEFAULT 0;
ALTER TABLE ai_automation_logs ADD COLUMN total_tokens INTEGER NOT NULL DEFAULT 0;
ALTER TABLE ai_automation_logs ADD COLUMN input_snapshot TEXT DEFAULT NULL;
ALTER TABLE ai_automation_logs ADD COLUMN output_snapshot TEXT DEFAULT NULL;
ALTER TABLE ai_automation_logs ADD COLUMN guardrail_flags TEXT DEFAULT NULL;
ALTER TABLE ai_automation_logs ADD COLUMN http_status INTEGER NOT NULL DEFAULT 200;

CREATE INDEX IF NOT EXISTS idx_ai_logs_trace_id
  ON ai_automation_logs(trace_id);

INSERT OR IGNORE INTO schema_migrations (id) VALUES ('0082_ai_observability_and_guardrails_v1');
