import type { GateLoader } from "../HeroScene";
import type { GateId } from "../nexus/registry";

function lazy(importModule: () => Promise<{ load: GateLoader }>): GateLoader {
  return async (gate, signal) => {
    signal.throwIfAborted();
    const module = await importModule();
    signal.throwIfAborted();
    return module.load(gate, signal);
  };
}

export const experimentLoaders = {
  g01: lazy(() => import("./g01")),
  g02: lazy(() => import("./g02")),
  g03: lazy(() => import("./g03")),
  g04: lazy(() => import("./g04")),
  g05: lazy(() => import("./g05")),
  g06: lazy(() => import("./g06")),
  g07: lazy(() => import("./g07")),
  g08: lazy(() => import("./g08")),
  g09: lazy(() => import("./g09")),
  g10: lazy(() => import("./g10")),
  g11: lazy(() => import("./g11")),
} satisfies Record<Lowercase<GateId>, GateLoader>;
