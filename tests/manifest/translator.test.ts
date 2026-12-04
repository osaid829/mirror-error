import { describe, expect, it } from "vitest";
import { translatePromptDeterministic } from "../../src/engine/manifest/translator/deterministicTranslator";

describe("Deterministic Offline Natural-Language Translator", () => {
  it("translates natural-language wave, torus knot, and Möbius prompts into valid specs", () => {
    const wave = translatePromptDeterministic("Show interference between two waves out of phase");
    expect(wave.ok).toBe(true);
    if (wave.ok) {
      expect(wave.spec.kind).toBe("wave_superposition");
      expect(wave.spec.provenance.isLiveAI).toBe(false);
    }

    const knot = translatePromptDeterministic("Generate a 2, 5 torus knot");
    expect(knot.ok).toBe(true);
    if (knot.ok) {
      expect(knot.spec.kind).toBe("parametric_curve");
      expect(knot.spec.parameters.find((p) => p.id === "p")?.initial).toBe(2);
      expect(knot.spec.parameters.find((p) => p.id === "q")?.initial).toBe(5);
    }

    const mobius = translatePromptDeterministic("Triple twisted Möbius strip");
    expect(mobius.ok).toBe(true);
    if (mobius.ok) {
      expect(mobius.spec.kind).toBe("parametric_surface");
      expect(mobius.spec.parameters.find((p) => p.id === "twists")?.initial).toBe(3);
    }
  });

  it("parses explicit mathematical equations into validated explicit surfaces", () => {
    const res = translatePromptDeterministic("Plot surface z = 0.4 * sin(3x) * cos(3y)");
    expect(res.ok).toBe(true);
    if (res.ok && res.spec.kind === "explicit_surface") {
      expect(res.spec.equations.y).toContain("z");
    }
  });

  it("rejects arbitrary code injection and unsupported gibberish safely", () => {
    const jsAttempt = translatePromptDeterministic("Write javascript eval(alert(1)) surface");
    expect(jsAttempt.ok).toBe(false);

    const glslAttempt = translatePromptDeterministic("Generate custom GLSL fragment shader void main()");
    expect(glslAttempt.ok).toBe(false);

    const gibberish = translatePromptDeterministic("Make a unicorn dance on the moon");
    expect(gibberish.ok).toBe(false);
  });
});
