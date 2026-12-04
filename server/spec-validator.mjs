/**
 * MANIFEST — server-side manifest.v1 validator.
 *
 * This module is deliberately dependency-free and mirrors the client-side
 * safety invariants in `src/math/validator.ts` closely enough to gate provider
 * output before it leaves the loopback server. The client still performs a
 * second validation pass; neither layer trusts the other.
 */

const LIMITS = Object.freeze({
  maxIdLength: 64,
  maxTitleLength: 96,
  maxPromptLength: 400,
  maxDescriptionLength: 480,
  maxInterpretationLength: 600,
  maxListItems: 6,
  maxListItemLength: 220,
  maxEquationDisplayLength: 240,
  maxParameters: 8,
  maxWaves: 6,
  maxExpressionLength: 320,
  maxAstDepth: 16,
  maxAstNodes: 96,
  minGridSegments: 8,
  maxGridSegments: 120,
  maxSurfaceVertices: 16384,
  minCurveSegments: 16,
  maxCurveSegments: 600,
  minTubeRadialSegments: 6,
  maxTubeRadialSegments: 24,
  minTubeRadius: 0.01,
  maxTubeRadius: 0.45,
  minDomainSpan: 1e-3,
  maxDomainCoord: 200,
  maxParameterMagnitude: 1000,
  maxOutputMagnitude: 500,
  minBoundingRadius: 1e-3,
});

const DOMAIN_VARIABLES = Object.freeze({
  wave_superposition: ["x", "z", "r", "theta", "t"],
  explicit_surface: ["x", "z", "r", "theta", "t"],
  parametric_curve: ["u", "t"],
  parametric_surface: ["u", "v", "t"],
});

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

const CONSTANTS = new Map([
  ["pi", Math.PI],
  ["tau", Math.PI * 2],
  ["e", Math.E],
  ["phi", (1 + Math.sqrt(5)) / 2],
]);

