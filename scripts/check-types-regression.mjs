import { readFileSync } from 'node:fs';
const baseline = JSON.parse(readFileSync(new URL('./tsc-baseline.json', import.meta.url), 'utf8'));
const log = readFileSync(process.argv[2] || 'docs/tsc_full_check.log', 'utf8');
if (!/command=npx tsc -p tsconfig.json --noEmit/.test(log) || !/exit=[02]\s*$/.test(log)) {
  throw new Error('TypeScript log is incomplete or the compiler failed to run.');
}
const diagnostics = new Map();
for (const match of log.matchAll(/^(.+?)\(\d+,\d+\): error (TS\d+): ([^\r\n]+)/gm)) {
  const key = JSON.stringify([match[1].replaceAll('\\', '/'), match[2], match[3]]);
  diagnostics.set(key, (diagnostics.get(key) || 0) + 1);
}
const totalDiagnostics = [...log.matchAll(/error TS\d+:/g)].length;
const parsedDiagnostics = [...diagnostics.values()].reduce((a,b)=>a+b,0);
if (parsedDiagnostics !== totalDiagnostics) throw new Error('Unrecognized TypeScript diagnostic in compiler output.');
let added = 0;
for (const [key, count] of diagnostics) {
  const excess = count - (baseline.diagnostics[key] || 0);
  if (excess > 0) {
    console.error('NEW', excess, key);
    added += excess;
  }
}
console.log(JSON.stringify({baselineCommit: baseline.commit,
  baselineErrors: Object.values(baseline.diagnostics).reduce((a,b)=>a+b,0),
  currentErrors: [...diagnostics.values()].reduce((a,b)=>a+b,0), added}));
if (added) process.exitCode = 1;
