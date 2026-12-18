// Safe recursive-descent math expression parser & evaluator (no eval / new Function).
// Supports: +, -, *, /, ^ (right-associative), unary +/-, parentheses, implicit multiplication (2x, 3sin(x), (x+1)(x-1)),
// constants (pi, e, tau), variable x, and functions (sin, cos, tan, asin, acos, atan, sinh, cosh, tanh, sqrt, cbrt, exp, log, ln, abs, floor, ceil, round, sign).

type Token =
  | { type: "num"; value: number }
  | { type: "ident"; value: string }
  | { type: "op"; value: "+" | "-" | "*" | "/" | "^" }
  | { type: "lparen" }
  | { type: "rparen" }
  | { type: "comma" };

const FUNCTIONS: Record<string, (v: number) => number> = {
  sin: Math.sin,
  cos: Math.cos,
  tan: Math.tan,
  asin: Math.asin,
  acos: Math.acos,
  atan: Math.atan,
  sinh: Math.sinh,
  cosh: Math.cosh,
  tanh: Math.tanh,
  sqrt: Math.sqrt,
  cbrt: Math.cbrt,
  exp: Math.exp,
  log: Math.log,
  ln: Math.log,
  log10: Math.log10,
  log2: Math.log2,
  abs: Math.abs,
  floor: Math.floor,
  ceil: Math.ceil,
  round: Math.round,
  sign: Math.sign,
};

function tokenize(input: string): Token[] | null {
  const tokens: Token[] = [];
  let i = 0;
  const s = input.replace(/\*\*/g, "^");
  while (i < s.length) {
    const ch = s[i];
    if (/\s/.test(ch)) {
      i++;
      continue;
    }
    if (/[0-9.]/.test(ch)) {
      let numStr = "";
      let dotCount = 0;
      while (i < s.length && /[0-9.]/.test(s[i])) {
        if (s[i] === ".") dotCount++;
        if (dotCount > 1) return null;
        numStr += s[i++];
      }
      const val = Number(numStr);
      if (!Number.isFinite(val)) return null;
      tokens.push({ type: "num", value: val });
      continue;
    }
    if (/[a-zA-Z_]/.test(ch)) {
      let ident = "";
      while (i < s.length && /[a-zA-Z0-9_]/.test(s[i])) {
        ident += s[i++];
      }
      tokens.push({ type: "ident", value: ident.toLowerCase() });
      continue;
    }
    if (ch === "+" || ch === "-" || ch === "*" || ch === "/" || ch === "^") {
      tokens.push({ type: "op", value: ch });
      i++;
      continue;
    }
    if (ch === "(") {
      tokens.push({ type: "lparen" });
      i++;
      continue;
    }
    if (ch === ")") {
      tokens.push({ type: "rparen" });
      i++;
      continue;
    }
    if (ch === ",") {
      tokens.push({ type: "comma" });
      i++;
      continue;
    }
    return null;
  }

  // Insert implicit multiplication tokens:
  // num/rparen/ident(non-func) followed by lparen/ident/num
  const out: Token[] = [];
  for (let idx = 0; idx < tokens.length; idx++) {
    const cur = tokens[idx];
    out.push(cur);
    const next = tokens[idx + 1];
    if (!next) continue;
    const curIsValue =
      cur.type === "num" ||
      cur.type === "rparen" ||
      (cur.type === "ident" && !(cur.value in FUNCTIONS));
    const nextStartsValue =
      next.type === "lparen" || next.type === "ident" || next.type === "num";
    if (curIsValue && nextStartsValue) {
      out.push({ type: "op", value: "*" });
    }
  }
  return out;
}

type AstNode =
  | { kind: "num"; value: number }
  | { kind: "var" }
  | { kind: "unary"; op: "+" | "-"; arg: AstNode }
  | { kind: "binary"; op: "+" | "-" | "*" | "/" | "^"; left: AstNode; right: AstNode }
  | { kind: "call"; fn: (v: number) => number; arg: AstNode };

const AST_CACHE = new Map<string, AstNode | null>();