const FUNCTIONS = new Map([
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

const MAX_TOKENS = 128;

class ServerValidationError extends Error {
  constructor(message) {
    super(message);
    this.name = "ServerValidationError";
  }
}

function tokenize(source) {
  if (typeof source !== "string") throw new ServerValidationError("Expression must be a string.");
  const trimmed = source.trim();
  if (!trimmed) throw new ServerValidationError("Expression cannot be empty.");
  if (trimmed.length > LIMITS.maxExpressionLength) {
    throw new ServerValidationError(
      `Expression length (${trimmed.length}) exceeds limit (${LIMITS.maxExpressionLength}).`,
    );
  }

  const tokens = [];
  let i = 0;
  while (i < trimmed.length) {
    const ch = trimmed[i];
    if (/\s/.test(ch)) {
      i++;
      continue;
    }
    if (tokens.length >= MAX_TOKENS) {
      throw new ServerValidationError(`Token count exceeds limit (${MAX_TOKENS}).`);
    }

    if ((ch >= "0" && ch <= "9") || (ch === "." && trimmed[i + 1] >= "0" && trimmed[i + 1] <= "9")) {
      const match = /^(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?/.exec(trimmed.slice(i));
      if (!match) throw new ServerValidationError(`Invalid numeric literal near index ${i}.`);
      const raw = match[0];
      const next = trimmed[i + raw.length];
      if (next && /[a-zA-Z_.]/.test(next)) {
        throw new ServerValidationError(`Unexpected suffix "${next}" after number "${raw}" at index ${i}.`);
      }
      const value = Number(raw);
      if (!Number.isFinite(value)) throw new ServerValidationError(`Non-finite numeric literal "${raw}".`);
      tokens.push({ type: "number", value, pos: i });
      i += raw.length;
      continue;
    }

    if ((ch >= "a" && ch <= "z") || (ch >= "A" && ch <= "Z") || ch === "_") {
      const match = /^[a-zA-Z_][a-zA-Z0-9_]*/.exec(trimmed.slice(i));
      if (!match) throw new ServerValidationError(`Invalid identifier at index ${i}.`);
      const ident = match[0];
      if (RESERVED_IDENTIFIERS.has(ident)) {
        throw new ServerValidationError(`Forbidden identifier "${ident}".`);
      }
      tokens.push({ type: "ident", value: ident, pos: i });
      i += ident.length;
      continue;
    }

    if ("+-*/%^".includes(ch)) {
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

    throw new ServerValidationError(`Disallowed character "${ch}" at index ${i}.`);
  }
  return tokens;
}

class Parser {
  constructor(tokens) {
    this.tokens = tokens;
    this.cursor = 0;
    this.nodeCount = 0;
    this.maxDepth = 0;
    this.referencedVars = new Set();
  }

  peek() {
    return this.tokens[this.cursor];
  }

  consume() {
    const tok = this.tokens[this.cursor];
    if (!tok) throw new ServerValidationError("Unexpected end of expression.");
    this.cursor++;
    return tok;
  }

  track(depth) {
    this.nodeCount++;
    if (this.nodeCount > LIMITS.maxAstNodes) {
      throw new ServerValidationError(`Expression AST exceeds maximum of ${LIMITS.maxAstNodes} nodes.`);
    }
    if (depth > this.maxDepth) this.maxDepth = depth;
    if (depth > LIMITS.maxAstDepth) {
      throw new ServerValidationError(`Expression nesting exceeds maximum depth of ${LIMITS.maxAstDepth}.`);
    }
  }

  parse() {
    const ast = this.parseAddSub(1);
    if (this.cursor < this.tokens.length) {
      throw new ServerValidationError(`Unexpected token near index ${this.tokens[this.cursor].pos}.`);
    }
    return { ast, variables: this.referencedVars, nodeCount: this.nodeCount, depth: this.maxDepth };
  }

  parseAddSub(depth) {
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

  parseMulDiv(depth) {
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

  parseUnary(depth) {
    const tok = this.peek();
    if (tok?.type === "op" && (tok.value === "+" || tok.value === "-")) {
      this.consume();
      const arg = this.parseUnary(depth + 1);
      this.track(depth);
      return { kind: "unary", op: tok.value, arg };
    }
    return this.parsePower(depth);
  }

  parsePower(depth) {
    const base = this.parsePrimary(depth);
    const tok = this.peek();
    if (tok?.type === "op" && tok.value === "^") {
      this.consume();
      const exponent = this.parseUnary(depth + 1);
      this.track(depth);
      return { kind: "binary", op: "^", left: base, right: exponent };
    }
    return base;
  }

  parsePrimary(depth) {
    const tok = this.consume();
    if (tok.type === "number") {
      this.track(depth);
      return { kind: "number", value: tok.value };
    }
    if (tok.type === "lparen") {
      const inner = this.parseAddSub(depth + 1);
      const closing = this.peek();
      if (closing?.type !== "rparen") {
        throw new ServerValidationError(`Expected closing ")" matching "(" at index ${tok.pos}.`);
      }
      this.consume();
      return inner;
    }
    if (tok.type === "ident") {
      const next = this.peek();
      if (next?.type === "lparen") {
        const entry = FUNCTIONS.get(tok.value);
        if (!entry) throw new ServerValidationError(`Unknown or disallowed function "${tok.value}".`);
        this.consume();
        const args = [];
        if (this.peek()?.type === "rparen") {
          throw new ServerValidationError(`Function "${tok.value}" requires ${entry.arity} argument(s).`);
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
          throw new ServerValidationError(`Expected "," or ")" in call to "${tok.value}".`);
        }
        if (args.length !== entry.arity) {
          throw new ServerValidationError(
            `Function "${tok.value}" expects ${entry.arity} argument(s), got ${args.length}.`,
          );
        }
        this.track(depth);
        return { kind: "call", fn: tok.value, args };
      }
      if (!CONSTANTS.has(tok.value)) {
        if (FUNCTIONS.has(tok.value)) {
          throw new ServerValidationError(`Function "${tok.value}" must be called with parentheses.`);
        }
        this.referencedVars.add(tok.value);
      }
      this.track(depth);
      return { kind: "ident", name: tok.value };
    }
    throw new ServerValidationError(`Unexpected token at index ${tok.pos}.`);
  }
}

function evaluateAst(node, scope) {
  switch (node.kind) {
    case "number":
      return node.value;
    case "ident": {
      const constant = CONSTANTS.get(node.name);
      if (constant !== undefined) return constant;
      const value = scope.get(node.name);
      if (value === undefined) throw new ServerValidationError(`Unbound variable "${node.name}".`);
      return value;
    }
    case "unary": {
      const value = evaluateAst(node.arg, scope);
      return node.op === "-" ? -value : value;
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
      const entry = FUNCTIONS.get(node.fn);
      if (!entry) throw new ServerValidationError(`Unknown function "${node.fn}".`);
      return entry.fn(...node.args.map((arg) => evaluateAst(arg, scope)));
    }
  }
}

function compileExpression(source, allowedVariables) {
  const tokens = tokenize(source);
  const { ast, variables } = new Parser(tokens).parse();
  for (const name of variables) {
    if (!allowedVariables.has(name)) {
      throw new ServerValidationError(
        `Undeclared variable "${name}". Allowed variables: ${[...allowedVariables].join(", ") || "(none)"}.`,
      );
    }
  }
  return { source: source.trim(), ast, evaluate: (scope) => evaluateAst(ast, scope) };
}

function isRecord(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isFiniteNumber(value) {
  return typeof value === "number" && Number.isFinite(value);
}

function quantizeStep(value, min, max, step) {
  const clamped = Math.min(max, Math.max(min, value));
  const snapped = min + Math.round((clamped - min) / step) * step;
  return Number(Math.min(max, Math.max(min, snapped)).toFixed(10));
}

function validateString(value, path, maxLen, issues, allowEmpty = false) {
  if (typeof value !== "string") {
    issues.push({ path, message: "Must be a string." });
    return null;
  }
  const trimmed = value.trim();
  if (!allowEmpty && trimmed.length === 0) {
    issues.push({ path, message: "Cannot be empty." });
    return null;
  }
  if (trimmed.length > maxLen) {
    issues.push({ path, message: `Exceeds maximum length (${maxLen}).` });
    return null;
  }
  return trimmed;
}

function validateStringArray(raw, path, issues) {
  if (!Array.isArray(raw) || raw.length === 0) {
    issues.push({ path, message: "Must be a non-empty array of strings." });
    return [];
  }
  if (raw.length > LIMITS.maxListItems) {
    issues.push({ path, message: `Exceeds maximum of ${LIMITS.maxListItems} entries.` });
    return [];
  }
  const out = [];
  for (let i = 0; i < raw.length; i++) {
    const item = validateString(raw[i], `${path}[${i}]`, LIMITS.maxListItemLength, issues);
    if (item) out.push(item);
  }
  return out;
}

function validateParameters(rawParams, domainVars, issues) {
  if (!Array.isArray(rawParams)) {
    issues.push({ path: "parameters", message: "Must be an array." });
    return [];
  }
  if (rawParams.length > LIMITS.maxParameters) {
    issues.push({ path: "parameters", message: `Exceeds maximum of ${LIMITS.maxParameters} parameters.` });
    return [];
  }

  const domainVarSet = new Set(domainVars);
  const seen = new Set();
  const params = [];
  const identRe = /^[a-zA-Z][a-zA-Z0-9_]{0,23}$/;
  const reserved = new Set(["pi", "tau", "e", "phi", "__proto__", "constructor", "prototype"]);

  for (let i = 0; i < rawParams.length; i++) {
    const item = rawParams[i];
    const base = `parameters[${i}]`;
    if (!isRecord(item)) {
      issues.push({ path: base, message: "Parameter must be an object." });
      continue;
    }
    const id = validateString(item.id, `${base}.id`, 24, issues);
    if (id) {
      if (!identRe.test(id)) {
        issues.push({ path: `${base}.id`, message: "Invalid parameter identifier." });
      } else if (reserved.has(id) || domainVarSet.has(id)) {
        issues.push({ path: `${base}.id`, message: `Parameter id "${id}" collides with a domain variable or constant.` });
      } else if (seen.has(id)) {
        issues.push({ path: `${base}.id`, message: `Duplicate parameter id "${id}".` });
      } else {
        seen.add(id);
      }
    }
    const label = validateString(item.label, `${base}.label`, 48, issues);
    const { min, max, step, initial } = item;
    if (!isFiniteNumber(min) || !isFiniteNumber(max) || !isFiniteNumber(step) || !isFiniteNumber(initial)) {
      issues.push({ path: base, message: "min, max, step, and initial must be finite numbers." });
      continue;
    }
    if (Math.abs(min) > LIMITS.maxParameterMagnitude || Math.abs(max) > LIMITS.maxParameterMagnitude) {
      issues.push({ path: base, message: `Parameter bounds must stay within ±${LIMITS.maxParameterMagnitude}.` });
      continue;
    }
    if (min >= max) {
      issues.push({ path: base, message: "min must be strictly less than max." });
      continue;
    }
    if (step <= 0 || step > max - min) {
      issues.push({ path: `${base}.step`, message: "step must be positive and <= (max - min)." });
      continue;
    }
    if ((max - min) / step > 10000) {
      issues.push({ path: `${base}.step`, message: "step resolution exceeds 10,000 increments." });
      continue;
    }
    if (initial < min - 1e-9 || initial > max + 1e-9) {
      issues.push({ path: `${base}.initial`, message: "initial must lie within [min, max]." });
      continue;
    }
    let unit;
    if (item.unit !== undefined) {
      const validatedUnit = validateString(item.unit, `${base}.unit`, 16, issues, true);
      if (validatedUnit) unit = validatedUnit;
    }
    if (id && label) {
      params.push({
        id,
        label,
        min,
        max,
        step,
        initial: quantizeStep(initial, min, max, step),
        ...(unit ? { unit } : {}),
      });
    }
  }
  return params;
}

function validateSurfaceDomain(raw, issues) {
  if (!isRecord(raw)) {
    issues.push({ path: "domain", message: "Surface domain must be an object." });
    return null;
  }
  const { xMin, xMax, zMin, zMax, segmentsX, segmentsZ } = raw;
  if (![xMin, xMax, zMin, zMax, segmentsX, segmentsZ].every(isFiniteNumber)) {
    issues.push({ path: "domain", message: "All domain bounds and segment counts must be finite numbers." });
    return null;
  }
  if (xMax - xMin < LIMITS.minDomainSpan || zMax - zMin < LIMITS.minDomainSpan) {
    issues.push({ path: "domain", message: "Domain spans must be positive." });
    return null;
  }
  if (Math.max(Math.abs(xMin), Math.abs(xMax), Math.abs(zMin), Math.abs(zMax)) > LIMITS.maxDomainCoord) {
    issues.push({ path: "domain", message: `Domain coordinates must remain within ±${LIMITS.maxDomainCoord}.` });
    return null;
  }
  if (!Number.isInteger(segmentsX) || !Number.isInteger(segmentsZ)) {
    issues.push({ path: "domain", message: "segmentsX and segmentsZ must be integers." });
    return null;
  }
  if (
    segmentsX < LIMITS.minGridSegments ||
    segmentsX > LIMITS.maxGridSegments ||
    segmentsZ < LIMITS.minGridSegments ||
    segmentsZ > LIMITS.maxGridSegments
  ) {
    issues.push({ path: "domain", message: "Grid segments are outside the allowed range." });
    return null;
  }
  if ((segmentsX + 1) * (segmentsZ + 1) > LIMITS.maxSurfaceVertices) {
    issues.push({ path: "domain", message: `Vertex count exceeds budget (${LIMITS.maxSurfaceVertices}).` });
    return null;
  }
  return { xMin, xMax, zMin, zMax, segmentsX, segmentsZ };
}

function validateCurveDomain(raw, issues) {
  if (!isRecord(raw)) {
    issues.push({ path: "domain", message: "Curve domain must be an object." });
    return null;
  }
  const { uMin, uMax, segments, tubeRadius, tubeRadialSegments, closed } = raw;
  if (
    !isFiniteNumber(uMin) ||
    !isFiniteNumber(uMax) ||
    !isFiniteNumber(segments) ||
    !isFiniteNumber(tubeRadius) ||
    !isFiniteNumber(tubeRadialSegments) ||
    typeof closed !== "boolean"
  ) {
    issues.push({ path: "domain", message: "Curve domain contains invalid field types." });
    return null;
  }
  if (uMax - uMin < LIMITS.minDomainSpan) {
    issues.push({ path: "domain", message: "uMax must exceed uMin." });
    return null;
  }
  if (Math.max(Math.abs(uMin), Math.abs(uMax)) > LIMITS.maxDomainCoord) {
    issues.push({ path: "domain", message: "Curve parameter range exceeds coordinate limit." });
    return null;
  }
  if (!Number.isInteger(segments) || segments < LIMITS.minCurveSegments || segments > LIMITS.maxCurveSegments) {
    issues.push({ path: "domain.segments", message: "segments is outside the allowed range." });
    return null;
  }
  if (
    !Number.isInteger(tubeRadialSegments) ||
    tubeRadialSegments < LIMITS.minTubeRadialSegments ||
    tubeRadialSegments > LIMITS.maxTubeRadialSegments
  ) {
    issues.push({ path: "domain.tubeRadialSegments", message: "tubeRadialSegments is outside the allowed range." });
    return null;
  }
  if (tubeRadius < LIMITS.minTubeRadius || tubeRadius > LIMITS.maxTubeRadius) {
    issues.push({ path: "domain.tubeRadius", message: "tubeRadius is outside the allowed range." });
    return null;
  }
  return { uMin, uMax, segments, tubeRadius, tubeRadialSegments, closed };
}

function validateParametricSurfaceDomain(raw, issues) {
  if (!isRecord(raw)) {
    issues.push({ path: "domain", message: "Parametric surface domain must be an object." });
    return null;
  }
  const { uMin, uMax, vMin, vMax, slices, stacks } = raw;
  if (![uMin, uMax, vMin, vMax, slices, stacks].every(isFiniteNumber)) {
    issues.push({ path: "domain", message: "All domain bounds and subdivision counts must be finite numbers." });
    return null;
  }
  if (uMax - uMin < LIMITS.minDomainSpan || vMax - vMin < LIMITS.minDomainSpan) {
    issues.push({ path: "domain", message: "u and v domain spans must be positive." });
    return null;
  }
  if (Math.max(Math.abs(uMin), Math.abs(uMax), Math.abs(vMin), Math.abs(vMax)) > LIMITS.maxDomainCoord) {
    issues.push({ path: "domain", message: "Parametric domain coordinates exceed limit." });
    return null;
  }
  if (
    !Number.isInteger(slices) ||
    !Number.isInteger(stacks) ||
    slices < LIMITS.minGridSegments ||
    slices > LIMITS.maxGridSegments ||
    stacks < LIMITS.minGridSegments ||
    stacks > LIMITS.maxGridSegments
  ) {
    issues.push({ path: "domain", message: "slices and stacks are outside the allowed range." });
    return null;
  }
  if ((slices + 1) * (stacks + 1) > LIMITS.maxSurfaceVertices) {
    issues.push({ path: "domain", message: `Parametric surface vertex count exceeds budget (${LIMITS.maxSurfaceVertices}).` });
    return null;
  }
  return { uMin, uMax, vMin, vMax, slices, stacks };
}

function dryRunValidate(spec, compiled, issues) {
  const scope = new Map(spec.parameters.map((p) => [p.id, p.initial]));
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;

  const trackPoint = (x, y, z, label) => {
    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) {
      issues.push({ path: "equations", message: `Non-finite numerical output at ${label}.` });
      return false;
    }
    if (Math.max(Math.abs(x), Math.abs(y), Math.abs(z)) > LIMITS.maxOutputMagnitude) {
      issues.push({
        path: "equations",
        message: `Coordinate magnitude exceeds safe bound (${LIMITS.maxOutputMagnitude}) at ${label}.`,
      });
      return false;
    }
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
    if (z < minZ) minZ = z;
    if (z > maxZ) maxZ = z;
    return true;
  };

  const times = compiled.animateTime ? [0, 1.25, 2.5, 3.75] : [0];

  if (spec.kind === "wave_superposition") {
    const samples = 8;
    for (const t of times) {
      scope.set("t", t);
      for (const wave of compiled.waves) {
        if (wave.source) {
          const sx = wave.source.xExpr.evaluate(scope);
          const sz = wave.source.zExpr.evaluate(scope);
          if (!Number.isFinite(sx) || !Number.isFinite(sz)) {
            issues.push({ path: "equations.waves", message: `Non-finite source coordinate in wave "${wave.id}".` });
            return;
          }
        }
      }
      for (let ix = 0; ix <= samples; ix++) {
        const x = spec.domain.xMin + (ix / samples) * (spec.domain.xMax - spec.domain.xMin);
        for (let iz = 0; iz <= samples; iz++) {
          const z = spec.domain.zMin + (iz / samples) * (spec.domain.zMax - spec.domain.zMin);
          scope.set("x", x);
          scope.set("z", z);
          scope.set("r", Math.hypot(x, z));
          scope.set("theta", Math.atan2(z, x));
          let y = 0;
          for (const wave of compiled.waves) y += wave.expr.evaluate(scope);
          if (!trackPoint(x, y, z, `(x=${x.toFixed(2)}, z=${z.toFixed(2)}, t=${t})`)) return;
        }
      }
    }
  } else if (spec.kind === "explicit_surface") {
    const samples = 8;
    for (const t of times) {
      scope.set("t", t);
      for (let ix = 0; ix <= samples; ix++) {
        const x = spec.domain.xMin + (ix / samples) * (spec.domain.xMax - spec.domain.xMin);
        for (let iz = 0; iz <= samples; iz++) {
          const z = spec.domain.zMin + (iz / samples) * (spec.domain.zMax - spec.domain.zMin);
          scope.set("x", x);
          scope.set("z", z);
          scope.set("r", Math.hypot(x, z));
          scope.set("theta", Math.atan2(z, x));
          const y = compiled.y.evaluate(scope);
          if (!trackPoint(x, y, z, `(x=${x.toFixed(2)}, z=${z.toFixed(2)}, t=${t})`)) return;
        }
      }
    }
  } else if (spec.kind === "parametric_curve") {
    const samples = 24;
    for (const t of times) {
      scope.set("t", t);
      for (let i = 0; i <= samples; i++) {
        const u = spec.domain.uMin + (i / samples) * (spec.domain.uMax - spec.domain.uMin);
        scope.set("u", u);
        const x = compiled.x.evaluate(scope);
        const y = compiled.y.evaluate(scope);
        const z = compiled.z.evaluate(scope);
        if (!trackPoint(x, y, z, `(u=${u.toFixed(2)}, t=${t})`)) return;
      }
    }
  } else if (spec.kind === "parametric_surface") {
    const samples = 8;
    for (const t of times) {
      scope.set("t", t);
      for (let iu = 0; iu <= samples; iu++) {
        const u = spec.domain.uMin + (iu / samples) * (spec.domain.uMax - spec.domain.uMin);
        for (let iv = 0; iv <= samples; iv++) {
          const v = spec.domain.vMin + (iv / samples) * (spec.domain.vMax - spec.domain.vMin);
          scope.set("u", u);
          scope.set("v", v);
          const x = compiled.x.evaluate(scope);
          const y = compiled.y.evaluate(scope);
          const z = compiled.z.evaluate(scope);
          if (!trackPoint(x, y, z, `(u=${u.toFixed(2)}, v=${v.toFixed(2)}, t=${t})`)) return;
        }
      }
    }
  }

  const span = Math.hypot(maxX - minX, maxY - minY, maxZ - minZ);
  if (!Number.isFinite(span) || span < LIMITS.minBoundingRadius) {
    issues.push({ path: "equations", message: "Geometry collapses to a degenerate point." });
  }
}

export function validateSpec(raw) {
  const issues = [];
  if (!isRecord(raw)) {
    return { ok: false, issues: [{ path: "", message: "Specification must be a JSON object." }] };
  }
  if (raw.schemaVersion !== "manifest.v1") {
    issues.push({ path: "schemaVersion", message: 'Expected "manifest.v1".' });
  }

  const id = validateString(raw.id, "id", LIMITS.maxIdLength, issues);
  if (id && !/^[a-z0-9][a-z0-9_-]{0,62}$/i.test(id)) {
    issues.push({ path: "id", message: "id must contain only alphanumeric, underscore, or hyphen characters." });
  }
  const title = validateString(raw.title, "title", LIMITS.maxTitleLength, issues);
  const prompt = validateString(raw.prompt, "prompt", LIMITS.maxPromptLength, issues);
  const description = validateString(raw.description, "description", LIMITS.maxDescriptionLength, issues);
  const interpretation = validateString(raw.interpretation, "interpretation", LIMITS.maxInterpretationLength, issues);
  const assumptions = validateStringArray(raw.assumptions, "assumptions", issues);
  const limitations = validateStringArray(raw.limitations, "limitations", issues);
  const equationDisplay = validateString(raw.equationDisplay, "equationDisplay", LIMITS.maxEquationDisplayLength, issues);

  const validKinds = new Set(["wave_superposition", "explicit_surface", "parametric_curve", "parametric_surface"]);
  if (typeof raw.kind !== "string" || !validKinds.has(raw.kind)) {
    issues.push({ path: "kind", message: "Unsupported manifest kind." });
    return { ok: false, issues };
  }
  const kind = raw.kind;
  const validClassifications = new Set(["Mathematics", "Wave Mechanics", "Differential Geometry", "Theoretical Model"]);
  if (typeof raw.classification !== "string" || !validClassifications.has(raw.classification)) {
    issues.push({ path: "classification", message: "Unsupported classification." });
  }
  const validMaterials = new Set(["mercury", "obsidian", "glass", "anomaly-wire"]);
  if (typeof raw.materialPreset !== "string" || !validMaterials.has(raw.materialPreset)) {
    issues.push({ path: "materialPreset", message: "Unsupported materialPreset." });
  }

  let provenance = { mode: "offline-preset", isLiveAI: false };
  if (!isRecord(raw.provenance)) {
    issues.push({ path: "provenance", message: "provenance must be an object." });
  } else if (!["offline-preset", "deterministic-parser", "mock-provider", "ai-provider"].includes(raw.provenance.mode)) {
    issues.push({ path: "provenance.mode", message: "Invalid provenance mode." });
  } else {
    provenance = {
      mode: raw.provenance.mode,
      isLiveAI: raw.provenance.mode === "ai-provider" && Boolean(raw.provenance.isLiveAI),
      ...(typeof raw.provenance.provider === "string" ? { provider: raw.provenance.provider.slice(0, 48) } : {}),
      ...(typeof raw.provenance.model === "string" ? { model: raw.provenance.model.slice(0, 64) } : {}),
    };
  }

  const parameters = validateParameters(raw.parameters, DOMAIN_VARIABLES[kind], issues);
  const paramIds = new Set(parameters.map((p) => p.id));
  const allowedVars = new Set([...DOMAIN_VARIABLES[kind], ...paramIds]);
  const paramOnlyVars = new Set(["t", ...paramIds]);

  if (!isRecord(raw.equations)) {
    issues.push({ path: "equations", message: "equations must be an object." });
    return { ok: false, issues };
  }
  if (typeof raw.equations.animateTime !== "boolean") {
    issues.push({ path: "equations.animateTime", message: "animateTime must be a boolean." });
  }

  const commonReady =
    Boolean(id && title && prompt && description && interpretation && equationDisplay) &&
    assumptions.length > 0 &&
    limitations.length > 0 &&
    typeof raw.equations.animateTime === "boolean";

  const compile = (expr, path, vars) => {
    if (typeof expr !== "string") {
      issues.push({ path, message: "Expression must be a string." });
      return null;
    }
    try {
      return compileExpression(expr, vars);
    } catch (error) {
      issues.push({ path, message: error instanceof Error ? error.message : "Failed to parse expression." });
      return null;
    }
  };

  let domain = null;
  let compiled = null;

  if (kind === "wave_superposition") {
    domain = validateSurfaceDomain(raw.domain, issues);
    const waves = raw.equations.waves;
    if (!Array.isArray(waves) || waves.length === 0) {
      issues.push({ path: "equations.waves", message: "Must provide at least 1 wave component." });
    } else if (waves.length > LIMITS.maxWaves) {
      issues.push({ path: "equations.waves", message: `Wave component count exceeds limit (${LIMITS.maxWaves}).` });
    } else if (domain && commonReady) {
      const compiledWaves = [];
      for (let i = 0; i < waves.length; i++) {
        const wave = waves[i];
        const wPath = `equations.waves[${i}]`;
        if (!isRecord(wave)) {
          issues.push({ path: wPath, message: "Wave component must be an object." });
          continue;
        }
        const wid = validateString(wave.id, `${wPath}.id`, 32, issues);
        const wlabel = validateString(wave.label, `${wPath}.label`, 48, issues);
        const expr = compile(wave.expr, `${wPath}.expr`, allowedVars);
        let source = null;
        if (wave.source !== undefined) {
          if (!isRecord(wave.source)) {
            issues.push({ path: `${wPath}.source`, message: "Wave source must be an object." });
          } else {
            const xExpr = compile(wave.source.xExpr, `${wPath}.source.xExpr`, paramOnlyVars);
            const zExpr = compile(wave.source.zExpr, `${wPath}.source.zExpr`, paramOnlyVars);
            if (xExpr && zExpr) source = { xExpr, zExpr };
          }
        }
        if (wid && wlabel && expr) compiledWaves.push({ id: wid, expr, source });
      }
      if (issues.length === 0) {
        compiled = { kind, waves: compiledWaves, animateTime: raw.equations.animateTime };
      }
    }
  } else if (kind === "explicit_surface") {
    domain = validateSurfaceDomain(raw.domain, issues);
    const y = compile(raw.equations.y, "equations.y", allowedVars);
    if (domain && y && commonReady && issues.length === 0) {
      compiled = { kind, y, animateTime: raw.equations.animateTime };
    }
  } else if (kind === "parametric_curve") {
    domain = validateCurveDomain(raw.domain, issues);
    const x = compile(raw.equations.x, "equations.x", allowedVars);
    const y = compile(raw.equations.y, "equations.y", allowedVars);
    const z = compile(raw.equations.z, "equations.z", allowedVars);
    if (domain && x && y && z && commonReady && issues.length === 0) {
      compiled = { kind, x, y, z, animateTime: raw.equations.animateTime };
    }
  } else if (kind === "parametric_surface") {
    domain = validateParametricSurfaceDomain(raw.domain, issues);
    const x = compile(raw.equations.x, "equations.x", allowedVars);
    const y = compile(raw.equations.y, "equations.y", allowedVars);
    const z = compile(raw.equations.z, "equations.z", allowedVars);
    if (domain && x && y && z && commonReady && issues.length === 0) {
      compiled = { kind, x, y, z, animateTime: raw.equations.animateTime };
    }
  }

  if (!domain || !compiled || issues.length > 0) {
    return { ok: false, issues };
  }

  const spec = {
    ...raw,
    id,
    title,
    prompt,
    description,
    interpretation,
    assumptions,
    limitations,
    equationDisplay,
    parameters,
    domain,
    provenance,
  };

  dryRunValidate(spec, compiled, issues);
  if (issues.length > 0) return { ok: false, issues };
  return { ok: true, spec };
}
