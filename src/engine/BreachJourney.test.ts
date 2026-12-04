import { describe, expect, it } from "vitest";
import { BreachJourney } from "./BreachJourney";

function tick(journey: BreachJourney, seconds: number) {
  for (let i = 0; i < Math.ceil(seconds * 60); i++) journey.advance(1 / 60);
}

describe("Breach entrance", () => {
  it("allows approach and threshold to reverse before commitment", () => {
    const journey = new BreachJourney();
    journey.scroll(460);
    tick(journey, 0.7);
    expect(journey.frame.approach).toBe(0.5);
    journey.scroll(100_000);
    tick(journey, 0.7);
    expect(journey.frame.phase).toBe("threshold");
    journey.scroll(-920);
    tick(journey, 0.75);
    expect(journey.frame).toMatchObject({ phase: "observation", approach: 0, progress: 0, veil: 0 });
  });

  it("holds the threshold before arming a continued forward scroll", () => {
    const journey = new BreachJourney();
    journey.scroll(920);
    tick(journey, 0.68);
    expect(journey.frame.phase).toBe("threshold");
    journey.scroll(500);
    expect(journey.frame.phase).toBe("threshold");
    tick(journey, 0.45);
    journey.scroll(30);
    expect(journey.frame.phase).toBe("threshold");
    journey.scroll(36);
    tick(journey, 0.03);
    expect(journey.frame.phase).toBe("breach");
  });

  it("reverses a committed run, re-arms only at the threshold, and replays", () => {
    const journey = new BreachJourney();
    journey.activate();
    tick(journey, 0.75);
    journey.activate();
    tick(journey, 1);
    const first = journey.frame.progress;
    journey.scroll(-220);
    journey.scroll(Number.NaN);
    tick(journey, 0.55);
    expect(first).toBeCloseTo(1 / 3.45);
    expect(journey.frame.progress).toBeLessThan(first);
    expect(journey.frame.cue).toBe(1);
    journey.scroll(85);
    tick(journey, 0.4);
    expect(journey.frame.cue).toBe(1);
    journey.scroll(-9_999);
    tick(journey, 1.3);
    expect(journey.frame.phase).toBe("threshold");
    journey.activate();
    tick(journey, 3.5);
    expect(journey.frame).toMatchObject({ phase: "nexus", progress: 1, veil: 0, cue: 2 });
    journey.scroll(-400);
    tick(journey, 0.35);
    expect(journey.frame.phase).toBe("breach");
  });

  it("cancels a committed run and permits a fresh attempt", () => {
    const journey = new BreachJourney();
    journey.activate();
    tick(journey, 0.7);
    journey.activate();
    tick(journey, 1);
    const committed = journey.frame.progress;
    journey.reset();
    tick(journey, 0.2);
    expect(journey.frame).toMatchObject({ phase: "returning", progress: committed });
    tick(journey, 0.6);
    expect(journey.frame).toMatchObject({ phase: "observation", progress: 0 });
    journey.activate();
    tick(journey, 0.7);
    expect(journey.frame.phase).toBe("threshold");
  });

  it("uses a short covered handoff when reduced motion is enabled", () => {
    const journey = new BreachJourney();
    journey.setReduced(true);
    journey.activate();
    tick(journey, 0.7);
    journey.activate();
    tick(journey, 0.38);
    expect(journey.frame.progress).toBeGreaterThan(0.52);
    expect(journey.frame).toMatchObject({ phase: "breach", veil: 1, reduced: true });
    tick(journey, 0.36);
    expect(journey.frame).toMatchObject({ phase: "nexus", progress: 1, veil: 0 });
  });
});
