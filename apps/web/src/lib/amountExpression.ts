const OPERATOR_CHARS = new Set(['+', '-', '*', '/']);

export function normalizeExpression(raw: string): string {
  return raw.replace(/×/g, '*').replace(/÷/g, '/').replace(/\s+/g, '');
}

export function hasMathOperator(raw: string): boolean {
  const norm = normalizeExpression(raw);
  // Ignore a leading minus sign only if there are no other operators
  const body = norm.startsWith('-') ? norm.slice(1) : norm;
  return /[+\-*/]/.test(body);
}

/**
 * Safe two-pass arithmetic evaluator supporting +, -, *, / (and ×, ÷).
 * Respects standard operator precedence (* and / before + and -).
 * Never uses eval() or Function().
 * Trailing operators are stripped so live previews stay smooth while typing.
 */
export function evaluateAmountExpression(raw: string): number | null {
  let expr = normalizeExpression(raw);
  if (!expr) return null;

  // Allow typing a trailing operator without flashing an error during live preview
  while (expr.length > 0 && OPERATOR_CHARS.has(expr[expr.length - 1] ?? '')) {
    expr = expr.slice(0, -1);
  }
  if (!expr) return null;

  // Tokenize numbers and binary operators
  const tokens: Array<number | string> = [];
  let i = 0;

  while (i < expr.length) {
    const ch = expr[i] ?? '';

    if (
      (ch >= '0' && ch <= '9') ||
      ch === '.' ||
      (ch === '-' && (tokens.length === 0 || typeof tokens[tokens.length - 1] === 'string'))
    ) {
      let numStr = ch;
      i += 1;
      let dotCount = ch === '.' ? 1 : 0;
      while (i < expr.length) {
        const c = expr[i] ?? '';
        if (c >= '0' && c <= '9') {
          numStr += c;
          i += 1;
        } else if (c === '.' && dotCount === 0) {
          dotCount += 1;
          numStr += c;
          i += 1;
        } else {
          break;
        }
      }
      const num = Number(numStr);
      if (!Number.isFinite(num)) return null;
      tokens.push(num);
    } else if (OPERATOR_CHARS.has(ch)) {
      tokens.push(ch);
      i += 1;
    } else {
      return null;
    }
  }

  if (tokens.length === 0 || typeof tokens[0] !== 'number') return null;

  // Pass 1: handle * and /
  const addSubTokens: Array<number | string> = [tokens[0]];
  for (let t = 1; t < tokens.length; t += 2) {
    const op = tokens[t];
    const rhs = tokens[t + 1];
    if (typeof op !== 'string' || typeof rhs !== 'number') return null;

    if (op === '*' || op === '/') {
      const lhs = addSubTokens.pop();
      if (typeof lhs !== 'number') return null;
      if (op === '/' && rhs === 0) return null;
      addSubTokens.push(op === '*' ? lhs * rhs : lhs / rhs);
    } else {
      addSubTokens.push(op, rhs);
    }
  }

  // Pass 2: handle + and -
  let result = addSubTokens[0];
  if (typeof result !== 'number') return null;

  for (let t = 1; t < addSubTokens.length; t += 2) {
    const op = addSubTokens[t];
    const rhs = addSubTokens[t + 1];
    if (typeof op !== 'string' || typeof rhs !== 'number') return null;
    result = op === '+' ? result + rhs : result - rhs;
  }

  if (!Number.isFinite(result)) return null;
  return Math.round(result * 100) / 100;
}
