import { describe, expect, it } from "vitest";
import { ManifestScrollIntent } from "./manifestIntent";

describe("MANIFEST forward gestures", () => {
  it("requires a second deliberate wheel gesture after the first fling settles", () => {
    const intent = new ManifestScrollIntent();
    expect(intent.push(900, 0, "wheel")).toBe("armed");
    for (let now = 20; now <= 900; now += 20) {
      expect(intent.push(120, now, "wheel")).toBe("continue");
    }
    expect(intent.push(18, 1100, "wheel")).toBe("continue");
    expect(intent.push(52, 1120, "wheel")).toBe("enter");
  });

  it("expires and clears across reverse movement or a change of input", () => {
    const intent = new ManifestScrollIntent();
    expect(intent.push(260, 100, "wheel")).toBe("armed");
    expect(intent.push(260, 4500, "wheel")).toBe("armed");
    expect(intent.push(-20, 4700, "wheel")).toBe("continue");
    expect(intent.push(260, 4800, "wheel")).toBe("armed");
    expect(intent.push(460, 5050, "key")).toBe("armed");
    expect(intent.push(460, 5250, "key")).toBe("enter");
  });

  it("ignores small movement and accumulates a deliberate touch swipe", () => {
    const intent = new ManifestScrollIntent();
    expect(intent.push(18, 0, "touch")).toBe("continue");
    expect(intent.push(22, 200, "touch")).toBe("continue");
    expect(intent.push(120, 225, "touch")).toBe("continue");
    expect(intent.push(55, 250, "touch")).toBe("armed");
    expect(intent.push(35, 500, "touch")).toBe("continue");
    expect(intent.push(35, 525, "touch")).toBe("enter");
  });
});
