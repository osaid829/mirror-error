import { describe, expect, it } from "vitest";
import { GATES, type Gate } from "./registry";
import { NexusNavigation, adjacentPlayable, randomPlayable } from "./navigation";
import { createStreams } from "../math/seeded";

const experimental = (index: number, availability: Gate["availability"]): Gate => ({ ...GATES[index], availability });

describe("gate registry", () => {
  it("keeps all canonical IDs, glyphs and availability immutable", () => {
    expect(GATES.map(gate => gate.id)).toEqual(Array.from({ length: 11 }, (_, index) => `G${String(index + 1).padStart(2, "0")}`));
    expect(new Set(GATES.map(gate => gate.glyph)).size).toBe(11);
    expect(new Set(GATES.map(gate => gate.vfx)).size).toBe(11);
    expect(Object.isFrozen(GATES)).toBe(true);
    expect(GATES.every(gate => Object.isFrozen(gate) && gate.claimIds.length && ["preview", "playable", "unavailable"].includes(gate.availability))).toBe(true);
    expect(GATES[3].classification).toBe("Established physics");
    expect(GATES.slice(-2).every(gate => gate.classification === "Theoretical model")).toBe(true);
  });
});

describe("Nexus navigation", () => {
  it("previews and unavailable gates never take input ownership", () => {
    const nexus = new NexusNavigation();
    expect(nexus.select(experimental(0, "preview"))).toBe("preview");
    expect(nexus.select(experimental(1, "unavailable"), true)).toBe("unavailable");
    expect(nexus.select(experimental(2, "playable"))).toBe("unavailable");
    expect(nexus.ownsInput).toBe(false);
    expect(nexus.advance(100, false)).toBeNull();
  });

  it("filters and routes independently of cosmetic randomness", () => {
    const first = createStreams("route-fixture");
    const second = createStreams("route-fixture");
    expect(randomPlayable(GATES.map(gate => ({ ...gate, availability: "preview" })), first.route, null)).toBeUndefined();
    const doors = [experimental(0, "playable"), experimental(1, "unavailable"), experimental(2, "playable")];
    const route = () => createStreams("route-fixture").route;
    expect(randomPlayable(doors, route(), "G01")?.id).toBe("G03");
    for (let i = 0; i < 50; i++) first.cosmetic();
    expect(randomPlayable(doors, first.route, null)?.id).toBe(randomPlayable(doors, second.route, null)?.id);
  });

  it("excludes both recently visited gates, preferring a current-gate exclusion when only two remain", () => {
    const sample = GATES.slice(0, 3);
    expect(randomPlayable(sample, () => 0, "G02", "G01")?.id).toBe("G03");
    expect(randomPlayable(sample.slice(0, 2), () => 0, "G02", "G01")?.id).toBe("G01");
    const navigation = new NexusNavigation();
    navigation.select(sample[0], true);
    expect(navigation.mount(navigation.advance(2, false)!)).toBe(true);
    navigation.transfer(sample[1], true);
    expect(navigation.mount(navigation.advance(2, false)!)).toBe(true);
    expect(navigation).toMatchObject({ previous: "G02", preceding: "G01" });
  });

  it("cancels an approach and lets a fresh selection restore the Nexus", () => {
    const nexus = new NexusNavigation();
    const gate = experimental(0, "playable");
    expect(nexus.select(gate, true)).toBe("approach");
    expect(nexus.ownsInput).toBe(true);
    expect(nexus.select(gate, true)).toBe("busy");
    expect(nexus.advance(0.25, false)).toBeNull();
    nexus.returnToNexus();
    expect(nexus.advance(4, false)).toBeNull();
    expect(nexus.selection).toBeNull();
    expect(nexus.select(gate, true)).toBe("approach");
    const signal = nexus.advance(1, true);
    expect(nexus.phase).toBe("loading");
    expect(signal && nexus.mount(signal)).toBe(true);
    expect(nexus.previous).toBe(gate.id);
    nexus.returnToNexus();
    expect(signal?.aborted).toBe(true);
    expect(nexus).toMatchObject({ phase: "nexus", progress: 0, selection: null, ownsInput: false });
  });

  it("keeps input ownership during a direct crossing and rejects stale mounts", () => {
    const navigation = new NexusNavigation();
    navigation.select(GATES[1], true);
    const source = navigation.advance(1, true)!;
    expect(navigation.transfer(GATES[2], true)).toBe("busy");
    expect(navigation.mount(source)).toBe(true);
    expect(navigation.transfer(GATES[1], true)).toBe("unavailable");
    expect(navigation.transfer(GATES[2], false)).toBe("unavailable");
    expect(navigation.transfer(GATES[2], true)).toBe("approach");
    expect(source.aborted).toBe(true);
    expect(navigation.ownsInput).toBe(true);
    const crossing = navigation.advance(1, true)!;
    expect(navigation.mount(source)).toBe(false);
    expect(navigation.previous).toBe("G02");
    navigation.returnToNexus();
    expect(crossing.aborted).toBe(true);
    expect(navigation.mount(crossing)).toBe(false);
    expect(navigation.previous).toBe("G02");
  });

  it("steps both ways through playable gates, wraps, and skips unavailable gates", () => {
    const doors = [GATES[0], experimental(1, "preview"), GATES[10]];
    expect(adjacentPlayable(doors, "G01", 1)?.id).toBe("G11");
    expect(adjacentPlayable(doors, "G01", -1)?.id).toBe("G11");
    expect(adjacentPlayable(doors, "G11", 1)?.id).toBe("G01");
    expect(adjacentPlayable(doors.slice(0, 2), "G01", 1)).toBeUndefined();
  });
});
