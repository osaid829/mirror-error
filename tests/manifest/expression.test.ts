import { describe, expect, it } from "vitest";
import { compileExpression, ExpressionError } from "../../src/engine/manifest/math/expression";

describe("Safe Mathematical Expression Parser & Evaluator", () => {
  it("evaluates arithmetic, power precedence, constants, and whitelisted functions", () => {
    const scope = new Map<string, number>([
      ["x", 3],
      ["z", 4],
    ]);
    const expr = compileExpression("-x^2 + hypot(x, z) + sin(pi / 2)", new Set(["x", "z"]));
    // -9 + 5 + 1 = -3
    expect(expr.evaluate(scope)).toBeCloseTo(-3, 8);
  });

  it("handles right-associative exponentiation", () => {
    const expr = compileExpression("2^3^2", new Set());
    expect(expr.evaluate(new Map())).toBe(512);
  });

  it("rejects arbitrary JavaScript, member access, brackets, assignments, and prototype keys", () => {
    const attacks = [
      "window.location",
      "this.constructor",
      "__proto__",
      "prototype",
      "eval('1+1')",
      "Function('return 1')()",
      "x = 5",
      "x; alert(1)",
      "a[0]",
      "({ a: 1 })",
      "process.exit(1)",
      "`template`",
    ];
    for (const payload of attacks) {
      expect(() => compileExpression(payload, new Set(["x", "a"]))).toThrow(ExpressionError);
    }
  });

  it("rejects undeclared variables and wrong function arity", () => {
    expect(() => compileExpression("sin(x) + undeclaredVar", new Set(["x"]))).toThrow(ExpressionError);
    expect(() => compileExpression("sin(x, 2)", new Set(["x"]))).toThrow(ExpressionError);
    expect(() => compileExpression("clamp(x, 0)", new Set(["x"]))).toThrow(ExpressionError);
    expect(() => compileExpression("sin", new Set(["x"]))).toThrow(ExpressionError);
  });

  it("rejects oversized expressions and excessive AST depth", () => {
    const tooLong = "x + ".repeat(100) + "1";
    expect(() => compileExpression(tooLong, new Set(["x"]))).toThrow(ExpressionError);

    const tooDeep = "(".repeat(20) + "x" + ")".repeat(20);
    expect(() => compileExpression(tooDeep, new Set(["x"]))).toThrow(ExpressionError);
  });
});
