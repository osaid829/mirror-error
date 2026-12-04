/**
 * Safe scalar mathematical expression parser, static validator, and evaluator.
 *
 * Design security invariants:
 * - Zero `eval`, zero `new Function`, zero dynamic code generation.
 * - Grammar prohibits member access (`.`), indexing (`[]`), object literals (`{}`),
 *   assignments (`=`), strings, and statement separators (`;`).
 * - Variable and function resolution uses `ReadonlyMap` / `Map`, never prototype chains.
 * - Enforces bounded source length, token count, AST depth, and AST node count.
 */

import { MANIFEST_LIMITS } from "../spec/manifestSpec";

export class ExpressionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ExpressionError";
  }
}

export type ExprNode =
  | { kind: "number"; value: number }
  | { kind: "ident"; name: string }
  | { kind: "unary"; op: "+" | "-"; arg: ExprNode }
  | { kind: "binary"; op: "+" | "-" | "*" | "/" | "%" | "^"; left: ExprNode; right: ExprNode }
  | { kind: "call"; fn: string; args: ExprNode[] };

export interface CompiledExpression {
  source: string;
  ast: ExprNode;
  variables: ReadonlySet<string>;
  nodeCount: number;
  depth: number;
  evaluate: (scope: ReadonlyMap<string, number>) => number;
}

const RESERVED_IDENTIFIERS = new Set([
  "__proto__",
  "constructor",
  "prototype",
  "window",
  "globalThis",
  "self",
  "process",
  "eval",
  "Function",
  "Object",
  "Array",
]);

export const MATH_CONSTANTS: ReadonlyMap<string, number> = new Map([
  ["pi", Math.PI],
  ["tau", Math.PI * 2],
  ["e", Math.E],
  ["phi", (1 + Math.sqrt(5)) / 2],
]);

type MathFnEntry = { arity: number; fn: (...args: number[]) => number };

export const MATH_FUNCTIONS: ReadonlyMap<string, MathFnEntry> = new Map([
  ["sin", { arity: 1, fn: (a) => Math.sin(a) }],
  ["cos", { arity: 1, fn: (a) => Math.cos(a) }],
  ["tan", { arity: 1, fn: (a) => Math.tan(a) }],
  ["asin", { arity: 1, fn: (a) => Math.asin(a) }],
  ["acos", { arity: 1, fn: (a) => Math.acos(a) }],
  ["atan", { arity: 1, fn: (a) => Math.atan(a) }],
  ["sinh", { arity: 1, fn: (a) => Math.sinh(a) }],
  ["cosh", { arity: 1, fn: (a) => Math.cosh(a) }],
  ["tanh", { arity: 1, fn: (a) => Math.tanh(a) }],
  ["sqrt", { arity: 1, fn: (a) => Math.sqrt(a) }],
  ["cbrt", { arity: 1, fn: (a) => Math.cbrt(a) }],
  ["abs", { arity: 1, fn: (a) => Math.abs(a) }],
  ["sign", { arity: 1, fn: (a) => Math.sign(a) }],
  ["exp", { arity: 1, fn: (a) => Math.exp(a) }],
  ["log", { arity: 1, fn: (a) => Math.log(a) }],
  ["log10", { arity: 1, fn: (a) => Math.log10(a) }],
  ["floor", { arity: 1, fn: (a) => Math.floor(a) }],
  ["ceil", { arity: 1, fn: (a) => Math.ceil(a) }],
  ["round", { arity: 1, fn: (a) => Math.round(a) }],
  ["fract", { arity: 1, fn: (a) => a - Math.floor(a) }],
  ["atan2", { arity: 2, fn: (y, x) => Math.atan2(y, x) }],
  ["min", { arity: 2, fn: (a, b) => Math.min(a, b) }],
  ["max", { arity: 2, fn: (a, b) => Math.max(a, b) }],
  ["pow", { arity: 2, fn: (a, b) => Math.pow(a, b) }],
  ["hypot", { arity: 2, fn: (a, b) => Math.hypot(a, b) }],
  ["mod", { arity: 2, fn: (a, b) => (b === 0 ? Number.NaN : ((a % b) + b) % b) }],
  ["clamp", { arity: 3, fn: (v, lo, hi) => Math.min(hi, Math.max(lo, v)) }],
  ["mix", { arity: 3, fn: (a, b, t) => a + (b - a) * t }],
  [
    "smoothstep",
    {
      arity: 3,
      fn: (edge0, edge1, x) => {
        if (edge0 === edge1) return Number.NaN;
        const t = Math.min(1, Math.max(0, (x - edge0) / (edge1 - edge0)));
        return t * t * (3 - 2 * t);
      },
    },
  ],
]);

