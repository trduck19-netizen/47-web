#!/usr/bin/env node
/**
 * scripts/check-react-hooks-order.mjs
 *
 * AST Guardrail: Prevents React Error #310 ("Rendered more hooks than during the previous render")
 * by scanning TypeScript/TSX source files and rejecting any React Hook (`use[A-Z]...`)
 * called in a function body after a conditional early `return` statement.
 *
 * Usage:
 *   node scripts/check-react-hooks-order.mjs [--dir=src]
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const HOOK_NAME_RE = /^use[A-Z][A-Za-z0-9_]*$/;

function parseDirArg(argv) {
  const dirFlag = argv.find((a) => a.startsWith('--dir='));
  return dirFlag ? path.resolve(process.cwd(), dirFlag.slice('--dir='.length)) : path.resolve(process.cwd(), 'src');
}

function statementContainsReturn(stmt) {
  let found = false;
  function walk(node) {
    if (found || ts.isFunctionLike(node)) return;
    if (ts.isReturnStatement(node)) {
      found = true;
      return;
    }
    ts.forEachChild(node, walk);
  }
  walk(stmt);
  return found;
}

function isConditionalEarlyExit(stmt) {
  if (ts.isIfStatement(stmt)) {
    return statementContainsReturn(stmt);
  }
  if (ts.isSwitchStatement(stmt)) {
    return statementContainsReturn(stmt);
  }
  if (ts.isTryStatement(stmt)) {
    return statementContainsReturn(stmt);
  }
  return false;
}

export function scanDirectoryForHookOrder(targetDir) {
  const hits = [];

  function walkDir(dir) {
    if (!fs.existsSync(dir)) return;
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const fullPath = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walkDir(fullPath);
      } else if (fullPath.endsWith('.tsx') || fullPath.endsWith('.ts')) {
        scanFile(fullPath);
      }
    }
  }

  function scanFile(filePath) {
    const src = fs.readFileSync(filePath, 'utf8');
    const sourceFile = ts.createSourceFile(filePath, src, ts.ScriptTarget.Latest, true);

    function inspectFunctionBody(fnNode) {
      const body = fnNode.body;
      if (!body || !ts.isBlock(body)) return;

      let firstConditionalReturnLine = null;
      for (const stmt of body.statements) {
        if (firstConditionalReturnLine === null && isConditionalEarlyExit(stmt)) {
          firstConditionalReturnLine = sourceFile.getLineAndCharacterOfPosition(stmt.getStart()).line + 1;
        }
        if (firstConditionalReturnLine !== null) {
          (function findHookCalls(node) {
            if (ts.isFunctionLike(node)) return;
            if (ts.isCallExpression(node)) {
              const expr = node.expression;
              const name = ts.isIdentifier(expr)
                ? expr.text
                : ts.isPropertyAccessExpression(expr)
                  ? expr.name.text
                  : '';
              if (HOOK_NAME_RE.test(name)) {
                const ln = sourceFile.getLineAndCharacterOfPosition(node.getStart()).line + 1;
                hits.push({
                  file: path.relative(process.cwd(), filePath).replace(/\\/g, '/'),
                  hook: name,
                  line: ln,
                  afterReturnLine: firstConditionalReturnLine,
                });
              }
            }
            ts.forEachChild(node, findHookCalls);
          })(stmt);
        }
      }
    }

    function visit(node) {
      if (
        ts.isFunctionDeclaration(node) ||
        ts.isArrowFunction(node) ||
        ts.isFunctionExpression(node)
      ) {
        inspectFunctionBody(node);
      }
      ts.forEachChild(node, visit);
    }

    visit(sourceFile);
  }

  walkDir(targetDir);
  return hits;
}

const invokedAsScript =
  typeof process !== 'undefined' &&
  Array.isArray(process.argv) &&
  process.argv[1] &&
  path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (invokedAsScript) {
  const targetDir = parseDirArg(process.argv.slice(2));
  const violations = scanDirectoryForHookOrder(targetDir);
  console.log(`HOOK_AFTER_RETURN_COUNT=${violations.length}`);
  for (const v of violations) {
    console.error(
      `[React Hook Order Violation] ${v.file}:${v.line} calls ${v.hook}() after conditional early return at line ${v.afterReturnLine}`
    );
  }
  if (violations.length > 0) {
    process.exit(1);
  }
}
