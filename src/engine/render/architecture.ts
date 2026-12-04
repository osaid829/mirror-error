/**
 * Monumental obsidian architecture: a broken colonnade, terraces, a central
 * arch and suspended slabs. Static pieces are merged into three draw calls;
 * only the suspended slabs remain separate so they can drift.
 *
 * No external model, texture or Blender asset is used.
 */

import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import {
  createGraphiteMaterial,
  createObsidianMaterial,
  createTrimMaterial,
  createVioletEmissive,
} from "./materials";

interface Slab {
  mesh: THREE.Group;
  baseY: number;
  baseRoll: number;
  phase: number;
  drift: number;
}

export interface Architecture {
  group: THREE.Group;
  slabs: Slab[];
  dispose: () => void;
}

function matrix(
  x: number,
  y: number,
  z: number,
  rx = 0,
  ry = 0,
  rz = 0,
): THREE.Matrix4 {
  return new THREE.Matrix4().compose(
    new THREE.Vector3(x, y, z),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)),
    new THREE.Vector3(1, 1, 1),
  );
}

function addBox(
  target: THREE.BufferGeometry[],
  w: number,
  h: number,
  d: number,
  x: number,
  y: number,
  z: number,
  rx = 0,
  ry = 0,
  rz = 0,
): void {
  const g = new THREE.BoxGeometry(w, h, d);
  g.applyMatrix4(matrix(x, y, z, rx, ry, rz));
  target.push(g);
}