type Token =
  | { type: "number"; value: number; pos: number }
  | { type: "ident"; value: string; pos: number }
  | { type: "op"; value: "+" | "-" | "*" | "/" | "%" | "^"; pos: number }
  | { type: "lparen"; pos: number }
  | { type: "rparen"; pos: number }
  | { type: "comma"; pos: number };

const MAX_TOKENS = 128;

export function tokenizeExpression(source: string): Token[] {
  if (typeof source !== "string") {
    throw new ExpressionError("Expression must be a string.");
  }
  const trimmed = source.trim();
  if (!trimmed) {
    throw new ExpressionError("Expression cannot be empty.");
  }
  if (trimmed.length > MANIFEST_LIMITS.maxExpressionLength) {
    throw new ExpressionError(
      `Expression length (${trimmed.length}) exceeds limit (${MANIFEST_LIMITS.maxExpressionLength}).`,
    );
  }

  const tokens: Token[] = [];
  let i = 0;

  while (i < trimmed.length) {
    const ch = trimmed[i];
    if (/\s/.test(ch)) {
      i++;
      continue;
    }

    if (tokens.length >= MAX_TOKENS) {
      throw new ExpressionError(`Token count exceeds limit (${MAX_TOKENS}).`);
    }

    // Numeric literal (digits, optional decimal, optional scientific exponent)
    if ((ch >= "0" && ch <= "9") || (ch === "." && i + 1 < trimmed.length && trimmed[i + 1] >= "0" && trimmed[i + 1] <= "9")) {
      const slice = trimmed.slice(i);
      const match = /^(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?/.exec(slice);
      if (!match) {
        throw new ExpressionError(`Invalid numeric literal near index ${i}.`);
      }
      const raw = match[0];
      const next = trimmed[i + raw.length];
      if (next && /[a-zA-Z_.]/.test(next)) {
        throw new ExpressionError(`Unexpected suffix "${next}" after number "${raw}" at index ${i}.`);
      }
      const value = Number(raw);
      if (!Number.isFinite(value)) {
        throw new ExpressionError(`Non-finite numeric literal "${raw}".`);
      }
      tokens.push({ type: "number", value, pos: i });
      i += raw.length;
      continue;
    }

    // Identifier
    if ((ch >= "a" && ch <= "z") || (ch >= "A" && ch <= "Z") || ch === "_") {
      const slice = trimmed.slice(i);
      const match = /^[a-zA-Z_][a-zA-Z0-9_]*/.exec(slice);
      if (!match) {
        throw new ExpressionError(`Invalid identifier at index ${i}.`);
      }
      const ident = match[0];
      if (RESERVED_IDENTIFIERS.has(ident)) {
        throw new ExpressionError(`Forbidden identifier "${ident}".`);
      }
      tokens.push({ type: "ident", value: ident, pos: i });
      i += ident.length;
      continue;
    }

    if (ch === "+" || ch === "-" || ch === "*" || ch === "/" || ch === "%" || ch === "^") {
      tokens.push({ type: "op", value: ch, pos: i });
      i++;
      continue;
    }
    if (ch === "(") {
      tokens.push({ type: "lparen", pos: i });
      i++;
      continue;
    }
    if (ch === ")") {
      tokens.push({ type: "rparen", pos: i });
      i++;
      continue;
    }
    if (ch === ",") {
      tokens.push({ type: "comma", pos: i });
      i++;
      continue;
    }

    throw new ExpressionError(`Disallowed character "${ch}" at index ${i}.`);
  }

  return tokens;
}

class Parser {
  private cursor = 0;
  private nodeCount = 0;
  private maxDepth = 0;
  private readonly referencedVars = new Set<string>();

  constructor(private readonly tokens: readonly Token[]) {}

  private peek(): Token | undefined {
    return this.tokens[this.cursor];
  }

  private consume(): Token {
    const tok = this.tokens[this.cursor];
    if (!tok) throw new ExpressionError("Unexpected end of expression.");
    this.cursor++;
    return tok;
  }

  private track(depth: number): void {
    this.nodeCount++;
    if (this.nodeCount > MANIFEST_LIMITS.maxAstNodes) {
      throw new ExpressionError(`Expression AST exceeds maximum of ${MANIFEST_LIMITS.maxAstNodes} nodes.`);
    }
    if (depth > this.maxDepth) this.maxDepth = depth;
    if (depth > MANIFEST_LIMITS.maxAstDepth) {
      throw new ExpressionError(`Expression nesting exceeds maximum depth of ${MANIFEST_LIMITS.maxAstDepth}.`);
    }
  }

  parse(): { ast: ExprNode; variables: Set<string>; nodeCount: number; depth: number } {
    const ast = this.parseAddSub(1);
    if (this.cursor < this.tokens.length) {
      const leftover = this.tokens[this.cursor];
      throw new ExpressionError(`Unexpected token near index ${leftover.pos}.`);
    }
    return {
      ast,
      variables: this.referencedVars,
      nodeCount: this.nodeCount,
      depth: this.maxDepth,
    };
  }

  private parseAddSub(depth: number): ExprNode {
    let left = this.parseMulDiv(depth);
    while (true) {
      const tok = this.peek();
      if (tok?.type === "op" && (tok.value === "+" || tok.value === "-")) {
        this.consume();
        const right = this.parseMulDiv(depth + 1);
        this.track(depth);
        left = { kind: "binary", op: tok.value, left, right };
      } else {
        break;
      }
    }
    return left;
  }

  private parseMulDiv(depth: number): ExprNode {
    let left = this.parseUnary(depth);
    while (true) {
      const tok = this.peek();
      if (tok?.type === "op" && (tok.value === "*" || tok.value === "/" || tok.value === "%")) {
        this.consume();
        const right = this.parseUnary(depth + 1);
        this.track(depth);
        left = { kind: "binary", op: tok.value, left, right };
      } else {
        break;
      }
    }
    return left;
  }

  private parseUnary(depth: number): ExprNode {
    const tok = this.peek();
    if (tok?.type === "op" && (tok.value === "+" || tok.value === "-")) {
      this.consume();
      const arg = this.parseUnary(depth + 1);
      this.track(depth);
      return { kind: "unary", op: tok.value, arg };
    }
    return this.parsePower(depth);
  }

  private parsePower(depth: number): ExprNode {
    const base = this.parsePrimary(depth);
    const tok = this.peek();
    if (tok?.type === "op" && tok.value === "^") {
      this.consume();
      // Right-associative; unary allowed on exponent (e.g., 2^-3, -x^2)
      const exponent = this.parseUnary(depth + 1);
      this.track(depth);
      return { kind: "binary", op: "^", left: base, right: exponent };
    }
    return base;
  }

  private parsePrimary(depth: number): ExprNode {
    const tok = this.consume();

    if (tok.type === "number") {
      this.track(depth);
      return { kind: "number", value: tok.value };
    }

    if (tok.type === "lparen") {
      const inner = this.parseAddSub(depth + 1);
      const closing = this.peek();
      if (closing?.type !== "rparen") {
        throw new ExpressionError(`Expected closing ")" matching "(" at index ${tok.pos}.`);
      }
      this.consume();
      return inner;
    }

    if (tok.type === "ident") {
      const next = this.peek();
      if (next?.type === "lparen") {
        const entry = MATH_FUNCTIONS.get(tok.value);
        if (!entry) {
          throw new ExpressionError(`Unknown or disallowed function "${tok.value}".`);
        }
        this.consume(); // "("
        const args: ExprNode[] = [];
        if (this.peek()?.type === "rparen") {
          throw new ExpressionError(`Function "${tok.value}" requires ${entry.arity} argument(s).`);
        }
        while (true) {
          args.push(this.parseAddSub(depth + 1));
          const sep = this.peek();
          if (sep?.type === "comma") {
            this.consume();
            continue;
          }
          if (sep?.type === "rparen") {
            this.consume();
            break;
          }
          throw new ExpressionError(`Expected "," or ")" in call to "${tok.value}".`);
        }
        if (args.length !== entry.arity) {
          throw new ExpressionError(
            `Function "${tok.value}" expects ${entry.arity} argument(s), got ${args.length}.`,
          );
        }
        this.track(depth);
        return { kind: "call", fn: tok.value, args };
      }

      // Plain identifier (constant or variable)
      if (!MATH_CONSTANTS.has(tok.value)) {
        if (MATH_FUNCTIONS.has(tok.value)) {
          throw new ExpressionError(`Function "${tok.value}" must be called with parentheses.`);
        }
        this.referencedVars.add(tok.value);
      }
      this.track(depth);
      return { kind: "ident", name: tok.value };
    }

    throw new ExpressionError(`Unexpected token at index ${tok.pos}.`);
  }
}

export function evaluateAst(node: ExprNode, scope: ReadonlyMap<string, number>): number {
  switch (node.kind) {
    case "number":
      return node.value;
    case "ident": {
      const constant = MATH_CONSTANTS.get(node.name);
      if (constant !== undefined) return constant;
      const value = scope.get(node.name);
      if (value === undefined) {
        throw new ExpressionError(`Unbound variable "${node.name}".`);
      }
      return value;
    }
    case "unary": {
      const val = evaluateAst(node.arg, scope);
      return node.op === "-" ? -val : val;
    }
    case "binary": {
      const left = evaluateAst(node.left, scope);
      const right = evaluateAst(node.right, scope);
      switch (node.op) {
        case "+":
          return left + right;
        case "-":
          return left - right;
        case "*":
          return left * right;
        case "/":
          return right === 0 ? Number.NaN : left / right;
        case "%":
          return right === 0 ? Number.NaN : left % right;
        case "^":
          return Math.pow(left, right);
      }
    }
    case "call": {
      const entry = MATH_FUNCTIONS.get(node.fn);
      if (!entry) throw new ExpressionError(`Unknown function "${node.fn}".`);
      if (node.args.length === 1) {
        return entry.fn(evaluateAst(node.args[0], scope));
      }
      if (node.args.length === 2) {
        return entry.fn(evaluateAst(node.args[0], scope), evaluateAst(node.args[1], scope));
      }
      return entry.fn(
        evaluateAst(node.args[0], scope),
        evaluateAst(node.args[1], scope),
        evaluateAst(node.args[2], scope),
      );
    }
  }
}

export function compileExpression(
  source: string,
  allowedVariables: ReadonlySet<string>,
): CompiledExpression {
  const tokens = tokenizeExpression(source);
  const { ast, variables, nodeCount, depth } = new Parser(tokens).parse();

  for (const name of variables) {
    if (!allowedVariables.has(name)) {
      throw new ExpressionError(
        `Undeclared variable "${name}". Allowed variables: ${[...allowedVariables].join(", ") || "(none)"}.`,
      );
    }
  }

  return {
    source: source.trim(),
    ast,
    variables,
    nodeCount,
    depth,
    evaluate: (scope) => evaluateAst(ast, scope),
  };
}
