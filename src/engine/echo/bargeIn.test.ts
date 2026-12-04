import { describe, expect, it } from "vitest";
import { BARGE_IN_LEVEL, shouldBargeIn } from "./bargeIn";

describe("ECHO barge-in", () => {
  it("interrupts only sustained visitor voice during ECHO's own playback", () => {
    expect(shouldBargeIn(BARGE_IN_LEVEL + 0.05, "speaking")).toBe(true);
    expect(shouldBargeIn(BARGE_IN_LEVEL, "speaking")).toBe(false);
    expect(shouldBargeIn(0.4, "listening")).toBe(false);
    expect(shouldBargeIn(0.4, "thinking")).toBe(false);
    expect(shouldBargeIn(Number.NaN, "speaking")).toBe(false);
  });
});
