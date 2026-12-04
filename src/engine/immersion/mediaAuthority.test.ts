import { describe, expect, it } from "vitest";
import { readClipCatalog } from "./atmosphericVideo";
import { clipSlotForGate, HYBRID_ASSIGNMENTS } from "./mediaAuthority";

describe("MIRROR LIBRARY assignments", () => {
  it("limits architecture, material and video placement to the assigned worlds", () => {
    expect(Object.entries(HYBRID_ASSIGNMENTS).filter(([, assets]) => assets.model).map(([gate]) => gate)).toEqual(["G03", "G05", "G08"]);
    expect(Object.entries(HYBRID_ASSIGNMENTS).filter(([, assets]) => assets.studio).map(([gate]) => gate)).toEqual(["G03", "G05", "G09"]);
    expect(Object.entries(HYBRID_ASSIGNMENTS).filter(([, assets]) => assets.concrete).map(([gate]) => gate)).toEqual(["G03", "G08"]);
    expect(clipSlotForGate("G01")).toBeUndefined();
    expect(clipSlotForGate("G04")).toBe("temporal-abyss");
    expect(clipSlotForGate("G06")).toBe("architectural-paradox");
    expect(clipSlotForGate("G09")).toBe("the-unknown");
    expect(clipSlotForGate("G11")).toBe("vibrating-universe");
  });

  it("requires a local poster and restricts clip names to supported formats", () => {
    const catalog = readClipCatalog({
      "temporal-abyss": { poster: "temporal.webp", video: "temporal.webm" },
      "the-unknown": { poster: "unknown.webp", video: "../remote.mp4" },
      "vibrating-universe": { poster: "https://example.com/poster.jpg" },
      "anything-else": { poster: "any.webp" },
    });
    expect(catalog).toEqual({
      "temporal-abyss": { poster: "temporal.webp", video: "temporal.webm" },
      "the-unknown": { poster: "unknown.webp", video: undefined },
    });
  });
});
