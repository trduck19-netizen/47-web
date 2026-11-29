#!/usr/bin/env node
/**
 * Rule 10 Security Scanner (Zero Secrets in Code & Git History)
 * Generates reproducible raw verification output for docs/rule10_scan.log.
 */
const { execFileSync } = require('node:child_process');

const CHECKS = [
  {
    name: 'internal_api_key_pattern',
    pattern: 'wcg_[a-z]+_[0-9a-f]{32}',
    args: ['grep', '-nE', 'wcg_[a-z]+_[0-9a-f]{32}', '--', 'functions/', 'src/'],
  },
  {
    name: 'telegram_bot_token_pattern',
    pattern: '[0-9]{8,10}:[A-Za-z0-9_-]{35}',
    args: ['grep', '-nE', '[0-9]{8,10}:[A-Za-z0-9_-]{35}', '--', 'functions/', 'src/'],
  },
  {
    name: 'private_key_block_pattern',
    pattern: 'BEGIN (RSA |OPENSSH |EC )?PRIVATE KEY',
    args: ['grep', '-nE', 'BEGIN (RSA |OPENSSH |EC )?PRIVATE KEY'],
  },
];

let totalViolations = 0;

console.log(`Rule 10 Security Scan UTC=${new Date().toISOString()}`);

for (const chk of CHECKS) {
  let matches = [];
  try {
    const out = execFileSync('git', chk.args, {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    }).trim();
    if (out) {
      matches = out.split(/\r?\n/).filter(Boolean);
    }
  } catch (err) {
    // git grep exits with status 1 when 0 matches are found
    if (err && err.status === 1) {
      matches = [];
    } else {
      console.error(`SCAN_ERROR(${chk.name}): ${err?.message || err}`);
      process.exit(2);
    }
  }

  totalViolations += matches.length;
  console.log(`${chk.pattern} -> ${matches.length} matches`);
  for (const line of matches.slice(0, 20)) {
    console.log(`  MATCH: ${line.slice(0, 120)}`);
  }
}

console.log(`TOTAL_VIOLATIONS=${totalViolations}`);
console.log(totalViolations === 0 ? 'RULE10_DONE' : 'RULE10_FAILED');

if (totalViolations > 0) {
  process.exit(1);
}
