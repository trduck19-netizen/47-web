const { execSync } = require('child_process');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const REPO_ROOT = path.resolve(__dirname, '..');
const DIST_DIR = path.resolve(REPO_ROOT, 'dist');

function parseArgValue(flag) {
  const argv = process.argv.slice(2);
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === flag && argv[i + 1]) return argv[i + 1];
    if (argv[i].startsWith(`${flag}=`)) return argv[i].slice(flag.length + 1);
  }
  return null;
}

function assertSafeDistCleanupTarget() {
  if (!fs.existsSync(path.join(REPO_ROOT, 'package.json')) || !fs.existsSync(path.join(REPO_ROOT, 'vite.config.ts'))) {
    throw new Error(`Refusing to clean dist/: checkout root markers missing at ${REPO_ROOT}`);
  }
  const rel = path.relative(REPO_ROOT, DIST_DIR);
  if (rel !== 'dist' || path.isAbsolute(rel)) {
    throw new Error(`Refusing to clean unsafe dist path: ${DIST_DIR}`);
  }
}

function walkFilesRelativePosix(rootDir) {
  const absRoot = path.resolve(rootDir);
  if (!fs.existsSync(absRoot)) return [];
  const out = [];
  const walk = (dir) => {
    for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, ent.name);
      if (ent.isDirectory()) walk(full);
      else if (ent.isFile()) {
        out.push({ rel: path.relative(absRoot, full).split(path.sep).join('/'), full });
      }
    }
  };
  walk(absRoot);
  out.sort((a, b) => (a.rel < b.rel ? -1 : a.rel > b.rel ? 1 : 0));
  return out;
}

function writeFullManifestOutsideDist(manifestPath, meta) {
  const absManifest = path.resolve(REPO_ROOT, manifestPath);
  const relToDist = path.relative(DIST_DIR, absManifest);
  if (relToDist === '' || (!relToDist.startsWith('..') && !path.isAbsolute(relToDist))) {
    throw new Error(`Manifest path (${absManifest}) MUST be outside dist/ (${DIST_DIR})`);
  }
  const walked = walkFilesRelativePosix(DIST_DIR);
  const files = [];
  let totalBytes = 0;
  let adminAppEntry = null;
  let workerEntry = null;
  for (const item of walked) {
    const stat = fs.statSync(item.full);
    const sha256 = crypto.createHash('sha256').update(fs.readFileSync(item.full)).digest('hex');
    const rec = { path: item.rel, bytes: stat.size, sha256 };
    files.push(rec);
    totalBytes += stat.size;
    if (/^assets\/AdminApp-[^/]+\.js$/i.test(item.rel)) adminAppEntry = rec;
    else if (item.rel === '_worker.js') workerEntry = rec;
  }
  const digestInput = files.map((f) => `${f.path}:${f.bytes}:${f.sha256}`).join('\n');
  const manifestDigestSha256 = crypto.createHash('sha256').update(digestInput, 'utf8').digest('hex');
  const manifest = {
    schemaVersion: 1,
    sha: meta.sha,
    fullSha: meta.fullSha,
    buildTime: meta.buildTime,
    publicEnvKeys: meta.publicEnvKeys,
    totalFiles: files.length,
    totalBytes,
    manifestDigestSha256,
    canonicalLeanMetrics: {
      unit: 'KiB/MiB (1024-byte disk fs.statSync)',
      adminAppChunk: adminAppEntry ? path.posix.basename(adminAppEntry.path) : null,
      adminAppBytes: adminAppEntry ? adminAppEntry.bytes : null,
      adminAppKiB: adminAppEntry ? Number((adminAppEntry.bytes / 1024).toFixed(2)) : null,
      adminAppSha256: adminAppEntry ? adminAppEntry.sha256 : null,
      workerBytes: workerEntry ? workerEntry.bytes : null,
      workerMiB: workerEntry ? Number((workerEntry.bytes / (1024 * 1024)).toFixed(2)) : null,
      workerSha256: workerEntry ? workerEntry.sha256 : null,
      distFileCount: files.length,
      distBytes: totalBytes,
      distMiB: Number((totalBytes / (1024 * 1024)).toFixed(2)),
    },
    files,
  };
  fs.mkdirSync(path.dirname(absManifest), { recursive: true });
  fs.writeFileSync(absManifest, JSON.stringify(manifest, null, 2) + '\n', 'utf8');
  console.log(`   🧾 Full dist manifest written outside dist/: ${absManifest} (files=${files.length}, digest=${manifestDigestSha256.slice(0, 16)})`);
}

