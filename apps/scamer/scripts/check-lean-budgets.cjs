#!/usr/bin/env node
/**
 * Scamer Lean Guard Scanner (The 6-Step Lean Architecture Protocol)
 * Budgets:
 * - public/ single image <= 350 KB, zero duplicate filename extensions
 * - AdminApp chunk <= 400 KB, any single JS chunk <= 500 KB
 * - dist/_worker.js <= 3.00 MB
 * - dist/ total <= 20.00 MB
 */
const fs = require('node:fs');
const path = require('node:path');

const APP_ROOT = path.resolve(__dirname, '..');
const args = process.argv.slice(2);
const stageArg = args.find((a) => a.startsWith('--stage='));
const stage = stageArg ? stageArg.split('=')[1] : 'all';

const failures = [];
let passCount = 0;

function dirSize(dir) {
  if (!fs.existsSync(dir)) return 0;
  let total = 0;
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, ent.name);
    total += ent.isDirectory() ? dirSize(p) : fs.statSync(p).size;
  }
  return total;
}

if (stage === 'pre' || stage === 'all') {
  const pubDir = path.join(APP_ROOT, 'public');
  const seenBase = new Map();
  if (fs.existsSync(pubDir)) {
    for (const ent of fs.readdirSync(pubDir, { withFileTypes: true })) {
      if (!ent.isFile()) continue;
      const ext = path.extname(ent.name).toLowerCase();
      if (['.png', '.jpg', '.jpeg', '.webp', '.gif', '.svg'].includes(ext)) {
        const base = path.basename(ent.name, ext).toLowerCase();
        const list = seenBase.get(base) || [];
        list.push(ent.name);
        seenBase.set(base, list);
        const sz = fs.statSync(path.join(pubDir, ent.name)).size;
        if (sz > 350 * 1024) failures.push(`public/${ent.name} (${(sz / 1024).toFixed(1)} KB) > 350 KB`);
      }
    }
    for (const [base, list] of seenBase.entries()) {
      if (list.length > 1) failures.push(`Duplicate media base name in public/: ${base} (${list.join(', ')})`);
    }
  }
  passCount++;
}

if (stage === 'post' || stage === 'all') {
  const distDir = path.join(APP_ROOT, 'dist');
  const assetsDir = path.join(distDir, 'assets');
  const workerPath = path.join(distDir, '_worker.js');

  if (!fs.existsSync(distDir)) {
    failures.push('dist/ missing after build');
  } else {
    if (fs.existsSync(assetsDir)) {
      for (const f of fs.readdirSync(assetsDir)) {
        if (!f.endsWith('.js')) continue;
        const sz = fs.statSync(path.join(assetsDir, f)).size;
        const kb = sz / 1024;
        if (f.startsWith('ScamerAdminApp-') && kb > 400) {
          failures.push(`Admin chunk ${f} (${kb.toFixed(1)} KB) > 400 KB`);
        } else if (kb > 500) {
          failures.push(`JS chunk ${f} (${kb.toFixed(1)} KB) > 500 KB`);
        }
      }
      passCount++;
    }

    if (!fs.existsSync(workerPath)) {
      failures.push('dist/_worker.js missing');
    } else {
      const workerMB = fs.statSync(workerPath).size / (1024 * 1024);
      console.log(`[scamer-lean] dist/_worker.js = ${workerMB.toFixed(2)} MB (budget <= 3.00 MB)`);
      if (workerMB > 3.0) failures.push(`dist/_worker.js (${workerMB.toFixed(2)} MB) > 3.00 MB`);
      else passCount++;
    }

    const totalMB = dirSize(distDir) / (1024 * 1024);
    console.log(`[scamer-lean] dist/ total = ${totalMB.toFixed(2)} MB (budget <= 20.00 MB)`);
    if (totalMB > 20.0) failures.push(`dist/ total (${totalMB.toFixed(2)} MB) > 20.00 MB`);
    else passCount++;
  }
}

if (failures.length > 0) {
  console.error('[scamer-lean] BLOCKED:', failures.join(' | '));
  process.exit(1);
}
console.log(`[scamer-lean] PASSED (${passCount} checks, 0 violations).`);
