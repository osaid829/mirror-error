import { validateManifestSpec } from "../math/validator";
import { translatePromptDeterministic, type TranslationResult } from "./deterministicTranslator";

export type ProviderMode = "offline-deterministic" | "server-ai";

export type ProviderHealthMode = "offline" | "error" | "mock" | "live-ai" | "ai-unconfigured" | "unsupported";

export interface ProviderHealth {
  reachable: boolean;
  provider: string;
  mode: ProviderHealthMode;
  aiConfigured: boolean;
  liveAI: boolean;
  supported: boolean;
  validation?: string;
  error?: string;
}

const DEFAULT_REQUEST_TIMEOUT_MS = 20_000;
const HEALTH_TIMEOUT_MS = 3_000;

interface RequestGuard {
  signal: AbortSignal;
  timedOut: () => boolean;
  cleanup: () => void;
}

function createRequestGuard(external: AbortSignal | undefined, timeoutMs: number): RequestGuard {
  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort(new DOMException("Request timed out.", "TimeoutError"));
  }, timeoutMs);

  const onAbort = () => controller.abort(external?.reason);
  if (external) {
    if (external.aborted) controller.abort(external.reason);
    else external.addEventListener("abort", onAbort, { once: true });
  }

  return {
    signal: controller.signal,
    timedOut: () => timedOut,
    cleanup: () => {
      clearTimeout(timer);
      external?.removeEventListener("abort", onAbort);
    },
  };
}

function parseHealth(raw: unknown, reachable: boolean): ProviderHealth {
  const data = typeof raw === "object" && raw !== null ? (raw as Record<string, unknown>) : {};
  const provider = typeof data.provider === "string" ? data.provider : "offline";
  const mode =
    data.mode === "mock" || data.mode === "live-ai" || data.mode === "ai-unconfigured" || data.mode === "unsupported"
      ? data.mode
      : data.mockMode === true
        ? "mock"
        : data.aiConfigured === true
          ? "live-ai"
          : "ai-unconfigured";
  return {
    reachable,
    provider,
    mode,
    aiConfigured: Boolean(data.aiConfigured),
    liveAI: Boolean(data.liveAI),
    supported: data.supported !== false,
    ...(typeof data.validation === "string" ? { validation: data.validation } : {}),
    ...(typeof data.error === "string" ? { error: data.error } : {}),
  };
}

export async function checkServerProviderHealth(timeoutMs = HEALTH_TIMEOUT_MS, signal?: AbortSignal): Promise<ProviderHealth> {
  const guard = createRequestGuard(signal, timeoutMs);
  try {
    const res = await fetch("/api/manifest/health", { method: "GET", signal: guard.signal });
    if (!res.ok) {
      return {
        reachable: true,
        provider: "unknown",
        mode: "error",
        aiConfigured: false,
        liveAI: false,
        supported: false,
        error: `Health endpoint returned HTTP ${res.status}.`,
      };
    }
    return parseHealth(await res.json(), true);
  } catch (error) {
    return {
      reachable: false,
      provider: "offline",
      mode: "offline",
      aiConfigured: false,
      liveAI: false,
      supported: false,
      error: error instanceof Error ? error.message : "Health check failed.",
    };
  } finally {
    guard.cleanup();
  }
}

export async function generateManifestFromPrompt(
  prompt: string,
  mode: ProviderMode,
  signal?: AbortSignal,
  timeoutMs = DEFAULT_REQUEST_TIMEOUT_MS,
): Promise<TranslationResult> {
  if (signal?.aborted) {
    return { ok: false, error: "Request cancelled.", code: "cancelled" };
  }

  if (mode === "offline-deterministic") {
    const result = translatePromptDeterministic(prompt);
    if (signal?.aborted) return { ok: false, error: "Request cancelled.", code: "cancelled" };
    return result;
  }

  const guard = createRequestGuard(signal, timeoutMs);
  try {
    const res = await fetch("/api/manifest/generate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ prompt }),
      signal: guard.signal,
    });

    const text = await res.text();
    let payload: {
      ok?: boolean;
      spec?: unknown;
      note?: string;
      error?: string;
      code?: string;
      issues?: { path: string; message: string }[];
    };
    try {
      payload = text ? (JSON.parse(text) as typeof payload) : {};
    } catch {
      return {
        ok: false,
        error: `Provider returned malformed JSON (HTTP ${res.status}).`,
        code: "invalid-response",
      };
    }

    if (!res.ok || !payload.ok || !payload.spec) {
      return {
        ok: false,
        error: payload.error ?? `Provider error (HTTP ${res.status}).`,
        ...(payload.code ? { code: payload.code } : {}),
        ...(Array.isArray(payload.issues) ? { issues: payload.issues } : {}),
      };
    }

    // Second-line client validation so server responses cannot bypass safety invariants.
    const validated = validateManifestSpec(payload.spec);
    if (!validated.ok) {
      return {
        ok: false,
        error: "Server returned a specification that failed client-side mathematical validation.",
        code: "validation",
        issues: validated.issues,
      };
    }
    return {
      ok: true,
      spec: validated.spec,
      note: payload.note ?? "Synthesized and validated via MANIFEST server provider.",
    };
  } catch (error) {
    if (signal?.aborted) {
      return { ok: false, error: "Request cancelled.", code: "cancelled" };
    }
    if (guard.timedOut()) {
      return {
        ok: false,
        error: `Provider request timed out after ${Math.round(timeoutMs / 1000)}s.`,
        code: "timeout",
      };
    }
    return {
      ok: false,
      error:
        "Server provider unreachable at /api/manifest/generate. Start `npm run server` or switch to Offline Deterministic mode.",
      code: "unreachable",
    };
  } finally {
    guard.cleanup();
  }
}
