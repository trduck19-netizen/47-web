#!/usr/bin/env node
/**
 * C:\Users\farm2\.gemini\config\skills\project-guardrails\scripts\init-guardrails.mjs
 *
 * Scaffolds the 5-Layer Swiss-Cheese Engineering Guardrails into any target repository.
 * Safe by default: never overwrites existing files unless `--force` is passed.
 */

import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

function parseArg(argv, prefix, fallback = '') {
  const hit = argv.find((a) => a.startsWith(`${prefix}=`));
  return hit ? hit.slice(prefix.length + 1) : fallback;
}

function writeIfMissing(filePath, content, force, created, skipped) {
  if (fs.existsSync(filePath) && !force) {
    skipped.push(filePath);
    return;
  }
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, content, 'utf8');
  created.push(filePath);
}

function main() {
  const argv = process.argv.slice(2);
  const force = argv.includes('--force');
  const targetDir = path.resolve(parseArg(argv, '--target', process.cwd()));
  const d1Name = parseArg(argv, '--d1', '');
  const projectName = path.basename(targetDir);

  const created = [];
  const skipped = [];

  // 1. Tier-1 Core AGENTS.md + Thin GEMINI.md + .agents/rules/ + docs/archive/
  fs.mkdirSync(path.join(targetDir, 'docs', 'archive'), { recursive: true });
  fs.mkdirSync(path.join(targetDir, '.agents', 'rules'), { recursive: true });

  writeIfMissing(
    path.join(targetDir, 'AGENTS.md'),
    `# AGENTS.md — Core Project Rules (${projectName})\n\n` +
      `> **3-Tier Memory Architecture**: Keep this file concise (< 12 KB) so it is never truncated. Put deep module rules in \`.agents/rules/*.md\`.\n\n` +
      `1. **Read Project Memory First**: Check \`KNOWN_ISSUES.md\` (Topic Invariants + last 20 issues) and \`CHANGELOG.md\` (last 20 releases) before editing.\n` +
      `2. **Safe Git & Verified Proof**: Run \`git status\` before changes; never run destructive git commands without approval; verify tests/build before reporting.\n` +
      `3. **UTF-8 Logs & Windows CLI**: Never use PowerShell \`>\` on \`.log\` files (writes UTF-16LE BOM). Write logs via Node \`fs.writeFileSync(..., 'utf8')\` or \`cmd /c\`; use \`curl.exe --max-time 10\`.\n` +
      `4. **Zero Hardcoded Secrets**: Never commit raw API keys, tokens, or \`.env*\` files.\n` +
      `5. **Memory Compaction**: Keep \`CHANGELOG.md\` <= 20 entries and \`KNOWN_ISSUES.md\` <= 20 active issues (archive older history into \`docs/archive/\`).\n`,
    force,
    created,
    skipped
  );

  writeIfMissing(
    path.join(targetDir, 'GEMINI.md'),
    `# GEMINI.md — Antigravity Workspace Delta (${projectName})\n\n` +
      `- Follow \`AGENTS.md\` as the single source of truth (kept thin here to avoid duplicate token injection).\n` +
      `- Load scoped domain rules in \`.agents/rules/*.md\` on demand when working on database, UI/i18n, or deployment.\n`,
    force,
    created,
    skipped
  );

  // 2. Topic-Structured KNOWN_ISSUES.md & CHANGELOG.md
  writeIfMissing(
    path.join(targetDir, 'KNOWN_ISSUES.md'),
    `# KNOWN_ISSUES.md — Topic Invariants & Active Issues (${projectName})\n\n` +
      `## 1. Topic Invariants (Read Before Coding)\n\n` +
      `### A. Database & Schema\n- Use exported production/migration schema snapshots in tests instead of hand-typed mock tables.\n\n` +
      `### B. UI, Focus & Accessibility\n- Preserve single-screen layout without unintended horizontal overflow; test both light/dark and i18n states if applicable.\n\n` +
      `### C. Security & Secrets\n- Fail closed on missing crypto secrets; store zero raw tokens in code, logs, or docs.\n\n` +
      `### D. Windows CLI & Release Gates\n- Write all \`.log\` evidence in UTF-8 without BOM; enforce TypeScript per-file diff-zero ratchet.\n\n` +
      `---\n\n## 2. Recent Issues (Max 20 Active — Archive Older to \`docs/archive/\`)\n`,
    force,
    created,
    skipped
  );

  writeIfMissing(
    path.join(targetDir, 'CHANGELOG.md'),
    `# CHANGELOG.md (Max 20 Recent Releases — Older in \`docs/archive/\`)\n\n`,
    force,
    created,
    skipped
  );

  // 3. Copy global pre_tool_guard.cjs into scripts/pre-tool-guard.cjs + .agents/hooks.json
  const globalGuardPath = path.resolve('C:/Users/farm2/.gemini/config/pre_tool_guard.cjs');
  if (fs.existsSync(globalGuardPath)) {
    writeIfMissing(
      path.join(targetDir, 'scripts', 'pre-tool-guard.cjs'),
      fs.readFileSync(globalGuardPath, 'utf8'),
      force,
      created,
      skipped
    );
    writeIfMissing(
      path.join(targetDir, '.agents', 'scripts', 'pre-tool-guard.cjs'),
      `require('../../scripts/pre-tool-guard.cjs').main();\n`,
      force,
      created,
      skipped
    );
  }

  writeIfMissing(
    path.join(targetDir, '.agents', 'hooks.json'),
    JSON.stringify(
      {
        'workspace-windows-safety-guard': {
          enabled: true,
          PreToolUse: [
            {
              matcher: 'run_command',
              hooks: [{ type: 'command', command: 'node "scripts/pre-tool-guard.cjs"', timeout: 5 }],
            },
          ],
        },
      },
      null,
      2
    ) + '\n',
    force,
    created,
    skipped
  );

  // 4. Git Pre-Commit Hook + scripts/pre-commit-guard.mjs
  writeIfMissing(
    path.join(targetDir, 'scripts', 'pre-commit-guard.mjs'),
    `#!/usr/bin/env node\n` +
      `import fs from 'node:fs';\nimport path from 'node:path';\n\n` +
      `const root = process.cwd();\nconst errors = [];\n` +
      `const checkCap = (file, re, max, label) => {\n` +
      `  const p = path.join(root, file);\n` +
      `  if (!fs.existsSync(p)) return;\n` +
      `  const cnt = (fs.readFileSync(p, 'utf8').match(re) || []).length;\n` +
      `  if (cnt > max) errors.push(\`\${file} has \${cnt} \${label} (max \${max}); archive older items to docs/archive/.\`);\n` +
      `};\n` +
      `checkCap('CHANGELOG.md', /^###\\s+/gm, 20, 'entries');\n` +
      `checkCap('KNOWN_ISSUES.md', /^###\\s+ISSUE-\\d+/gm, 20, 'active issues');\n` +
      `for (const rf of ['AGENTS.md', 'GEMINI.md']) {\n` +
      `  const p = path.join(root, rf);\n` +
      `  if (fs.existsSync(p) && fs.statSync(p).size > 22000) errors.push(\`\${rf} exceeds 22,000 bytes.\`);\n` +
      `}\n` +
      `const docsDir = path.join(root, 'docs');\n` +
      `if (fs.existsSync(docsDir)) {\n` +
      `  for (const f of fs.readdirSync(docsDir)) {\n` +
      `    if (!f.endsWith('.log')) continue;\n` +
      `    const b = fs.readFileSync(path.join(docsDir, f));\n` +
      `    if ((b.length >= 2 && ((b[0] === 0xff && b[1] === 0xfe) || (b[0] === 0xfe && b[1] === 0xff))) || b.includes(0x00)) {\n` +
      `      errors.push(\`docs/\${f} contains UTF-16 BOM or NUL bytes; must be clean UTF-8.\`);\n` +
      `    }\n` +
      `  }\n` +
      `}\n` +
      `if (errors.length > 0) {\n  console.error('[Pre-Commit Guard] BLOCKED:\\n  - ' + errors.join('\\n  - '));\n  process.exit(1);\n}\n` +
      `console.log('[Pre-Commit Guard] PASS');\n`,
    force,
    created,
    skipped
  );

  writeIfMissing(
    path.join(targetDir, '.githooks', 'pre-commit'),
    `#!/usr/bin/env sh\nnode scripts/pre-commit-guard.mjs\n`,
    force,
    created,
    skipped
  );

  if (fs.existsSync(path.join(targetDir, '.git'))) {
    spawnSync('git', ['config', 'core.hooksPath', '.githooks'], { cwd: targetDir, encoding: 'utf8' });
  }

  // 5. Optional D1 Schema Exporter if --d1=<dbName>
  if (d1Name) {
    writeIfMissing(
      path.join(targetDir, 'scripts', 'export-d1-schema.mjs'),
      `#!/usr/bin/env node\n` +
        `import fs from 'node:fs';\nimport path from 'node:path';\nimport { spawnSync } from 'node:child_process';\nimport { DatabaseSync } from 'node:sqlite';\n\n` +
        `const dbName = process.argv.find((a) => a.startsWith('--db='))?.slice(5) || ${JSON.stringify(d1Name)};\n` +
        `const query = "SELECT type, name, sql FROM sqlite_master WHERE sql IS NOT NULL AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%' AND name NOT LIKE 'd1_%' ORDER BY CASE type WHEN 'table' THEN 1 ELSE 2 END, name ASC;";\n` +
        `const env = { ...process.env }; delete env.CLOUDFLARE_API_TOKEN;\n` +
        `const res = spawnSync(process.platform === 'win32' ? 'cmd.exe' : 'npx', process.platform === 'win32' ? ['/d', '/s', '/c', \`npx -y wrangler d1 execute \${dbName} --remote -y --command "\${query}" --json\`] : ['-y', 'wrangler', 'd1', 'execute', dbName, '--remote', '-y', \`--command=\${query}\`, '--json'], { encoding: 'utf8', env, maxBuffer: 32 * 1024 * 1024 });\n` +
        `if (res.status !== 0) { console.error(res.stderr || res.stdout); process.exit(1); }\n` +
        `const rows = JSON.parse(res.stdout.slice(res.stdout.indexOf('[')))?.[0]?.results || [];\n` +
        `const sql = ['PRAGMA foreign_keys = OFF;', ...rows.map((r) => r.sql.trim().replace(/;+$/, '') + ';'), 'PRAGMA foreign_keys = ON;', ''].join('\\n');\n` +
        `const mem = new DatabaseSync(':memory:'); mem.exec(sql); mem.close();\n` +
        `fs.mkdirSync('schema', { recursive: true }); fs.writeFileSync('schema/d1_prod_schema.sql', sql, 'utf8');\n` +
        `console.log(JSON.stringify({ ok: true, dbName, objects: rows.length }));\n`,
      force,
      created,
      skipped
    );
  }

  console.log(
    JSON.stringify({
      ok: true,
      targetDir,
      createdCount: created.length,
      skippedCount: skipped.length,
      created: created.map((p) => path.relative(targetDir, p).replace(/\\/g, '/')),
      skipped: skipped.map((p) => path.relative(targetDir, p).replace(/\\/g, '/')),
    })
  );
}

main();
