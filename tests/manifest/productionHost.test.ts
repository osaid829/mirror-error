import { describe, expect, it, vi } from "vitest";
import { ECHO_MANIFEST_TOOL_DEFINITIONS, ECHO_TOOL_DEFINITIONS, EchoAdapter } from "../../src/engine/echo/EchoAdapter";
import { HeroScene } from "../../src/engine/HeroScene";
import { ManifestationChoreographer } from "../../src/engine/manifest/choreography/manifestation";
import { NexusNavigation } from "../../src/engine/nexus/navigation";
import { GATES } from "../../src/engine/nexus/registry";

describe("MANIFEST production integration", () => {
  it("leases Nexus input without adding a gate or changing dimensional history", () => {
    const nav = new NexusNavigation();
    expect(nav.select(GATES[1], true)).toBe("approach");
    expect(nav.enterManifest()).toBeNull();
    const gate = nav.advance(1, true)!;
    expect(nav.mount(gate)).toBe(true);
    nav.returnToNexus();

    const lab = nav.enterManifest()!;
    expect(nav.ownsManifest(lab)).toBe(true);
    expect(nav.select(GATES[2], true)).toBe("busy");
    expect(nav.advance(1, false)).toBeNull();
    nav.returnToNexus();
    expect(lab.aborted).toBe(true);
    expect(nav.previous).toBe("G02");
    expect(nav.ownsManifest(lab)).toBe(false);
    expect(nav.enterManifest()).not.toBe(lab);
  });

  it("scopes all seven ECHO actions to the authorized visitor turn", async () => {
    const invokeManifest = vi.fn(async (name: string) => ({ name }));
    let phase = "nexus";
    let revision = 1;
    let manifestReady = false;
    const adapter = new EchoAdapter({
      getEchoState: () => ({ phase, revision, manifestReady, gateId: null, previous: null, preceding: null, experiment: null, anomaly: false }),
      invokeManifest,
    } as unknown as HeroScene);
    const nexus = adapter.contextKey();
    const names = ECHO_MANIFEST_TOOL_DEFINITIONS.map(tool => tool.name);
    expect(new Set([...ECHO_TOOL_DEFINITIONS.map(tool => tool.name), ...names]).size).toBe(28);
    for (const name of names) expect(adapter.authorizeTool(name, nexus)).toBe("outside_manifest");
    phase = "manifest";
    revision++;
    expect(adapter.authorizeTool(names[0], adapter.contextKey())).toBe("manifest_loading");
    manifestReady = true;
    revision++;
    const visit = adapter.contextKey();
    for (const name of names) {
      expect(adapter.authorizeTool(name, null)).toBe("visitor_turn_required");
      expect(adapter.authorizeTool(name, nexus)).toBe("scene_changed");
      expect(adapter.authorizeTool(name, visit)).toBe(true);
      await expect(adapter.invoke(name)).resolves.toEqual({ name: name.slice("manifest_".length) });
    }
    revision++;
    expect(adapter.authorizeTool(names[0], visit)).toBe("scene_changed");
    phase = "nexus";
    await expect(adapter.invoke(names[0])).resolves.toMatchObject({ ok: false });
    expect(invokeManifest).toHaveBeenCalledTimes(7);
  });

  it("rejects a completed host result from a replaced visit", async () => {
    let complete!: (value: unknown) => void;
    const invoke = vi.fn(() => new Promise(resolve => { complete = resolve; }));
    const host = { manifest: { getBridge: () => ({ invoke }) } };
    const result = HeroScene.prototype.invokeManifest.call(host as unknown as HeroScene, "request_manifestation", {});
    host.manifest = { getBridge: () => ({ invoke }) };
    complete({ ok: true, specId: "stale" });
    await expect(result).resolves.toMatchObject({ ok: false, error: "The MANIFEST visit ended." });
  });

  it("advances emergence from host ticks and aborts a pending span", async () => {
    const choreography = new ManifestationChoreographer();
    const mount = vi.fn();
    const state = vi.fn();
    const signal = choreography.beginIntention("wave", state);
    const result = choreography.playValidatedEmergence("wave", false, signal, mount, state);
    choreography.tick(.1, false);
    expect(mount).not.toHaveBeenCalled();
    choreography.tick(.12, false);
    await Promise.resolve();
    expect(mount).toHaveBeenCalledOnce();
    choreography.tick(.36, false);
    await Promise.resolve();
    choreography.abort();
    await expect(result).resolves.toBe(false);
    expect(state).not.toHaveBeenCalledWith(expect.objectContaining({ phase: "interactive" }));
  });
});
