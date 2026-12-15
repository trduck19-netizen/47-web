#!/usr/bin/env node
import dns from 'node:dns';
import fs from 'node:fs';
import path from 'node:path';

// Enforce IPv4-first DNS resolution on Windows dual-stack networks
dns.setDefaultResultOrder('ipv4first');

function parseArgs(argv) {
  const opts = {
    baseUrl: 'https://universal-mall-shop.pages.dev',
    concurrency: 30,
    requests: 150,
    timeoutMs: 10000,
    out: '',
  };

  for (const arg of argv.slice(2)) {
    if (arg.startsWith('--base-url=')) {
      opts.baseUrl = arg.slice('--base-url='.length).replace(/\/+$/, '');
    } else if (arg.startsWith('--concurrency=')) {
      opts.concurrency = Math.max(1, Math.min(200, parseInt(arg.slice('--concurrency='.length), 10) || 30));
    } else if (arg.startsWith('--requests=')) {
      opts.requests = Math.max(1, Math.min(5000, parseInt(arg.slice('--requests='.length), 10) || 150));
    } else if (arg.startsWith('--timeout-ms=')) {
      opts.timeoutMs = Math.max(1000, Math.min(60000, parseInt(arg.slice('--timeout-ms='.length), 10) || 10000));
    } else if (arg.startsWith('--out=')) {
      opts.out = arg.slice('--out='.length).trim();
    }
  }
  return opts;
}

function percentile(sorted, p) {
  if (!sorted.length) return 0;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return Number(sorted[idx].toFixed(1));
}

