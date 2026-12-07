// Fails when a runtime string list outside the role table holds 2+ distinct role ids.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
import { ROLE_TABLE } from '../dist/core/roles.js';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/(\w:)/, '$1')), '..');
const ids = new Set(ROLE_TABLE.map((r) => r.id));

// file (relative to repo) -> const name -> why it is a policy subset, not a registry copy
const ALLOW = {
  'src/runner/role-run.ts': { READ_ONLY: 'headless roles that may not edit' },
  'src/golden/types.ts': { FIXTURE_ROLES: 'roles that have golden fixtures' },
};

function listElements(node) {
  if (ts.isAsExpression(node)) return listElements(node.expression);
  if (ts.isArrayLiteralExpression(node)) return node.elements;
  if (ts.isNewExpression(node) && node.expression.getText() === 'Set' && node.arguments?.length === 1) {
    return listElements(node.arguments[0]);
  }
  return null;
}

function distinctRoles(elements) {
  if (!elements.every((e) => ts.isStringLiteral(e) || ts.isNoSubstitutionTemplateLiteral(e))) return 0;
  return new Set(elements.map((e) => e.text.replace(/^nativ:/, '')).filter((t) => ids.has(t))).size;
}

export function scanSource(text, name = 'x.ts') {
  const sf = ts.createSourceFile(name, text, ts.ScriptTarget.Latest, true);
  const hits = [];
  const visit = (node) => {
    const els = ts.isArrayLiteralExpression(node) || ts.isNewExpression(node) ? listElements(node) : null;
    if (els && distinctRoles(els) >= 2) {
      let owner = node.parent;
      while (owner && (ts.isAsExpression(owner) || ts.isNewExpression(owner))) owner = owner.parent;
      const label = owner && ts.isVariableDeclaration(owner) ? owner.name.getText() : '(anonymous)';
      hits.push(label);
      return;
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return hits;
}

function walk(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) return walk(full);
    return e.name.endsWith('.ts') ? [full] : [];
  });
}

const planted = "const X = ['worker', 'nativ:architect'];\nconst Y = new Set(['pm', 'triage']);";
assert.deepEqual(scanSource(planted), ['X', 'Y'], 'scanner must flag planted lists');
assert.deepEqual(scanSource("const A = ['researcher', 'nativ:researcher'];"), []);
assert.deepEqual(scanSource("type T = 'worker' | 'pm'; const o = { worker: 1, pm: 2 };"), []);
assert.deepEqual(scanSource("const M = ['worker', 'pm', foo];"), []);

const problems = [];
for (const file of walk(path.join(root, 'src'))) {
  const rel = path.relative(root, file).split(path.sep).join('/');
  if (rel === 'src/core/roles.ts') continue;
  for (const name of scanSource(fs.readFileSync(file, 'utf8'), rel)) {
    if (ALLOW[rel]?.[name]) continue;
    problems.push(`${rel} ${name}`);
  }
}
assert.deepEqual(problems, [], `literal role lists, use the role table:\n${problems.join('\n')}`);
console.log('no role literals ok');
