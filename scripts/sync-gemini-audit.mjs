#!/usr/bin/env node
/**
 * scripts/sync-gemini-audit.mjs
 *
 * Pulls the latest OWNER-authorized `[GEMINI_AUDIT_REPORT]` comment from
 * GitHub Issue #2 (`trduck19-netizen/47-web`) via public GitHub REST API
 * (zero `gh` CLI login required) and syncs it into `docs/GEMINI_AUDIT.md`.
 *
 * Security (Anti Prompt-Injection on Public Repo):
 *   STRICTLY rejects every comment where `user.login !== 'trduck19-netizen'`
 *   or `author_association !== 'OWNER'` or missing `[GEMINI_AUDIT_REPORT]`.
 */

import dns from 'node:dns';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

dns.setDefaultResultOrder('ipv4first');

export const ALLOWED_OWNER = 'trduck19-netizen';
export const REPO_SLUG = 'trduck19-netizen/47-web';
export const REPORT_MARKER = '[GEMINI_AUDIT_REPORT]';

export function isAuthorizedAuditComment(comment) {
  if (!comment || typeof comment !== 'object') return false;
  const login = String(comment.user?.login || '');
  const assoc = String(comment.author_association || '');
  const body = String(comment.body || '');
  return login === ALLOWED_OWNER && assoc === 'OWNER' && body.includes(REPORT_MARKER);
}

export function cleanEmailReplyBody(rawText) {
  const lines = String(rawText || '').replace(/\r\n/g, '\n').split('\n');
  while (lines.length > 0 && lines[lines.length - 1].trim() === '') {
    lines.pop();
  }
  if (lines.length === 0) return '';

  let i = lines.length - 1;
  let sawQuote = false;
  while (i >= 0) {
    const t = lines[i].trim();
    if (t.startsWith('>')) {
      sawQuote = true;
      i -= 1;
    } else if (t === '' && sawQuote) {
      i -= 1;
    } else {
      break;
    }
  }

  if (!sawQuote) {
    return lines.join('\n').trim();
  }

  const quoteBlockStart = i + 1;
  let cutIndex = -1;
  const minLookback = Math.max(0, quoteBlockStart - 4);
  for (let k = quoteBlockStart - 1; k >= minLookback; k--) {
    const line = lines[k].trim();
    if (!line) continue;
    if (
      /^(?:On\s+.+?(?:wrote:|<notifications@github\.com>)|V\u00e0o\s+.+?(?:\u0111\u00e3\s+vi\u1ebft:|<notifications@github\.com>)|From:\s*notifications@github\.com|---+\s*Original Message\s*---+)/i.test(
        line
      )
    ) {
      cutIndex = k;
      break;
    }
    if (/^(?:wrote:|\u0111\u00e3\s+vi\u1ebft:)$/i.test(line) && k > 0) {
      const prevJoined = lines.slice(Math.max(0, k - 2), k).join(' ');
      if (/(?:On\s+|V\u00e0o\s+|notifications@github\.com)/i.test(prevJoined)) {
        cutIndex = Math.max(0, k - 1);
        while (cutIndex > 0 && /^(?:On\s+|V\u00e0o\s+)/i.test(lines[cutIndex - 1].trim())) {
          cutIndex -= 1;
        }
        break;
      }
    }
  }

  const kept = cutIndex >= 0 ? lines.slice(0, cutIndex) : lines;
  while (kept.length > 0 && kept[kept.length - 1].trim() === '') {
    kept.pop();
  }
  return kept.join('\n').trim();
}

export function parseExistingAuditMeta(filePath) {
  if (!fs.existsSync(filePath)) return {};
  const text = fs.readFileSync(filePath, 'utf8');
  const meta = {};
  for (const line of text.split(/\r?\n/).slice(0, 20)) {
    const m = line.match(/^(STATUS|COMMENT_ID|COMMENT_UPDATED_AT):\s*(.+)$/);
    if (m) meta[m[1]] = m[2].trim();
  }
  return meta;
}

function parseNextLink(linkHeader) {
  if (!linkHeader) return null;
  for (const part of String(linkHeader).split(',')) {
    const m = part.match(/<([^>]+)>\s*;\s*rel="next"/i);
    if (m) return m[1];
  }
  return null;
}

