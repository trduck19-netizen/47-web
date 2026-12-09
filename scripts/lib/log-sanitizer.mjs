import path from 'node:path';

// Matches ANSI CSI (\x1b[...m, cursor codes) and OSC (\x1b]...BEL/ST) sequences
const ANSI_ESCAPE_RE = /\x1B(?:\[[0-?]*[ -/]*[@-~]|\][^\x07\x1B]*(?:\x07|\x1B\\))/g;

// Patterns detecting leaked workstation/user-home paths in logs or JSON artifacts
// Stop strictly at whitespace & grouping punctuation so adjacent prose/paths are never swallowed,
// match case-insensitively (`c:\users\...`), and cover JSON-escaped double backslashes (`C:\\Users\\...`).
const WIN_USER_PATH_RE = /[A-Za-z]:\\{1,2}Users\\{1,2}[^\\\s"'`,;(){}[\]]+(?:\\{1,2}[^\s"'`,;(){}[\]]*)?/gi;
const WIN_USER_FWD_PATH_RE = /[A-Za-z]:\/Users\/[^/\s"'`,;(){}[\]]+(?:\/[^\s"'`,;(){}[\]]*)?/gi;
const REL_USER_TRAVERSAL_RE = /(?:\.\.[\\/])+Users[\\/][^/\\\s"'`,;(){}[\]]+(?:[\\/][^\s"'`,;(){}[\]]*)?/gi;
const UNIX_HOME_PATH_RE = /(?:^|(?<=[\s="'`(]))\/(?:Users|home)\/[A-Za-z0-9._-]+(?:\/[^\s"'`,;(){}[\]]*)?/gi;

function escapeRegex(str) {
  return String(str).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function baseLabelFromMatchedPath(rawMatch) {
  const normalized = String(rawMatch || '').replace(/\\/g, '/').replace(/\/+$/, '');
  const parts = normalized.split('/').filter(Boolean);
  const last = parts[parts.length - 1] || '';
  if (!last || /^Users$/i.test(last) || /^home$/i.test(last)) return '';
  // Never leak the bare username segment (`C:\Users\<user>` or `/Users/<user>` with no subpath)
  if (parts.length >= 2 && /^(?:Users|home)$/i.test(parts[parts.length - 2])) return '';
  return last;
}

export function stripAnsi(text) {
  return String(text ?? '').replace(ANSI_ESCAPE_RE, '');
}

/**
 * Formats a single file/directory path for machine-readable logs & summaries without leaking
 * host usernames (`C:\Users\<user>\...`, `../../Users/<user>/...`) or drive-rooted local paths.
 */
export function formatLogPathLabel(targetPath, repoRoot = process.cwd(), externalTag = 'EXTERNAL_PATH') {
  if (!targetPath) return '';
  const absRepo = path.resolve(repoRoot);
  const absTarget = path.resolve(targetPath);
  const rel = path.relative(absRepo, absTarget).replace(/\\/g, '/');
  if (!rel) return '<REPO_ROOT>';
  if (!rel.startsWith('..') && !path.isAbsolute(rel)) {
    return rel;
  }
  const base = path.basename(absTarget);
  return base ? `<${externalTag}>/${base}` : `<${externalTag}>`;
}

/**
 * Strips ANSI escape sequences and redacts local workstation/repo/user-home paths from log output.
 */
export function sanitizeLogText(text, options = {}) {
  let out = stripAnsi(text);
  const repoRoot = options.repoRoot ? path.resolve(options.repoRoot) : process.cwd();
  const extraRoots = Array.isArray(options.extraRoots) ? options.extraRoots.filter(Boolean) : [];

  // 1. Replace temporary clean-worktree roots first (more specific than generic user temp paths)
  for (const rawExtra of extraRoots) {
    const absExtra = path.resolve(rawExtra);
    const variants = Array.from(new Set([absExtra, absExtra.replace(/\\/g, '/')]));
    for (const v of variants) {
      if (!v) continue;
      out = out.replace(new RegExp(escapeRegex(v), 'gi'), '<CLEAN_WORKTREE>');
    }
  }

  // 2. Replace repository root paths (both slash styles)
  const repoVariants = Array.from(new Set([repoRoot, repoRoot.replace(/\\/g, '/')]));
  for (const v of repoVariants) {
    if (!v) continue;
    out = out.replace(new RegExp(escapeRegex(v), 'gi'), '<REPO_ROOT>');
  }

  // 3. Redact Windows/Unix user-home & parent-traversal paths (`C:\Users\...\file`, `../../Users/.../file`)
  const redactPathMatch = (tag) => (match) => {
    const base = baseLabelFromMatchedPath(match);
    return base ? `<${tag}>/${base}` : `<${tag}>`;
  };
  out = out.replace(WIN_USER_PATH_RE, redactPathMatch('HOST_PATH'));
  out = out.replace(WIN_USER_FWD_PATH_RE, redactPathMatch('HOST_PATH'));
  out = out.replace(REL_USER_TRAVERSAL_RE, redactPathMatch('EXTERNAL_PATH'));
  out = out.replace(UNIX_HOME_PATH_RE, redactPathMatch('HOST_PATH'));

  return out;
}

/**
 * Inspects a log/JSON string for residual ANSI ESC bytes or workstation user-home path leaks.
 */
export function inspectLogHygiene(text) {
  const s = String(text ?? '');
  const ansiCount = (s.match(/\x1B/g) || []).length;
  const hostPathMatches = [
    ...(s.match(WIN_USER_PATH_RE) || []),
    ...(s.match(WIN_USER_FWD_PATH_RE) || []),
    ...(s.match(REL_USER_TRAVERSAL_RE) || []),
    ...(s.match(UNIX_HOME_PATH_RE) || []),
  ];
  return {
    ok: ansiCount === 0 && hostPathMatches.length === 0,
    ansiCount,
    hostPathCount: hostPathMatches.length,
    samples: hostPathMatches.slice(0, 5),
  };
}