async function runReadOnlyLoadTest() {
  const opts = parseArgs(process.argv);
  const startedAt = new Date().toISOString();

  // Warmup probe to capture ETag for /api/sync-lite & /api/homepage-sections conditional 304 test
  let syncLiteEtag = '';
  let sectionsEtag = '';
  try {
    const [warmSync, warmSec] = await Promise.all([
      fetch(`${opts.baseUrl}/api/sync-lite`, { signal: AbortSignal.timeout(opts.timeoutMs) }),
      fetch(`${opts.baseUrl}/api/homepage-sections`, { signal: AbortSignal.timeout(opts.timeoutMs) }),
    ]);
    syncLiteEtag = warmSync.headers.get('etag') || '';
    sectionsEtag = warmSec.headers.get('etag') || '';
    await Promise.allSettled([warmSync.arrayBuffer(), warmSec.arrayBuffer()]);
  } catch {
    // Non-fatal warmup
  }

  const scenarios = [
    { name: 'GET /api/games?limit=5', path: '/api/games?page=1&limit=5', headers: {} },
    { name: 'GET /api/homepage-sections', path: '/api/homepage-sections', headers: {} },
    {
      name: 'GET /api/homepage-sections (304)',
      path: '/api/homepage-sections',
      headers: sectionsEtag ? { 'If-None-Match': sectionsEtag } : {},
    },
    { name: 'GET /api/sync-lite', path: '/api/sync-lite', headers: {} },
    {
      name: 'GET /api/sync-lite (304)',
      path: '/api/sync-lite',
      headers: syncLiteEtag ? { 'If-None-Match': syncLiteEtag } : {},
    },
    { name: 'GET /api/metrics/synced', path: '/api/metrics/synced', headers: {} },
  ];

  let nextIdx = 0;
  const records = [];
  const overallStart = performance.now();

  async function worker() {
    while (true) {
      const idx = nextIdx;
      nextIdx += 1;
      if (idx >= opts.requests) return;

      const scenario = scenarios[idx % scenarios.length];
      const url = `${opts.baseUrl}${scenario.path}`;
      const t0 = performance.now();

      try {
        const res = await fetch(url, {
          method: 'GET',
          headers: {
            Accept: 'application/json',
            ...scenario.headers,
          },
          signal: AbortSignal.timeout(opts.timeoutMs),
        });
        const buf = await res.arrayBuffer();
        const durationMs = performance.now() - t0;
        records.push({
          scenario: scenario.name,
          status: res.status,
          durationMs,
          bytes: buf.byteLength,
          singleFlight: res.headers.get('x-single-flight') || '',
          cfCache: res.headers.get('cf-cache-status') || '',
          networkError: false,
        });
      } catch (err) {
        const durationMs = performance.now() - t0;
        records.push({
          scenario: scenario.name,
          status: 0,
          durationMs,
          bytes: 0,
          singleFlight: '',
          cfCache: '',
          networkError: true,
          errorMessage: err?.message || String(err),
        });
      }
    }
  }

  await Promise.all(Array.from({ length: opts.concurrency }, () => worker()));
  const totalElapsedMs = performance.now() - overallStart;

  const statusCounts = {};
  let server5xxCount = 0;
  let networkErrorCount = 0;
  const allDurations = [];

  const byScenario = new Map();
  for (const r of records) {
    const key = r.networkError ? 'NET_ERR' : String(r.status);
    statusCounts[key] = (statusCounts[key] || 0) + 1;
    if (r.networkError) networkErrorCount += 1;
    if (r.status >= 500) server5xxCount += 1;
    allDurations.push(r.durationMs);

    let bucket = byScenario.get(r.scenario);
    if (!bucket) {
      bucket = { count: 0, statuses: {}, durations: [], bytesTotal: 0, singleFlightCounts: {}, cfCacheCounts: {} };
      byScenario.set(r.scenario, bucket);
    }
    bucket.count += 1;
    bucket.statuses[key] = (bucket.statuses[key] || 0) + 1;
    bucket.durations.push(r.durationMs);
    bucket.bytesTotal += r.bytes;
    if (r.singleFlight) {
      bucket.singleFlightCounts[r.singleFlight] = (bucket.singleFlightCounts[r.singleFlight] || 0) + 1;
    }
    if (r.cfCache) {
      bucket.cfCacheCounts[r.cfCache] = (bucket.cfCacheCounts[r.cfCache] || 0) + 1;
    }
  }

  allDurations.sort((a, b) => a - b);

  const scenarioSummary = [];
  for (const [name, b] of byScenario.entries()) {
    b.durations.sort((a, c) => a - c);
    scenarioSummary.push({
      name,
      count: b.count,
      statuses: b.statuses,
      p50Ms: percentile(b.durations, 50),
      p95Ms: percentile(b.durations, 95),
      p99Ms: percentile(b.durations, 99),
      maxMs: percentile(b.durations, 100),
      avgBytes: b.count ? Math.round(b.bytesTotal / b.count) : 0,
      singleFlight: b.singleFlightCounts,
      cfCache: b.cfCacheCounts,
    });
  }

  const summary = {
    startedAt,
    baseUrl: opts.baseUrl,
    mode: 'READ_ONLY_GET',
    concurrency: opts.concurrency,
    totalRequests: records.length,
    totalElapsedMs: Number(totalElapsedMs.toFixed(1)),
    rps: Number(((records.length / Math.max(1, totalElapsedMs)) * 1000).toFixed(2)),
    statusCounts,
    server5xxCount,
    networkErrorCount,
    latencyMs: {
      p50: percentile(allDurations, 50),
      p95: percentile(allDurations, 95),
      p99: percentile(allDurations, 99),
      max: percentile(allDurations, 100),
    },
    warmupEtags: {
      syncLite: Boolean(syncLiteEtag),
      homepageSections: Boolean(sectionsEtag),
    },
    scenarios: scenarioSummary,
    passed: server5xxCount === 0 && networkErrorCount === 0,
  };

  const reportLines = [
    `=== Read-Only Load Test Report (${startedAt}) ===`,
    `Target: ${opts.baseUrl} | Concurrency: ${opts.concurrency} | Requests: ${records.length} | Elapsed: ${summary.totalElapsedMs} ms | Throughput: ${summary.rps} req/s`,
    `Statuses: ${JSON.stringify(statusCounts)} | 5xx: ${server5xxCount} | Network Errors: ${networkErrorCount}`,
    `Latency Overall (ms): p50=${summary.latencyMs.p50}, p95=${summary.latencyMs.p95}, p99=${summary.latencyMs.p99}, max=${summary.latencyMs.max}`,
    `Warmup ETags: syncLite=${summary.warmupEtags.syncLite}, homepageSections=${summary.warmupEtags.homepageSections}`,
    `Scenarios:`,
    ...scenarioSummary.map(
      (s) =>
        `  - ${s.name}: n=${s.count}, statuses=${JSON.stringify(s.statuses)}, p50=${s.p50Ms}ms, p95=${s.p95Ms}ms, p99=${s.p99Ms}ms, avgBytes=${s.avgBytes}, cfCache=${JSON.stringify(s.cfCache)}`
    ),
    ``,
    `JSON_SUMMARY=${JSON.stringify(summary)}`,
  ];

  const outputText = reportLines.join('\n') + '\n';
  console.log(outputText);

  if (opts.out) {
    const absOut = path.isAbsolute(opts.out) ? opts.out : path.join(process.cwd(), opts.out);
    fs.mkdirSync(path.dirname(absOut), { recursive: true });
    fs.writeFileSync(absOut, outputText, 'utf8');
  }

  if (!summary.passed) {
    process.exit(1);
  }
}

runReadOnlyLoadTest().catch((err) => {
  console.error('Load test crashed:', err);
  process.exit(1);
});