async function fetchAllIssueComments(issueNumber) {
  const comments = [];
  let url = `https://api.github.com/repos/${REPO_SLUG}/issues/${issueNumber}/comments?per_page=100`;
  for (let page = 0; page < 20 && url; page++) {
    const resp = await fetch(url, {
      headers: {
        Accept: 'application/vnd.github+json',
        'User-Agent': '47-web-gemini-audit-sync',
      },
      signal: AbortSignal.timeout(10000),
    });
    if (!resp.ok) {
      const errText = await resp.text().catch(() => '');
      throw new Error(`GitHub API HTTP ${resp.status}: ${errText.slice(0, 200)}`);
    }
    const batch = await resp.json();
    if (Array.isArray(batch)) comments.push(...batch);
    url = parseNextLink(resp.headers.get('link'));
  }
  return comments;
}

export async function syncGeminiAudit(options = {}) {
  const issueNumber = Number(options.issueNumber || 2);
  const dryRun = Boolean(options.dryRun);
  const force = Boolean(options.force);
  const auditFilePath = path.resolve(options.auditFilePath || path.join(process.cwd(), 'docs', 'GEMINI_AUDIT.md'));

  let allComments;
  if (options.fixturePath) {
    allComments = JSON.parse(fs.readFileSync(path.resolve(options.fixturePath), 'utf8'));
  } else {
    allComments = await fetchAllIssueComments(issueNumber);
  }

  const authorized = (Array.isArray(allComments) ? allComments : []).filter(isAuthorizedAuditComment);
  if (authorized.length === 0) {
    return {
      ok: true,
      action: 'NO_AUDIT_COMMENT_YET',
      issueNumber,
      totalCommentsScanned: Array.isArray(allComments) ? allComments.length : 0,
      dryRun,
    };
  }

  const latest = authorized[authorized.length - 1];
  const commentId = String(latest.id);
  const updatedAt = String(latest.updated_at || latest.created_at || '');
  const existing = parseExistingAuditMeta(auditFilePath);

  if (!force && existing.COMMENT_ID === commentId && existing.COMMENT_UPDATED_AT === updatedAt) {
    if (existing.STATUS === 'FIXED') {
      return { ok: true, action: 'ALREADY_FIXED', issueNumber, commentId, updatedAt, dryRun };
    }
    if (existing.STATUS === 'PENDING_FIX') {
      return { ok: true, action: 'ALREADY_SYNCED_PENDING_FIX', issueNumber, commentId, updatedAt, dryRun };
    }
  }

  const cleanedBody = cleanEmailReplyBody(latest.body);
  const docContent = [
    'STATUS: PENDING_FIX',
    `COMMENT_ID: ${commentId}`,
    `COMMENT_UPDATED_AT: ${updatedAt}`,
    `COMMENT_URL: ${latest.html_url || ''}`,
    `ISSUE_NUMBER: ${issueNumber}`,
    `AUTHOR: ${ALLOWED_OWNER}`,
    `SYNCED_AT_UTC: ${new Date().toISOString()}`,
    '',
    '# Gemini Audit Report (47-web)',
    '',
    cleanedBody,
    '',
  ].join('\n');

  if (!dryRun) {
    fs.mkdirSync(path.dirname(auditFilePath), { recursive: true });
    fs.writeFileSync(auditFilePath, docContent, 'utf8');
  }

  return {
    ok: true,
    action: 'SYNCED_NEW_REPORT',
    issueNumber,
    commentId,
    updatedAt,
    commentUrl: latest.html_url || '',
    dryRun,
    auditFile: path.relative(process.cwd(), auditFilePath).replace(/\\/g, '/'),
  };
}

function parseCliArgs(argv) {
  let issueNumber = 2;
  let dryRun = false;
  let force = false;
  let fixturePath = '';
  let auditFilePath = '';
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--dry-run') dryRun = true;
    else if (a === '--force') force = true;
    else if (a === '--issue' && argv[i + 1]) issueNumber = Number.parseInt(argv[++i], 10) || 2;
    else if (a.startsWith('--issue=')) issueNumber = Number.parseInt(a.slice(8), 10) || 2;
    else if (a === '--fixture' && argv[i + 1]) fixturePath = argv[++i];
    else if (a.startsWith('--fixture=')) fixturePath = a.slice(10);
    else if (a === '--audit-file' && argv[i + 1]) auditFilePath = argv[++i];
    else if (a.startsWith('--audit-file=')) auditFilePath = a.slice(13);
  }
  return { issueNumber, dryRun, force, fixturePath, auditFilePath };
}

async function main() {
  const args = parseCliArgs(process.argv.slice(2));
  const res = await syncGeminiAudit(args);
  console.log(JSON.stringify(res, null, 2));
}

if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) {
  main().catch((err) => {
    console.error(JSON.stringify({ ok: false, error: err?.message || String(err) }));
    process.exitCode = 1;
  });
}
