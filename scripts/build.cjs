const { execSync } = require('child_process');
const fs = require('fs');
const path = require('path');

console.log('🛡️ 0. Scanning UI code for hardcoded Vietnamese strings (i18n Guard)...');
execSync('node scripts/check-hardcoded-i18n.cjs', { stdio: 'inherit' });

console.log('🔍 0.5. Running TypeScript Type Check on Homepage Sections (tsc --noEmit)...');
try {
  execSync('npx tsc -p tsconfig.homepage.json --noEmit', { stdio: 'inherit', shell: true });
} catch (err) {
  console.error('❌ [Build Error] TypeScript strict type check failed! Please fix all type errors before building.');
  process.exit(1);
}

console.log('🛡️ 0.6. Running Pre-build Asset & Media Budget Check (Lean Guard)...');
try {
  execSync('node scripts/check-lean-budgets.cjs --stage=pre', { stdio: 'inherit' });
} catch (err) {
  console.error('❌ [Build Error] Lean Guard pre-build check failed! Media or static data exceeds budget.');
  process.exit(1);
}

console.log('📦 1. Building Vite Frontend...');
const distAssets = path.join(__dirname, '..', 'dist', 'assets');
if (fs.existsSync(distAssets)) {
  fs.rmSync(distAssets, { recursive: true, force: true });
}
const distIcons = path.join(__dirname, '..', 'dist', 'game_icons');
if (fs.existsSync(distIcons)) {
  fs.rmSync(distIcons, { recursive: true, force: true });
}
execSync('npx vite build', { stdio: 'inherit' });

console.log('⚡ 2. Compiling Cloudflare Pages Edge Worker bundle...');
let commitHash = process.env.COMMIT_HASH || process.env.CF_PAGES_COMMIT_SHA || '';
if (!commitHash) {
  try {
    commitHash = execSync('git rev-parse --short HEAD').toString().trim();
  } catch {}
}
if (!commitHash) commitHash = 'unknown';

const requireClean =
  process.env.STRICT_CLEAN_BUILD === '1' || process.argv.includes('--require-clean');

try {
  const dirtyLines = execSync('git status --porcelain')
    .toString()
    .trim()
    .split(/\r?\n/)
    .filter(Boolean);
  if (dirtyLines.length > 0) {
    if (requireClean) {
      console.error(
        `❌ [Build Error] Working tree is dirty (${dirtyLines.length} uncommitted entries). Commit code first so X-Build-Id matches HEAD (${commitHash})!\n` +
          dirtyLines.slice(0, 15).join('\n')
      );
      process.exit(1);
    }
    console.warn(`⚠️ [Build Warning] Git working tree has uncommitted changes! Active HEAD is ${commitHash}. If this is a release build, commit first before deploying.`);
  }
} catch {}

const buildTime = new Date().toISOString();
console.log(`   🏷️ Injected Build ID: ${commitHash} (${buildTime})`);
execSync(`npx esbuild functions/_worker.ts --bundle --minify-whitespace --minify-syntax --target=es2022 --format=esm --define:__BUILD_ID__="'${commitHash}'" --define:__BUILD_TIME__="'${buildTime}'" --outfile=dist/_worker.js`, { stdio: 'inherit' });

console.log('📄 3. Ensuring _routes.json in dist/ ...');
const routesSrc = path.join(__dirname, '..', 'public', '_routes.json');
const routesDist = path.join(__dirname, '..', 'dist', '_routes.json');
if (fs.existsSync(routesSrc)) {
  fs.copyFileSync(routesSrc, routesDist);
  console.log('   _routes.json copied to dist/_routes.json');
}

console.log('🛡️ 4. Running Post-build Chunk & Worker Budget Check (Lean Guard)...');
try {
  execSync('node scripts/check-lean-budgets.cjs --stage=post', { stdio: 'inherit' });
} catch (err) {
  console.error('❌ [Build Error] Lean Guard post-build check failed! JS chunks or Worker bundle exceeds budget.');
  process.exit(1);
}

console.log('✅ Build completed successfully with active Cloudflare Edge Worker bundle (dist/_worker.js)!');
