-- Migration 0069: Scam Risk Warning System v1 (Dot 1)

CREATE TABLE IF NOT EXISTS schema_migrations (id TEXT PRIMARY KEY, executed_at TEXT DEFAULT (datetime('now')));

CREATE TABLE IF NOT EXISTS scam_identifier_reports (
  id TEXT PRIMARY KEY,
  id_hash TEXT NOT NULL,
  id_type TEXT NOT NULL,
  source TEXT NOT NULL,
  raw_preview TEXT DEFAULT NULL,
  bank_bin TEXT DEFAULT NULL,
  report_count INTEGER NOT NULL DEFAULT 1,
  severity TEXT NOT NULL DEFAULT 'COMMUNITY',
  is_official INTEGER NOT NULL DEFAULT 0,
  hash_version INTEGER NOT NULL DEFAULT 1,
  last_reported_at TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(id_hash, id_type, source)
);

CREATE INDEX IF NOT EXISTS idx_sir_hash_type ON scam_identifier_reports(id_hash, id_type);

CREATE INDEX IF NOT EXISTS idx_sir_source_reported ON scam_identifier_reports(source, last_reported_at DESC);

CREATE TABLE IF NOT EXISTS shop_identifier_links (
  id TEXT PRIMARY KEY,
  seller_id TEXT NOT NULL,
  id_hash TEXT NOT NULL,
  id_type TEXT NOT NULL,
  bank_bin TEXT DEFAULT NULL,
  masked_value TEXT DEFAULT NULL,
  link_source TEXT NOT NULL DEFAULT 'SELLER_PROFILE',
  hash_version INTEGER NOT NULL DEFAULT 1,
  is_active INTEGER NOT NULL DEFAULT 1,
  linked_at TEXT NOT NULL DEFAULT (datetime('now')),
  unlinked_at TEXT DEFAULT NULL
);

CREATE INDEX IF NOT EXISTS idx_sil_seller_active ON shop_identifier_links(seller_id, is_active);

CREATE INDEX IF NOT EXISTS idx_sil_hash_active ON shop_identifier_links(id_hash, id_type, is_active);

