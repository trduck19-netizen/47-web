# Bao Cao Xoa Triet De 4 Dot Tin Tuc Game & Ma Giftcode Game Ton Dong — Lua Chon A (`17/12/2026`)

> **Archival Note (PLAN-01):** Historical Vietnamese release report normalized to ASCII-safe text for repository English-first compliance while preserving all commit SHAs, metrics, audit citations, severity breakdowns, and log references verbatim. Original accented text is preserved in Git history (see commit `de267803`).

> **Trang thai phat hanh:** Da kiem chung **10/10 cong Clean-Worktree** (`123/123` bo test PASS), trien khai dong bo len ca **`universal-mall-shop.pages.dev`** va **`admin-universal-mall.pages.dev`** tai SHA **`4a5faa09`**, don sach D1 `47webdanganh` theo **Lua Chon A** (`0 DROP TABLE`, `0` migration moi [`112/112`], `0` binding tra phi Rule 15 [`$0`]), va dat **100% PASS** tren toan bo kiem thu live + kiem thu truc quan Headless Chrome CDP.

---

## 1. Nguyen Nhan Goc Re (`Root Cause`) & Quyet Dinh San Pham Da Chot
1. **Ton du ma nguon, tai nguyen tinh va du lieu D1 tu du an tin tuc/code game cu**:
   - Truoc dot don dep, kho ma va goi build `dist/` van con chua **`2,404` tep tinh chet** (`public/data/`, `public/news_covers/`, `2,382` icon game chet tai `public/game_icons/` = `51.77 MB`), **`36` tep giao dien & du lieu tinh `src/`** (`14.6 MB`, gom `NewsView`, `GameEventsList`, `TodayCodesView`, `AdminView`, `NewsModule`, `GamesModule`, `FreeCodesModule`, `GiftcodesModerationModule`, `CrawlerModule`, `seedNews.ts`, `games188.json`, `crawled_codes_188.json`...), **`24` tep backend/crawler/fallback `functions/`** + ky nang `.agents/skills/game-code-crawler-sync/` (`2.73 MB`), cung **`7` dong `games`**, **`8` khoa rac `system_settings` (`~873 KB`)** va **`32` chien dich phat code game cu** tren D1 `47webdanganh`.
   - Nhung thanh phan cu nay day goi build `dist/` len **`78.10 MB` (`2,656` tep)**, `_worker.js` len **`7.37 MiB`**, gay du thua URL trong `sitemap.xml` va lam phinh du lieu `/api/sync-lite`.
2. **Quyet dinh Lua Chon A (nguoi dung da xac nhan)**:
   - Lam rong `src/data/giveaways.json` thanh `[]`, chuyen `32` chien dich code game cu trong bang D1 `giveaways` sang `is_active = 0, status = 'ENDED'`, va chot `wcg_admin_giveaways_v4 = '[]'` / `pine_admin_giveaways_v4 = '[]'`.
   - **Bao toan nguyen ven** bo khung **Vong Quay May Man** (`LuckyWheelSection`, `LuckyWheelAdminManager`, `wcg_growth_config_v1` `3,400 B`), khung **Giveaway thuong mai** (`GiveawaysView.tsx`, `PrivateCodesModule.tsx`), **Kho ma so thuong mai** (`CodeInventoryModule.tsx`), **Lich giao dien le hoi** (`EventSchedulerModule.tsx` + `/api/events/schedule`), **`7` tep bieu tuong thuong mai/mien tru** (`physical-default.webp`, `hiep-khach-hanh*.webp`, `shadow-fight-4-arena-vtc-game*.webp`), va gian hang that **`Pine Game Store`** (`ACTIVE`).
3. **Phat hien & xu ly chot bien khi nghiem thu live (`ISSUE-452`)**:
   - Luot probe live dau tien phat hien `/api/sync-lite` van tra `giveaways=32` (`41.73 KiB`) vi ban Worker cu chay o moc `06:10:52Z` (truoc luc `4a5faa09` len live `06:14:51Z`) da ghi hoi lai `wcg_admin_giveaways_v4` tu `fallbackGiveawaysData` cu. Sau khi `4a5faa09` (co `giveaways.json = []`) hoat dong on dinh, thuc hien chot niem phong D1 (`wcg_admin_giveaways_v4 = '[]'`, `pine_admin_giveaways_v4 = '[]'`) va tang `wcg_catalog_epoch_v1 = '1797488552743'` giup `/api/sync-lite` giam ngay xuong **`19.37 KiB`** voi **`giveaways=0`** vinh vien.

---

