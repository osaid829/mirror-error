/**
 * MANIFEST — Narrow Future ECHO Integration Contract (§10).
 *
 * Defines (without integrating into production ECHO) the seven bounded
 * capabilities ECHO will use to orchestrate MANIFEST:
 *  1. request_manifestation
 *  2. get_generation_status
 *  3. get_active_specification
 *  4. list_parameters
 *  5. set_parameter
 *  6. get_computed_results
 *  7. cancel_or_clear
 */

import type { ManifestParameter, ManifestSpec, MaterialPreset } from "../spec/manifestSpec";
import type { ComputedReadout, GeometryStats } from "../math/geometryBuilder";
import type { ValidationIssue } from "../math/validator";
import type { ManifestationPhase } from "../choreography/manifestation";

export interface ManifestBridgeHost {
  requestManifestation: (prompt: string) => Promise<{ ok: boolean; specId?: string; error?: string }>;
  getGenerationStatus: () => {
    phase: ManifestationPhase;
    emergeProgress: number;
    materialProgress: number;
    activeId: string | null;
    error: string | null;
    provenance: ManifestSpec["provenance"] | null;
  };
  getActiveSpecification: () => ManifestSpec | null;
  getParameterValues: () => readonly number[];
  setParameterValue: (id: string, rawValue: number) => {
    success: boolean;
    id?: string;
    value?: number;
    error?: string;
    issues?: ValidationIssue[];
    readouts?: readonly ComputedReadout[];
  };
  getComputedStats: () => GeometryStats | null;
  cancelOrClear: (mode: "cancel" | "clear") => { ok: boolean; phase: ManifestationPhase };
  setMaterialPreset?: (preset: MaterialPreset) => void;
  resetCamera?: () => void;
}

export const MANIFEST_ECHO_CAPABILITIES = Object.freeze([
  {
    name: "request_manifestation",
    description: "Submit a natural-language mathematical request to MANIFEST for validation and 3D construction.",
    parameters: {
      type: "object",
      properties: {
        prompt: { type: "string", maxLength: 400 },
      },
      required: ["prompt"],
    },
  },
  {
    name: "get_generation_status",
    description: "Read the current MANIFEST choreography phase, progress, active ID, and provenance.",
    parameters: { type: "object", properties: {}, required: [] },
  },
  {
    name: "get_active_specification",
    description: "Read the full validated ManifestSpec v1 JSON currently active in MANIFEST.",
    parameters: { type: "object", properties: {}, required: [] },
  },
  {
    name: "list_parameters",
    description: "Discover declared interactive mathematical parameters, their bounds, units, and current values.",
    parameters: { type: "object", properties: {}, required: [] },
  },
  {
    name: "set_parameter",
    description: "Set a declared parameter by id within its validated range and quantization step.",
    parameters: {
      type: "object",
      properties: {
        id: { type: "string", maxLength: 24 },
        value: { type: "number" },
      },
      required: ["id", "value"],
    },
  },
  {
    name: "get_computed_results",
    description: "Read live geometric metrics and mathematical readouts from the evaluated 3D manifold.",
    parameters: { type: "object", properties: {}, required: [] },
  },
  {
    name: "cancel_or_clear",
    description: "Cancel an in-flight manifestation sequence or clear the active construction.",
    parameters: {
      type: "object",
      properties: {
        mode: { type: "string", enum: ["cancel", "clear"] },
      },
      required: [],
    },
  },
]);

export function quantizeParam(value: number, param: ManifestParameter): number {
  const clamped = Math.min(param.max, Math.max(param.min, value));
  const stepped = param.min + Math.round((clamped - param.min) / param.step) * param.step;
  return Number(Math.min(param.max, Math.max(param.min, stepped)).toFixed(10));
}

/**
 * Raw values outside the declared range are refusals, not something to clamp
 * silently: a misread voice value must never become a different construction.
 */
export function parameterRangeError(value: number, param: ManifestParameter): string | null {
  if (value >= param.min && value <= param.max) return null;
  const unit = param.unit ? ` ${param.unit}` : "";
  return `${param.label ?? param.id} must stay between ${param.min} and ${param.max}${unit}; ${value} is outside the declared range.`;
}

export class ManifestEchoBridge {
  constructor(private readonly host: ManifestBridgeHost) {}

  getGenerationStatus() {
    return this.host.getGenerationStatus();
  }

  getActiveSpecification() {
    const spec = this.host.getActiveSpecification();
    if (!spec) return { active: false, spec: null };
    return { active: true, spec };
  }

  listParameters() {
    const spec = this.host.getActiveSpecification();
    const values = this.host.getParameterValues();
    if (!spec) return { active: false, parameters: [] };
    return {
      active: true,
      specId: spec.id,
      parameters: spec.parameters.map((param, idx) => ({
        id: param.id,
        label: param.label,
        min: param.min,
        max: param.max,
        step: param.step,
        unit: param.unit ?? null,
        value: values[idx] ?? param.initial,
      })),
    };
  }

  getComputedResults() {
    const spec = this.host.getActiveSpecification();
    const stats = this.host.getComputedStats();
    if (!spec || !stats) return { active: false, results: null };
    return {
      active: true,
      specId: spec.id,
      kind: spec.kind,
      vertexCount: stats.vertexCount,
      triangleCount: stats.triangleCount,
      boundingRadius: Number(stats.boundingRadius.toFixed(4)),
      readouts: stats.readouts,
    };
  }

  async invoke(name: string, args: Record<string, unknown> = {}): Promise<unknown> {
    switch (name) {
      case "request_manifestation": {
        if (typeof args.prompt !== "string" || !args.prompt.trim() || args.prompt.trim().length > 400) {
          return { ok: false, error: "prompt must contain 1–400 characters." };
        }
        return this.host.requestManifestation(args.prompt);
      }
      case "get_generation_status":
        return this.getGenerationStatus();
      case "get_active_specification":
        return this.getActiveSpecification();
      case "list_parameters":
        return this.listParameters();
      case "set_parameter": {
        if (typeof args.id !== "string" || typeof args.value !== "number" || !Number.isFinite(args.value)) {
          return { success: false, error: "id (string) and finite value (number) are required." };
        }
        return this.host.setParameterValue(args.id, args.value);
      }
      case "get_computed_results":
        return this.getComputedResults();
      case "cancel_or_clear": {
        if (args.mode !== undefined && args.mode !== "cancel" && args.mode !== "clear") return { ok: false, error: "mode must be cancel or clear." };
        const mode = args.mode === "clear" ? "clear" : "cancel";
        return this.host.cancelOrClear(mode);
      }
      default:
        return { ok: false, error: `Unknown MANIFEST capability "${name}".` };
    }
  }
}
