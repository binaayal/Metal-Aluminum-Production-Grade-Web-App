// Finds dates shown on screen without formatDate() / formatDateTime() / formatMonth(), which
// would show Gregorian dates to people using the Ethiopian calendar. Used by rawDates.test.ts.
import ts from 'typescript';
import type { Finding } from './untranslated';

export interface DateFinding extends Finding {
  column: number; // 0-based, where the expression starts
  length: number;
}

/** Names that hold a date: requestedDeliveryDate, createdAt, receivedOn, validUntil, weekStart, month… */
const DATE_NAME = /(Date|At|On|Until|Start|End|Month)$|^(date|from|to|asOf|today|month|selectedMonth|weekStart|weekEnd|spentOn|paidOn)$/;
/** Calls that turn a date into text by themselves. */
const RAW_CALLS = /\.(toLocaleString|toLocaleDateString|toLocaleTimeString|toDateString|toUTCString)$/;

/** Is this expression (or a branch of it) a date turned straight into text? */
function rawDates(node: ts.Node, out: ts.Node[]) {
  if (ts.isParenthesizedExpression(node) || ts.isNonNullExpression(node)) rawDates(node.expression, out);
  else if (ts.isConditionalExpression(node)) {
    rawDates(node.whenTrue, out);
    rawDates(node.whenFalse, out);
  } else if (ts.isBinaryExpression(node) && [ts.SyntaxKind.BarBarToken, ts.SyntaxKind.QuestionQuestionToken, ts.SyntaxKind.AmpersandAmpersandToken, ts.SyntaxKind.PlusToken].includes(node.operatorToken.kind)) {
    // `a && <x/>` shows only the right side
    if (node.operatorToken.kind !== ts.SyntaxKind.AmpersandAmpersandToken) rawDates(node.left, out);
    rawDates(node.right, out);
  } else if (ts.isTemplateExpression(node)) node.templateSpans.forEach((span) => rawDates(span.expression, out));
  else if (ts.isPropertyAccessExpression(node) && DATE_NAME.test(node.name.text)) out.push(node);
  else if (ts.isIdentifier(node) && DATE_NAME.test(node.text)) out.push(node);
  else if (ts.isCallExpression(node)) {
    const callee = node.expression.getText();
    const slicesDate = /\.(slice|substring)$/.test(callee) && node.arguments.length === 2 && node.arguments[0].getText() === '0' && ['7', '10'].includes(node.arguments[1].getText());
    if (RAW_CALLS.test(callee) || slicesDate) out.push(node);
  } else if (ts.isElementAccessExpression(node) && /\.split\((['"])T\1\)$/.test(node.expression.getText())) out.push(node);
}

export function findRawDates(fileName: string, source: string): DateFinding[] {
  const file = ts.createSourceFile(fileName, source, ts.ScriptTarget.Latest, true, fileName.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const lines = source.split('\n');
  const findings: DateFinding[] = [];
  const check = (expr: ts.Node) => {
    const found: ts.Node[] = [];
    rawDates(expr, found);
    for (const n of found) {
      const { line, character } = file.getLineAndCharacterOfPosition(n.getStart());
      if (!lines[line]?.includes('date-ignore')) findings.push({ line: line + 1, column: character, length: n.getText().length, text: n.getText().slice(0, 80) });
    }
  };

  const visit = (node: ts.Node) => {
    // {value} between tags
    if (ts.isJsxExpression(node) && node.expression && (ts.isJsxElement(node.parent) || ts.isJsxFragment(node.parent))) check(node.expression);
    // title="…" and the like
    else if (ts.isJsxAttribute(node) && ['title', 'aria-label'].includes(node.name.getText()) && node.initializer && ts.isJsxExpression(node.initializer) && node.initializer.expression) check(node.initializer.expression);
    // t('key', { date: … }) and tc('key', n, { date: … })
    else if (ts.isCallExpression(node) && ['t', 'tc'].includes(node.expression.getText())) {
      for (const arg of node.arguments.slice(1)) {
        if (!ts.isObjectLiteralExpression(arg)) continue;
        for (const p of arg.properties) {
          if (ts.isPropertyAssignment(p)) check(p.initializer);
          else if (ts.isShorthandPropertyAssignment(p)) check(p.name);
        }
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  return findings;
}