## 2. Cac Tep Da Sua / Xoa Theo 4 Dot Nguyen Tu (`Changed & Removed Files`)
- **Dot 1 — Ngung tuyen UI/API cu, chuan hoa Sitemap/SEO & xoa `51.77 MB` tai nguyen tinh (`585b91fc`, `2,412` tep, `+104 / -667,973` dong)**:
  - Chuyen sang tra `410 Gone` kem `X-Robots-Tag: noindex, nofollow` cho `/news*`, `/tin-tuc*`, `/events*`, `/su-kien*`, `/upcoming*` (cung ban da ngon ngu `/{vi,en,zh,th,lo,ru}/*`) va `/api/news*`, `/api/events*` (tru `/api/events/schedule`).
  - Viet lai `functions/routes/sitemap_routes.ts` va `functions/services/seo_entity_resolvers.ts` thuan thuong mai (`0` duong dan game/tin tuc).
  - Xoa `public/data/`, `public/news_covers/` va `2,382` icon game chet trong `public/game_icons/` (giu dung `7` tep thuong mai/mien tru = `86.4 KB`).
- **Dot 2 — Xoa `36` tep giao dien/dich vu/JSON cu (`14.6 MB`) & lam rong `giveaways.json` (`b3b5557a`, `51` tep, `+42 / -385,127` dong)**:
  - Xoa toan bo view/module/service/seed game & tin tuc cu (`NewsView`, `NewsDetailModal`, `GameEventsList`, `TodayCodesView`, `AllUpcomingGamesModal`, `CodePlaygroundModal`, `GameDownloadSection`, `AdminView`, `NewsModule`, `GamesModule`, `FreeCodesModule`, `GiftcodesModerationModule`, `CrawlerModule` + `crawler/*`, `AdminGameEventsSubModule`, `UpcomingGamesSection`, `seedNews.ts`, `games188.json`, `crawled_codes_188.json`...).
  - Lam rong `src/data/giveaways.json` thanh `[]`; go lien ket menu va tra `null` cho `news_section` tai `UniversalMallView.tsx`, `App.tsx`, `AppSecondaryModals.tsx`, `AdminApp.tsx`, `AdminSidebar.tsx`, `AdminTopbar.tsx`, `AdminLayout.tsx`, `DashboardModule.tsx`, `ApiKeysModule.tsx`, `adminDataService.ts`, `dataService.ts`, `homepageSections.ts`, `scripts/check-hardcoded-i18n.cjs`.
- **Dot 3 — Xoa `24` tep backend/fallback (`2.73 MB`), siet Lean/TSC Ratchet & them Suite `#123` (`28803310`, `68` tep, `+986 / -29,342` dong)**:
  - Xoa `functions/api/news/*`, `functions/api/events/{index,[id]}.ts`, `functions/api/games*`, `functions/api/game-icon.ts`, `functions/api/codes/today.ts`, `functions/api/code-reports.ts`, `functions/api/crawl-article.ts`, `functions/api/crawler/*`, `news_validation_service.ts`, `news_visibility_service.ts`, `sync_crawler_actions_service.ts`, `icon_verifier_service.ts`, `compact_games_fallback.json`, `compact_fallback_codes.json`, `compact_seed_news.ts`, `canonical_backup_state.json` va `.agents/skills/game-code-crawler-sync/`.
  - Thu gon `functions/data/compact_canonical_state.json` tu `122 KB` → `12.4 KB`; cap nhat `functions/_worker.ts`, `functions/services/legacy_gate_service.ts` (Auth-First `401 → 410`, them `hiep-khach-hanh` & `shadow-fight-4-arena-vtc-game` vao `EXEMPT_COMMERCIAL_ICON_SLUGS`, chan `/sap-ra-mat`, `/a-z`, `/muc-luc-a-z`), `functions/api/sync-lite.ts`, `functions/api/sync.ts`, `vite.config.ts`.
  - Siet tran `scripts/check-lean-budgets.cjs` (`public/game_icons` tu `32 MB` → `1.00 MB`), siet mot chieu `scripts/tsc-baseline.json` (`686 → 529` loi TS), them **Suite `#123`** (`scripts/tests/test_legacy_game_news_giftcode_removal.ts`) va cap nhat dong bo `24` bo test hoi quy.