function parseTokens(tokens: Token[]): AstNode | null {
  let pos = 0;
  const peek = () => tokens[pos];
  const consume = () => tokens[pos++];

  function parseAddSub(): AstNode | null {
    let left = parseMulDiv();
    if (!left) return null;
    while (peek()?.type === "op" && (peek() as { value: string }).value.match(/^[+-]$/)) {
      const op = (consume() as { type: "op"; value: "+" | "-" }).value;
      const right = parseMulDiv();
      if (!right) return null;
      left = { kind: "binary", op, left, right };
    }
    return left;
  }

  function parseMulDiv(): AstNode | null {
    let left = parseUnary();
    if (!left) return null;
    while (peek()?.type === "op" && (peek() as { value: string }).value.match(/^[*/]$/)) {
      const op = (consume() as { type: "op"; value: "*" | "/" }).value;
      const right = parseUnary();
      if (!right) return null;
      left = { kind: "binary", op, left, right };
    }
    return left;
  }

  function parseUnary(): AstNode | null {
    const t = peek();
    if (t?.type === "op" && (t.value === "+" || t.value === "-")) {
      consume();
      const arg = parseUnary();
      if (!arg) return null;
      return { kind: "unary", op: t.value, arg };
    }
    return parsePower();
  }

  function parsePower(): AstNode | null {
    const base = parsePrimary();
    if (!base) return null;
    if (peek()?.type === "op" && (peek() as { value: string }).value === "^") {
      consume();
      const exponent = parseUnary();
      if (!exponent) return null;
      return { kind: "binary", op: "^", left: base, right: exponent };
    }
    return base;
  }

  function parsePrimary(): AstNode | null {
    const t = peek();
    if (!t) return null;
    if (t.type === "num") {
      consume();
      return { kind: "num", value: t.value };
    }
    if (t.type === "ident") {
      consume();
      if (t.value === "x") return { kind: "var" };
      if (t.value === "pi") return { kind: "num", value: Math.PI };
      if (t.value === "e") return { kind: "num", value: Math.E };
      if (t.value === "tau") return { kind: "num", value: Math.PI * 2 };
      const fn = FUNCTIONS[t.value];
      if (!fn) return null;
      if (peek()?.type === "lparen") {
        consume();
        const arg = parseAddSub();
        if (!arg || peek()?.type !== "rparen") return null;
        consume();
        return { kind: "call", fn, arg };
      }
      // Allow sin x shorthand
      const arg = parseUnary();
      if (!arg) return null;
      return { kind: "call", fn, arg };
    }
    if (t.type === "lparen") {
      consume();
      const inner = parseAddSub();
      if (!inner || peek()?.type !== "rparen") return null;
      consume();
      return inner;
    }
    return null;
  }

  const ast = parseAddSub();
  if (!ast || pos !== tokens.length) return null;
  return ast;
}

function evalAst(node: AstNode, x: number): number {
  switch (node.kind) {
    case "num":
      return node.value;
    case "var":
      return x;
    case "unary":
      return node.op === "-" ? -evalAst(node.arg, x) : evalAst(node.arg, x);
    case "binary": {
      const l = evalAst(node.left, x);
      const r = evalAst(node.right, x);
      switch (node.op) {
        case "+": return l + r;
        case "-": return l - r;
        case "*": return l * r;
        case "/": return l / r;
        case "^": return Math.pow(l, r);
      }
    }
    case "call":
      return node.fn(evalAst(node.arg, x));
  }
}

export function compileMathExpression(exprStr: string): ((x: number) => number | null) | null {
  const key = exprStr.trim();
  if (!key) return null;
  let ast = AST_CACHE.get(key);
  if (ast === undefined) {
    const tokens = tokenize(key);
    ast = tokens ? parseTokens(tokens) : null;
    if (AST_CACHE.size > 200) AST_CACHE.clear();
    AST_CACHE.set(key, ast);
  }
  if (!ast) return null;
  const compiled = ast;
  return (xVal: number) => {
    const y = evalAst(compiled, xVal);
    return Number.isFinite(y) ? y : null;
  };
}

export function evaluateMathFunction(exprStr: string, xVal: number): number | null {
  const fn = compileMathExpression(exprStr);
  if (!fn) return null;
  return fn(xVal);
}
