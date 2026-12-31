// Finds English text written straight into the screens instead of going through t().
// Used by untranslated.test.ts; also runnable as a checklist while translating.
import ts from 'typescript';

export interface Finding {
  line: number;
  text: string;
}

const USER_FACING_ATTRIBUTES = new Set(['placeholder', 'title', 'aria-label', 'alt', 'label', 'emptyText', 'confirmLabel', 'hint', 'data-label']); // data-label: column names on phones
const USER_FACING_PROPERTIES = new Set(['title', 'message', 'label', 'placeholder', 'hint', 'confirmLabel', 'emptyText']);
const USER_FACING_CALLS = new Set(['setError', 'setFormError', 'confirm', 'alert']);

/** Words, not codes, symbols or numbers. */
const isWords = (text: string) =>
  /[A-Za-z]{2,}/.test(text) &&
  !/^[a-z]+(_[a-z]+)+$/.test(text.trim()) && // enum values like raw_material
  !/^[a-z]+(\.[a-zA-Z0-9_]+)+$/.test(text.trim()); // message keys like validation.email

/** A string in a position the user reads. */
function literalText(node: ts.Node): string | null {
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) return node.text;
  if (ts.isTemplateExpression(node)) return [node.head.text, ...node.templateSpans.map((s) => s.literal.text)].join('…');
  return null;
}

/** Strings reachable from an expression through ?:, ||, ??, &&, parentheses and + (not through calls like t()). */
function shownStrings(node: ts.Node, out: ts.Node[]) {
  if (literalText(node) !== null) out.push(node);
  else if (ts.isParenthesizedExpression(node)) shownStrings(node.expression, out);
  else if (ts.isConditionalExpression(node)) {
    shownStrings(node.whenTrue, out);
    shownStrings(node.whenFalse, out);
  } else if (ts.isBinaryExpression(node) && [ts.SyntaxKind.BarBarToken, ts.SyntaxKind.QuestionQuestionToken, ts.SyntaxKind.AmpersandAmpersandToken, ts.SyntaxKind.PlusToken].includes(node.operatorToken.kind)) {
    shownStrings(node.left, out);
    shownStrings(node.right, out);
  }
}

export function findUntranslated(fileName: string, source: string): Finding[] {
  const file = ts.createSourceFile(fileName, source, ts.ScriptTarget.Latest, true, fileName.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const findings: Finding[] = [];
  const lines = source.split('\n');
  const report = (node: ts.Node, text: string) => {
    const line = file.getLineAndCharacterOfPosition(node.getStart()).line;
    if (lines[line]?.includes('i18n-ignore')) return; // developer-only text, never shown to users
    if (isWords(text)) findings.push({ line: file.getLineAndCharacterOfPosition(node.getStart()).line + 1, text: text.trim().replace(/\s+/g, ' ').slice(0, 80) });
  };
  const reportShown = (expr: ts.Node) => {
    const found: ts.Node[] = [];
    shownStrings(expr, found);
    for (const n of found) report(n, literalText(n)!);
  };

  const visit = (node: ts.Node) => {
    if (ts.isJsxText(node)) report(node, node.text);
    else if (ts.isJsxExpression(node) && node.expression && (ts.isJsxElement(node.parent) || ts.isJsxFragment(node.parent))) reportShown(node.expression);
    else if (ts.isJsxAttribute(node) && USER_FACING_ATTRIBUTES.has(node.name.getText()) && node.initializer) {
      if (ts.isStringLiteral(node.initializer)) report(node.initializer, node.initializer.text);
      else if (ts.isJsxExpression(node.initializer) && node.initializer.expression) reportShown(node.initializer.expression);
    } else if (ts.isPropertyAssignment(node) && USER_FACING_PROPERTIES.has(node.name.getText()) && ts.isObjectLiteralExpression(node.parent)) reportShown(node.initializer);
    else if (ts.isCallExpression(node)) {
      const callee = node.expression.getText();
      if (USER_FACING_CALLS.has(callee) || callee === 'window.confirm') node.arguments.slice(0, 1).forEach(reportShown);
    } else if (ts.isNewExpression(node) && node.expression.getText() === 'Error' && node.arguments?.length) reportShown(node.arguments[0]);
    ts.forEachChild(node, visit);
  };
  visit(file);
  return findings;
}
