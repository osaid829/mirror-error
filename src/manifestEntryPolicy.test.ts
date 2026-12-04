import { describe, expect, it } from "vitest";

import {
  resolveManifestEntryMode,
  isPresentedManifestVisit,
} from "./manifestEntryPolicy";

import type {
  ProviderHealth,
} from "./engine/manifest/translator/providerClient";

const live: ProviderHealth = {
  reachable: true,
  provider: "gemini",
  mode: "live-ai",
  aiConfigured: true,
  liveAI: true,
  supported: true,
};

describe("MANIFEST entry provider policy", () => {
  it("selects confirmed live AI by default", () => {
    expect(
      resolveManifestEntryMode(
        "offline-deterministic", false, live
      )
    ).toBe("server-ai");
  });

  it("preserves explicitly selected offline mode", () => {
    expect(
      resolveManifestEntryMode(
        "offline-deterministic", true, live
      )
    ).toBe("offline-deterministic");
  });

  it("preserves explicitly selected server mode", () => {
    expect(
      resolveManifestEntryMode(
        "server-ai", true, null
      )
    ).toBe("server-ai");
  });

  it("does not silently downgrade server mode", () => {
    expect(
      resolveManifestEntryMode(
        "server-ai", false, {
          ...live,
          reachable: false,
          mode: "offline",
        }
      )
    ).toBe("server-ai");
  });

  it("does not assume availability while checking", () => {
    expect(
      resolveManifestEntryMode(
        "offline-deterministic", false, null
      )
    ).toBe("offline-deterministic");
  });

  it("does not mistake a mock provider for live AI", () => {
    expect(
      resolveManifestEntryMode(
        "offline-deterministic", false, {
          ...live,
          mode: "mock",
          liveAI: false,
        }
      )
    ).toBe("offline-deterministic");
  });

  it("rejects unsupported provider availability", () => {
    expect(
      resolveManifestEntryMode(
        "offline-deterministic", false, {
          ...live,
          supported: false,
        }
      )
    ).toBe("offline-deterministic");
  });

  it("does not select unconfigured AI", () => {
    expect(
      resolveManifestEntryMode(
        "offline-deterministic", false, {
          ...live,
          aiConfigured: false,
        }
      )
    ).toBe("offline-deterministic");
  });

  it("uses newly available health information", () => {
    let health: ProviderHealth | null = null;

    expect(
      resolveManifestEntryMode(
        "offline-deterministic", false, health
      )
    ).toBe("offline-deterministic");

    health = live;

    expect(
      resolveManifestEntryMode(
        "offline-deterministic", false, health
      )
    ).toBe("server-ai");
  });
});

describe("Guided MANIFEST completion", () => {
  it("does not complete before presentation", () => {
    const visit = new AbortController().signal;

    expect(
      isPresentedManifestVisit({
        presented: false,
        visit,
      })
    ).toBe(false);
  });

  it("completes after successful presentation", () => {
    const visit = new AbortController().signal;

    expect(
      isPresentedManifestVisit({
        presented: true,
        visit,
      })
    ).toBe(true);
  });

  it("does not complete a cancelled visit", () => {
    const controller = new AbortController();
    controller.abort();

    expect(
      isPresentedManifestVisit({
        presented: true,
        visit: controller.signal,
      })
    ).toBe(false);
  });

  it("does not complete a nonexistent visit", () => {
    expect(isPresentedManifestVisit(null)).toBe(false);
  });
});