CREATE TABLE IF NOT EXISTS shop_risk_assessments (
  seller_id TEXT PRIMARY KEY,
  risk_score INTEGER NOT NULL DEFAULT 0,
  risk_tier TEXT NOT NULL DEFAULT 'SAFE',
  community_score INTEGER NOT NULL DEFAULT 0,
  internal_score INTEGER NOT NULL DEFAULT 0,
  official_flag INTEGER NOT NULL DEFAULT 0,
  internal_ban_flag INTEGER NOT NULL DEFAULT 0,
  hard_block_reason TEXT DEFAULT NULL,
  matched_signals_json TEXT DEFAULT NULL,
  computed_by TEXT NOT NULL DEFAULT 'REALTIME',
  hash_version INTEGER NOT NULL DEFAULT 1,
  assessed_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_sra_tier_assessed ON shop_risk_assessments(risk_tier, assessed_at DESC);

CREATE TABLE IF NOT EXISTS risk_admin_overrides (
  id TEXT PRIMARY KEY,
  seller_id TEXT NOT NULL DEFAULT '*',
  id_hash TEXT NOT NULL,
  id_type TEXT NOT NULL,
  action TEXT NOT NULL DEFAULT 'CLEARED',
  cleared_report_count INTEGER NOT NULL DEFAULT 0,
  note TEXT DEFAULT NULL,
  admin_id TEXT DEFAULT NULL,
  admin_name TEXT DEFAULT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(seller_id, id_hash, id_type)
);

CREATE INDEX IF NOT EXISTS idx_rao_hash_type ON risk_admin_overrides(id_hash, id_type, action);

CREATE TABLE IF NOT EXISTS risk_review_queue (
  id TEXT PRIMARY KEY,
  seller_id TEXT NOT NULL,
  risk_tier TEXT NOT NULL,
  risk_score INTEGER NOT NULL DEFAULT 0,
  hard_block_reason TEXT DEFAULT NULL,
  trigger_source TEXT NOT NULL DEFAULT 'REALTIME',
  id_hash TEXT DEFAULT NULL,
  id_type TEXT DEFAULT NULL,
  report_count_snapshot INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'PENDING',
  reviewer_id TEXT DEFAULT NULL,
  reviewer_name TEXT DEFAULT NULL,
  review_note TEXT DEFAULT NULL,
  reviewed_at TEXT DEFAULT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_rrq_status_created ON risk_review_queue(status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_rrq_seller_status ON risk_review_queue(seller_id, status);

CREATE TABLE IF NOT EXISTS order_risk_acknowledgements (
  id TEXT PRIMARY KEY,
  order_id TEXT DEFAULT NULL,
  parent_order_id TEXT DEFAULT NULL,
  buyer_member_id TEXT NOT NULL,
  seller_id TEXT NOT NULL,
  risk_tier TEXT NOT NULL,
  risk_score INTEGER NOT NULL DEFAULT 0,
  acknowledged_at TEXT NOT NULL DEFAULT (datetime('now')),
  ip_hash TEXT DEFAULT NULL
);

CREATE INDEX IF NOT EXISTS idx_ora_buyer_seller ON order_risk_acknowledgements(buyer_member_id, seller_id, acknowledged_at DESC);

CREATE TABLE IF NOT EXISTS risk_decision_logs (
  id TEXT PRIMARY KEY,
  seller_id TEXT DEFAULT NULL,
  actor_id TEXT DEFAULT NULL,
  actor_name TEXT DEFAULT NULL,
  event_type TEXT NOT NULL,
  previous_tier TEXT DEFAULT NULL,
  new_tier TEXT DEFAULT NULL,
  previous_score INTEGER DEFAULT NULL,
  new_score INTEGER DEFAULT NULL,
  hard_block_reason TEXT DEFAULT NULL,
  details_json TEXT DEFAULT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_rdl_seller_created ON risk_decision_logs(seller_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_rdl_event_created ON risk_decision_logs(event_type, created_at DESC);

CREATE TABLE IF NOT EXISTS scam_sync_state (
  source_key TEXT PRIMARY KEY,
  status TEXT NOT NULL DEFAULT 'IDLE',
  last_cursor TEXT DEFAULT NULL,
  last_run_at TEXT DEFAULT NULL,
  last_success_at TEXT DEFAULT NULL,
  last_cycle_date TEXT DEFAULT NULL,
  items_processed INTEGER NOT NULL DEFAULT 0,
  last_error TEXT DEFAULT NULL,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS bank_alias_map (
  alias TEXT PRIMARY KEY,
  bank_bin TEXT NOT NULL,
  bank_code TEXT NOT NULL,
  short_name TEXT NOT NULL,
  official_name TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_bam_bin ON bank_alias_map(bank_bin);

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('970415', '970415', 'ICB', 'VietinBank', 'Ngân hàng TMCP Công thương Việt Nam');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('icb', '970415', 'ICB', 'VietinBank', 'Ngân hàng TMCP Công thương Việt Nam');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('vietinbank', '970415', 'ICB', 'VietinBank', 'Ngân hàng TMCP Công thương Việt Nam');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('nganhangtmcpcongthuongvietnam', '970415', 'ICB', 'VietinBank', 'Ngân hàng TMCP Công thương Việt Nam');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('congthuongvietnam', '970415', 'ICB', 'VietinBank', 'Ngân hàng TMCP Công thương Việt Nam');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('ctg', '970415', 'ICB', 'VietinBank', 'Ngân hàng TMCP Công thương Việt Nam');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('970436', '970436', 'VCB', 'Vietcombank', 'Ngân hàng TMCP Ngoại Thương Việt Nam');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('vcb', '970436', 'VCB', 'Vietcombank', 'Ngân hàng TMCP Ngoại Thương Việt Nam');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('vietcombank', '970436', 'VCB', 'Vietcombank', 'Ngân hàng TMCP Ngoại Thương Việt Nam');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('nganhangtmcpngoaithuongvietnam', '970436', 'VCB', 'Vietcombank', 'Ngân hàng TMCP Ngoại Thương Việt Nam');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('ngoaithuong', '970436', 'VCB', 'Vietcombank', 'Ngân hàng TMCP Ngoại Thương Việt Nam');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('970418', '970418', 'BIDV', 'BIDV', 'Ngân hàng TMCP Đầu tư và Phát triển Việt Nam');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('bidv', '970418', 'BIDV', 'BIDV', 'Ngân hàng TMCP Đầu tư và Phát triển Việt Nam');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('nganhangtmcpdautuvaphattrienvietnam', '970418', 'BIDV', 'BIDV', 'Ngân hàng TMCP Đầu tư và Phát triển Việt Nam');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('dautuvaphattrienvietnam', '970418', 'BIDV', 'BIDV', 'Ngân hàng TMCP Đầu tư và Phát triển Việt Nam');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('dautuvaphattrien', '970418', 'BIDV', 'BIDV', 'Ngân hàng TMCP Đầu tư và Phát triển Việt Nam');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('970405', '970405', 'VBA', 'Agribank', 'Ngân hàng Nông nghiệp và Phát triển Nông thôn Việt Nam');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('vba', '970405', 'VBA', 'Agribank', 'Ngân hàng Nông nghiệp và Phát triển Nông thôn Việt Nam');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('agribank', '970405', 'VBA', 'Agribank', 'Ngân hàng Nông nghiệp và Phát triển Nông thôn Việt Nam');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('nganhangnongnghiepvaphattriennongthonvietnam', '970405', 'VBA', 'Agribank', 'Ngân hàng Nông nghiệp và Phát triển Nông thôn Việt Nam');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('nongnghiep', '970405', 'VBA', 'Agribank', 'Ngân hàng Nông nghiệp và Phát triển Nông thôn Việt Nam');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('970448', '970448', 'OCB', 'OCB', 'Ngân hàng TMCP Phương Đông');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('ocb', '970448', 'OCB', 'OCB', 'Ngân hàng TMCP Phương Đông');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('nganhangtmcpphuongdong', '970448', 'OCB', 'OCB', 'Ngân hàng TMCP Phương Đông');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('phuongdong', '970448', 'OCB', 'OCB', 'Ngân hàng TMCP Phương Đông');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('970422', '970422', 'MB', 'MBBank', 'Ngân hàng TMCP Quân đội');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('mb', '970422', 'MB', 'MBBank', 'Ngân hàng TMCP Quân đội');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('mbbank', '970422', 'MB', 'MBBank', 'Ngân hàng TMCP Quân đội');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('nganhangtmcpquandoi', '970422', 'MB', 'MBBank', 'Ngân hàng TMCP Quân đội');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('quandoi', '970422', 'MB', 'MBBank', 'Ngân hàng TMCP Quân đội');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('970407', '970407', 'TCB', 'Techcombank', 'Ngân hàng TMCP Kỹ thương Việt Nam');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('tcb', '970407', 'TCB', 'Techcombank', 'Ngân hàng TMCP Kỹ thương Việt Nam');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('techcombank', '970407', 'TCB', 'Techcombank', 'Ngân hàng TMCP Kỹ thương Việt Nam');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('nganhangtmcpkythuongvietnam', '970407', 'TCB', 'Techcombank', 'Ngân hàng TMCP Kỹ thương Việt Nam');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('kythuongvietnam', '970407', 'TCB', 'Techcombank', 'Ngân hàng TMCP Kỹ thương Việt Nam');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('kythuong', '970407', 'TCB', 'Techcombank', 'Ngân hàng TMCP Kỹ thương Việt Nam');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('970416', '970416', 'ACB', 'ACB', 'Ngân hàng TMCP Á Châu');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('acb', '970416', 'ACB', 'ACB', 'Ngân hàng TMCP Á Châu');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('nganhangtmcpachau', '970416', 'ACB', 'ACB', 'Ngân hàng TMCP Á Châu');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('achau', '970416', 'ACB', 'ACB', 'Ngân hàng TMCP Á Châu');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('970432', '970432', 'VPB', 'VPBank', 'Ngân hàng TMCP Việt Nam Thịnh Vượng');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('vpb', '970432', 'VPB', 'VPBank', 'Ngân hàng TMCP Việt Nam Thịnh Vượng');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('vpbank', '970432', 'VPB', 'VPBank', 'Ngân hàng TMCP Việt Nam Thịnh Vượng');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('nganhangtmcpvietnamthinhvuong', '970432', 'VPB', 'VPBank', 'Ngân hàng TMCP Việt Nam Thịnh Vượng');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('vietnamthinhvuong', '970432', 'VPB', 'VPBank', 'Ngân hàng TMCP Việt Nam Thịnh Vượng');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('thinhvuong', '970432', 'VPB', 'VPBank', 'Ngân hàng TMCP Việt Nam Thịnh Vượng');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('970423', '970423', 'TPB', 'TPBank', 'Ngân hàng TMCP Tiên Phong');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('tpb', '970423', 'TPB', 'TPBank', 'Ngân hàng TMCP Tiên Phong');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('tpbank', '970423', 'TPB', 'TPBank', 'Ngân hàng TMCP Tiên Phong');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('nganhangtmcptienphong', '970423', 'TPB', 'TPBank', 'Ngân hàng TMCP Tiên Phong');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('tienphong', '970423', 'TPB', 'TPBank', 'Ngân hàng TMCP Tiên Phong');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('970403', '970403', 'STB', 'Sacombank', 'Ngân hàng TMCP Sài Gòn Tài Lộc');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('stb', '970403', 'STB', 'Sacombank', 'Ngân hàng TMCP Sài Gòn Tài Lộc');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('sacombank', '970403', 'STB', 'Sacombank', 'Ngân hàng TMCP Sài Gòn Tài Lộc');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('nganhangtmcpsaigontailoc', '970403', 'STB', 'Sacombank', 'Ngân hàng TMCP Sài Gòn Tài Lộc');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('saigontailoc', '970403', 'STB', 'Sacombank', 'Ngân hàng TMCP Sài Gòn Tài Lộc');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('970437', '970437', 'HDB', 'HDBank', 'Ngân hàng TMCP Phát triển Thành phố Hồ Chí Minh');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('hdb', '970437', 'HDB', 'HDBank', 'Ngân hàng TMCP Phát triển Thành phố Hồ Chí Minh');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('hdbank', '970437', 'HDB', 'HDBank', 'Ngân hàng TMCP Phát triển Thành phố Hồ Chí Minh');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('nganhangtmcpphattrienthanhphohochiminh', '970437', 'HDB', 'HDBank', 'Ngân hàng TMCP Phát triển Thành phố Hồ Chí Minh');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('phattrienthanhphohochiminh', '970437', 'HDB', 'HDBank', 'Ngân hàng TMCP Phát triển Thành phố Hồ Chí Minh');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('970454', '970454', 'VCCB', 'VietCapitalBank', 'Ngân hàng TMCP Bản Việt');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('vccb', '970454', 'VCCB', 'VietCapitalBank', 'Ngân hàng TMCP Bản Việt');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('vietcapitalbank', '970454', 'VCCB', 'VietCapitalBank', 'Ngân hàng TMCP Bản Việt');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('nganhangtmcpbanviet', '970454', 'VCCB', 'VietCapitalBank', 'Ngân hàng TMCP Bản Việt');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('970429', '970429', 'SCB', 'SCB', 'Ngân hàng TMCP Sài Gòn');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('scb', '970429', 'SCB', 'SCB', 'Ngân hàng TMCP Sài Gòn');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('nganhangtmcpsaigon', '970429', 'SCB', 'SCB', 'Ngân hàng TMCP Sài Gòn');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('saigon', '970429', 'SCB', 'SCB', 'Ngân hàng TMCP Sài Gòn');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('970441', '970441', 'VIB', 'VIB', 'Ngân hàng TMCP Quốc tế Việt Nam');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('vib', '970441', 'VIB', 'VIB', 'Ngân hàng TMCP Quốc tế Việt Nam');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('nganhangtmcpquoctevietnam', '970441', 'VIB', 'VIB', 'Ngân hàng TMCP Quốc tế Việt Nam');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('970443', '970443', 'SHB', 'SHB', 'Ngân hàng TMCP Sài Gòn - Hà Nội');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('shb', '970443', 'SHB', 'SHB', 'Ngân hàng TMCP Sài Gòn - Hà Nội');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('nganhangtmcpsaigonhanoi', '970443', 'SHB', 'SHB', 'Ngân hàng TMCP Sài Gòn - Hà Nội');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('saigonhanoi', '970443', 'SHB', 'SHB', 'Ngân hàng TMCP Sài Gòn - Hà Nội');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('970431', '970431', 'EIB', 'Eximbank', 'Ngân hàng TMCP Xuất Nhập khẩu Việt Nam');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('eib', '970431', 'EIB', 'Eximbank', 'Ngân hàng TMCP Xuất Nhập khẩu Việt Nam');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('eximbank', '970431', 'EIB', 'Eximbank', 'Ngân hàng TMCP Xuất Nhập khẩu Việt Nam');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('nganhangtmcpxuatnhapkhauvietnam', '970431', 'EIB', 'Eximbank', 'Ngân hàng TMCP Xuất Nhập khẩu Việt Nam');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('xuatnhapkhauvietnam', '970431', 'EIB', 'Eximbank', 'Ngân hàng TMCP Xuất Nhập khẩu Việt Nam');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('970426', '970426', 'MSB', 'MSB', 'Ngân hàng TMCP Hàng Hải');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('msb', '970426', 'MSB', 'MSB', 'Ngân hàng TMCP Hàng Hải');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('nganhangtmcphanghai', '970426', 'MSB', 'MSB', 'Ngân hàng TMCP Hàng Hải');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('hanghai', '970426', 'MSB', 'MSB', 'Ngân hàng TMCP Hàng Hải');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('546034', '546034', 'CAKE', 'CAKE', 'TMCP Việt Nam Thịnh Vượng - Ngân hàng số CAKE by VPBank');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('cake', '546034', 'CAKE', 'CAKE', 'TMCP Việt Nam Thịnh Vượng - Ngân hàng số CAKE by VPBank');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('tmcpvietnamthinhvuongnganhangsocakebyvpbank', '546034', 'CAKE', 'CAKE', 'TMCP Việt Nam Thịnh Vượng - Ngân hàng số CAKE by VPBank');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('546035', '546035', 'Ubank', 'Ubank', 'TMCP Việt Nam Thịnh Vượng - Ngân hàng số Ubank by VPBank');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('ubank', '546035', 'Ubank', 'Ubank', 'TMCP Việt Nam Thịnh Vượng - Ngân hàng số Ubank by VPBank');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('tmcpvietnamthinhvuongnganhangsoubankbyvpbank', '546035', 'Ubank', 'Ubank', 'TMCP Việt Nam Thịnh Vượng - Ngân hàng số Ubank by VPBank');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('963388', '963388', 'TIMO', 'Timo', 'Ngân hàng số Timo by Ban Viet Bank (Timo by Ban Viet Bank)');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('timo', '963388', 'TIMO', 'Timo', 'Ngân hàng số Timo by Ban Viet Bank (Timo by Ban Viet Bank)');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('nganhangsotimobybanvietbanktimobybanvietbank', '963388', 'TIMO', 'Timo', 'Ngân hàng số Timo by Ban Viet Bank (Timo by Ban Viet Bank)');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('sotimobybanvietbanktimobybanvietbank', '963388', 'TIMO', 'Timo', 'Ngân hàng số Timo by Ban Viet Bank (Timo by Ban Viet Bank)');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('971005', '971005', 'VTLMONEY', 'ViettelMoney', 'Tổng Công ty Dịch vụ số Viettel - Chi nhánh tập đoàn công nghiệp viễn thông Quân Đội');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('vtlmoney', '971005', 'VTLMONEY', 'ViettelMoney', 'Tổng Công ty Dịch vụ số Viettel - Chi nhánh tập đoàn công nghiệp viễn thông Quân Đội');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('viettelmoney', '971005', 'VTLMONEY', 'ViettelMoney', 'Tổng Công ty Dịch vụ số Viettel - Chi nhánh tập đoàn công nghiệp viễn thông Quân Đội');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('tongcongtydichvusoviettelchinhanhtapdoancongnghiepvienthongquandoi', '971005', 'VTLMONEY', 'ViettelMoney', 'Tổng Công ty Dịch vụ số Viettel - Chi nhánh tập đoàn công nghiệp viễn thông Quân Đội');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('971011', '971011', 'VNPTMONEY', 'VNPTMoney', 'Trung tâm dịch vụ tài chính số VNPT- Chi nhánh Tổng công ty truyền thông (VNPT Fintech)');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('vnptmoney', '971011', 'VNPTMONEY', 'VNPTMoney', 'Trung tâm dịch vụ tài chính số VNPT- Chi nhánh Tổng công ty truyền thông (VNPT Fintech)');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('trungtamdichvutaichinhsovnptchinhanhtongcongtytruyenthongvnptfintech', '971011', 'VNPTMONEY', 'VNPTMoney', 'Trung tâm dịch vụ tài chính số VNPT- Chi nhánh Tổng công ty truyền thông (VNPT Fintech)');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('970400', '970400', 'SGICB', 'SaigonBank', 'Ngân hàng TMCP Sài Gòn Công Thương');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('sgicb', '970400', 'SGICB', 'SaigonBank', 'Ngân hàng TMCP Sài Gòn Công Thương');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('saigonbank', '970400', 'SGICB', 'SaigonBank', 'Ngân hàng TMCP Sài Gòn Công Thương');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('nganhangtmcpsaigoncongthuong', '970400', 'SGICB', 'SaigonBank', 'Ngân hàng TMCP Sài Gòn Công Thương');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('saigoncongthuong', '970400', 'SGICB', 'SaigonBank', 'Ngân hàng TMCP Sài Gòn Công Thương');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('970409', '970409', 'BAB', 'BacABank', 'Ngân hàng TMCP Bắc Á');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('bab', '970409', 'BAB', 'BacABank', 'Ngân hàng TMCP Bắc Á');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('bacabank', '970409', 'BAB', 'BacABank', 'Ngân hàng TMCP Bắc Á');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('nganhangtmcpbaca', '970409', 'BAB', 'BacABank', 'Ngân hàng TMCP Bắc Á');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('baca', '970409', 'BAB', 'BacABank', 'Ngân hàng TMCP Bắc Á');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('971133', '971133', 'PVDB', 'PVcomBank Pay', 'Ngân hàng số PVcomBank');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('pvdb', '971133', 'PVDB', 'PVcomBank Pay', 'Ngân hàng số PVcomBank');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('pvcombankpay', '971133', 'PVDB', 'PVcomBank Pay', 'Ngân hàng số PVcomBank');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('nganhangsopvcombank', '971133', 'PVDB', 'PVcomBank Pay', 'Ngân hàng số PVcomBank');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('sopvcombank', '971133', 'PVDB', 'PVcomBank Pay', 'Ngân hàng số PVcomBank');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('971025', '971025', 'momo', 'MoMo', 'CTCP Dịch Vụ Di Động Trực Tuyến');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('momo', '971025', 'momo', 'MoMo', 'CTCP Dịch Vụ Di Động Trực Tuyến');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('ctcpdichvudidongtructuyen', '971025', 'momo', 'MoMo', 'CTCP Dịch Vụ Di Động Trực Tuyến');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('970412', '970412', 'PVCB', 'PVcomBank', 'Ngân hàng TMCP Đại Chúng Việt Nam');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('pvcb', '970412', 'PVCB', 'PVcomBank', 'Ngân hàng TMCP Đại Chúng Việt Nam');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('pvcombank', '970412', 'PVCB', 'PVcomBank', 'Ngân hàng TMCP Đại Chúng Việt Nam');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('nganhangtmcpdaichungvietnam', '970412', 'PVCB', 'PVcomBank', 'Ngân hàng TMCP Đại Chúng Việt Nam');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('970414', '970414', 'MBV', 'MBV', 'Ngân hàng TNHH MTV Việt Nam Hiện Đại');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('mbv', '970414', 'MBV', 'MBV', 'Ngân hàng TNHH MTV Việt Nam Hiện Đại');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('nganhangtnhhmtvvietnamhiendai', '970414', 'MBV', 'MBV', 'Ngân hàng TNHH MTV Việt Nam Hiện Đại');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('vietnamhiendai', '970414', 'MBV', 'MBV', 'Ngân hàng TNHH MTV Việt Nam Hiện Đại');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('970419', '970419', 'NCB', 'NCB', 'Ngân hàng TMCP Quốc Dân');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('ncb', '970419', 'NCB', 'NCB', 'Ngân hàng TMCP Quốc Dân');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('nganhangtmcpquocdan', '970419', 'NCB', 'NCB', 'Ngân hàng TMCP Quốc Dân');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('quocdan', '970419', 'NCB', 'NCB', 'Ngân hàng TMCP Quốc Dân');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('970424', '970424', 'SHBVN', 'ShinhanBank', 'Ngân hàng TNHH MTV Shinhan Việt Nam');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('shbvn', '970424', 'SHBVN', 'ShinhanBank', 'Ngân hàng TNHH MTV Shinhan Việt Nam');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('shinhanbank', '970424', 'SHBVN', 'ShinhanBank', 'Ngân hàng TNHH MTV Shinhan Việt Nam');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('nganhangtnhhmtvshinhanvietnam', '970424', 'SHBVN', 'ShinhanBank', 'Ngân hàng TNHH MTV Shinhan Việt Nam');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('shinhanvietnam', '970424', 'SHBVN', 'ShinhanBank', 'Ngân hàng TNHH MTV Shinhan Việt Nam');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('970425', '970425', 'ABB', 'ABBANK', 'Ngân hàng TMCP An Bình');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('abb', '970425', 'ABB', 'ABBANK', 'Ngân hàng TMCP An Bình');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('abbank', '970425', 'ABB', 'ABBANK', 'Ngân hàng TMCP An Bình');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('nganhangtmcpanbinh', '970425', 'ABB', 'ABBANK', 'Ngân hàng TMCP An Bình');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('anbinh', '970425', 'ABB', 'ABBANK', 'Ngân hàng TMCP An Bình');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('970427', '970427', 'VAB', 'VietABank', 'Ngân hàng TMCP Việt Á');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('vab', '970427', 'VAB', 'VietABank', 'Ngân hàng TMCP Việt Á');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('vietabank', '970427', 'VAB', 'VietABank', 'Ngân hàng TMCP Việt Á');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('nganhangtmcpvieta', '970427', 'VAB', 'VietABank', 'Ngân hàng TMCP Việt Á');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('vieta', '970427', 'VAB', 'VietABank', 'Ngân hàng TMCP Việt Á');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('970428', '970428', 'NAB', 'NamABank', 'Ngân hàng TMCP Nam Á');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('nab', '970428', 'NAB', 'NamABank', 'Ngân hàng TMCP Nam Á');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('namabank', '970428', 'NAB', 'NamABank', 'Ngân hàng TMCP Nam Á');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('nganhangtmcpnama', '970428', 'NAB', 'NamABank', 'Ngân hàng TMCP Nam Á');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('nama', '970428', 'NAB', 'NamABank', 'Ngân hàng TMCP Nam Á');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('970430', '970430', 'PGB', 'PGBank', 'Ngân hàng TMCP Thịnh vượng và Phát triển');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('pgb', '970430', 'PGB', 'PGBank', 'Ngân hàng TMCP Thịnh vượng và Phát triển');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('pgbank', '970430', 'PGB', 'PGBank', 'Ngân hàng TMCP Thịnh vượng và Phát triển');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('nganhangtmcpthinhvuongvaphattrien', '970430', 'PGB', 'PGBank', 'Ngân hàng TMCP Thịnh vượng và Phát triển');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('thinhvuongvaphattrien', '970430', 'PGB', 'PGBank', 'Ngân hàng TMCP Thịnh vượng và Phát triển');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('970433', '970433', 'VIETBANK', 'VietBank', 'Ngân hàng TMCP Việt Nam Thương Tín');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('vietbank', '970433', 'VIETBANK', 'VietBank', 'Ngân hàng TMCP Việt Nam Thương Tín');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('nganhangtmcpvietnamthuongtin', '970433', 'VIETBANK', 'VietBank', 'Ngân hàng TMCP Việt Nam Thương Tín');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('vietnamthuongtin', '970433', 'VIETBANK', 'VietBank', 'Ngân hàng TMCP Việt Nam Thương Tín');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('970438', '970438', 'BVB', 'BaoVietBank', 'Ngân hàng TMCP Bảo Việt');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('bvb', '970438', 'BVB', 'BaoVietBank', 'Ngân hàng TMCP Bảo Việt');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('baovietbank', '970438', 'BVB', 'BaoVietBank', 'Ngân hàng TMCP Bảo Việt');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('nganhangtmcpbaoviet', '970438', 'BVB', 'BaoVietBank', 'Ngân hàng TMCP Bảo Việt');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('baoviet', '970438', 'BVB', 'BaoVietBank', 'Ngân hàng TMCP Bảo Việt');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('970440', '970440', 'SEAB', 'SeABank', 'Ngân hàng TMCP Đông Nam Á');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('seab', '970440', 'SEAB', 'SeABank', 'Ngân hàng TMCP Đông Nam Á');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('seabank', '970440', 'SEAB', 'SeABank', 'Ngân hàng TMCP Đông Nam Á');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('nganhangtmcpdongnama', '970440', 'SEAB', 'SeABank', 'Ngân hàng TMCP Đông Nam Á');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('970446', '970446', 'COOPBANK', 'COOPBANK', 'Ngân hàng Hợp tác xã Việt Nam');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('coopbank', '970446', 'COOPBANK', 'COOPBANK', 'Ngân hàng Hợp tác xã Việt Nam');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('nganhanghoptacxavietnam', '970446', 'COOPBANK', 'COOPBANK', 'Ngân hàng Hợp tác xã Việt Nam');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('hoptacxavietnam', '970446', 'COOPBANK', 'COOPBANK', 'Ngân hàng Hợp tác xã Việt Nam');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('970449', '970449', 'LPB', 'LPBank', 'Ngân hàng TMCP Lộc Phát Việt Nam');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('lpb', '970449', 'LPB', 'LPBank', 'Ngân hàng TMCP Lộc Phát Việt Nam');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('lpbank', '970449', 'LPB', 'LPBank', 'Ngân hàng TMCP Lộc Phát Việt Nam');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('nganhangtmcplocphatvietnam', '970449', 'LPB', 'LPBank', 'Ngân hàng TMCP Lộc Phát Việt Nam');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('locphatvietnam', '970449', 'LPB', 'LPBank', 'Ngân hàng TMCP Lộc Phát Việt Nam');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('970452', '970452', 'KLB', 'KienLongBank', 'Ngân hàng TMCP Kiên Long');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('klb', '970452', 'KLB', 'KienLongBank', 'Ngân hàng TMCP Kiên Long');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('kienlongbank', '970452', 'KLB', 'KienLongBank', 'Ngân hàng TMCP Kiên Long');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('nganhangtmcpkienlong', '970452', 'KLB', 'KienLongBank', 'Ngân hàng TMCP Kiên Long');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('kienlong', '970452', 'KLB', 'KienLongBank', 'Ngân hàng TMCP Kiên Long');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('668888', '668888', 'KBank', 'KBank', 'Ngân hàng Đại chúng TNHH Kasikornbank');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('kbank', '668888', 'KBank', 'KBank', 'Ngân hàng Đại chúng TNHH Kasikornbank');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('nganhangdaichungtnhhkasikornbank', '668888', 'KBank', 'KBank', 'Ngân hàng Đại chúng TNHH Kasikornbank');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('daichungtnhhkasikornbank', '668888', 'KBank', 'KBank', 'Ngân hàng Đại chúng TNHH Kasikornbank');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('970466', '970466', 'KEBHANAHCM', 'KEBHanaHCM', 'Ngân hàng KEB Hana – Chi nhánh Thành phố Hồ Chí Minh');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('kebhanahcm', '970466', 'KEBHANAHCM', 'KEBHanaHCM', 'Ngân hàng KEB Hana – Chi nhánh Thành phố Hồ Chí Minh');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('nganhangkebhanachinhanhthanhphohochiminh', '970466', 'KEBHANAHCM', 'KEBHanaHCM', 'Ngân hàng KEB Hana – Chi nhánh Thành phố Hồ Chí Minh');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('kebhanachinhanhthanhphohochiminh', '970466', 'KEBHANAHCM', 'KEBHanaHCM', 'Ngân hàng KEB Hana – Chi nhánh Thành phố Hồ Chí Minh');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('970467', '970467', 'KEBHANAHN', 'KEBHANAHN', 'Ngân hàng KEB Hana – Chi nhánh Hà Nội');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('kebhanahn', '970467', 'KEBHANAHN', 'KEBHANAHN', 'Ngân hàng KEB Hana – Chi nhánh Hà Nội');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('nganhangkebhanachinhanhhanoi', '970467', 'KEBHANAHN', 'KEBHANAHN', 'Ngân hàng KEB Hana – Chi nhánh Hà Nội');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('kebhanachinhanhhanoi', '970467', 'KEBHANAHN', 'KEBHANAHN', 'Ngân hàng KEB Hana – Chi nhánh Hà Nội');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('977777', '977777', 'MAFC', 'MAFC', 'Công ty Tài chính TNHH MTV Mirae Asset (Việt Nam) ');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('mafc', '977777', 'MAFC', 'MAFC', 'Công ty Tài chính TNHH MTV Mirae Asset (Việt Nam) ');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('congtytaichinhtnhhmtvmiraeassetvietnam', '977777', 'MAFC', 'MAFC', 'Công ty Tài chính TNHH MTV Mirae Asset (Việt Nam) ');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('999888', '999888', 'VBSP', 'VBSP', 'Ngân hàng Chính sách Xã hội');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('vbsp', '999888', 'VBSP', 'VBSP', 'Ngân hàng Chính sách Xã hội');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('nganhangchinhsachxahoi', '999888', 'VBSP', 'VBSP', 'Ngân hàng Chính sách Xã hội');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('xahoi', '999888', 'VBSP', 'VBSP', 'Ngân hàng Chính sách Xã hội');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('963668', '963668', 'BNP HN', 'BNP HN', 'Ngân hàng BNP Paribas – Chi nhánh Hà Nội');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('bnphn', '963668', 'BNP HN', 'BNP HN', 'Ngân hàng BNP Paribas – Chi nhánh Hà Nội');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('nganhangbnpparibaschinhanhhanoi', '963668', 'BNP HN', 'BNP HN', 'Ngân hàng BNP Paribas – Chi nhánh Hà Nội');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('bnpparibaschinhanhhanoi', '963668', 'BNP HN', 'BNP HN', 'Ngân hàng BNP Paribas – Chi nhánh Hà Nội');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('555666', '555666', 'BIDC', 'BIDC', 'Ngân hàng Đầu Tư Và Phát Triển Campuchia - Chi nhánh Hà Nội');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('bidc', '555666', 'BIDC', 'BIDC', 'Ngân hàng Đầu Tư Và Phát Triển Campuchia - Chi nhánh Hà Nội');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('nganhangdautuvaphattriencampuchiachinhanhhanoi', '555666', 'BIDC', 'BIDC', 'Ngân hàng Đầu Tư Và Phát Triển Campuchia - Chi nhánh Hà Nội');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('dautuvaphattriencampuchiachinhanhhanoi', '555666', 'BIDC', 'BIDC', 'Ngân hàng Đầu Tư Và Phát Triển Campuchia - Chi nhánh Hà Nội');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('963666', '963666', 'BNP HCM', 'BNP HCM', 'Ngân hàng BNP Paribas – Chi nhánh Thành phố Hồ Chí Minh');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('bnphcm', '963666', 'BNP HCM', 'BNP HCM', 'Ngân hàng BNP Paribas – Chi nhánh Thành phố Hồ Chí Minh');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('nganhangbnpparibaschinhanhthanhphohochiminh', '963666', 'BNP HCM', 'BNP HCM', 'Ngân hàng BNP Paribas – Chi nhánh Thành phố Hồ Chí Minh');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('bnpparibaschinhanhthanhphohochiminh', '963666', 'BNP HCM', 'BNP HCM', 'Ngân hàng BNP Paribas – Chi nhánh Thành phố Hồ Chí Minh');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('971101', '971101', 'ZALOPAY', 'ZaloPay', 'Ví điện tử ZaloPay');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('zalopay', '971101', 'ZALOPAY', 'ZaloPay', 'Ví điện tử ZaloPay');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('vidientuzalopay', '971101', 'ZALOPAY', 'ZaloPay', 'Ví điện tử ZaloPay');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('963688', '963688', 'BOCHK', 'BOCHK', 'Ngân hàng Bank of China (Hong Kong) Limited – Chi nhánh Hồ Chí Minh');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('bochk', '963688', 'BOCHK', 'BOCHK', 'Ngân hàng Bank of China (Hong Kong) Limited – Chi nhánh Hồ Chí Minh');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('nganhangbankofchinahongkonglimitedchinhanhhochiminh', '963688', 'BOCHK', 'BOCHK', 'Ngân hàng Bank of China (Hong Kong) Limited – Chi nhánh Hồ Chí Minh');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('bankofchinahongkonglimitedchinhanhhochiminh', '963688', 'BOCHK', 'BOCHK', 'Ngân hàng Bank of China (Hong Kong) Limited – Chi nhánh Hồ Chí Minh');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('970465', '970465', 'BSP', 'BSP', 'Ngân hàng SinoPac - Chi nhánh Thành phố Hồ Chí Minh');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('bsp', '970465', 'BSP', 'BSP', 'Ngân hàng SinoPac - Chi nhánh Thành phố Hồ Chí Minh');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('nganhangsinopacchinhanhthanhphohochiminh', '970465', 'BSP', 'BSP', 'Ngân hàng SinoPac - Chi nhánh Thành phố Hồ Chí Minh');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('sinopacchinhanhthanhphohochiminh', '970465', 'BSP', 'BSP', 'Ngân hàng SinoPac - Chi nhánh Thành phố Hồ Chí Minh');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('168999', '168999', 'CUBHCM', 'CUBHCM', 'Ngân hàng Cathay United Bank – Chi nhánh Hồ Chí Minh');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('cubhcm', '168999', 'CUBHCM', 'CUBHCM', 'Ngân hàng Cathay United Bank – Chi nhánh Hồ Chí Minh');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('nganhangcathayunitedbankchinhanhhochiminh', '168999', 'CUBHCM', 'CUBHCM', 'Ngân hàng Cathay United Bank – Chi nhánh Hồ Chí Minh');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('cathayunitedbankchinhanhhochiminh', '168999', 'CUBHCM', 'CUBHCM', 'Ngân hàng Cathay United Bank – Chi nhánh Hồ Chí Minh');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('963686', '963686', 'ESUN', 'ESUN', 'Ngân hàng Thương mại TNHH E.SUN – Chi nhánh Đồng Nai (ESUNBANK)');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('esun', '963686', 'ESUN', 'ESUN', 'Ngân hàng Thương mại TNHH E.SUN – Chi nhánh Đồng Nai (ESUNBANK)');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('nganhangthuongmaitnhhesunchinhanhdongnaiesunbank', '963686', 'ESUN', 'ESUN', 'Ngân hàng Thương mại TNHH E.SUN – Chi nhánh Đồng Nai (ESUNBANK)');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('thuongmaitnhhesunchinhanhdongnaiesunbank', '963686', 'ESUN', 'ESUN', 'Ngân hàng Thương mại TNHH E.SUN – Chi nhánh Đồng Nai (ESUNBANK)');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('963669', '963669', 'ICBC', 'ICBC', 'Ngân hàng Công thương Trung Quốc – Chi nhánh thành phố Hà Nội');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('icbc', '963669', 'ICBC', 'ICBC', 'Ngân hàng Công thương Trung Quốc – Chi nhánh thành phố Hà Nội');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('nganhangcongthuongtrungquocchinhanhthanhphohanoi', '963669', 'ICBC', 'ICBC', 'Ngân hàng Công thương Trung Quốc – Chi nhánh thành phố Hà Nội');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('congthuongtrungquocchinhanhthanhphohanoi', '963669', 'ICBC', 'ICBC', 'Ngân hàng Công thương Trung Quốc – Chi nhánh thành phố Hà Nội');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('971032', '971032', 'MVAS', 'MVAS', 'Trung tâm Dịch vụ số Mobifone – Chi nhánh Tổng Công ty viễn thông Mobifone');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('mvas', '971032', 'MVAS', 'MVAS', 'Trung tâm Dịch vụ số Mobifone – Chi nhánh Tổng Công ty viễn thông Mobifone');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('trungtamdichvusomobifonechinhanhtongcongtyvienthongmobifone', '971032', 'MVAS', 'MVAS', 'Trung tâm Dịch vụ số Mobifone – Chi nhánh Tổng Công ty viễn thông Mobifone');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('963326', '963326', 'TNEX', 'TNEX', 'TNEX by MSB');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('tnex', '963326', 'TNEX', 'TNEX', 'TNEX by MSB');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('tnexbymsb', '963326', 'TNEX', 'TNEX', 'TNEX by MSB');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('458761', '458761', 'HSBC', 'HSBC', 'Ngân hàng TNHH MTV HSBC (Việt Nam)');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('hsbc', '458761', 'HSBC', 'HSBC', 'Ngân hàng TNHH MTV HSBC (Việt Nam)');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('nganhangtnhhmtvhsbcvietnam', '458761', 'HSBC', 'HSBC', 'Ngân hàng TNHH MTV HSBC (Việt Nam)');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('hsbcvietnam', '458761', 'HSBC', 'HSBC', 'Ngân hàng TNHH MTV HSBC (Việt Nam)');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('970442', '970442', 'HLBVN', 'HongLeong', 'Ngân hàng TNHH MTV Hong Leong Việt Nam');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('hlbvn', '970442', 'HLBVN', 'HongLeong', 'Ngân hàng TNHH MTV Hong Leong Việt Nam');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('hongleong', '970442', 'HLBVN', 'HongLeong', 'Ngân hàng TNHH MTV Hong Leong Việt Nam');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('nganhangtnhhmtvhongleongvietnam', '970442', 'HLBVN', 'HongLeong', 'Ngân hàng TNHH MTV Hong Leong Việt Nam');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('hongleongvietnam', '970442', 'HLBVN', 'HongLeong', 'Ngân hàng TNHH MTV Hong Leong Việt Nam');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('970455', '970455', 'IBK - HN', 'IBKHN', 'Ngân hàng Công nghiệp Hàn Quốc - Chi nhánh Hà Nội');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('ibkhn', '970455', 'IBK - HN', 'IBKHN', 'Ngân hàng Công nghiệp Hàn Quốc - Chi nhánh Hà Nội');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('nganhangcongnghiephanquocchinhanhhanoi', '970455', 'IBK - HN', 'IBKHN', 'Ngân hàng Công nghiệp Hàn Quốc - Chi nhánh Hà Nội');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('970456', '970456', 'IBK - HCM', 'IBKHCM', 'Ngân hàng Công nghiệp Hàn Quốc - Chi nhánh TP. Hồ Chí Minh');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('ibkhcm', '970456', 'IBK - HCM', 'IBKHCM', 'Ngân hàng Công nghiệp Hàn Quốc - Chi nhánh TP. Hồ Chí Minh');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('nganhangcongnghiephanquocchinhanhtphochiminh', '970456', 'IBK - HCM', 'IBKHCM', 'Ngân hàng Công nghiệp Hàn Quốc - Chi nhánh TP. Hồ Chí Minh');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('970434', '970434', 'IVB', 'IndovinaBank', 'Ngân hàng TNHH Indovina');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('ivb', '970434', 'IVB', 'IndovinaBank', 'Ngân hàng TNHH Indovina');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('indovinabank', '970434', 'IVB', 'IndovinaBank', 'Ngân hàng TNHH Indovina');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('nganhangtnhhindovina', '970434', 'IVB', 'IndovinaBank', 'Ngân hàng TNHH Indovina');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('tnhhindovina', '970434', 'IVB', 'IndovinaBank', 'Ngân hàng TNHH Indovina');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('970406', '970406', 'Vikki', 'Vikki', 'Ngân hàng TNHH Một thành viên số Vikki');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('vikki', '970406', 'Vikki', 'Vikki', 'Ngân hàng TNHH Một thành viên số Vikki');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('nganhangtnhhmotthanhviensovikki', '970406', 'Vikki', 'Vikki', 'Ngân hàng TNHH Một thành viên số Vikki');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('tnhhmotthanhviensovikki', '970406', 'Vikki', 'Vikki', 'Ngân hàng TNHH Một thành viên số Vikki');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('801011', '801011', 'NHB HN', 'Nonghyup', 'Ngân hàng Nonghyup - Chi nhánh Hà Nội');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('nhbhn', '801011', 'NHB HN', 'Nonghyup', 'Ngân hàng Nonghyup - Chi nhánh Hà Nội');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('nonghyup', '801011', 'NHB HN', 'Nonghyup', 'Ngân hàng Nonghyup - Chi nhánh Hà Nội');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('nganhangnonghyupchinhanhhanoi', '801011', 'NHB HN', 'Nonghyup', 'Ngân hàng Nonghyup - Chi nhánh Hà Nội');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('nonghyupchinhanhhanoi', '801011', 'NHB HN', 'Nonghyup', 'Ngân hàng Nonghyup - Chi nhánh Hà Nội');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('796500', '796500', 'DBS', 'DBSBank', 'DBS Bank Ltd - Chi nhánh Thành phố Hồ Chí Minh');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('dbs', '796500', 'DBS', 'DBSBank', 'DBS Bank Ltd - Chi nhánh Thành phố Hồ Chí Minh');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('dbsbank', '796500', 'DBS', 'DBSBank', 'DBS Bank Ltd - Chi nhánh Thành phố Hồ Chí Minh');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('dbsbankltdchinhanhthanhphohochiminh', '796500', 'DBS', 'DBSBank', 'DBS Bank Ltd - Chi nhánh Thành phố Hồ Chí Minh');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('970439', '970439', 'PBVN', 'PublicBank', 'Ngân hàng TNHH MTV Public Việt Nam');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('pbvn', '970439', 'PBVN', 'PublicBank', 'Ngân hàng TNHH MTV Public Việt Nam');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('publicbank', '970439', 'PBVN', 'PublicBank', 'Ngân hàng TNHH MTV Public Việt Nam');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('nganhangtnhhmtvpublicvietnam', '970439', 'PBVN', 'PublicBank', 'Ngân hàng TNHH MTV Public Việt Nam');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('publicvietnam', '970439', 'PBVN', 'PublicBank', 'Ngân hàng TNHH MTV Public Việt Nam');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('970410', '970410', 'SCVN', 'StandardChartered', 'Ngân hàng TNHH MTV Standard Chartered Bank Việt Nam');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('scvn', '970410', 'SCVN', 'StandardChartered', 'Ngân hàng TNHH MTV Standard Chartered Bank Việt Nam');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('standardchartered', '970410', 'SCVN', 'StandardChartered', 'Ngân hàng TNHH MTV Standard Chartered Bank Việt Nam');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('nganhangtnhhmtvstandardcharteredbankvietnam', '970410', 'SCVN', 'StandardChartered', 'Ngân hàng TNHH MTV Standard Chartered Bank Việt Nam');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('standardcharteredbankvietnam', '970410', 'SCVN', 'StandardChartered', 'Ngân hàng TNHH MTV Standard Chartered Bank Việt Nam');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('533948', '533948', 'CITIBANK', 'Citibank', 'Ngân hàng Citibank, N.A. - Chi nhánh Hà Nội');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('citibank', '533948', 'CITIBANK', 'Citibank', 'Ngân hàng Citibank, N.A. - Chi nhánh Hà Nội');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('nganhangcitibanknachinhanhhanoi', '533948', 'CITIBANK', 'Citibank', 'Ngân hàng Citibank, N.A. - Chi nhánh Hà Nội');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('citibanknachinhanhhanoi', '533948', 'CITIBANK', 'Citibank', 'Ngân hàng Citibank, N.A. - Chi nhánh Hà Nội');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('422589', '422589', 'CIMB', 'CIMB', 'Ngân hàng TNHH MTV CIMB Việt Nam');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('cimb', '422589', 'CIMB', 'CIMB', 'Ngân hàng TNHH MTV CIMB Việt Nam');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('nganhangtnhhmtvcimbvietnam', '422589', 'CIMB', 'CIMB', 'Ngân hàng TNHH MTV CIMB Việt Nam');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('cimbvietnam', '422589', 'CIMB', 'CIMB', 'Ngân hàng TNHH MTV CIMB Việt Nam');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('970458', '970458', 'UOB', 'UnitedOverseas', 'Ngân hàng United Overseas - Chi nhánh TP. Hồ Chí Minh');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('uob', '970458', 'UOB', 'UnitedOverseas', 'Ngân hàng United Overseas - Chi nhánh TP. Hồ Chí Minh');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('unitedoverseas', '970458', 'UOB', 'UnitedOverseas', 'Ngân hàng United Overseas - Chi nhánh TP. Hồ Chí Minh');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('nganhangunitedoverseaschinhanhtphochiminh', '970458', 'UOB', 'UnitedOverseas', 'Ngân hàng United Overseas - Chi nhánh TP. Hồ Chí Minh');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('unitedoverseaschinhanhtphochiminh', '970458', 'UOB', 'UnitedOverseas', 'Ngân hàng United Overseas - Chi nhánh TP. Hồ Chí Minh');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('970444', '970444', 'CBB', 'CBBank', 'Ngân hàng Thương mại trách nhiệm hữu hạn một thành viên Ngoại thương Công nghệ số (Vietcombank Neo Limited)');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('cbb', '970444', 'CBB', 'CBBank', 'Ngân hàng Thương mại trách nhiệm hữu hạn một thành viên Ngoại thương Công nghệ số (Vietcombank Neo Limited)');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('cbbank', '970444', 'CBB', 'CBBank', 'Ngân hàng Thương mại trách nhiệm hữu hạn một thành viên Ngoại thương Công nghệ số (Vietcombank Neo Limited)');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('nganhangthuongmaitrachnhiemhuuhanmotthanhvienngoaithuongcongnghesovietcombankneolimited', '970444', 'CBB', 'CBBank', 'Ngân hàng Thương mại trách nhiệm hữu hạn một thành viên Ngoại thương Công nghệ số (Vietcombank Neo Limited)');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('thuongmaitrachnhiemhuuhanmotthanhvienngoaithuongcongnghesovietcombankneolimited', '970444', 'CBB', 'CBBank', 'Ngân hàng Thương mại trách nhiệm hữu hạn một thành viên Ngoại thương Công nghệ số (Vietcombank Neo Limited)');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('970408', '970408', 'GPB', 'GPBank', 'Ngân hàng Thương mại TNHH MTV Dầu Khí Toàn Cầu');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('gpb', '970408', 'GPB', 'GPBank', 'Ngân hàng Thương mại TNHH MTV Dầu Khí Toàn Cầu');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('gpbank', '970408', 'GPB', 'GPBank', 'Ngân hàng Thương mại TNHH MTV Dầu Khí Toàn Cầu');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('nganhangthuongmaitnhhmtvdaukhitoancau', '970408', 'GPB', 'GPBank', 'Ngân hàng Thương mại TNHH MTV Dầu Khí Toàn Cầu');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('thuongmaitnhhmtvdaukhitoancau', '970408', 'GPB', 'GPBank', 'Ngân hàng Thương mại TNHH MTV Dầu Khí Toàn Cầu');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('970421', '970421', 'VRB', 'VRB', 'Ngân hàng Liên doanh Việt - Nga');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('vrb', '970421', 'VRB', 'VRB', 'Ngân hàng Liên doanh Việt - Nga');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('nganhangliendoanhvietnga', '970421', 'VRB', 'VRB', 'Ngân hàng Liên doanh Việt - Nga');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('vietnga', '970421', 'VRB', 'VRB', 'Ngân hàng Liên doanh Việt - Nga');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('970457', '970457', 'WVN', 'Woori', 'Ngân hàng TNHH MTV Woori Việt Nam');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('wvn', '970457', 'WVN', 'Woori', 'Ngân hàng TNHH MTV Woori Việt Nam');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('woori', '970457', 'WVN', 'Woori', 'Ngân hàng TNHH MTV Woori Việt Nam');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('nganhangtnhhmtvwoorivietnam', '970457', 'WVN', 'Woori', 'Ngân hàng TNHH MTV Woori Việt Nam');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('woorivietnam', '970457', 'WVN', 'Woori', 'Ngân hàng TNHH MTV Woori Việt Nam');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('970462', '970462', 'KBHN', 'KookminHN', 'Ngân hàng Kookmin - Chi nhánh Hà Nội');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('kbhn', '970462', 'KBHN', 'KookminHN', 'Ngân hàng Kookmin - Chi nhánh Hà Nội');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('kookminhn', '970462', 'KBHN', 'KookminHN', 'Ngân hàng Kookmin - Chi nhánh Hà Nội');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('nganhangkookminchinhanhhanoi', '970462', 'KBHN', 'KookminHN', 'Ngân hàng Kookmin - Chi nhánh Hà Nội');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('kookminchinhanhhanoi', '970462', 'KBHN', 'KookminHN', 'Ngân hàng Kookmin - Chi nhánh Hà Nội');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('970463', '970463', 'KBHCM', 'KookminHCM', 'Ngân hàng Kookmin - Chi nhánh Thành phố Hồ Chí Minh');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('kbhcm', '970463', 'KBHCM', 'KookminHCM', 'Ngân hàng Kookmin - Chi nhánh Thành phố Hồ Chí Minh');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('kookminhcm', '970463', 'KBHCM', 'KookminHCM', 'Ngân hàng Kookmin - Chi nhánh Thành phố Hồ Chí Minh');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('nganhangkookminchinhanhthanhphohochiminh', '970463', 'KBHCM', 'KookminHCM', 'Ngân hàng Kookmin - Chi nhánh Thành phố Hồ Chí Minh');

INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES ('kookminchinhanhthanhphohochiminh', '970463', 'KBHCM', 'KookminHCM', 'Ngân hàng Kookmin - Chi nhánh Thành phố Hồ Chí Minh');

INSERT OR IGNORE INTO schema_migrations (id) VALUES ('0069_scam_risk_v1');