console.log('🛡️ 0. Scanning UI code for hardcoded Vietnamese strings (i18n Guard)...');
execSync('node scripts/check-hardcoded-i18n.cjs', { stdio: 'inherit' });

console.log('🔍 0.5. Running TypeScript Type Check on Homepage Sections (tsc --noEmit)...');
try {
  execSync('npx tsc -p tsconfig.homepage.json --noEmit', { stdio: 'inherit', shell: true });
} catch (err) {
  console.error('❌ [Build Error] TypeScript strict type check failed! Please fix all type errors before building.');
  process.exit(1);
}

console.log('🛡️ 0.55. Scanning React Hooks order invariants (AST check:hooks)...');
try {
  execSync('node scripts/check-react-hooks-order.mjs', { stdio: 'inherit' });
} catch (err) {
  console.error('❌ [Build Error] React Hook order check failed! Move hooks above early returns.');
  process.exit(1);
}

console.log('🛡️ 0.6. Running Pre-build Asset & Media Budget Check (Lean Guard)...');
try {
  execSync('node scripts/check-lean-budgets.cjs --stage=pre', { stdio: 'inherit' });
} catch (err) {
  console.error('❌ [Build Error] Lean Guard pre-build check failed! Media or static data exceeds budget.');
  process.exit(1);
}

console.log('📦 1. Building Vite Frontend (clean verified dist/)...');
assertSafeDistCleanupTarget();
if (fs.existsSync(DIST_DIR)) {
  fs.rmSync(DIST_DIR, { recursive: true, force: true });
}
execSync('npx vite build', { stdio: 'inherit' });

console.log('⚡ 2. Compiling Cloudflare Pages Edge Worker bundle...');
let commitHash = process.env.COMMIT_HASH || process.env.CF_PAGES_COMMIT_SHA || '';
let fullSha = '';
try {
  fullSha = execSync('git rev-parse HEAD').toString().trim();
} catch {}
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

const buildTime = process.env.BUILD_TIME || new Date().toISOString();
console.log(`   🏷️ Injected Build ID: ${commitHash} (${buildTime})`);
execSync(`npx esbuild functions/_worker.ts --bundle --minify-whitespace --minify-syntax --target=es2022 --format=esm --define:__BUILD_ID__="'${commitHash}'" --define:__BUILD_TIME__="'${buildTime}'" --outfile=dist/_worker.js`, { stdio: 'inherit' });

console.log('📄 3. Ensuring _routes.json in dist/ ...');
const routesSrc = path.join(REPO_ROOT, 'public', '_routes.json');
const routesDist = path.join(DIST_DIR, '_routes.json');
if (fs.existsSync(routesSrc)) {
  fs.copyFileSync(routesSrc, routesDist);
  console.log('   _routes.json copied to dist/_routes.json');
}

// Verify mandatory outputs were regenerated after clean wipe
const assetsDir = path.join(DIST_DIR, 'assets');
const hasAdminApp = fs.existsSync(assetsDir) && fs.readdirSync(assetsDir).some((f) => /^AdminApp-.*\.js$/.test(f));
for (const reqFile of [path.join(DIST_DIR, 'index.html'), path.join(DIST_DIR, '_worker.js'), routesDist]) {
  if (!fs.existsSync(reqFile)) {
    console.error(`❌ [Build Error] Mandatory build output missing after clean build: ${reqFile}`);
    process.exit(1);
  }
}
if (!hasAdminApp) {
  console.error('❌ [Build Error] Mandatory AdminApp chunk missing from dist/assets/ after clean build!');
  process.exit(1);
}

console.log('🛡️ 4. Running Post-build Chunk & Worker Budget Check (Lean Guard)...');
try {
  execSync('node scripts/check-lean-budgets.cjs --stage=post', { stdio: 'inherit' });
} catch (err) {
  console.error('❌ [Build Error] Lean Guard post-build check failed! JS chunks or Worker bundle exceeds budget.');
  process.exit(1);
}

const manifestOut = parseArgValue('--manifest-out') || process.env.BUILD_MANIFEST_OUT || null;
if (manifestOut) {
  const publicEnvKeys = Object.keys(process.env)
    .filter((k) => k.startsWith('VITE_') && String(process.env[k] || '').trim().length > 0)
    .sort();
  writeFullManifestOutsideDist(manifestOut, {
    sha: commitHash,
    fullSha: fullSha || null,
    buildTime,
    publicEnvKeys,
  });
}

console.log('✅ Build completed successfully with active Cloudflare Edge Worker bundle (dist/_worker.js)!');
