import type {
  ProviderHealth,
  ProviderMode,
} from "./engine/manifest/translator/providerClient";

export function resolveManifestEntryMode(
  current: ProviderMode,
  explicit: boolean,
  health: ProviderHealth | null,
): ProviderMode {
  if (explicit) return current;

  if (
    health?.reachable &&
    health.supported &&
    health.mode === "live-ai" &&
    health.aiConfigured &&
    health.liveAI
  ) {
    return "server-ai";
  }

  return current;
}

export function isPresentedManifestVisit(
  manifest: {
    presented: boolean;
    visit: Pick<AbortSignal, "aborted">;
  } | null,
): boolean {
  return Boolean(
    manifest?.presented && !manifest.visit.aborted
  );
}