- **Dot 4 — Don D1 `47webdanganh` Live (Lua Chon A, `0 DROP TABLE`, sao luu JSON `1,221,460 B` truoc khi chay)**:
  - `DELETE FROM games;` (`7` dong da xoa → `games_count = 0`).
  - `DELETE FROM system_settings WHERE key IN (...)` (`8` khoa legacy `~873 KB` da xoa → `dead_keys_remaining = 0`).
  - `UPDATE giveaways SET is_active = 0, status = 'ENDED'` (`32` chien dich cu → `giveaways_active = 0`, `giveaways_total = 32`).
  - `UPDATE system_settings SET value = '[]'` cho `wcg_admin_giveaways_v4` & `pine_admin_giveaways_v4` (chot niem phong sau khi ban moi len live) + tang `wcg_catalog_epoch_v1 = '1797488552743'`.
  - Du lieu thuong mai giu nguyen 100%: `store_products = 20`, `seller_products = 4`, `pine-game-store = ACTIVE`, `wcg_growth_config_v1 = 3,400 B`, `schema_migrations = 112`.
- **Tai lieu & Bang chung trong repo**:
  - `CHANGELOG.md` (Muc `626`, `19/20`), `KNOWN_ISSUES.md` (`ISSUE-452`, `19/20`), `docs/release_metrics_4a5faa09.json`, `docs/release_verification_summary.json`, `docs/deploy_all_4a5faa09.log`, `docs/verify_pages_release_4a5faa09.log`, `docs/live_security_probes_4a5faa09.log`, `docs/live_policy_links_4a5faa09.log`, `docs/live_cleanup_probes_4a5faa09.log`, `docs/visual_evidence/cleanup_game_news_17_12/` (`7` anh WebP + `cdp_visual_qa_17_12.log`).

---

## 3. Kiem Thu Da Chay (`Tests & Verification Executed`)
1. **10-Gate Clean-Worktree Verification** (`node scripts/run-release-verification.mjs --clean-worktree --export-dist=dist --manifest-out=.verified-dist-manifest.json`, SHA `4a5faa09`, `DIRTY_FILES=0`):
   - `tsc Pass 1`, `tsc Pass 2 + Per-File Diff-Zero Auto-Ratchet`, `check:rule10`, `check:i18n`, `check:locale-parity`, `check:lean`, `run-smart-tests.mjs --all` (`123` suites), `test:cart-risk-browser`, `check:report-integrity`, `check:utf8-logs`.
2. **Trien khai Build-Once Clean-Worktree** (`scripts/deploy-all.mjs --use-verified-dist dist --manifest .verified-dist-manifest.json`):
   - Xac minh SHA-256 `237/237` tep, xac minh D1 `--remote` (`112/112`), trien khai `universal-mall-shop` va `admin-universal-mall`.
3. **Kiem chung Production Live (Read-Only)**:
   - `scripts/verify-pages-release.mjs --expected-sha=4a5faa09`
   - `scripts/run-live-security-probes.mjs`
   - `scripts/verify-policy-links.mjs`
   - Bo kiem tra chuyen biet 36 hang muc (`docs/live_cleanup_probes_4a5faa09.log`): `410 Gone` API/UI/icon cu, Auth-First `401` tren POST cu, bao toan `/api/events/schedule` & 3 icon thuong mai, `/sitemap.xml`, `/api/sync-lite`, `Pine Game Store` va `/giveaways`.
4. **Kiem chung Truc Quan Trinh Duyet (Headless Chrome CDP — Du phong minh bach theo `GEMINI.md §1`)**:
   - *Ghi chu minh bach (`GEMINI.md §1`)*: Phien hien tai khong co may chu MCP `chrome-devtools` ket noi truc tiep, nen da chay bo kiem chung Headless Chrome DevTools Protocol (`cdp_visual_qa_17_12.log`) tren Desktop `1366×768` & Mobile `390×844` (`/vi/`, `/en/`, `/vi/giveaways`, `/vi/gian-hang/pine-game-store`, `/admin`, `/vi/store`, gom bam that `LanguageSelector` + `F5` reload) va giao doc lap cho subagent `research` tham dinh pixel toan bo `7/7` anh WebP (`<= 350 KB`/anh).
5. **5 Cong Hau Kiem Repo**: `check:guardrails`, `check:report-integrity`, `check:utf8-logs`, `check:log-hygiene`, `check:rule10`.

---

## 4. Ket Qua Thuc Te (Trich Xuat Truc Tiep Tu Log & `docs/release_metrics_4a5faa09.json`)

