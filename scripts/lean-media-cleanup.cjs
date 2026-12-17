/**
 * Safe Static Media Library Cleanup Script (Strict Pre-Check Protocol)
 * Reference: Step 3 Plan (plan_dot_3_lean_media_optimization.md)
 *
 * Safety rules:
 * 1. Scan all files inside public/game_icons/
 * 2. Identify legacy image files (.jpg, .jpeg, .png)
 * 3. ONLY DELETE when a matching .webp file exists and is > 0 bytes
 * 4. Record exact measurements and audit logs
 */

const fs = require('fs');
const path = require('path');

const ICONS_DIR = path.join(__dirname, '..', 'public', 'game_icons');

if (!fs.existsSync(ICONS_DIR)) {
  console.error('❌ Directory not found:', ICONS_DIR);
  process.exit(1);
}

const allFiles = fs.readdirSync(ICONS_DIR);
console.log(`🔍 Initial file count in public/game_icons: ${allFiles.length} files`);

let initialTotalBytes = 0;
allFiles.forEach(f => {
  initialTotalBytes += fs.statSync(path.join(ICONS_DIR, f)).size;
});
console.log(`📊 Initial total size: ${(initialTotalBytes / (1024 * 1024)).toFixed(2)} MB\n`);

let deletedCount = 0;
let deletedBytes = 0;
let skippedCount = 0;
const deletedList = [];
const skippedList = [];

for (const file of allFiles) {
  const ext = path.extname(file).toLowerCase();
  if (ext === '.jpg' || ext === '.jpeg' || ext === '.png') {
    const baseSlug = path.basename(file, ext);
    const targetWebpFile = `${baseSlug}.webp`;
    const targetWebpPath = path.join(ICONS_DIR, targetWebpFile);

    // Strict Pre-Check: only delete if a matching .webp exists and is > 0 bytes
    if (fs.existsSync(targetWebpPath)) {
      const webpStat = fs.statSync(targetWebpPath);
      if (webpStat.size > 0) {
        const filePath = path.join(ICONS_DIR, file);
        const fileStat = fs.statSync(filePath);
        deletedBytes += fileStat.size;
        deletedCount++;
        deletedList.push({ file, size: fileStat.size, targetWebpFile });
        fs.unlinkSync(filePath);
      } else {
        skippedCount++;
        skippedList.push({ file, reason: 'Matching .webp file is 0 bytes' });
      }
    } else {
      skippedCount++;
      skippedList.push({ file, reason: 'Matching .webp file not found' });
    }
  }
}

const remainingFiles = fs.readdirSync(ICONS_DIR);
let finalTotalBytes = 0;
remainingFiles.forEach(f => {
  finalTotalBytes += fs.statSync(path.join(ICONS_DIR, f)).size;
});

console.log('====================================================');
console.log('✅ STATIC MEDIA CLEANUP RESULTS:');
console.log(`   - Files safely deleted: ${deletedCount} files`);
console.log(`   - Space reclaimed: ${(deletedBytes / (1024 * 1024)).toFixed(2)} MB`);
console.log(`   - Files skipped (unmet preconditions): ${skippedCount} files`);
if (skippedList.length > 0) {
  console.log('   ⚠️ Skipped files:', skippedList);
}
console.log('----------------------------------------------------');
console.log(`   - Remaining files: ${remainingFiles.length} files`);
console.log(`   - Remaining total size: ${(finalTotalBytes / (1024 * 1024)).toFixed(2)} MB`);
console.log(`   - Size reduction: ${(((initialTotalBytes - finalTotalBytes) / initialTotalBytes) * 100).toFixed(2)}%`);
console.log('====================================================');

// Write measured results to JSON log file (Gate 2: Zero-manual-copy numbers)
const logOutput = {
  timestamp: new Date().toISOString(),
  initialFileCount: allFiles.length,
  initialTotalBytes,
  initialTotalMB: Number((initialTotalBytes / (1024 * 1024)).toFixed(2)),
  deletedCount,
  deletedBytes,
  deletedMB: Number((deletedBytes / (1024 * 1024)).toFixed(2)),
  remainingFileCount: remainingFiles.length,
  remainingTotalBytes: finalTotalBytes,
  remainingTotalMB: Number((finalTotalBytes / (1024 * 1024)).toFixed(2)),
  reductionPercentage: Number((((initialTotalBytes - finalTotalBytes) / initialTotalBytes) * 100).toFixed(2))
};

fs.writeFileSync(
  path.join(__dirname, '..', 'docs', 'lean_media_cleanup_result.json'),
  JSON.stringify(logOutput, null, 2),
  'utf8'
);
console.log('📄 Wrote measured cleanup results to docs/lean_media_cleanup_result.json');
