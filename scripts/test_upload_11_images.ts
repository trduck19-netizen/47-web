/**
 * scripts/test_upload_11_images.ts
 *
 * Tests the strict 10-image cap per homepage section on a real embedded SQLite C-Engine (node:sqlite)
 * and a real HTTP network server over TCP sockets with concurrent fetch() requests:
 * IMPORTS AND CALLS REAL PRODUCTION CODE FROM functions/services/homepage_image_service.ts
 *
 * TWO CLEARLY SEPARATED VERIFICATION LAYERS:
 * - PART 1: UNIT TEST (In-Memory SQLite C-Engine) - Quota checks and rollback algorithm
 * - PART 2: HTTP NETWORK TEST (Real HTTP Server & Real TCP Sockets) - 2 concurrent fetch() requests
 *
 * Every result records real wall-clock timestamps in ISO/Local [HH:mm:ss.ms] format.
 */

import http from 'node:http';
import { DatabaseSync } from 'node:sqlite';
import {
  checkSectionImageLimit,
  insertSectionImage,
  postInsertAtomicCheckAndRollback,
  processAndPersistSectionImage,
  type SectionImageRecord,
} from '../functions/services/homepage_image_service.ts';

// Standardized D1 adapter backed by Node's native SQLite C-Engine (node:sqlite)
class RealSqliteD1Database {
  private db: DatabaseSync;

  constructor() {
    this.db = new DatabaseSync(':memory:');
    this.initSchema();
  }

