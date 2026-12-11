-- ==============================================================================
-- FLOPSHOW — 023_curation_and_enrichment.sql
-- Adds persistent metadata enrichment checklist table so the 24/7 1-minute
-- worker never re-checks already enriched titles across restarts, and stores
-- rich extended TMDB details (countries, studios, writers, certification, etc.).
-- ==============================================================================

CREATE TABLE IF NOT EXISTS metadata_enrichment_checklist (
  content_id TEXT PRIMARY KEY,
  tmdb_id TEXT DEFAULT NULL,
  status TEXT NOT NULL DEFAULT 'checked',
  checked_at TEXT NOT NULL,
  notes TEXT DEFAULT NULL,
  extra_json TEXT DEFAULT NULL
);

CREATE INDEX IF NOT EXISTS idx_metadata_enrichment_status
  ON metadata_enrichment_checklist(status, checked_at);
