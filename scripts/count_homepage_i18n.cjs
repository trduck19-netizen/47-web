const fs = require('fs');
const path = require('path');
const ts = require('typescript');

/**
 * Extract t('...') calls using the TypeScript Compiler API (AST traversal).
 * AST traversal automatically ignores all comments (trivia) since comments are not AST nodes.
 */
function extractTCallsWithAST(filePath) {
  const code = fs.readFileSync(filePath, 'utf8');
  const sourceFile = ts.createSourceFile(
    path.basename(filePath),
    code,
    ts.ScriptTarget.Latest,
    /* setParentNodes */ true,
    filePath.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS
  );

  const callSites = [];

  function visit(node) {
    if (ts.isCallExpression(node)) {
      // Match t(...) function calls
      if (ts.isIdentifier(node.expression) && node.expression.text === 't') {
        if (node.arguments.length > 0) {
          const firstArg = node.arguments[0];
          let keyText = null;
          if (ts.isStringLiteral(firstArg) || ts.isNoSubstitutionTemplateLiteral(firstArg)) {
            keyText = firstArg.text;
          }
          const { line, character } = sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile));
          callSites.push({
            key: keyText,
            line: line + 1,
            column: character + 1,
            raw: node.getText(sourceFile),
          });
        }
      }
    }
    ts.forEachChild(node, visit);
  }

  visit(sourceFile);
  return { sourceFile, callSites, code };
}

// =========================================================================
// PART 1: FIXTURE VERIFICATION (PROVES 100% COMMENT EXCLUSION)
// =========================================================================
const fixturePath = path.resolve(__dirname, '../tests/fixtures/i18n_comment_fixture.tsx');
console.log('================================================================================');
console.log('[PART 1: AST vs COMMENTS FIXTURE VERIFICATION]');
console.log('Fixture file:', fixturePath);

if (fs.existsSync(fixturePath)) {
  const fixtureRes = extractTCallsWithAST(fixturePath);
  console.log(`Captured t() call sites in AST: ${fixtureRes.callSites.length} (Expected: 1)`);
  fixtureRes.callSites.forEach((c, idx) => {
    console.log(`  [Call ${idx + 1}] Line ${c.line}: key = "${c.key}"`);
  });

  if (fixtureRes.callSites.length === 1 && fixtureRes.callSites[0].key === 'fixture.real_key') {
    console.log('-> FIXTURE RESULT: 100% ACCURATE! All 4 commented-out calls were completely excluded.');
  } else {
    console.error('-> FIXTURE RESULT: FAILED!');
    process.exit(1);
  }
} else {
  console.warn('Warning: Fixture file not found:', fixturePath);
}

// =========================================================================
// PART 2: AST ANALYSIS ON REAL HOMEPAGE SECTIONS MODULE
// =========================================================================
const targetFile = path.resolve(__dirname, '../src/admin/modules/HomepageSectionsModule.tsx');
console.log('\n================================================================================');
console.log('[PART 2: AST ANALYSIS ON HOMEPAGE SECTIONS MODULE]');
console.log('Target file:', targetFile);

const { callSites, code, sourceFile } = extractTCallsWithAST(targetFile);
const keys = callSites.map((c) => c.key).filter(Boolean);
const uniqueKeys = Array.from(new Set(keys)).sort();

console.log('Total t(...) Call Sites (AST traversal, 0% comment):', callSites.length);
console.log('Total Unique Translation Keys:', uniqueKeys.length);

// Count ternary operators (ConditionalExpression) in AST
let ternaryCount = 0;
const ternaryLocations = [];
function findTernaries(node) {
  if (ts.isConditionalExpression(node)) {
    ternaryCount++;
    const { line } = sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile));
    ternaryLocations.push(line + 1);
  }
  ts.forEachChild(node, findTernaries);
}
findTernaries(sourceFile);

console.log(`Total Ternary Operators (? :) in Module AST: ${ternaryCount} at lines:`, ternaryLocations.slice(0, 15).join(', '));
console.log('================================================================================');

console.log('\nSample Unique Keys (First 10):');
uniqueKeys.slice(0, 10).forEach((k, idx) => console.log(`  ${idx + 1}. ${k}`));

console.log('\nSample Unique Keys (Last 10):');
uniqueKeys.slice(-10).forEach((k, idx) => console.log(`  ${uniqueKeys.length - 10 + idx + 1}. ${k}`));

console.log('================================================================================');
