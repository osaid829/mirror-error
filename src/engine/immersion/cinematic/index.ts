import type { Gate } from "../../nexus/registry";
import type { InteriorAttachment } from "../world";
import { blackHole, corruption, membranes } from "./specialists";
import { cathedral, crystals, filaments, lattice } from "./secondary";
import { folding, strings, convergence, planes } from "./flagship";

const effects: Partial<Record<Gate["id"], (attach: InteriorAttachment) => void>> = {
  G01: filaments,
  G02: planes,
  G03: cathedral,
  G04: blackHole,
  G05: folding,
  G06: corruption,
  G07: membranes,
  G08: lattice,
  G09: crystals,
  G10: strings,
  G11: convergence,
};

export function installCinematicInterior(gate: Gate, attach: InteriorAttachment, signal: AbortSignal): void {
  if (signal.aborted) return;
  effects[gate.id]?.(attach);
}
