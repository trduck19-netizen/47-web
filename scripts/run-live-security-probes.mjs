#!/usr/bin/env node
/**
 * scripts/run-live-security-probes.mjs
 *
 * Executes read-only / unauthenticated rejection HTTP security probes against live Shop & Admin Pages
 * deployments using `curl.exe --max-time 10 --connect-timeout 5` and writes clean UTF-8 (no BOM)
 * evidence logs into `docs/live_security_probes_<sha>.log` (Rule 11 & Rule 14.3).
 *
 * Usage:
 *   node scripts/run-live-security-probes.mjs <sha> [--log-file=docs/live_security_probes_<sha>.log]
 */

import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const args = process.argv.slice(2);
const positional = args.filter((a) => !a.startsWith('--'));
const targetSha = String(positional[0] || '').trim() || 'HEAD';

function getFlag(name, fallback) {
  const prefix = `--${name}=`;
  const hit = args.find((a) => a.startsWith(prefix));
  return hit ? hit.slice(prefix.length) : fallback;
}

const shopOrigin = getFlag('shop-url', 'https://universal-mall-shop.pages.dev').replace(/\/+$/, '');
const adminOrigin = getFlag('admin-url', 'https://admin-universal-mall.pages.dev').replace(/\/+$/, '');
const logFileRel = getFlag('log-file', `docs/live_security_probes_${targetSha}.log`);
const allowShaMismatch = args.includes('--allow-sha-mismatch');
const curlBin = process.platform === 'win32' ? 'curl.exe' : 'curl';

function runCurlProbe({ method, url, body }) {
  const curlArgs = [
    '-sS',
    '--max-time',
    '10',
    '--connect-timeout',
    '5',
    '-X',
    method,
    '-H',
    'Accept: application/json',
  ];
  if (body !== undefined) {
    curlArgs.push('-H', 'Content-Type: application/json', '--data', body);
  }
  curlArgs.push('-w', '\n__HTTP_STATUS__:%{http_code}\n__TIME_TOTAL__:%{time_total}', url);

  const startedAt = Date.now();
  const proc = spawnSync(curlBin, curlArgs, {
    encoding: 'utf8',
    timeout: 15000,
    windowsHide: true,
  });
  const elapsedMs = Date.now() - startedAt;

  if (proc.error || proc.status !== 0) {
    return {
      ok: false,
      statusCode: 0,
      elapsedMs,
      snippet: (proc.stderr || proc.error?.message || `curl exit ${proc.status}`).trim().slice(0, 200),
    };
  }

  const rawOut = String(proc.stdout || '');
  const statusMatch = rawOut.match(/__HTTP_STATUS__:(\d+)/);
  const statusCode = statusMatch ? Number(statusMatch[1]) : 0;
  const cleanBody = rawOut
    .replace(/\n__HTTP_STATUS__:\d+[\s\S]*$/, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 180);

  return {
    ok: statusCode > 0,
    statusCode,
    elapsedMs,
    snippet: cleanBody,
  };
}

function probeBuildId(origin) {
  const proc = spawnSync(
    curlBin,
    ['-sS', '-I', '--max-time', '10', '--connect-timeout', '5', `${origin}/`],
    { encoding: 'utf8', timeout: 15000, windowsHide: true }
  );
  if (proc.error || proc.status !== 0) return 'UNKNOWN';
  const m = String(proc.stdout || '').match(/^x-build-id:\s*(.+)$/im);
  return m ? m[1].trim() : 'MISSING';
}

