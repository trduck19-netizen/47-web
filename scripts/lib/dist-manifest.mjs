import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

function sha256File(filePath) {
  const hash = crypto.createHash('sha256');
  hash.update(fs.readFileSync(filePath));
  return hash.digest('hex');
}

export function walkFilesRelativePosix(rootDir) {
  const absRoot = path.resolve(rootDir);
  if (!fs.existsSync(absRoot)) return [];
  const out = [];
  const walk = (dir) => {
    const entries = fs.readdirSync(dir, { withFileTypes: true });
    for (const ent of entries) {
      const full = path.join(dir, ent.name);
      if (ent.isDirectory()) {
        walk(full);
      } else if (ent.isFile()) {
        const rel = path.relative(absRoot, full).split(path.sep).join('/');
        out.push({ rel, full });
      }
    }
  };
  walk(absRoot);
  out.sort((a, b) => (a.rel < b.rel ? -1 : a.rel > b.rel ? 1 : 0));
  return out;
}

export function isPathInsideDir(targetPath, dirPath) {
  const absTarget = path.resolve(targetPath);
  const absDir = path.resolve(dirPath);
  const rel = path.relative(absDir, absTarget);
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

export function computeDistManifest({
  distDir,
  sha = 'unknown',
  fullSha = null,
  buildTime = null,
  publicEnvKeys = [],
}) {
  const absDist = path.resolve(distDir);
  const walked = walkFilesRelativePosix(absDist);
  const files = [];
  let totalBytes = 0;
  let adminAppEntry = null;
  let workerEntry = null;

  for (const item of walked) {
    const stat = fs.statSync(item.full);
    const digest = sha256File(item.full);
    const rec = {
      path: item.rel,
      bytes: stat.size,
      sha256: digest,
    };
    files.push(rec);
    totalBytes += stat.size;
    if (/^assets\/AdminApp-[^/]+\.js$/i.test(item.rel)) {
      adminAppEntry = rec;
    } else if (item.rel === '_worker.js') {
      workerEntry = rec;
    }
  }

  const digestInput = files.map((f) => `${f.path}:${f.bytes}:${f.sha256}`).join('\n');
  const manifestDigestSha256 = crypto.createHash('sha256').update(digestInput, 'utf8').digest('hex');

  const canonicalLeanMetrics = {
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
  };

  return {
    schemaVersion: 1,
    sha,
    fullSha: fullSha || null,
    buildTime: buildTime || null,
    publicEnvKeys: Array.from(new Set(publicEnvKeys)).sort(),
    totalFiles: files.length,
    totalBytes,
    manifestDigestSha256,
    canonicalLeanMetrics,
    files,
  };
}

export function writeDistManifestFile(manifest, manifestPath, distDir) {
  const absManifest = path.resolve(manifestPath);
  if (distDir && isPathInsideDir(absManifest, distDir)) {
    throw new Error(`Manifest path (${absManifest}) MUST be stored outside distDir (${path.resolve(distDir)})`);
  }
  fs.mkdirSync(path.dirname(absManifest), { recursive: true });
  fs.writeFileSync(absManifest, JSON.stringify(manifest, null, 2) + '\n', 'utf8');
  return absManifest;
}

export function verifyDistAgainstManifest({ distDir, manifestPath, expectedShortSha = null }) {
  const errors = [];
  const absDist = path.resolve(distDir);
  const absManifest = path.resolve(manifestPath);

  if (!fs.existsSync(absDist)) {
    return { ok: false, errors: [`DIST_MISSING: ${absDist}`] };
  }
  if (!fs.existsSync(absManifest)) {
    return { ok: false, errors: [`MANIFEST_MISSING: ${absManifest}`] };
  }
  if (isPathInsideDir(absManifest, absDist)) {
    return { ok: false, errors: [`MANIFEST_INSIDE_DIST: manifest must live outside ${absDist}`] };
  }

  let manifest;
  try {
    manifest = JSON.parse(fs.readFileSync(absManifest, 'utf8'));
  } catch (err) {
    return { ok: false, errors: [`MANIFEST_INVALID_JSON: ${err?.message || err}`] };
  }

  if (!manifest || !Array.isArray(manifest.files) || manifest.files.length === 0) {
    return { ok: false, errors: ['MANIFEST_EMPTY_FILES'] };
  }

  if (expectedShortSha && manifest.sha && String(manifest.sha).toLowerCase() !== String(expectedShortSha).toLowerCase()) {
    errors.push(`SHA_MISMATCH: expected=${expectedShortSha} manifest=${manifest.sha}`);
  }

  const expectedMap = new Map();
  for (const entry of manifest.files) {
    if (!entry || typeof entry.path !== 'string' || typeof entry.sha256 !== 'string' || typeof entry.bytes !== 'number') {
      errors.push(`MANIFEST_MALFORMED_ENTRY: ${JSON.stringify(entry)}`);
      continue;
    }
    expectedMap.set(entry.path, entry);
  }

  const actualWalked = walkFilesRelativePosix(absDist);
  const actualMap = new Map();
  let actualTotalBytes = 0;

  for (const item of actualWalked) {
    const stat = fs.statSync(item.full);
    const digest = sha256File(item.full);
    actualMap.set(item.rel, { path: item.rel, bytes: stat.size, sha256: digest });
    actualTotalBytes += stat.size;
  }

  const extraFiles = [];
  const missingFiles = [];
  const mismatchedFiles = [];

  for (const [rel, act] of actualMap.entries()) {
    if (!expectedMap.has(rel)) {
      extraFiles.push(rel);
      continue;
    }
    const exp = expectedMap.get(rel);
    if (act.bytes !== exp.bytes || act.sha256 !== exp.sha256) {
      mismatchedFiles.push({
        path: rel,
        expectedBytes: exp.bytes,
        actualBytes: act.bytes,
        expectedSha256: exp.sha256,
        actualSha256: act.sha256,
      });
    }
  }

  for (const rel of expectedMap.keys()) {
    if (!actualMap.has(rel)) {
      missingFiles.push(rel);
    }
  }

  if (extraFiles.length > 0) {
    errors.push(`EXTRA_FILES (${extraFiles.length}): ${extraFiles.slice(0, 10).join(', ')}`);
  }
  if (missingFiles.length > 0) {
    errors.push(`MISSING_FILES (${missingFiles.length}): ${missingFiles.slice(0, 10).join(', ')}`);
  }
  if (mismatchedFiles.length > 0) {
    errors.push(
      `HASH_OR_SIZE_MISMATCH (${mismatchedFiles.length}): ${mismatchedFiles
        .slice(0, 5)
        .map((m) => `${m.path} (bytes ${m.actualBytes}/${m.expectedBytes}, sha ${m.actualSha256.slice(0, 12)}/${m.expectedSha256.slice(0, 12)})`)
        .join('; ')}`
    );
  }

  return {
    ok: errors.length === 0,
    errors,
    checkedFiles: actualMap.size,
    expectedFiles: expectedMap.size,
    totalBytes: actualTotalBytes,
    sha: manifest.sha || null,
    manifestDigestSha256: manifest.manifestDigestSha256 || null,
    canonicalLeanMetrics: manifest.canonicalLeanMetrics || null,
  };
}
