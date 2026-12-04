/**
 * Guided journey — a thin, deterministic view over the app's existing
 * navigation state. It introduces no new orchestration: every action maps to
 * a validated scene command (activate, selectGate, enterManifest) or to the
 * existing ECHO interface. Independent sessions never see it.
 */
export type GuidedPhase =
  | "observation" | "approach" | "threshold" | "breach" | "nexus" | "returning";

export type GuidedAction = "enter" | "gateway" | "nexus" | "echo" | "manifest" | null;

export interface GuidedState {
  dismissed: boolean;
  phase: GuidedPhase;
  insideGateway: boolean;
  activeGateName: string | null;
  visitedGateway: boolean;
  echoOpened: boolean;
  manifestVisited: boolean;
}

export interface GuidedProgress {
  visible: boolean;
  complete: boolean;
  index: number;
  total: number;
  title: string;
  detail: string;
  action: GuidedAction;
  actionLabel: string;
}

const TOTAL = 4;

export function guidedProgress(state: GuidedState): GuidedProgress {
  const base = { total: TOTAL, complete: false, visible: !state.dismissed };

  if (state.manifestVisited) {
    return {
      ...base,
      index: TOTAL,
      complete: true,
      title: "Journey complete",
      detail: "MANIFEST is open to you. Describe a construction, or explore the eleven gateways freely.",
      action: null,
      actionLabel: "",
    };
  }

  if (state.visitedGateway && state.echoOpened) {
    return {
      ...base,
      index: 4,
      title: "Enter MANIFEST",
      detail: "Create a construction and change its parameters while ECHO explains what moved.",
      action: "manifest",
      actionLabel: "Enter MANIFEST",
    };
  }

  if (state.visitedGateway) {
    if (state.insideGateway) {
      return {
        ...base,
        index: 3,
        title: "Meet ECHO",
        detail: `${state.activeGateName ?? "This gateway"} is open. Investigate it, then return to the Nexus to speak with ECHO.`,
        action: "nexus",
        actionLabel: "Return to Nexus",
      };
    }
    return {
      ...base,
      index: 3,
      title: "Meet ECHO",
      detail: "Open ECHO and ask her to explain the equation, navigate a gateway, or describe what she can do.",
      action: "echo",
      actionLabel: "Open ECHO",
    };
  }

  if (state.phase === "nexus") {
    return {
      ...base,
      index: 2,
      title: "Enter a gateway",
      detail: state.insideGateway
        ? "Loading the experiment…"
        : "Flatland is a good first experiment: predict how a slice changes as the plane moves.",
      action: "gateway",
      actionLabel: "Open Flatland",
    };
  }

  return {
    ...base,
    index: 1,
    title: "Cross the Breach",
    detail: "Enter the Mirror, then follow the passage into the Sea of Doors.",
    action: "enter",
    actionLabel: "Cross the Breach",
  };
}

export const GUIDED_STORAGE_KEY = "mirror-error:journey:v1";

export function readGuidedDismissed(storage: Pick<Storage, "getItem">): boolean {
  try { return storage.getItem(GUIDED_STORAGE_KEY) === "dismissed"; } catch { return false; }
}

export function saveGuidedDismissed(storage: Pick<Storage, "setItem">): void {
  try { storage.setItem(GUIDED_STORAGE_KEY, "dismissed"); } catch { /* The guide stays available this visit. */ }
}