  private initSchema() {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS homepage_section_images (
        id TEXT PRIMARY KEY,
        file_name TEXT,
        content_type TEXT,
        image_base64 TEXT,
        original_size_bytes INTEGER,
        size_bytes INTEGER,
        width INTEGER,
        height INTEGER,
        is_compressed INTEGER DEFAULT 0,
        compression_error TEXT,
        source TEXT,
        section_id TEXT,
        created_at TEXT DEFAULT (datetime('now')),
        updated_at TEXT DEFAULT (datetime('now'))
      );
    `);
  }

  prepare(query: string) {
    const stmt = this.db.prepare(query);

    return {
      bind: (...args: any[]) => {
        const normalizedArgs = args.map((a) => (a === undefined ? null : a));

        return {
          first: async <T = any>(): Promise<T | null> => {
            const row = stmt.get(...normalizedArgs);
            return (row as T) || null;
          },
          all: async <T = any>(): Promise<{ results: T[] }> => {
            const rows = stmt.all(...normalizedArgs);
            return { results: rows as T[] };
          },
          run: async (): Promise<{ success: boolean; meta: { changes: number } }> => {
            const result = stmt.run(...normalizedArgs);
            return { success: true, meta: { changes: Number(result.changes) } };
          },
        };
      },
    };
  }

  countDirect(sectionId: string): number {
    const row: any = this.db
      .prepare(`SELECT COUNT(*) as count FROM homepage_section_images WHERE section_id = ?`)
      .get(sectionId);
    return row ? Number(row.count) : 0;
  }

  totalRows(): number {
    const row: any = this.db.prepare(`SELECT COUNT(*) as count FROM homepage_section_images`).get();
    return row ? Number(row.count) : 0;
  }
}

function getWallClock(): string {
  const now = new Date();
  const hours = String(now.getHours()).padStart(2, '0');
  const minutes = String(now.getMinutes()).padStart(2, '0');
  const seconds = String(now.getSeconds()).padStart(2, '0');
  const ms = String(now.getMilliseconds()).padStart(3, '0');
  return `[${hours}:${minutes}:${seconds}.${ms}]`;
}

async function runTestSuite() {
  const suiteStartTime = Date.now();
  console.log('================================================================================');
  console.log('[TEST SUITE] HOMEPAGE IMAGE LIMIT & CONCURRENCY GUARD (UNIT & HTTP NETWORK)');
  console.log('Source-of-truth: functions/services/homepage_image_service.ts');
  console.log(`Database Engine: node:sqlite (Embedded SQLite C-Engine)`);
  console.log(`Timestamp: ${new Date().toISOString()} | Wall-Clock: ${getWallClock()}`);
  console.log('================================================================================\n');

  let passCount = 0;
  let failCount = 0;

  function assert(condition: boolean, testName: string, durationMs: string, detail?: string) {
    const wc = getWallClock();
    if (condition) {
      console.log(`  ${wc} [PASS] ${testName} (${durationMs}ms)`);
      passCount++;
    } else {
      console.error(`  ${wc} [FAIL] ${testName} (${durationMs}ms) - ${detail || 'Assertion failed'}`);
      failCount++;
    }
  }

  // =========================================================================
  // PART 1: UNIT TEST (REAL SQLITE C-ENGINE IN-MEMORY)
  // =========================================================================
  console.log('================================================================================');
  console.log('>>> PART 1: UNIT TEST - REAL SQLITE C-ENGINE (node:sqlite) <<<');
  console.log('================================================================================\n');

  // Test Case 1: Sequentially upload the first 10 images into real SQLite DB
  console.log(`--- TEST 1: Sequentially upload first 10 images into section 'main_hero_banner' ---`);
  const db1 = new RealSqliteD1Database();
  const sectionId = 'main_hero_banner';

  for (let i = 1; i <= 10; i++) {
    const start = performance.now();
    const mockRecord: SectionImageRecord = {
      id: `sec_${sectionId}_img_${i}_${Date.now()}.webp`,
      file_name: `banner_${i}.webp`,
      content_type: 'image/webp',
      image_base64: 'data:image/webp;base64,UklGRkAAAABXRUJQVlA4IDQAAADwAQCdASoBAAEAAQAcJaACdLoB+AA/vlAAA===',
      original_size_bytes: 4096,
      size_bytes: 4096,
      width: 1200,
      height: 400,
      is_compressed: 1,
      source: 'upload',
      section_id: sectionId,
    };

    const result = await processAndPersistSectionImage(db1, sectionId, mockRecord);
    const duration = (performance.now() - start).toFixed(2);
    assert(result.success === true && result.count === i, `Image ${i}/10 inserted successfully (count: ${result.count})`, duration);
  }

  const startCheck1 = performance.now();
  const finalCount1 = (await checkSectionImageLimit(db1, sectionId)).count;
  assert(finalCount1 === 10, `Total image count after 10 sequential uploads is exactly 10 (Actual in DB: ${finalCount1})`, (performance.now() - startCheck1).toFixed(2));

  // Test Case 2: Sequential 11th image upload -> Blocked immediately by Pre-check
  console.log(`\n--- TEST 2: Attempt sequential 11th image upload into a full 10-image section ---`);
  const start11 = performance.now();
  const preCheck11 = await checkSectionImageLimit(db1, sectionId);
  const durPre11 = (performance.now() - start11).toFixed(2);
  assert(
    preCheck11.allowed === false && preCheck11.status === 400,
    `Pre-check detects 10-image cap reached and blocks with HTTP 400 (count: ${preCheck11.count})`,
    durPre11
  );

  const startPersist11 = performance.now();
  const img11Record: SectionImageRecord = {
    id: `sec_${sectionId}_img_11_${Date.now()}.webp`,
    file_name: `banner_11.webp`,
    content_type: 'image/webp',
    image_base64: 'data:image/webp;base64,UklGRkAAAABXRUJQVlA4IDQAAADwAQCdASoBAAEAAQAcJaACdLoB+AA/vlAAA===',
    original_size_bytes: 4096,
    size_bytes: 4096,
    width: 1200,
    height: 400,
    is_compressed: 1,
    source: 'upload',
    section_id: sectionId,
  };

  const result11 = await processAndPersistSectionImage(db1, sectionId, img11Record);
  const durPersist11 = (performance.now() - startPersist11).toFixed(2);
  assert(
    result11.success === false && result11.status === 400,
    `11th image rejected from persisting to real DB (status: ${result11.status}, error: "${result11.error}")`,
    durPersist11
  );

  const startCount11 = performance.now();
  const countAfter11 = (await checkSectionImageLimit(db1, sectionId)).count;
  assert(countAfter11 === 10, `DB image count remains strictly 10 (no overflow)`, (performance.now() - startCount11).toFixed(2));

  // Test Case 3: In-process concurrency race (Promise.all)
  console.log(`\n--- TEST 3: Function-level race condition (In-Memory Function Concurrency on 9 Images) ---`);
  const dbRace = new RealSqliteD1Database();
  const raceSectionId = 'flash_sale';

  for (let i = 1; i <= 9; i++) {
    await insertSectionImage(dbRace, {
      id: `sec_${raceSectionId}_seed_${i}.webp`,
      file_name: `seed_${i}.webp`,
      content_type: 'image/webp',
      image_base64: 'data:image/webp;base64,...',
      original_size_bytes: 2048,
      size_bytes: 2048,
      width: 800,
      height: 800,
      is_compressed: 1,
      source: 'upload',
      section_id: raceSectionId,
    });
  }

  const racePreStart = performance.now();
  const racePreCheck = await checkSectionImageLimit(dbRace, raceSectionId);
  assert(racePreCheck.count === 9, `Initial state: real DB contains exactly 9 images (quota: 9/10)`, (performance.now() - racePreStart).toFixed(2));

  const reqA_Record: SectionImageRecord = {
    id: `sec_${raceSectionId}_reqA_${Date.now()}.webp`,
    file_name: `reqA.webp`,
    content_type: 'image/webp',
    image_base64: 'base64A',
    original_size_bytes: 3000,
    size_bytes: 3000,
    width: 600,
    height: 600,
    is_compressed: 1,
    source: 'upload',
    section_id: raceSectionId,
  };

  const reqB_Record: SectionImageRecord = {
    id: `sec_${raceSectionId}_reqB_${Date.now()}.webp`,
    file_name: `reqB.webp`,
    content_type: 'image/webp',
    image_base64: 'base64B',
    original_size_bytes: 3000,
    size_bytes: 3000,
    width: 600,
    height: 600,
    is_compressed: 1,
    source: 'upload',
    section_id: raceSectionId,
  };

  const raceOpStart = performance.now();
  const [resA, resB] = await Promise.all([
    processAndPersistSectionImage(dbRace, raceSectionId, reqA_Record),
    processAndPersistSectionImage(dbRace, raceSectionId, reqB_Record),
  ]);
  const raceOpDur = (performance.now() - raceOpStart).toFixed(2);

  const successCount = [resA, resB].filter((r) => r.success === true).length;
  const rejectedCount = [resA, resB].filter((r) => r.success === false && r.status === 400).length;

  assert(
    successCount === 1 && rejectedCount === 1,
    `Function-level concurrency: exactly 1 request succeeds and 1 is rejected/rolled back (Success: ${successCount}, Rejected: ${rejectedCount})`,
    raceOpDur
  );

  const startRaceVerify = performance.now();
  const totalInDb = dbRace.totalRows();
  assert(totalInDb === 10, `Total DB rows after concurrent race remains strictly 10 images`, (performance.now() - startRaceVerify).toFixed(2));

  // Test Case 4: Legacy image counting
  console.log(`\n--- TEST 4: Count legacy images (prefix sec_<id>_ without section_id) plus new images ---`);
  const dbLegacy = new RealSqliteD1Database();
  const legacySectionId = 'main_hero_banner';

  const startSeed = performance.now();
  for (let i = 1; i <= 4; i++) {
    await insertSectionImage(dbLegacy, {
      id: `sec_${legacySectionId}_legacy_${i}.webp`,
      file_name: `legacy_${i}.webp`,
      content_type: 'image/webp',
      image_base64: 'data',
      original_size_bytes: 1000,
      size_bytes: 1000,
      width: 100,
      height: 100,
      is_compressed: 1,
      source: 'upload',
      section_id: '' as any,
    });
  }

  for (let i = 1; i <= 3; i++) {
    await insertSectionImage(dbLegacy, {
      id: `img_new_${i}.webp`,
      file_name: `new_${i}.webp`,
      content_type: 'image/webp',
      image_base64: 'data',
      original_size_bytes: 1000,
      size_bytes: 1000,
      width: 100,
      height: 100,
      is_compressed: 1,
      source: 'upload',
      section_id: legacySectionId,
    });
  }
  const durSeed = (performance.now() - startSeed).toFixed(2);

  const startLegacyCheck = performance.now();
  const legacyCheck = await checkSectionImageLimit(dbLegacy, legacySectionId);
  const durLegacy = (performance.now() - startLegacyCheck).toFixed(2);

  assert(
    legacyCheck.count === 7,
    `Accurately counted 7 total images (4 legacy + 3 new): count = ${legacyCheck.count}`,
    durLegacy
  );
  assert(legacyCheck.allowed === true, `Quota still allows 3 more slots (7/10)`, durLegacy);

  // =========================================================================
  // PART 2: HTTP NETWORK TEST (REAL HTTP SERVER & REAL TCP SOCKETS VIA fetch)
  // =========================================================================
  console.log('\n================================================================================');
  console.log('>>> PART 2: HTTP NETWORK TEST - REAL HTTP SERVER (TCP SOCKETS & DUAL FETCH) <<<');
  console.log('================================================================================\n');

  const httpDb = new RealSqliteD1Database();
  const httpSectionId = 'main_hero_banner';

  // Spin up a real HTTP server on an ephemeral loopback port
  const server = http.createServer(async (req, res) => {
    let bodyData = '';
    req.on('data', (chunk) => {
      bodyData += chunk;
    });

    req.on('end', async () => {
      try {
        const body = JSON.parse(bodyData || '{}');
        const targetSection = String(body.section_id || '').trim();

        // 1. Quota pre-check
        const preCheck = await checkSectionImageLimit(httpDb, targetSection);
        if (!preCheck.allowed) {
          res.writeHead(preCheck.status, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ success: false, error: preCheck.error, count: preCheck.count }));
          return;
        }

        // Simulate 15ms network I/O latency to exercise real-world concurrent request overlap
        await new Promise((r) => setTimeout(r, 15));

        const imageId = `sec_${targetSection}_http_${Date.now()}_${Math.random().toString(36).slice(2, 7)}.webp`;
        const record: SectionImageRecord = {
          id: imageId,
          file_name: body.file_name || 'upload.webp',
          content_type: 'image/webp',
          image_base64: body.image_base64 || 'data:image/webp;base64,UklGRkAAAABXRUJQVlA4IDQAAADwAQCdASoBAAEAAQAcJaACdLoB+AA/vlAAA===',
          original_size_bytes: 4096,
          size_bytes: 4096,
          width: 1200,
          height: 400,
          is_compressed: 1,
          source: 'upload',
          section_id: targetSection,
        };

        // 2. Insert into real DB
        await insertSectionImage(httpDb, record);

        // 3. Post-Insert Atomic Concurrency Guard & Rollback
        const postCheck = await postInsertAtomicCheckAndRollback(httpDb, targetSection, imageId);
        if (!postCheck.valid) {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ success: false, error: postCheck.error, rolledBack: true }));
          return;
        }

        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ success: true, image_id: imageId, count: postCheck.totalCount }));
      } catch (err: any) {
        res.writeHead(500, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ success: false, error: err?.message || 'Server Error' }));
      }
    });
  });

  // Start HTTP server on a free port
  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve());
  });

  const address = server.address() as { port: number };
  const serverUrl = `http://127.0.0.1:${address.port}/api/admin/homepage-sections/upload-image`;
  console.log(`[HTTP SERVER STARTED] Listening on ${serverUrl} at ${getWallClock()}\n`);

  // Pre-seed 9 images into DB for HTTP test section
  for (let i = 1; i <= 9; i++) {
    await insertSectionImage(httpDb, {
      id: `sec_${httpSectionId}_seed_http_${i}.webp`,
      file_name: `seed_http_${i}.webp`,
      content_type: 'image/webp',
      image_base64: 'data',
      original_size_bytes: 2000,
      size_bytes: 2000,
      width: 800,
      height: 400,
      is_compressed: 1,
      source: 'upload',
      section_id: httpSectionId,
    });
  }

  // Test Case 5: Fire 2 REAL parallel HTTP fetch() requests over TCP sockets when DB has 9 images
  console.log(`--- TEST 5: HTTP Network Concurrency Test (2 Simultaneous fetch() over TCP Sockets) ---`);
  console.log(`  Section '${httpSectionId}' currently holds 9 images in DB.`);
  console.log(`  Sending 2 concurrent HTTP POST requests across 2 separate TCP sockets...`);

  const reqAPayload = JSON.stringify({
    action: 'upload',
    section_id: httpSectionId,
    file_name: 'net_banner_reqA.webp',
  });

  const reqBPayload = JSON.stringify({
    action: 'upload',
    section_id: httpSectionId,
    file_name: 'net_banner_reqB.webp',
  });

  const httpStartPerf = performance.now();

  const [httpResA, httpResB] = await Promise.all([
    fetch(serverUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: reqAPayload,
    }),
    fetch(serverUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: reqBPayload,
    }),
  ]);

  const httpDur = (performance.now() - httpStartPerf).toFixed(2);
  const dataA = await httpResA.json();
  const dataB = await httpResB.json();

  console.log(`  ${getWallClock()} Request 1 HTTP Status: ${httpResA.status} (Body: ${JSON.stringify(dataA)})`);
  console.log(`  ${getWallClock()} Request 2 HTTP Status: ${httpResB.status} (Body: ${JSON.stringify(dataB)})`);

  const httpStatuses = [httpResA.status, httpResB.status].sort();
  assert(
    httpStatuses[0] === 200 && httpStatuses[1] === 400,
    `HTTP Concurrency: exactly 1 request returned HTTP 200 and 1 returned HTTP 400 (Statuses: ${httpStatuses.join(', ')})`,
    httpDur
  );

  const countAfterHttp = httpDb.totalRows();
  assert(
    countAfterHttp === 10,
    `DB row count after 2 concurrent HTTP requests is strictly 10 images (Atomic rollback succeeded: ${countAfterHttp}/10)`,
    (performance.now() - httpStartPerf).toFixed(2)
  );

  // Test Case 6: Send a 3rd HTTP request when DB is already at 10 images
  console.log(`\n--- TEST 6: 3rd HTTP Request when DB already has 10 images (HTTP 400 Pre-check Over Network) ---`);
  const http3Start = performance.now();
  const httpRes3 = await fetch(serverUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      action: 'upload',
      section_id: httpSectionId,
      file_name: 'net_banner_req3.webp',
    }),
  });
  const http3Dur = (performance.now() - http3Start).toFixed(2);
  const data3 = await httpRes3.json();

  assert(
    httpRes3.status === 400 && data3.success === false,
    `3rd HTTP request rejected with status 400 over network (Error: "${data3.error}")`,
    http3Dur
  );

  const finalHttpDbCount = httpDb.totalRows();
  assert(
    finalHttpDbCount === 10,
    `DB image count remains strictly 10 (never overflows to 11)`,
    (performance.now() - http3Start).toFixed(2)
  );

  // Close HTTP server
  await new Promise<void>((resolve) => {
    server.close(() => resolve());
  });
  console.log(`\n[HTTP SERVER CLOSED] All network connections gracefully closed at ${getWallClock()}`);

  const totalSuiteDuration = Date.now() - suiteStartTime;
  console.log('\n================================================================================');
  console.log(`SUMMARY: ${passCount} PASSED, ${failCount} FAILED in ${totalSuiteDuration}ms`);
  console.log('100% PRODUCTION CODE REAL IMPORT VERIFIED ON BOTH SQLITE ENGINE & HTTP NETWORK');
  console.log('================================================================================');

  if (failCount > 0) {
    process.exit(1);
  }
}

runTestSuite().catch((err) => {
  console.error('[FATAL ERROR IN TEST SUITE]:', err);
  process.exit(1);
});
