import { describe, expect, it } from "vitest";
import { ManifestationChoreographer, type ChoreographyState } from "../../src/engine/manifest/choreography/manifestation";
import { ManifestEchoBridge, MANIFEST_ECHO_CAPABILITIES } from "../../src/engine/manifest/bridge/echoBridge";
import { FLAGSHIP_PRESETS } from "../../src/engine/manifest/math/presets";

describe("Manifestation Choreography & ECHO Integration Contract", () => {
  it("supports reduced-motion immediate completion and abortable interruption", async () => {
    const choreographer = new ManifestationChoreographer();
    const seen: ChoreographyState["phase"][] = [];

    const sig1 = choreographer.beginIntention("test", (s) => seen.push(s.phase));
    choreographer.markValidating("test", (s) => seen.push(s.phase));
    let mounted = false;
    const ok = await choreographer.playValidatedEmergence(
      "test",
      true,
      sig1,
      () => {
        mounted = true;
      },
      (s) => seen.push(s.phase),
    );
    expect(ok).toBe(true);
    expect(mounted).toBe(true);
    expect(seen).toEqual(["intention_received", "validating", "interactive"]);

    // Interrupted generation never mounts geometry if aborted before playValidatedEmergence
    const sig2 = choreographer.beginIntention("abort-me", () => {});
    choreographer.abort();
    let mountedAborted = false;
    const ok2 = await choreographer.playValidatedEmergence(
      "abort-me",
      true,
      sig2,
      () => {
        mountedAborted = true;
      },
      () => {},
    );
    expect(ok2).toBe(false);
    expect(mountedAborted).toBe(false);
  });

  it("exposes all 7 narrow ECHO capabilities with validated parameter updates", async () => {
    expect(MANIFEST_ECHO_CAPABILITIES.map((c) => c.name)).toEqual([
      "request_manifestation",
      "get_generation_status",
      "get_active_specification",
      "list_parameters",
      "set_parameter",
      "get_computed_results",
      "cancel_or_clear",
    ]);

    let activeSpec = FLAGSHIP_PRESETS[0];
    const values = activeSpec.parameters.map((p) => p.initial);
    let phase: ChoreographyState["phase"] = "interactive";

    const bridge = new ManifestEchoBridge({
      requestManifestation: async () => ({ ok: true, specId: activeSpec.id }),
      getGenerationStatus: () => ({
        phase,
        emergeProgress: 1,
        materialProgress: 1,
        activeId: activeSpec.id,
        error: null,
        provenance: activeSpec.provenance,
      }),
      getActiveSpecification: () => activeSpec,
      getParameterValues: () => values,
      setParameterValue: (id, raw) => {
        const idx = activeSpec.parameters.findIndex((p) => p.id === id);
        if (idx < 0) return { success: false, error: "unknown parameter" };
        values[idx] = Math.min(activeSpec.parameters[idx].max, Math.max(activeSpec.parameters[idx].min, raw));
        return { success: true, id, value: values[idx], readouts: [] };
      },
      getComputedStats: () => ({
        vertexCount: 5329,
        triangleCount: 10368,
        boundingRadius: 4.5,
        readouts: [{ id: "rms", label: "RMS", value: "0.14" }],
        sourcePoints: [],
      }),
      cancelOrClear: (mode) => {
        phase = mode === "clear" ? "idle" : "cancelled";
        return { ok: true, phase };
      },
    });

    const params = (await bridge.invoke("list_parameters")) as { parameters: { id: string }[] };
    expect(params.parameters.length).toBeGreaterThan(0);

    const setRes = (await bridge.invoke("set_parameter", { id: "phase", value: 3.14 })) as {
      success: boolean;
      value: number;
    };
    expect(setRes.success).toBe(true);
    expect(setRes.value).toBeCloseTo(3.14, 2);

    const badSet = (await bridge.invoke("set_parameter", { id: "unknown", value: 1 })) as {
      success: boolean;
    };
    expect(badSet.success).toBe(false);

    const cancelRes = (await bridge.invoke("cancel_or_clear", { mode: "clear" })) as {
      ok: boolean;
      phase: string;
    };
    expect(cancelRes).toEqual({ ok: true, phase: "idle" });
  });
});
