/**
 * Lean Guard Scanner & Asset Budget Enforcer
 * Tự động hóa kiểm soát ngân sách kích thước (Asset Budgets) và ngăn chặn phình to hệ thống:
 * 1. Kho Media Game Icons (public/game_icons/ <= 32 MB)
 * 2. Ngăn ngừa file ảnh trùng lặp phần mở rộng (Zero name collisions .png vs .webp vs .jpg)
 * 3. Kích thước file ảnh đơn lẻ trong public/ (<= 200 KB cho icon, <= 350 KB cho ảnh thông thường)
 * 4. Dữ liệu tĩnh mới trong src/data/ (<= 150 KB)
 * 5. Frontend Component Chunks trong dist/assets/ (AdminApp.js <= 600 KB, các chunk khác <= 650 KB)
 * 6. Cloudflare Pages Edge Worker Bundle (dist/_worker.js <= 10.00 MB - Đã tinh gọn ở Bước 6)
 * 7. Tổng dung lượng thư mục phân phối dist/ (<= 85 MB)
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const root = path.join(__dirname, '..');

const WORKER_HARD_LIMIT_MB = 10.0;
const WORKER_WARN_MIB = 8.20;
const WORKER_JUMP_WARN_BYTES = 35 * 1024;

function formatMB(bytes) {
  return (bytes / (1024 * 1024)).toFixed(2) + ' MB';
}

function formatKB(bytes) {
  return (bytes / 1024).toFixed(2) + ' KB';
}

function resolvePreviousWorkerBytes(args = [], env = process.env, rootDir = root) {
  const baselineArg = args.find((a) => a.startsWith('--baseline-summary='));
  const explicitPath = baselineArg ? baselineArg.slice('--baseline-summary='.length).trim() : (env.LEAN_BASELINE_SUMMARY_PATH || '').trim();
  if (explicitPath === 'none' || args.includes('--no-prev-worker-compare')) {
    return null;
  }
  const summaryPath = explicitPath
    ? path.resolve(rootDir, explicitPath)
    : path.join(rootDir, 'docs', 'release_verification_summary.json');
  try {
    if (!fs.existsSync(summaryPath)) return null;
    const raw = JSON.parse(fs.readFileSync(summaryPath, 'utf8'));
    const bytes =
      raw?.checks?.lean?.canonicalLeanMetrics?.workerBytes ??
      raw?.canonicalLeanMetrics?.workerBytes ??
      null;
    return typeof bytes === 'number' && Number.isFinite(bytes) && bytes > 0 ? bytes : null;
  } catch {
    return null;
  }
}

function evaluateWorkerBundleBudget(workerBytes, prevWorkerBytes = null) {
  const failures = [];
  const warnings = [];
  const workerMiB = workerBytes / (1024 * 1024);
  const deltaBytes =
    typeof prevWorkerBytes === 'number' && Number.isFinite(prevWorkerBytes) && prevWorkerBytes > 0
      ? workerBytes - prevWorkerBytes
      : null;

  if (workerMiB > WORKER_HARD_LIMIT_MB) {
    failures.push(
      `[Check 7 FAIL] dist/_worker.js (${formatMB(workerBytes)}) vượt trần giới hạn tinh gọn Bước 6 (${WORKER_HARD_LIMIT_MB.toFixed(2)} MB)!`
    );
  } else if (workerMiB > WORKER_WARN_MIB) {
    warnings.push(
      `[Check 7 WARN] dist/_worker.js (${workerMiB.toFixed(2)} MiB) vượt ngưỡng cảnh báo theo dõi (${WORKER_WARN_MIB.toFixed(2)} MiB).`
    );
  }

  if (deltaBytes !== null && deltaBytes > WORKER_JUMP_WARN_BYTES) {
    warnings.push(
      `[Check 7.1 WARN] dist/_worker.js tăng đột biến +${formatKB(deltaBytes)} (> +${formatKB(WORKER_JUMP_WARN_BYTES)}) so với bản xác minh trước (${(prevWorkerBytes / (1024 * 1024)).toFixed(2)} MiB).`
    );
  }

  return {
    passed: failures.length === 0,
    workerBytes,
    workerMiB: Number(workerMiB.toFixed(4)),
    prevWorkerBytes: prevWorkerBytes ?? null,
    deltaBytes,
    failures,
    warnings,
  };
}

function runLeanGuardCli(argv = process.argv.slice(2)) {
  const args = argv;
  const stageArg = args.find((a) => a.startsWith('--stage='));
  const stage = stageArg ? stageArg.split('=')[1] : (args.includes('--post') ? 'post' : (args.includes('--pre') ? 'pre' : 'all'));

  console.log('='.repeat(80));
  console.log(`🛡️  LEAN GUARD SCANNER — HỆ THỐNG GIÁM SÁT NGÂN SÁCH KÍCH THƯỚC DỰ ÁN`);
  console.log(`   Chế độ kiểm tra: [${stage.toUpperCase()}] | Thư mục gốc: <REPO_ROOT>`);
  console.log('='.repeat(80));

  let failures = [];
  let warnings = [];
  let passCount = 0;

function getDirStats(dir) {
  if (!fs.existsSync(dir)) return { bytes: 0, fileCount: 0 };
  let bytes = 0;
  let fileCount = 0;
  const list = fs.readdirSync(dir);
  for (const item of list) {
    const p = path.join(dir, item);
    const stat = fs.statSync(p);
    if (stat.isDirectory()) {
      const sub = getDirStats(p);
      bytes += sub.bytes;
      fileCount += sub.fileCount;
    } else {
      bytes += stat.size;
      fileCount += 1;
    }
  }
  return { bytes, fileCount };
}

function getDirSizeBytes(dir) {
  return getDirStats(dir).bytes;
}

function sha256File(filePath) {
  return crypto.createHash('sha256').update(fs.readFileSync(filePath)).digest('hex');
}

// -------------------------------------------------------------
// GIAI ĐOẠN 1: PRE-BUILD CHECKS
// -------------------------------------------------------------
if (stage === 'pre' || stage === 'all') {
  console.log('\n🔍 [STAGE: PRE-BUILD] Đang quét tài nguyên Media & Dữ liệu tĩnh...');

  // Check 1: Kho Media Game Icons
  const iconsDir = path.join(root, 'public', 'game_icons');
  if (fs.existsSync(iconsDir)) {
    const iconFiles = fs.readdirSync(iconsDir);
    const iconsBytes = getDirSizeBytes(iconsDir);
    const iconsMB = iconsBytes / (1024 * 1024);

    console.log(`   📁 Kho ảnh Game Icons: ${iconFiles.length} files, dung lượng: ${formatMB(iconsBytes)}`);
    if (iconsMB > 32.0) {
      failures.push(`[Check 1 FAIL] public/game_icons (${formatMB(iconsBytes)}) vượt trần ngân sách cho phép (32.00 MB)!`);
    } else if (iconsMB > 30.0) {
      warnings.push(`[Check 1 WARN] public/game_icons (${formatMB(iconsBytes)}) đang tiệm cận trần ngân sách (> 30.00 MB).`);
      passCount++;
    } else {
      console.log(`   ✅ [Check 1 PASS] Kho ảnh game_icons đạt chuẩn ngân sách (< 32.00 MB).`);
      passCount++;
    }

    // Check 2: Kiểm tra ảnh trùng lặp phần mở rộng (Duplicate Name Collision)
    const byBaseName = new Map();
    for (const file of iconFiles) {
      const ext = path.extname(file).toLowerCase();
      const base = path.basename(file, ext).toLowerCase();
      if (!byBaseName.has(base)) byBaseName.set(base, []);
      byBaseName.get(base).push(file);
    }
    const collisions = [];
    for (const [base, list] of byBaseName.entries()) {
      if (list.length > 1) {
        collisions.push(`${base}: [${list.join(', ')}]`);
      }
    }
    if (collisions.length > 0) {
      failures.push(`[Check 2 FAIL] Phát hiện ${collisions.length} ảnh trùng lặp phần mở rộng trong game_icons: ${collisions.slice(0, 3).join('; ')}`);
    } else {
      console.log(`   ✅ [Check 2 PASS] Không có ảnh trùng lặp phần mở rộng (Zero extension collisions).`);
      passCount++;
    }

    // Check 3: Kích thước từng file icon trong game_icons (<= 200 KB)
    let heavyIcons = [];
    for (const file of iconFiles) {
      const p = path.join(iconsDir, file);
      const s = fs.statSync(p).size;
      if (s > 200 * 1024) {
        heavyIcons.push(`${file} (${formatKB(s)})`);
      }
    }
    if (heavyIcons.length > 0) {
      failures.push(`[Check 3 FAIL] Phát hiện ${heavyIcons.length} icon game vượt quá 200 KB: ${heavyIcons.slice(0, 3).join(', ')}`);
    } else {
      console.log(`   ✅ [Check 3 PASS] 100% icon game đạt chuẩn dung lượng (<= 200 KB).`);
      passCount++;
    }
  } else {
    warnings.push(`[Check 1-3 SKIP] Không tìm thấy thư mục public/game_icons.`);
  }

  // Check 4: Kích thước ảnh đơn lẻ trong public/
  const APPROVED_BRAND_ASSETS = [
    'brand_logo.jpg',
    'icon-192.png',
    'icon-512.png',
    'logo.jpg'
  ];
  function scanImages(dir) {
    let list = [];
    if (!fs.existsSync(dir)) return list;
    for (const item of fs.readdirSync(dir)) {
      const p = path.join(dir, item);
      const stat = fs.statSync(p);
      if (stat.isDirectory()) {
        list = list.concat(scanImages(p));
      } else {
        const ext = path.extname(item).toLowerCase();
        if (['.jpg', '.jpeg', '.png', '.webp', '.svg', '.gif'].includes(ext)) {
          list.push({ file: item, path: p, size: stat.size });
        }
      }
    }
    return list;
  }
  const allImages = scanImages(path.join(root, 'public'));
  const oversizedImages = allImages.filter(img => {
    if (APPROVED_BRAND_ASSETS.includes(img.file)) {
      return img.size > 450 * 1024; // Whitelist logo/icon max 450 KB
    }
    return img.size > 350 * 1024; // Standard images max 350 KB
  });
  if (oversizedImages.length > 0) {
    failures.push(`[Check 4 FAIL] Phát hiện ${oversizedImages.length} ảnh trong public/ vượt quá 350 KB: ${oversizedImages.map(i => `${i.file} (${formatKB(i.size)})`).join(', ')}`);
  } else {
    console.log(`   ✅ [Check 4 PASS] Tất cả ${allImages.length} ảnh trong public/ đều nằm trong ngân sách cho phép.`);
    passCount++;
  }

  // Check 5: Dữ liệu tĩnh mới trong src/data/
  const dataDir = path.join(root, 'src', 'data');
  const APPROVED_DATA_FILES = [
    'canonical_backup_state.json',
    'crawled_codes_188.json',
    'crawler_sources.json',
    'defaultUpcomingGames.ts',
    'games188.json',
    'giveaways.json',
    'industryPresetProducts.ts',
    'industryPresets.ts',
    'seedData.ts',
    'seedGameEvents.ts',
    'seedNews.ts',
    'storeProducts.json',
    'universalProducts.ts',
    'update_sources.json',
    'utilities.json'
  ];
  if (fs.existsSync(dataDir)) {
    const unapprovedHeavy = [];
    for (const item of fs.readdirSync(dataDir)) {
      const p = path.join(dataDir, item);
      const stat = fs.statSync(p);
      if (!stat.isDirectory() && !APPROVED_DATA_FILES.includes(item)) {
        if (stat.size > 200 * 1024) {
          unapprovedHeavy.push(`${item} (${formatKB(stat.size)})`);
        }
      }
    }
    if (unapprovedHeavy.length > 0) {
      failures.push(`[Check 5 FAIL] Phát hiện tệp dữ liệu tĩnh mới > 200 KB chưa được cấp phép trong src/data/: ${unapprovedHeavy.join(', ')}`);
    } else {
      console.log(`   ✅ [Check 5 PASS] Không có tệp dữ liệu tĩnh nặng trái phép trong src/data/.`);
      passCount++;
    }
  }
}

// -------------------------------------------------------------
// GIAI ĐOẠN 2: POST-BUILD CHECKS
// -------------------------------------------------------------
if (stage === 'post' || stage === 'all') {
  console.log('\n🔍 [STAGE: POST-BUILD] Đang quét đầu ra Vite & Cloudflare Edge Worker bundle...');

  const distDir = path.join(root, 'dist');
  const distAssetsDir = path.join(distDir, 'assets');
  const workerFile = path.join(distDir, '_worker.js');

  if (!fs.existsSync(distDir)) {
    if (stage === 'post') {
      failures.push(`[Check 6-8 FAIL] Thư mục dist/ không tồn tại! Cần chạy build trước khi kiểm tra post-build.`);
    } else {
      console.log(`   ℹ️ [POST-BUILD SKIP] Thư mục dist/ chưa được build. Bỏ qua kiểm tra post-build.`);
    }
  } else {
    // Check 6: Frontend Component Chunks trong dist/assets/
    if (fs.existsSync(distAssetsDir)) {
      const assets = fs.readdirSync(distAssetsDir);
      const jsChunks = assets.filter(f => f.endsWith('.js'));
      const OFFLINE_CATALOG_WHITELIST = [
        'CrawlerModule',
        'seed-news-fallback',
        'games-catalog-fallback'
      ];
      let oversizedChunks = [];
      let adminAppChunk = null;

      const TRACKED_CHUNK_SPECS = [
        { key: 'index', prefix: 'index-' },
        { key: 'AdminApp', prefix: 'AdminApp-' },
        { key: 'locale-vi', prefix: 'locale-vi-' },
        { key: 'locale-en', prefix: 'locale-en-' },
        { key: 'zh', prefix: 'zh-' },
        { key: 'lo', prefix: 'lo-' },
        { key: 'th', prefix: 'th-' },
        { key: 'ru', prefix: 'ru-' },
      ];
      const trackedChunks = {};
      for (const spec of TRACKED_CHUNK_SPECS) {
        trackedChunks[spec.key] = null;
      }

      for (const chunk of jsChunks.slice().sort()) {
        const p = path.join(distAssetsDir, chunk);
        const s = fs.statSync(p).size;
        if (chunk.startsWith('AdminApp-')) {
          adminAppChunk = { name: chunk, size: s };
        }
        for (const spec of TRACKED_CHUNK_SPECS) {
          if (chunk.startsWith(spec.prefix) && (!trackedChunks[spec.key] || s > trackedChunks[spec.key].bytes)) {
            trackedChunks[spec.key] = {
              name: chunk,
              bytes: s,
              kib: Number((s / 1024).toFixed(2)),
              sha256: sha256File(p),
            };
          }
        }
        const isWhitelisted = OFFLINE_CATALOG_WHITELIST.some(prefix => chunk.startsWith(prefix));
        if (!isWhitelisted && s > 650 * 1024) {
          oversizedChunks.push(`${chunk} (${formatKB(s)})`);
        }
      }

      const ADMIN_APP_BUDGET_BYTES = 600 * 1024;
      let adminAppMarginBytes = null;
      let adminAppMarginKiB = null;
      if (adminAppChunk) {
        adminAppChunk.sha256 = sha256File(path.join(distAssetsDir, adminAppChunk.name));
        const adminKB = adminAppChunk.size / 1024;
        adminAppMarginBytes = ADMIN_APP_BUDGET_BYTES - adminAppChunk.size;
        adminAppMarginKiB = Number((600 - adminKB).toFixed(2));
        if (adminKB > 600) {
          failures.push(`[Check 6 FAIL] Chunk AdminApp (${adminAppChunk.name}: ${formatKB(adminAppChunk.size)} / ${adminAppChunk.size} B) vượt trần ngân sách cho phép (600 KB)!`);
        } else if (adminAppMarginKiB < 25) {
          warnings.push(`[Check 6.1 WARN] Chunk AdminApp (${formatKB(adminAppChunk.size)} | ${adminAppChunk.name}) chỉ còn dư địa ${adminAppMarginKiB} KiB (< 25 KiB) so với trần 600 KiB.`);
          console.log(`   ⚠️  [Check 6.1 PASS+WARN] Chunk AdminApp (${formatKB(adminAppChunk.size)} | ${adminAppChunk.name} | ${adminAppChunk.size} B | margin=${adminAppMarginKiB} KiB / ${adminAppMarginBytes} B).`);
          passCount++;
        } else {
          console.log(`   ✅ [Check 6.1 PASS] Chunk AdminApp (${formatKB(adminAppChunk.size)} | ${adminAppChunk.name} | ${adminAppChunk.size} B | margin=${adminAppMarginKiB} KiB / ${adminAppMarginBytes} B) duy trì mức tối ưu (< 600 KB).`);
          passCount++;
        }
      }

      if (oversizedChunks.length > 0) {
        failures.push(`[Check 6.2 FAIL] Phát hiện ${oversizedChunks.length} chunk component vượt quá 650 KB: ${oversizedChunks.join(', ')}`);
      } else {
        console.log(`   ✅ [Check 6.2 PASS] Tất cả các component chunks khác đều nằm trong ngân sách (< 650 KB).`);
        passCount++;
      }

      // §5(c) post-55979bb: deterministic chunk inventory for index, AdminApp & all 6 locale chunks
      console.log(`   📦 [Check 6.3 INFO] Core & Locale Chunk Inventory (name | bytes | KiB | sha256):`);
      for (const spec of TRACKED_CHUNK_SPECS) {
        const info = trackedChunks[spec.key];
        if (info) {
          console.log(`      - ${spec.key}: ${info.name} | ${info.bytes} B | ${info.kib.toFixed(2)} KiB | sha256=${info.sha256}`);
        } else {
          console.log(`      - ${spec.key}: MISSING`);
        }
      }

      // Check 7: Cloudflare Pages Edge Worker Bundle (dist/_worker.js)
      let workerBytes = null;
      let workerSha256 = null;
      if (fs.existsSync(workerFile)) {
        workerBytes = fs.statSync(workerFile).size;
        workerSha256 = sha256File(workerFile);
        const prevWorkerBytes = resolvePreviousWorkerBytes(args, process.env, root);
        const evalRes = evaluateWorkerBundleBudget(workerBytes, prevWorkerBytes);
        const deltaInfo =
          evalRes.deltaBytes !== null
            ? ` | delta=${evalRes.deltaBytes >= 0 ? '+' : ''}${formatKB(evalRes.deltaBytes)}`
            : '';
        console.log(`   ⚡ Edge Worker Bundle (dist/_worker.js): ${evalRes.workerMiB.toFixed(2)} MiB (${workerBytes} B${deltaInfo})`);
        if (!evalRes.passed) {
          failures.push(...evalRes.failures);
        } else {
          if (evalRes.warnings.length > 0) {
            warnings.push(...evalRes.warnings);
          } else {
            console.log(`   ✅ [Check 7 PASS] Edge Worker Bundle (${evalRes.workerMiB.toFixed(2)} MiB) đạt chuẩn tinh gọn tối ưu (cảnh báo > ${WORKER_WARN_MIB.toFixed(2)} MiB, trần ${WORKER_HARD_LIMIT_MB.toFixed(2)} MB).`);
          }
          passCount++;
        }
      } else {
        failures.push(`[Check 7 FAIL] Không tìm thấy file dist/_worker.js sau build!`);
      }

      // Check 8: Tổng dung lượng thư mục dist/
      const distStats = getDirStats(distDir);
      const distTotalBytes = distStats.bytes;
      const distTotalMB = distTotalBytes / (1024 * 1024);
      console.log(`   📦 Tổng dung lượng thư mục phân phối dist/: ${formatMB(distTotalBytes)}`);
      if (distTotalMB > 90.0) {
        failures.push(`[Check 8 FAIL] Thư mục dist/ (${formatMB(distTotalBytes)}) vượt quá ngân sách phân phối (90.00 MB)!`);
      } else if (distTotalMB > 85.0) {
        warnings.push(`[Check 8 WARN] Thư mục dist/ (${formatMB(distTotalBytes)}) đang tiệm cận mức 85 MB.`);
        passCount++;
      } else {
        console.log(`   ✅ [Check 8 PASS] Thư mục dist/ (${formatMB(distTotalBytes)}) đạt chuẩn phân phối tối ưu (<= 85.00 MB).`);
        passCount++;
      }

      // Single canonical machine-readable measurement (Koda K1 / A1): exact disk fs.statSync KiB/MiB + bytes + SHA-256
      const canonicalLeanMetrics = {
        unit: 'KiB/MiB (1024-byte disk fs.statSync)',
        adminAppChunk: adminAppChunk ? adminAppChunk.name : null,
        adminAppBytes: adminAppChunk ? adminAppChunk.size : null,
        adminAppKiB: adminAppChunk ? Number((adminAppChunk.size / 1024).toFixed(2)) : null,
        adminAppMarginBytes,
        adminAppMarginKiB,
        adminAppSha256: adminAppChunk ? adminAppChunk.sha256 : null,
        workerBytes,
        workerMiB: workerBytes !== null ? Number((workerBytes / (1024 * 1024)).toFixed(2)) : null,
        workerSha256,
        distFileCount: distStats.fileCount,
        distBytes: distTotalBytes,
        distMiB: Number((distTotalBytes / (1024 * 1024)).toFixed(2)),
        trackedChunks,
      };
      console.log(`CANONICAL_LEAN_METRICS=${JSON.stringify(canonicalLeanMetrics)}`);
    } else {
      failures.push(`[Check 6-8 FAIL] Không tìm thấy thư mục dist/assets sau build!`);
    }
  }
}

// -------------------------------------------------------------
// TỔNG KẾT & KẾT QUẢ
// -------------------------------------------------------------
console.log('\n' + '-'.repeat(80));
console.log(`📊 BÁO CÁO KẾT QUẢ KIỂM TRA LEAN GUARD:`);
console.log(`   - Bài kiểm tra đạt (PASS): ${passCount}`);
console.log(`   - Cảnh báo (WARNINGS):   ${warnings.length}`);
console.log(`   - Vi phạm chặn (FAILURES): ${failures.length}`);

if (warnings.length > 0) {
  console.log('\n⚠️  DANH SÁCH CẢNH BÁO:');
  warnings.forEach(w => console.log(`   ${w}`));
}

  if (failures.length > 0) {
    console.log('\n❌ DANH SÁCH VI PHẠM CẦN KHẮC PHỤC NGAY:');
    failures.forEach(f => console.log(`   ${f}`));
    console.log('\n🛑 [LEAN GUARD BLOCKED] Quy trình dừng lại do vi phạm ngân sách kích thước.');
    console.log('='.repeat(80));
    return 1;
  } else {
    console.log('\n🎉 [LEAN GUARD PASSED] Toàn bộ ngân sách kích thước hệ thống đạt chuẩn 100%!');
    console.log('='.repeat(80));
    return 0;
  }
}

if (require.main === module) {
  process.exit(runLeanGuardCli(process.argv.slice(2)));
}

module.exports = {
  WORKER_HARD_LIMIT_MB,
  WORKER_WARN_MIB,
  WORKER_JUMP_WARN_BYTES,
  resolvePreviousWorkerBytes,
  evaluateWorkerBundleBudget,
  runLeanGuardCli,
};
