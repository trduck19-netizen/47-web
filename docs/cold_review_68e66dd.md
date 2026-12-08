# Cold-Context Adversarial Review — Buy/Rent Platform Visibility Toggle (`58f9f2e` → `68e66dd`)

- **Reviewer Subagent**: `research` (`a6952a13-f7e4-4831-811d-d7f88be96456`)
- **Date**: `2026-12-08`

---

## Round 1 — Commit `58f9f2e` (`ca74d8b..58f9f2e`, 9 files)

**Verdict: FAIL** (3 P1, 2 P2, 4 LOW)

1. **[P1-1] Scope Bypass via Default `MISSIONS_FULL` in `verifyAdminAuth` (+ Wrong Audit Field `keyRecord.name`)**:
   - `verifyAdminAuth(request, env)` defaulted `requiredScope` to `'MISSIONS_FULL'`, permitting a `MISSIONS_FULL`-only API key to toggle `PUT /api/platform-leads/visibility` and bypass `POST /api/platform-leads` guard; `aiCheck.keyRecord?.name` missed real D1 column `key_name`.
2. **[P1-2] `dataService.submitTenantLead()` Breaks Admin Lead Creation When OFF & Swallows `403 PLATFORM_SOLUTIONS_DISABLED` on Storefront**:
   - `adminDataService.createTenantLead()` omitted Admin auth headers; `submitTenantLead()` saved to `localStorage` first and ignored `!res.ok` / `403`.
3. **[P1-3] Broken Toggle Thumb Position — `translate-x-4.5` & `shadow-xs` Absent in Tailwind CSS v3.4.14**:
   - Verified `dist/assets/index-D0UGDiG6.css` had `exact translate-x-4.5: false` and `has shadow-xs: false`.
4. **[P2-4] Storefront Fail-Open & Flash of Hidden Page/Link on Initial Render**:
   - `showPlatformSolutions` initialized to `true` and ignored non-2xx / network errors.
5. **[P2-5] Test Coverage Gaps in Suite #59 Step 11**:
   - Missing `no-store` header assertions, `503 READ_ERROR`, scoped API key (`MISSIONS_FULL` vs `PLATFORM_LEADS_FULL` + `key_name`), route-priority & `405` checks.
6. **[LOW L1–L3]**: Hardcoded `'vi-VN'` timestamp, hardcoded VI preview link, and missing `405` on unsupported HTTP methods for visibility routes.

---

## Round 2 Sign-Off — Commit `68e66dd` (`58f9f2e..68e66dd`, 9 files)

**Verdict: PASS** (`0 P0, 0 P1, 0 P2` — all Round 1 findings cleanly closed, zero regressions)

- **P1-1 CLOSED**: `'PLATFORM_LEADS_FULL'` added to `ADMIN_DEFAULT_OPERATIONAL_SCOPES` (`functions/services/mission_service.ts:351`); `verifyAdminAuth(request, env, 'PLATFORM_LEADS_FULL')` enforced on `PUT` (`visibility.ts:120-135`), `GET` (`platform-leads/index.ts:23-32`), and `POST` (`platform-leads/index.ts:95-108`); `actorName` reads `adminCheck.adminName` (`key_name`).
- **P1-2 CLOSED**: `src/services/dataService.ts:5157-5229` submits `POST /api/tenant-leads` first with mapped fields and fails closed on `!response.ok` / `403` / `503` without mutating `localStorage`; `src/admin/services/adminDataService.ts:6626-6642` forwards `Authorization` + `X-Admin-Key`; `platform-leads/index.ts:111-118` accepts canonical & alias fields.
- **P1-3 CLOSED**: `src/admin/modules/PlatformLeadsModule.tsx:285, 384-392` replaced `shadow-xs` -> `shadow-sm` and `translate-x-4.5` -> Tailwind v3-standard `h-6 w-11` / `h-4 w-4` / `translate-x-6` vs `translate-x-1`.
- **P2-4 CLOSED**: `src/components/mall/UniversalMallView.tsx:417-440, 3839-3882, 4512` uses 3-state `'loading' | 'on' | 'off'` (starts `'loading'`, neutral `platform-solutions-loading` skeleton, fails closed `'off'`, hides footer link until confirmed `'on'`).
- **P2-5 CLOSED**: `scripts/tests/test_post_210a396_and_tg_wave2.ts:944-1176` covers `no-store`, `401`, `403` `MISSIONS_FULL`-only key, `200` `PLATFORM_LEADS_FULL` key + `security_logs.actor_name`, `201` Admin alias payload, `500`/`503` fail-closed, route priority, `405`, Tailwind v3 switch, 3-state storefront, and fail-closed `submitTenantLead`/`createTenantLead`.
- **L1–L3 CLOSED**: Locale-aware timestamp & preview URL (`PlatformLeadsModule.tsx:334, 355-359`) and explicit `405 METHOD_NOT_ALLOWED` (`functions/_worker.ts:1716-1732`).
- **Automated Verification Proof**: `check:i18n` PASS (`77/77`, `5203/5203`), `check:rule10` PASS (`0`), `Suite #59` PASS (`11/11`), per-file `tsc` PASS (`PlatformLeadsModule.tsx` `8 <= 9`, all others diff-zero).
