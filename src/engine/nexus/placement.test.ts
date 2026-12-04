import { describe, expect, it } from "vitest";
import { createGatePlacement, GATE_COUNT } from "./placement";

describe("Nexus formation", () => {
  it("keeps seeded placement deterministic and independent across responsive layouts", () => {
    const first = createGatePlacement("director-7");
    const second = createGatePlacement("director-7");
    expect(first(1.6)).toEqual(second(1.6));
    expect(first(0.46)).toEqual(second(0.46));
    expect(first(1.6)).not.toEqual(createGatePlacement("director-8")(1.6));
    expect(first(0.46).map(x => x.phase)).toEqual(first(1.6).map(x => x.phase));
    expect(new Set(first(1.6).map(x => x.phase)).size).toBe(GATE_COUNT);
  });

  it.each([1.6, 1.33, 0.46, 0.42])("keeps all eleven anchors separated at aspect %s", (aspect) => {
    const gates = createGatePlacement("mirror-error-phase-01")(aspect);
    expect(gates).toHaveLength(11);
    gates.forEach(({ screen: [x, y, w, h] }, i) => {
      expect(Math.abs(x) + w / 2).toBeLessThan(0.94);
      expect(Math.abs(y) + h / 2).toBeLessThan(0.94);
      gates.slice(0, i).forEach(({ screen: [ax, ay, aw, ah] }) => {
        const overlapX = (aw + w) / 2 - Math.abs(ax - x);
        const overlapY = (ah + h) / 2 - Math.abs(ay - y);
        expect(Math.min(overlapX, overlapY)).toBeLessThan(0.012);
      });
    });
  });
});