export function createArchitecture(rng: () => number): Architecture {
  const group = new THREE.Group();
  group.name = "architecture";

  const obsidian: THREE.BufferGeometry[] = [];
  const graphite: THREE.BufferGeometry[] = [];
  const trim: THREE.BufferGeometry[] = [];
  const emissive: THREE.BufferGeometry[] = [];

  // ---------------------------------------------------------------------
  // Colonnade — two broken rows receding into fog.
  // ---------------------------------------------------------------------
  const zRows = [5.0, -0.6, -6.2, -11.8, -17.4, -23.0, -28.6, -34.2];
  for (let i = 0; i < zRows.length; i++) {
    const z = zRows[i];
    for (const side of [-1, 1]) {
      const broken = (side === 1 && i === 2) || (side === -1 && i === 5);
      const width = 1.05 + rng() * 0.42;
      const depth = 1.35 + rng() * 0.25;
      const fullHeight = 10.2 + rng() * 4.4;
      const height = broken ? fullHeight * 0.54 : fullHeight;
      const x = side * (7.1 + (i % 3) * 0.55 + rng() * 0.18);

      addBox(obsidian, width + 0.7, 0.58, depth + 0.7, x, 0.29, z);
      addBox(obsidian, width, height, depth, x, 0.58 + height / 2, z);
      addBox(obsidian, width + 0.48, 0.5, depth + 0.48, x, 0.58 + height - 0.25, z);

      // A fractured cap on broken columns.
      if (broken) {
        addBox(
          obsidian,
          width * 0.72,
          0.5,
          depth * 0.78,
          x + side * 0.16,
          0.58 + height + 0.2,
          z + 0.1,
          0.08 * side,
          0.18,
          0.14 * side,
        );
      }

      // Hairline trim band and a restrained violet seam on every third column.
      addBox(trim, width + 0.06, 0.045, depth + 0.06, x, 0.58 + height * 0.58, z);
      if (i % 3 === 0) {
        addBox(
          emissive,
          0.035,
          height * 0.62,
          0.05,
          x - side * (width / 2 + 0.015),
          0.58 + height * 0.48,
          z + depth / 2 + 0.02,
        );
      }
    }
  }

  // Transverse lintels tie the rows into a single impossible hall. The
  // nearest one is omitted so the sky opening stays visible.
  for (const z of [-11.8, -28.6]) {
    // Split lintels leave a fissure of sky at the crown of the hall.
    addBox(graphite, 10.2, 0.95, 1.9, -7.1, 13.4, z);
    addBox(graphite, 8.4, 0.95, 1.9, 7.9, 13.4, z);
    addBox(trim, 10.3, 0.05, 2.02, -7.1, 12.9, z);
    addBox(trim, 8.5, 0.05, 2.02, 7.9, 12.9, z);
  }

  // ---------------------------------------------------------------------
  // Terraces / stairs flanking the processional floor.
  // ---------------------------------------------------------------------
  for (const side of [-1, 1]) {
    for (let s = 0; s < 6; s++) {
      const h = 0.3 * (s + 1);
      const x = side * (4.95 + s * 0.92);
      addBox(obsidian, 0.92, h, 27, x, h / 2, -7.6);
      addBox(trim, 0.94, 0.035, 27, x, h + 0.018, -7.6);
      if (s % 2 === 0) {
        addBox(emissive, 0.014, h * 0.62, 26.6, x - side * 0.465, h * 0.5, -7.6);
      }
    }
    addBox(obsidian, 3.4, 0.34, 28, side * 11.9, 0.17, -8.4);
    addBox(emissive, 0.02, 0.02, 26, side * 10.2, 0.36, -8.4);
    addBox(obsidian, 1.1, 2.0, 27, side * 12.3, 1.0, -7.0);
  }

  // ---------------------------------------------------------------------
  // Back wall with a monumental central opening.
  // ---------------------------------------------------------------------
  addBox(obsidian, 34, 30, 1.6, -26.5, 15, -43);
  addBox(obsidian, 34, 30, 1.6, 26.5, 15, -43);
  addBox(obsidian, 19, 8, 1.6, 0, 27, -43);
  // Spandrel above the great arch: stone, not sky.
  addBox(obsidian, 19.4, 7.2, 2.4, 0, 27.2, -34.4);
  addBox(obsidian, 1.4, 20, 52, -19.4, 10, -16);
  addBox(obsidian, 1.4, 20, 52, 19.4, 10, -16);

  // Pointed cathedral arches: two straight members meeting at an apex. A
  // half-torus reads as a ring from a low camera; the pointed form reads as
  // architecture.
  function pointedArch(
    parts: THREE.BufferGeometry[],
    x: number,
    z: number,
    pierTop: number,
    halfSpan: number,
    apex: number,
    thickness: number,
    depth: number,
  ): void {
    for (const side of [-1, 1]) {
      addBox(parts, thickness, pierTop, depth, x + side * halfSpan, pierTop / 2, z);
    }
    const rise = apex - pierTop;
    const length = Math.hypot(halfSpan, rise);
    const angle = Math.atan2(rise, halfSpan);
    addBox(parts, length, thickness, depth, x - halfSpan / 2, pierTop + rise / 2, z, 0, 0, angle);
    addBox(parts, length, thickness, depth, x + halfSpan / 2, pierTop + rise / 2, z, 0, 0, -angle);
  }

  const archZ = -33.2;
  pointedArch(graphite, 0, archZ, 9.8, 8.7, 23.6, 1.15, 1.65);
  // Mercury inlay on the inner face of the great arch.
  addBox(trim, 0.07, 9.7, 0.07, -8.66, 4.9, archZ + 0.85);
  addBox(trim, 0.07, 9.7, 0.07, 8.66, 4.9, archZ + 0.85);
  addBox(trim, 15.9, 0.06, 0.07, -4.34, 16.7, archZ + 0.85, 0, 0, Math.atan2(13.8, 8.7));
  addBox(trim, 15.9, 0.06, 0.07, 4.34, 16.7, archZ + 0.85, 0, 0, -Math.atan2(13.8, 8.7));

  // Two smaller pointed arches, mostly swallowed by fog and columns.
  for (const side of [-1, 1]) {
    pointedArch(graphite, side * 14.6, -29.5, 8.6, 2.9, 12.6, 0.7, 1.3);
  }

  // ---------------------------------------------------------------------
  // Merge static geometry.
  // ---------------------------------------------------------------------
  const materials: THREE.Material[] = [];
  const addMerged = (
    parts: THREE.BufferGeometry[],
    material: THREE.Material,
    name: string,
    order: number,
  ) => {
    if (parts.length === 0) return;
    const merged = mergeGeometries(parts, false);
    for (const part of parts) part.dispose();
    if (!merged) return;
    const mesh = new THREE.Mesh(merged, material);
    mesh.name = name;
    mesh.renderOrder = order;
    group.add(mesh);
    materials.push(material);
  };

  addMerged(obsidian, createObsidianMaterial(), "obsidian-mass", 0);
  addMerged(graphite, createGraphiteMaterial(), "graphite-structure", 0);
  addMerged(trim, createTrimMaterial(), "mercury-trim", 1);
  addMerged(emissive, createVioletEmissive(0.5), "violet-seams", 3);

  // ---------------------------------------------------------------------
  // Suspended slabs — the architecture appears to have detached.
  // ---------------------------------------------------------------------
  const slabMaterial = createObsidianMaterial();
  slabMaterial.color = new THREE.Color(0x1a1b1f);
  const edgeMaterial = createTrimMaterial();
  const slabs: Slab[] = [];
  const slabLayout = [
    [-6.8, 12.6, -6.5, 7.2, 0.4, 3.4, 0.12, -0.2, 0.1],
    [8.6, 14.8, -13.5, 6.2, 0.34, 3.0, -0.18, 0.35, -0.14],
    [-2.4, 16.4, -23.5, 9.0, 0.42, 3.8, 0.1, 0.12, 0.22],
    [12.8, 11.4, -1.5, 4.6, 0.3, 2.6, 0.2, -0.5, 0.16],
    [-13.4, 15.2, -18.5, 5.4, 0.36, 3.2, -0.12, 0.42, -0.2],
  ];

  for (let i = 0; i < slabLayout.length; i++) {
    const [x, y, z, w, h, d, rx, ry, rz] = slabLayout[i];
    const slabGroup = new THREE.Group();
    slabGroup.position.set(x, y, z);
    slabGroup.rotation.set(rx, ry, rz);

    const slab = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), slabMaterial);
    slabGroup.add(slab);

    const edge = new THREE.Mesh(new THREE.BoxGeometry(w + 0.05, 0.035, 0.045), edgeMaterial);
    edge.position.set(0, -h / 2 + 0.02, d / 2 + 0.01);
    slabGroup.add(edge);

    group.add(slabGroup);
    slabs.push({ mesh: slabGroup, baseY: y, baseRoll: rz, phase: i * 1.73 + rng() * 0.5, drift: 0.1 + rng() * 0.12 });
  }

  materials.push(slabMaterial, edgeMaterial);

  return {
    group,
    slabs,
    dispose: () => {
      group.traverse((obj) => {
        if (obj instanceof THREE.Mesh) {
          obj.geometry.dispose();
        }
      });
      for (const m of materials) m.dispose();
    },
  };
}