| Chi so / Cong kiem chung | Truoc don (Dot 5 / `624`) | Sau 4 dot (`4a5faa09`) | Chenh lech / Bang chung |
| :--- | :---: | :---: | :--- |
| **10-Gate Clean-Worktree** | 10/10 PASS | **10/10 PASS (`0` skipped)** | `DIRTY_FILES=0`, `docs/release_verification_summary.json` |
| **Bo kiem thu hoi quy (`suites`)** | `122/122` | **`123/123` (`647 ✅ + 22 ✓ = 669`, `0` loi)** | Them Suite `#123` (`test:legacy-game-cleanup`) |
| **No TypeScript (`tscPass2Errors`)** | `686` | **`529` (`<= 1,601`)** | **`-157` loi** (`perFileDiffZeroPassed=true`, `59` tep TS kiem duyet) |
| **Tong kich thuoc goi `dist/`** | `78.10 MB` (`2,656` tep) | **`21.18 MiB` (`22,208,667 B`, `237` tep)** | **`-72.9%` dung luong**, **`-91.1%` so tep** |
| **Edge Worker (`dist/_worker.js`)** | `7.37 MiB` | **`6.10 MiB` (`6,395,031 B`)** | **`-1.27 MiB`** (`<= 8.20 MiB` canh bao / `10.00 MB` tran) |
| **Chunk `AdminApp`** | `237.50 KiB` | **`227.72 KiB` (`233,188 B`)** | `AdminApp-DgSre_fo.js`, du **`372.28 KiB`** (`< 600 KiB`) |
| **Locale `th` / `lo` / Parity** | `554.61 / 533.01 KiB` | **`554.61 / 533.01 KiB` (`5,760 × 6`)** | `check:i18n=0`, `check:locale-parity=0`, `leanMatchesDeployExact=true` |
| **Deploy Dual-Pages (`deploy-all`)** | — | **`DEPLOY_ALL_EXIT=0` (`DIRTY_PRE=0`, `DIRTY_POST=0`)** | Shop `38ba766d` (`142` tep), Admin `b1a93cc1` (`142` tep), D1 `112/112` |
| **Verify Pages Release** | — | **`PRODUCTION_VERIFY_EXIT=0`** | `X-Build-Id=4a5faa09`, `shop_d1_ms=0..9`, `admin_d1_ms=0..28` |
| **Live Security & Policy Probes** | — | **`8/8 PASS` & `36/36 HTTP 200`** | `live_security_probes_4a5faa09.log`, `live_policy_links_4a5faa09.log` |
| **Live Cleanup Probes (`36` muc)** | — | **`36/36 PASS`** | `/api/sync-lite` chi **`19.37 KiB`** (`games=0, news=0, giveaways=0, storeProducts=3`), `/sitemap.xml` `77` URL thuan thuong mai |
| **Headless Chrome CDP Visual QA** | — | **`18/18 PASS` + `VISUAL_INSPECTION: PASS`** | `7/7` WebP (`19.2–74.4 KB <= 350 KB`), `0px` overflow, `0` anh vo, `0` loi console/mang, F5 giu ngon ngu & tuyen |

---

## 5. Commit IDs Da Ghi Nhan Tren `main`
- **Dot 1:** `585b91fc` — `feat(cleanup): wave 1 retire game news/events routes, clean sitemap/SEO, delete 51.77MB public assets`
- **Dot 2:** `b3b5557a` — `feat(cleanup): wave 2 remove legacy game news/giftcode UI and 14.6MB src/data blobs`
- **Dot 3:** `28803310` — `feat(cleanup): wave 3 remove legacy game backend, tighten lean/tsc ratchet (686->529) & add suite #123`
- **Ban trien khai live (da xac minh SHA-256 237/237 tep):** `4a5faa09` (ke thua tron ven Dot 1–3 cung cap nhat `docs/SHARED_PLANS.md`)
- **Commit tai lieu & bang chung kiem chung:** duoc ghi nhan ngay sau khi 5 cong hau kiem dat chuan va day len `origin/main` (khong gan `[skip ci]` de kich hoat GitHub Actions CI Linux).

---

## 6. Lenh Khoi Phuc An Toan (`Rollback`)
1. **Hoan tac ma nguon (khong pha huy lich su Git)**:
   ```bash
   git revert --no-edit 28803310 b3b5557a 585b91fc
   npm run deploy:all
   ```
2. **Khoi phuc tuc thi tren Cloudflare Pages** (neu can lui giao dien/Worker truoc khi build lai):
   - Su dung tinh nang Rollback Deployment tren Cloudflare Dashboard cho 2 du an `universal-mall-shop` va `admin-universal-mall` ve ban phat hanh ngay truoc `38ba766d` / `b1a93cc1`.
3. **Khoi phuc du lieu D1 `47webdanganh`** (`0` bang bi `DROP`):
   - Bat lai `32` chien dich cu neu muon qua SQL: `UPDATE giveaways SET is_active = 1, status = 'ACTIVE' WHERE id IN (...);` hoac nap lai tu tep sao luu JSON `1,221,460 B` da tao truoc Dot 4 roi tang `wcg_catalog_epoch_v1`.
