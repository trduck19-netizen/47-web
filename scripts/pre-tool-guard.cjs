/**
 * Workspace & Global PreToolUse Safety Guard (Windows / PowerShell / Git / UTF-8)
 * Runs in < 25ms via pure Node.js on `run_command` tool calls.
 * Protects against:
 * 1. PowerShell `>` / `>>` writing UTF-16LE BOM into `.log` files
 * 2. Bare `curl` alias hanging PowerShell (`Invoke-WebRequest` / `mshtml.dll`)
 * 3. `Invoke-WebRequest` without `-UseBasicParsing`
 * 4. Interactive UAC installers (`winget install`, `msiexec`) freezing background sessions
 * 5. Unapproved destructive Git commands (`git reset --hard`, `git clean -fd`, `git push --force`)
 */

const fs = require('node:fs');

function stripQuotedNonShellPayloads(cmd) {
  return cmd
    .replace(/\bgit\s+commit\b[^;&|]*?-m\s+(?:"(?:\\.|[^"])*"|'(?:\\.|[^'])*')/gi, 'git commit -m ""')
    .replace(/\bnode(?:\.exe)?\s+-(?:e|p)\s+(?:"(?:\\.|[^"])*"|'(?:\\.|[^'])*')/gi, 'node -e ""');
}

function evaluateCommand(rawCmd) {
  const cmd = String(rawCmd || '').trim();
  if (!cmd) return { decision: 'allow' };

  const shellSurface = stripQuotedNonShellPayloads(cmd);
  const isPureCmdExe = /^cmd(\.exe)?\s+(\/[a-zA-Z0-9:]+\s+)*\/c\s+/i.test(shellSurface) && !shellSurface.includes(';');

  // 1. Interactive UAC / GUI installers (hangs forever in non-interactive background)
  if (/(?:^|[;&|\s])(?:winget\s+install|msiexec(?:\.exe)?\s+\/i)\b/i.test(shellSurface)) {
    return {
      decision: 'deny',
      reason:
        '[PreToolUse Guard] Interactive UAC installer (winget install / msiexec) freezes non-interactive sessions. Use npm/pip local packages or portable binaries.',
    };
  }

  // 2. Invoke-WebRequest without -UseBasicParsing
  if (/\bInvoke-WebRequest\b/i.test(shellSurface) && !/-UseBasicParsing\b/i.test(shellSurface)) {
    return {
      decision: 'deny',
      reason:
        '[PreToolUse Guard] Invoke-WebRequest without -UseBasicParsing hangs PowerShell 5.1 (mshtml.dll). Add -UseBasicParsing -TimeoutSec 10 or use curl.exe.',
    };
  }

  // 3. Bare `curl` and PowerShell `>` `.log` redirection (outside cmd /c)
  if (!isPureCmdExe) {
    const withoutCmdSegments = shellSurface
      .replace(/cmd(?:\.exe)?\s+(?:\/[a-z]+[:\w]*\s+)*\/c\s+(?:"(?:\\.|[^"])*"|'(?:\\.|[^'])*')/gi, ' ')
      .replace(/'[^']*'/g, ' ');

    if (/(?:^|[;&|()\s])curl\s+(?!\.exe\b)/i.test(withoutCmdSegments)) {
      return {
        decision: 'deny',
        reason:
          '[PreToolUse Guard] Bare `curl` in PowerShell maps to Invoke-WebRequest. Use `curl.exe --max-time 10 --connect-timeout 5` instead.',
      };
    }

    if (/>+\s*["']?[^\s"'|;&]+\.log\b/i.test(withoutCmdSegments)) {
      return {
        decision: 'deny',
        reason:
          '[PreToolUse Guard] PowerShell `>` / `>>` writes UTF-16LE BOM into `.log` files. Use Node `fs.writeFileSync(..., "utf8")`, `Set-Content -Encoding utf8`, or wrap inside `cmd /c "... > file.log 2>&1"`.',
      };
    }
  }

  // 4. Out-File to `.log` without -Encoding utf8
  if (/\.log\b/i.test(shellSurface) && /\bOut-File\b/i.test(shellSurface) && !/-Encoding\s+utf8\b/i.test(shellSurface)) {
    return {
      decision: 'deny',
      reason:
        '[PreToolUse Guard] PowerShell `Out-File` defaults to UTF-16LE on Windows PowerShell 5.1. Add `-Encoding utf8` or write via Node `fs.writeFileSync(..., "utf8")`.',
    };
  }

  // 5. Destructive Git history / working-tree wipe -> ask user explicitly
  if (
    /\bgit\s+reset\s+--hard\b/i.test(shellSurface) ||
    /\bgit\s+clean\s+-[a-zA-Z]*f[a-zA-Z]*d?\b/i.test(shellSurface) ||
    /\bgit\s+push\s+(?:--force(?!-with-lease)|-f\b)/i.test(shellSurface)
  ) {
    return {
      decision: 'ask',
      reason:
        '[PreToolUse Guard] Destructive Git command detected (reset --hard / clean -f / push --force). Confirm with user before proceeding.',
    };
  }

  return { decision: 'allow' };
}

function main() {
  let raw = '';
  try {
    raw = fs.readFileSync(0, 'utf8');
  } catch {
    process.stdout.write(JSON.stringify({ decision: 'allow' }));
    return;
  }

  try {
    const payload = raw ? JSON.parse(raw) : {};
    const toolName = String(payload?.toolCall?.name || '').toLowerCase();
    if (toolName !== 'run_command') {
      process.stdout.write(JSON.stringify({ decision: 'allow' }));
      return;
    }
    const cmdLine = payload?.toolCall?.args?.CommandLine || '';
    const verdict = evaluateCommand(cmdLine);
    process.stdout.write(JSON.stringify(verdict));
  } catch {
    process.stdout.write(JSON.stringify({ decision: 'allow' }));
  }
}

if (require.main === module) {
  main();
} else {
  module.exports = { evaluateCommand };
}
