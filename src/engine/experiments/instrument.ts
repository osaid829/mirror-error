import { MathUtils, type Object3D } from "three";

export type RangeParameter = { min: number; max: number; step: number };
export type Parameter = { id?: string; label: string; initial: number } & (RangeParameter | { options: readonly string[] });

export function parameterId(gateId: string, parameter: Parameter, index: number): string {
  return `${gateId.toLowerCase()}:${parameter.id ?? `parameter-${index}`}`;
}

export function resolveParameter(gateId: string, parameters: readonly Parameter[], key: unknown) {
  if (typeof key !== "string" || key.length > 80 || !key.trim()) return;
  const normalized = key.trim().normalize("NFKC").toLowerCase();
  const matches = parameters.flatMap((parameter, index) => {
    const id = parameterId(gateId, parameter, index);
    const label = parameter.label.normalize("NFKC").toLowerCase();
    const alias = parameter.id?.replaceAll("-", " ");
    return normalized === id || normalized === label || normalized === alias ? [{ parameter, index, id }] : [];
  });
  return matches.length === 1 ? matches[0] : undefined;
}

export function parameterValueError(parameter: Parameter, value: unknown): string | undefined {
  if (typeof value !== "number" || !Number.isFinite(value)) return "value must be a finite number";
  if ("options" in parameter) {
    if (!Number.isInteger(value) || value < 0 || value >= parameter.options.length) return "option index out of range";
  } else {
    const steps = (value - parameter.min) / parameter.step;
    if (value < parameter.min || value > parameter.max || Math.abs(steps - Math.round(steps)) > 1e-7) {
      return "value is outside the declared range or step";
    }
  }
}

export interface InstrumentSnapshot {
  values: readonly number[];
  readouts: readonly string[];
  changed: boolean;
}

export interface ExperimentInstrument {
  getSnapshot(): InstrumentSnapshot;
  subscribe(listener: () => void): () => void;
  set(index: number, raw: number): boolean;
}

export interface ScienceHandle {
  readonly id: string;
  readonly anchor: Object3D;
  readonly label: string;
  readonly axis: "x" | "y";
  begin(): (dx: number, dy: number, span: number) => boolean;
}

export function createInstrument(parameters: readonly Parameter[], apply: (values: readonly number[]) => readonly string[]) {
  const initial = parameters.map(parameter => parameter.initial);
  let current: InstrumentSnapshot = { values: initial, readouts: apply(initial), changed: false };
  const listeners = new Set<() => void>();

  return {
    getSnapshot: () => current,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    set(index: number, raw: number): boolean {
      const parameter = parameters[index];
      if (!parameter || !Number.isFinite(raw)) return false;
      const value = "options" in parameter
        ? MathUtils.clamp(Math.round(raw), 0, parameter.options.length - 1)
        : quantize(raw, parameter);
      if (value === current.values[index]) return false;
      const values = current.values.slice();
      values[index] = value;
      current = { values, readouts: apply(values), changed: true };
      for (const listener of listeners) listener();
      return true;
    },
  };
}

export function quantize(value: number, { min, max, step }: RangeParameter): number {
  const stepped = min + Math.round((MathUtils.clamp(value, min, max) - min) / step) * step;
  return Number(MathUtils.clamp(stepped, min, max).toFixed(10));
}

export function scienceHandle(
  anchor: Object3D, instrument: ReturnType<typeof createInstrument>, index: number, parameter: RangeParameter,
  label: string, axis: ScienceHandle["axis"] = "x",
): ScienceHandle {
  return {
    id: `parameter-${index}`, anchor, label, axis,
    begin() {
      const initial = instrument.getSnapshot().values[index];
      return (dx, dy, span) => instrument.set(index, initial + (axis === "x" ? dx : -dy) * (parameter.max - parameter.min) / span);
    },
  };
}
