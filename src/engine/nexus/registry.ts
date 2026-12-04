export type GateId = `G${"01" | "02" | "03" | "04" | "05" | "06" | "07" | "08" | "09" | "10" | "11"}`;
export type Availability = "playable" | "preview" | "unavailable";
export type Classification = "Mathematics" | "Established physics" | "Theoretical model";
export type Glyph = "line" | "section" | "cube" | "cone" | "tesseract" | "projection" | "membrane" | "lattice" | "symmetry" | "strings" | "circle";

export interface Gate {
  readonly id: GateId;
  readonly name: string;
  readonly template: "S" | "H" | "L" | "D";
  readonly classification: Classification;
  readonly claimIds: readonly string[];
  readonly concept: string;
  readonly vfx: string;
  readonly glyph: Glyph;
  readonly availability: Availability;
  readonly sceneEntry: string;
  readonly approach: Readonly<{ standOff: number; duration: number }>;
}

function gate(id: GateId, name: string, template: Gate["template"], classification: Classification, concept: string, vfx: string, glyph: Glyph, claimIds: string[] = [id]): Gate {
  return Object.freeze({
    id, name, template, classification, concept, vfx, glyph,
    claimIds: Object.freeze(claimIds), availability: "playable", sceneEntry: id.toLowerCase(),
    approach: Object.freeze({ standOff: 3.8, duration: 1.35 }),
  });
}

export const GATES: readonly Gate[] = Object.freeze([
  gate("G01", "The Line", "S", "Mathematics", "Locate a point on a line and see what one coordinate can tell an observer.", "line-void", "line"),
  gate("G02", "Flatland", "S", "Mathematics", "Slice a solid ball with a plane and predict how the disk changes as the plane moves.", "cross-section", "section"),
  gate("G03", "Volume", "S", "Mathematics", "Compare orthographic and perspective views of a cube to see how projection hides depth.", "reflective-geometry", "cube"),
  gate("G04", "Frozen Moment", "H", "Established physics", "Compare proper time along timelike paths in 3+1-dimensional spacetime.", "temporal-echo", "cone"),
  gate("G05", "Impossible Direction", "H", "Mathematics", "Rotate a tesseract through a fourth spatial coordinate, then observe its changing 3D projection.", "spatial-fold", "tesseract"),
  gate("G06", "Projection Error", "H", "Mathematics", "Compare two projections of the same five-dimensional point set. Each reveals coordinates the other drops.", "projection-corruption", "projection"),
  gate("G07", "Threshold", "L", "Mathematics", "Compare an exact cross-section of a higher-dimensional solid with its projected image.", "refractive-membrane", "membrane"),
  gate("G08", "Lattice", "L", "Mathematics", "Build larger n-cubes from a single adjacency rule and count how their vertices and edges grow.", "procedural-lattice", "lattice"),
  gate("G09", "Symmetry", "L", "Mathematics", "Investigate distance and symmetry in eight dimensions through a lower-dimensional view.", "crystalline-symmetry", "symmetry"),
  gate("G10", "Five Descriptions", "D", "Theoretical model", "Explore compactification and how exchanging momentum and winding preserves a contribution to mass squared.", "dual-strings", "strings", ["G10a", "G10b", "G10c", "G10d", "G10e", "G10f"]),
  gate("G11", "Unification", "D", "Theoretical model", "Examine how an extra circular direction appears in the strong-coupling description of Type IIA theory.", "circular-convergence", "circle", ["G11a", "G11b", "G11c"]),
]);