const PROBES = [
  {
    id: 'P1_MIGRATE_LOCKED',
    method: 'GET',
    url: `${shopOrigin}/api/migrate`,
    expected: [403],
    note: 'GET /api/migrate permanently disabled',
  },
  {
    id: 'P2_TRANSLATIONS_AUTH',
    method: 'POST',
    url: `${shopOrigin}/api/translations`,
    body: '{}',
    expected: [401],
    note: 'POST /api/translations requires TRANSLATIONS_MANAGE admin auth',
  },
  {
    id: 'P3_FLOATING_NOTIF_AUTH',
    method: 'GET',
    url: `${adminOrigin}/api/admin/floating-notification`,
    expected: [401],
    note: 'GET /api/admin/floating-notification requires admin auth',
  },
  {
    id: 'P4_ADMIN_REVIEWS_AUTH',
    method: 'GET',
    url: `${adminOrigin}/api/admin/reviews`,
    expected: [401],
    note: 'GET /api/admin/reviews requires REVIEWS_MANAGE admin auth',
  },
  {
    id: 'P5_USER_AI_KEYS_AUTH',
    method: 'GET',
    url: `${shopOrigin}/api/user/ai-keys`,
    expected: [401],
    note: 'GET /api/user/ai-keys requires authenticated Web member session',
  },
  {
    id: 'P6_ADMIN_API_KEYS_AUTH',
    method: 'GET',
    url: `${adminOrigin}/api/api-keys`,
    expected: [401, 403],
    note: 'GET /api/api-keys rejects unauthenticated caller',
  },
  {
    id: 'P7_SELLER_PAY_DEBT_AUTH',
    method: 'POST',
    url: `${shopOrigin}/api/seller/sepay/pay-debt`,
    body: '{}',
    expected: [401, 403],
    note: 'POST /api/seller/sepay/pay-debt rejects unauthenticated caller',
  },
  {
    id: 'P8_PLATFORM_LEADS_VISIBILITY_OK',
    method: 'GET',
    url: `${shopOrigin}/api/platform-leads/visibility`,
    expected: [200],
    note: 'GET /api/platform-leads/visibility healthy public read-only',
  },
];

const shopBuildId = probeBuildId(shopOrigin);
const adminBuildId = probeBuildId(adminOrigin);

const lines = [];
lines.push(`# Live HTTP Security Probes — Target SHA: ${targetSha}`);
lines.push(`TIMESTAMP_UTC=${new Date().toISOString()}`);
lines.push(`SHOP_ORIGIN=${shopOrigin}`);
lines.push(`ADMIN_ORIGIN=${adminOrigin}`);
lines.push(`SHOP_X_BUILD_ID=${shopBuildId}`);
lines.push(`ADMIN_X_BUILD_ID=${adminBuildId}`);
lines.push('');

let passed = 0;
let failed = 0;

// P1-2: Fail closed if live X-Build-Id does not match hex targetSha (unless --allow-sha-mismatch)
if (!allowShaMismatch && /^[0-9a-f]{7,40}$/i.test(targetSha)) {
  const matchesBuildId = (actual) =>
    Boolean(actual) &&
    actual !== 'UNKNOWN' &&
    actual !== 'MISSING' &&
    (actual.toLowerCase().startsWith(targetSha.toLowerCase()) ||
      targetSha.toLowerCase().startsWith(actual.toLowerCase()));
  const buildIdOk = matchesBuildId(shopBuildId) && matchesBuildId(adminBuildId);
  if (!buildIdOk) {
    failed++;
    lines.push(
      `[FAIL] P0_BUILD_ID_PARITY | expected=${targetSha} shop=${shopBuildId} admin=${adminBuildId} | Live X-Build-Id mismatch or missing`
    );
  }
}

for (const probe of PROBES) {
  const res = runCurlProbe(probe);
  const isPass = res.ok && probe.expected.includes(res.statusCode);
  if (isPass) passed++;
  else failed++;
  const statusTag = isPass ? 'PASS' : 'FAIL';
  lines.push(
    `[${statusTag}] ${probe.id} | ${probe.method} ${probe.url} | expected=${probe.expected.join('/')} actual=${res.statusCode} | ${res.elapsedMs}ms | ${probe.note}`
  );
  if (res.snippet) {
    lines.push(`       body_snippet=${res.snippet}`);
  }
}

lines.push('');
lines.push(`PROBES_PASSED=${passed}/${PROBES.length}`);
lines.push(`PROBES_FAILED=${failed}`);
lines.push(`LIVE_SECURITY_PROBES_EXIT=${failed === 0 ? 0 : 1}`);
lines.push('');

const outText = lines.join('\n');
const resolvedLogPath = path.resolve(logFileRel);
fs.mkdirSync(path.dirname(resolvedLogPath), { recursive: true });
fs.writeFileSync(resolvedLogPath, outText, 'utf8');

console.log(outText);
process.exit(failed === 0 ? 0 : 1);
