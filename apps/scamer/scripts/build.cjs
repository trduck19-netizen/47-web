const { execSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const appRoot = path.join(__dirname, '..');

console.log('🛡️ 0. Scanning Scamer UI code for hardcoded Vietnamese strings (Rule 12 i18n Guard)...');
execSync('node scripts/check-hardcoded-i18n.cjs', { cwd: appRoot, stdio: 'inherit' });

console.log('🔍 0.5. Running TypeScript Type Check (tsc --noEmit)...');
execSync('npx tsc --noEmit', { cwd: appRoot, stdio: 'inherit', shell: true });

console.log('🛡️ 0.6. Running Pre-build Lean Guard Check...');
execSync('node scripts/check-lean-budgets.cjs --stage=pre', { cwd: appRoot, stdio: 'inherit' });

console.log('📦 1. Building Vite Frontend...');
const distAssets = path.join(appRoot, 'dist', 'assets');
if (fs.existsSync(distAssets)) {
  fs.rmSync(distAssets, { recursive: true, force: true });
}
execSync('npx vite build', { cwd: appRoot, stdio: 'inherit', shell: true });

console.log('⚡ 2. Compiling Cloudflare Pages Edge Worker bundle (dist/_worker.js)...');
let commitHash = process.env.COMMIT_HASH || process.env.CF_PAGES_COMMIT_SHA || '';
if (!commitHash) {
  try {
    commitHash = execSync('git rev-parse --short HEAD', { cwd: appRoot }).toString().trim();
  } catch {}
}
if (!commitHash) commitHash = 'unknown';

const buildTime = new Date().toISOString();
console.log(`   🏷️ Injected Build ID: ${commitHash} (${buildTime})`);
execSync(
  `npx esbuild functions/_worker.ts --bundle --target=es2022 --format=esm --define:__BUILD_ID__="'${commitHash}'" --define:__BUILD_TIME__="'${buildTime}'" --outfile=dist/_worker.js`,
  { cwd: appRoot, stdio: 'inherit', shell: true }
);

console.log('📄 3. Copying _routes.json & _headers to dist/ ...');
for (const fname of ['_routes.json', '_headers', 'robots.txt']) {
  const src = path.join(appRoot, 'public', fname);
  const dst = path.join(appRoot, 'dist', fname);
  if (fs.existsSync(src)) fs.copyFileSync(src, dst);
}

console.log('🛡️ 4. Running Post-build Lean Guard Check...');
execSync('node scripts/check-lean-budgets.cjs --stage=post', { cwd: appRoot, stdio: 'inherit' });

console.log('✅ Scamer build completed cleanly!');
