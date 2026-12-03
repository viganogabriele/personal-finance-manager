import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { relative } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const root = fileURLToPath(new URL('../..', import.meta.url));
const formatPath = 'frontend/src/ui/format.ts';
const messagesPath = 'frontend/src/i18n/messages.ts';
const sourceRoots = ['frontend/src', 'frontend/scripts', 'backend/src', '.github/scripts'];
const extensions = ['.ts', '.tsx', '.js', '.mjs', '.cjs'];
const paths = sourceRoots.flatMap(directory => ts.sys.readDirectory(`${root}/${directory}`, extensions));
paths.push(`${root}/frontend/eslint.config.js`, `${root}/frontend/metro.config.js`);

function parse(path) {
  return ts.createSourceFile(path, readFileSync(path, 'utf8'), ts.ScriptTarget.Latest, true);
}

function visit(node, inspect) {
  inspect(node);
  ts.forEachChild(node, child => visit(child, inspect));
}

const english = new Set();
visit(parse(`${root}/${messagesPath}`), node => {
  if (!ts.isVariableDeclaration(node) || node.name.getText() !== 'english') return;
  assert.ok(node.initializer && ts.isObjectLiteralExpression(node.initializer));
  for (const property of node.initializer.properties) {
    if (ts.isPropertyAssignment(property)) english.add(property.name.text);
  }
});
assert.ok(english.size > 0);

const intl = [];
const locale = [];
const amount = [];
const missing = [];
for (const path of paths.sort()) {
  const source = parse(path);
  const filename = relative(root, path);
  const position = node => {
    const { line } = source.getLineAndCharacterOfPosition(node.getStart());
    return `${filename}:${line + 1}`;
  };

  visit(source, node => {
    if (filename !== formatPath && ts.isPropertyAccessExpression(node) && node.expression.getText() === 'Intl') {
      intl.push(`${position(node)} · ${node.getText()}`);
    }
    if (filename !== formatPath && ts.isIdentifier(node) && node.text === 'Intl'
        && !(ts.isPropertyAccessExpression(node.parent) && node.parent.expression === node)) {
      intl.push(`${position(node)} · ${node.parent.getText()}`);
    }
    if (filename !== formatPath && ts.isPropertyAccessExpression(node)
        && ['toLocaleString', 'toLocaleDateString', 'toLocaleTimeString', 'formatToParts'].includes(node.name.text)) {
      locale.push(`${position(node)} · ${node.getText()}`);
    }
    if (!ts.isCallExpression(node)) return;
    const [first, second] = node.arguments;
    if (filename !== formatPath && ts.isPropertyAccessExpression(node.expression)
        && ['replace', 'replaceAll'].includes(node.expression.name.text)
        && first && second && ts.isStringLiteralLike(second) && second.text === '.'
        && ((ts.isStringLiteralLike(first) && first.text === ',')
          || (ts.isRegularExpressionLiteral(first) && /^\/,\/[a-z]*$/.test(first.text)))) {
      amount.push(`${position(node)} · ${node.getText()}`);
    }
    if (ts.isIdentifier(node.expression) && node.expression.text === 't' && first
        && ts.isStringLiteralLike(first) && !english.has(first.text)) {
      missing.push(`${position(node)} · ${JSON.stringify(first.text)}`);
    }
  });
}

function assertNoOccurrences(occurrences) {
  assert.equal(occurrences.length, 0, occurrences.join('\n'));
}

test('keeps Intl member access inside the formatting module', () => assertNoOccurrences(intl));
test('keeps locale-dependent number and date formatting inside the formatting module', () => assertNoOccurrences(locale));
test('uses the shared amount normalizer in place of comma-to-point substitutions', () => assertNoOccurrences(amount));
test('has an English dictionary entry for every literal t() call', () => assertNoOccurrences(missing));
