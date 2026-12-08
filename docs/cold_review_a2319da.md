# Cold-Context Adversarial Review Log — Release `a2319da` (`e02cc9a..a2319da`)

- **Date**: `2026-12-08`
- **Commit Chain**: `0adf7b4` (Mini App IP rate limit, News pagination hero total, Dashboard SePay `0 ₫` chip, E2E `TEST_*` env fix) → `a2319da` (Round 1 Remediation: ms epoch alignment + `login.ts` prune scope + fail-closed guard + expanded Suite `#59`)
- **Independent Read-Only Reviewer Subagent**: `48b64d2b-27c4-4ca5-9983-b0c89279c34f`
- **Final Cold-Context Verdict**: **`PASS`** (`0` P0, `0` P1, `0` P2, `0` LOW)

---

## Round 1 — Audit of `0adf7b4` (`e02cc9a..0adf7b4`, 8 files)
**Verdict: `FAIL` (0 P0 · 1 P1 · 1 P2 · 2 LOW)**
- **P1-1 (`functions/api/telegram/miniapp-auth.ts:79-105` vs `functions/api/auth/login.ts:133-136`)**: `miniapp-auth.ts` wrote `locked_until` in Unix seconds while `login.ts:133` pruned `ip_rate_limits` across ALL `action_type` rows using Unix milliseconds (`Date.now()`), which would delete active `TG_MINIAPP_AUTH` rate-limit buckets on any login.
- **P2-1 (`scripts/tests/test_post_210a396_and_tg_wave2.ts:496-531`)**: Suite `#59` lacked explicit assertions for fail-closed `503`, `Access-Control-Expose-Headers: Retry-After`, pre-lookup execution order, window expiry reset, and survival across millisecond prune.
- **LOW-1 (`functions/api/telegram/miniapp-auth.ts:89,93,102-103`)**: Guard nullable `locked_until` with `COALESCE(..., 0)` and fail closed `503` if `RETURNING` row/attempts is missing or non-numeric.

---

## Round 2 — Final Sign-Off of `a2319da` (`0adf7b4..a2319da`, 3 files)
**Verdict: `PASS` (0 P0 · 0 P1 · 0 P2 · 0 LOW — All Round 1 findings resolved, 0 new regressions)**

1. **`P1-1` — RESOLVED**:
   - `functions/api/telegram/miniapp-auth.ts:80-81, 100, 113-115`: Uses Unix milliseconds (`nowMs = Date.now()`, `nextWindowEndMs = nowMs + MINIAPP_AUTH_RATE_WINDOW_SEC * 1000`, `retryAfter = Math.max(1, Math.ceil((lockedUntilMs - nowMs) / 1000))`), aligned with `login.ts` and `reset-password.ts` on `ip_rate_limits`.
   - `functions/api/auth/login.ts:132-136`: Scoped lazy prune strictly to `WHERE action_type = 'LOGIN' AND locked_until > 0 AND locked_until < ?`.
2. **`LOW-1` — RESOLVED**:
   - `functions/api/telegram/miniapp-auth.ts:90, 94, 103-110`: Guards nullable `locked_until` via `COALESCE(ip_rate_limits.locked_until, 0)` and fails closed with `503 RATE_LIMIT_UNAVAILABLE` when `row` or `Number(row.attempts)` is invalid.
3. **`P2-1` — RESOLVED**:
   - `scripts/tests/test_post_210a396_and_tg_wave2.ts:509-581`: Verifies pre-lookup `429 RATE_LIMITED`, `Retry-After >= 1`, `Access-Control-Expose-Headers: Retry-After`, survival across millisecond prune, window expiry reset (`200`), fail-closed `503 RATE_LIMIT_UNAVAILABLE`, and distinct-IP isolation (`200`).

### Independent Verification Run (`a2319da`)
- `npm run test:post-210a396-wave2`: **PASS (`10/10`)**
- `npm run check:i18n`: **PASS (`77/77`, `vi=5,184 / en=5,184`, `0` violations)**
- `npm run check:rule10`: **PASS (`TOTAL_VIOLATIONS=0`)**
