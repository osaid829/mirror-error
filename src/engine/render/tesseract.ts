/**
 * The tesseract sculpture.
 *
 * 16 canonical vertices and 32 edges are rotated in four dimensions from
 * canonical coordinates every frame, then projected through a 4D perspective
 * hyperplane into 3D. The eight cubic cells are inset toward their own 4D
 * centroids and expanded along their centroid directions (the "exploded cell"
 * technique from Hypercube Playground, MIT), then rendered as gem-cut mirror
 * facets: every cell face is split into four triangular facets around a raised
 * apex, so the projected surface catches many distinct environment directions
 * instead of reading as one flat cube.
 *
 * Nothing here rotates an already-projected mesh. The 4D rotation, the 4D
 * inset and the 4D centroid expansion all happen before projection.
 */

import * as THREE from "three";
import { buildCubicCells, buildNCube, centroid4D, CUBE_QUADS } from "../math/ncube";
import { rotatePoint, type PlaneAngles } from "../math/rotation4d";
import { projectPerspective } from "../math/projection";
import {
  createChromeMaterial,
  createFacetChromeMaterial,
  createRadialTexture,
  createVioletEmissive,
  PALETTE,
} from "./materials";

const CELL_EDGES: readonly [number, number][] = [
  [0, 1],
  [2, 3],
  [4, 5],
  [6, 7],
  [0, 2],
  [1, 3],
  [4, 6],
  [5, 7],
  [0, 4],
  [1, 5],
  [2, 6],
  [3, 7],
];

/** Each cell face is a 3x3 grid: four quads, eight flat triangles. */
const GRID = 4;
const QUADS_PER_FACE = (GRID - 1) * (GRID - 1);
const VERTS_PER_CELL = CUBE_QUADS.length * QUADS_PER_FACE * 2 * 3;
const EDGES_PER_CELL = CELL_EDGES.length;

/** Each cell is shrunk toward its own centroid, leaving gaps between cells. */
const CELL_INSET = 0.6;
/** How far the eight centroids separate, in 4D, at rest. */
const CELL_EXPAND = 0.92;
/** Crumple depth of the facet grid, relative to the inset cell half-size. */
const FACET_CRUMPLE = 0.13;

export interface TesseractSculpture {
  group: THREE.Group;
  update: (time: number, separation?: number) => void;
  dispose: () => void;
}

export function createTesseract(equirect: THREE.Texture): TesseractSculpture {
  const group = new THREE.Group();
  group.name = "tesseract-sculpture";

  const sculpture = new THREE.Group();
  sculpture.name = "tesseract-4d";
  sculpture.rotation.set(0.16, 0.34, 0.08);
  group.add(sculpture);

  const cube = buildNCube(4, 1);
  const cells = buildCubicCells(4);
  const centroids = cells.map((cell) => centroid4D(cube.vertices, cell));

  // ---------------------------------------------------------------------
  // Chrome cage: the 32 edges of the tesseract.
  // ---------------------------------------------------------------------
  const rodMaterial = createChromeMaterial(0.05);
  rodMaterial.envMapIntensity = 1.0;
  rodMaterial.color = new THREE.Color(0x7d838f);
  const rodGeometry = new THREE.CylinderGeometry(1, 1, 1, 8, 1, false);
  const rods = new THREE.InstancedMesh(rodGeometry, rodMaterial, cube.edges.length);
  rods.frustumCulled = false;
  rods.renderOrder = 2;
  sculpture.add(rods);

  const nodeMaterial = createChromeMaterial(0.12);
  const nodeGeometry = new THREE.SphereGeometry(1, 14, 10);
  const nodes = new THREE.InstancedMesh(nodeGeometry, nodeMaterial, cube.vertices.length);
  nodes.frustumCulled = false;
  nodes.renderOrder = 2;
  sculpture.add(nodes);

  // ---------------------------------------------------------------------
  // Exploded gem cells.
  // ---------------------------------------------------------------------
  const facetMaterial = createFacetChromeMaterial(equirect);
  const cellPositions = new Float32Array(cells.length * VERTS_PER_CELL * 3);
  const cellNormals = new Float32Array(cells.length * VERTS_PER_CELL * 3);
  const cellTint = new Float32Array(cells.length * VERTS_PER_CELL);
  for (let c = 0; c < cells.length; c++) {
    const value = c / Math.max(1, cells.length - 1);
    for (let v = 0; v < VERTS_PER_CELL; v++) {
      cellTint[c * VERTS_PER_CELL + v] = value;
    }
  }

  // Deterministic crumple offsets, fixed at build time so the surface never
  // flickers and the same seed always produces the same sculpture.
  const crumple = cells.map((_, c) =>
    CUBE_QUADS.map((__, f) => {
      const offsets = new Float32Array(GRID * GRID);
      for (let i = 0; i < offsets.length; i++) {
        const h = Math.sin((c * 37 + f * 91 + i * 13) * 12.9898) * 43758.5453;
        offsets[i] = (h - Math.floor(h)) * 2 - 1;
      }
      return offsets;
    }),
  );

  const cellGeometry = new THREE.BufferGeometry();
  cellGeometry.setAttribute("position", new THREE.BufferAttribute(cellPositions, 3));
  cellGeometry.setAttribute("normal", new THREE.BufferAttribute(cellNormals, 3));
  cellGeometry.setAttribute("aCell", new THREE.BufferAttribute(cellTint, 1));
  const cellMesh = new THREE.Mesh(cellGeometry, facetMaterial);
  cellMesh.frustumCulled = false;
  cellMesh.renderOrder = 4;
  sculpture.add(cellMesh);

  // Violet hairline outlines along the inset cell edges: they keep the eight
  // cells legible as cells without turning the sculpture into a wireframe.
  const cellLinePositions = new Float32Array(cells.length * EDGES_PER_CELL * 2 * 3);
  const cellLineGeometry = new THREE.BufferGeometry();
  cellLineGeometry.setAttribute(
    "position",
    new THREE.BufferAttribute(cellLinePositions, 3),
  );
  const cellLineMaterial = new THREE.LineBasicMaterial({
    color: 0xc9c1e8,
    transparent: true,
    opacity: 0.22,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    toneMapped: false,
  });
  const cellLines = new THREE.LineSegments(cellLineGeometry, cellLineMaterial);
  cellLines.frustumCulled = false;
  cellLines.renderOrder = 6;
  sculpture.add(cellLines);

  // Bright chrome bevels on the inset cell edges.
  const cellEdgeMaterial = createChromeMaterial(0.04);
  cellEdgeMaterial.envMapIntensity = 1.1;
  cellEdgeMaterial.color = new THREE.Color(0x9aa0ad);
  const cellEdgeGeometry = new THREE.CylinderGeometry(1, 1, 1, 5, 1, false);
  const cellEdgeRods = new THREE.InstancedMesh(
    cellEdgeGeometry,
    cellEdgeMaterial,
    cells.length * CELL_EDGES.length,
  );
  cellEdgeRods.frustumCulled = false;
  cellEdgeRods.renderOrder = 5;
  sculpture.add(cellEdgeRods);

  // ---------------------------------------------------------------------
  // Orbital chrome frame — the "torus-like sculpture" silhouette.
  // ---------------------------------------------------------------------
  const ringMaterial = createChromeMaterial(0.06);
  const ring = new THREE.Mesh(new THREE.TorusGeometry(2.72, 0.032, 10, 220), ringMaterial);
  ring.rotation.set(1.16, 0.12, -0.24);
  ring.renderOrder = 3;
  group.add(ring);

  const arcA = new THREE.Mesh(
    new THREE.TorusGeometry(2.72, 0.036, 8, 48, 1.08),
    ringMaterial,
  );
  arcA.rotation.set(1.46, 0.24, 0.48);
  arcA.renderOrder = 3;
  group.add(arcA);

  const arcB = new THREE.Mesh(
    new THREE.TorusGeometry(2.2, 0.016, 8, 40, 0.72),
    ringMaterial,
  );
  arcB.rotation.set(1.0, -0.4, -0.9);
  arcB.renderOrder = 3;
  group.add(arcB);

  const spectralMaterial = createVioletEmissive(0.42);
  const spectralRing = new THREE.Mesh(
    new THREE.TorusGeometry(3.05, 0.008, 6, 180),
    spectralMaterial,
  );
  spectralRing.rotation.set(1.4, -0.2, 0.36);
  spectralRing.renderOrder = 3;
  group.add(spectralRing);

  // Soft halo behind the sculpture, no post-processing pass.
  const haloTex = createRadialTexture(
    "rgba(210,205,230,0.85)",
    "rgba(150,135,200,0.16)",
    "rgba(120,105,170,0)",
  );
  const haloMaterial = new THREE.MeshBasicMaterial({
    map: haloTex,
    color: PALETTE.anomaly,
    transparent: true,
    opacity: 0.1,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    toneMapped: false,
  });
  const halo = new THREE.Mesh(new THREE.PlaneGeometry(8.2, 8.2), haloMaterial);
  halo.position.set(0, 0.1, -1.8);
  halo.renderOrder = 1;
  group.add(halo);

  // ---------------------------------------------------------------------
  // Per-frame state
  // ---------------------------------------------------------------------
  const projectedCage: [number, number, number][] = cube.vertices.map(() => [0, 0, 0]);
  const cellPoints: [number, number, number][][] = cells.map(() =>
    Array.from({ length: 8 }, () => [0, 0, 0] as [number, number, number]),
  );
  const dummy = new THREE.Object3D();
  const up = new THREE.Vector3(0, 1, 0);
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  const direction = new THREE.Vector3();
  const midpoint = new THREE.Vector3();
  const normal = new THREE.Vector3();
  const edge1 = new THREE.Vector3();
  const edge2 = new THREE.Vector3();
  const faceCenter = new THREE.Vector3();
  const cellCenter = new THREE.Vector3();
  const corner = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  const gridPoints = Array.from({ length: GRID * GRID }, () => new THREE.Vector3());

  function anglesAt(t: number): PlaneAngles {
    return {
      xy: 0.09 * Math.sin(t * 0.09 + 0.6),
      xz: 0.11 * Math.sin(t * 0.07 + 2.0),
      xw: t * 0.22 + 0.3 * Math.sin(t * 0.105),
      yz: t * 0.16 + 0.24 * Math.sin(t * 0.082 + 1.4),
      yw: 0.17 * Math.sin(t * 0.061 + 3.1),
      zw: 0.13 * Math.sin(t * 0.052 + 4.2),
    };
  }

  function writeVertex(target: [number, number, number], point4: number[], d: number): void {
    const result = projectPerspective(point4, d, 1e-4);
    if (result.ok) {
      target[0] = result.point[0];
      target[1] = result.point[1];
      target[2] = result.point[2];
    } else {
      // The designed domain never clips; keep the last finite pose if it did.
      target[0] *= 0.98;
      target[1] *= 0.98;
      target[2] *= 0.98;
    }
  }

  function emitTriangle(
    positions: Float32Array,
    normals: Float32Array,
    cursor: number,
    p0: THREE.Vector3,
    p1: THREE.Vector3,
    p2: THREE.Vector3,
  ): number {
    edge1.subVectors(p1, p0);
    edge2.subVectors(p2, p0);
    normal.crossVectors(edge1, edge2);
    if (normal.lengthSq() < 1e-14) normal.set(0, 1, 0);
    else normal.normalize();

    for (const p of [p0, p1, p2]) {
      const offset = cursor * 3;
      positions[offset] = p.x;
      positions[offset + 1] = p.y;
      positions[offset + 2] = p.z;
      normals[offset] = normal.x;
      normals[offset + 1] = normal.y;
      normals[offset + 2] = normal.z;
      cursor++;
    }
    return cursor;
  }

  function update(t: number, separation = 0): void {
    const angles = anglesAt(t);
    const viewingDistance = 5.2 + 0.16 * Math.sin(t * 0.17);
    const expansion = CELL_EXPAND + 0.09 * Math.sin(t * 0.27) + 0.03 * Math.sin(t * 0.12 + 1.9) + separation * 1.15;
    const breath = 1 + 0.025 * Math.sin(t * 0.41);
    sculpture.scale.setScalar(2.75 * breath);

    // Canonical cage: rotate, then project.
    for (let i = 0; i < cube.vertices.length; i++) {
      writeVertex(projectedCage[i], rotatePoint(cube.vertices[i], angles), viewingDistance);
    }

    // Rods.
    for (let e = 0; e < cube.edges.length; e++) {
      const [ia, ib] = cube.edges[e];
      a.set(...projectedCage[ia]);
      b.set(...projectedCage[ib]);
      direction.subVectors(b, a);
      const length = direction.length();
      midpoint.addVectors(a, b).multiplyScalar(0.5);
      dummy.position.copy(midpoint);
      if (length > 1e-5) {
        dummy.quaternion.setFromUnitVectors(up, direction.normalize());
      } else {
        dummy.quaternion.identity();
      }
      dummy.scale.set(0.011, Math.max(length, 1e-4), 0.011);
      dummy.updateMatrix();
      rods.setMatrixAt(e, dummy.matrix);
    }
    rods.instanceMatrix.needsUpdate = true;

    // Nodes.
    for (let i = 0; i < cube.vertices.length; i++) {
      dummy.position.set(...projectedCage[i]);
      dummy.quaternion.identity();
      dummy.scale.setScalar(0.022);
      dummy.updateMatrix();
      nodes.setMatrixAt(i, dummy.matrix);
    }
    nodes.instanceMatrix.needsUpdate = true;

    // Exploded gem cells: inset and expand in 4D, rotate, project, then build
    // gem facets with flat per-triangle normals.
    let lineCursor = 0;
    for (let c = 0; c < cells.length; c++) {
      const cell = cells[c];
      const centroid = centroids[c];
      const points = cellPoints[c];

      for (let v = 0; v < 8; v++) {
        const base = cube.vertices[cell.vertices[v]];
        const p4 = [
          centroid[0] + (base[0] - centroid[0]) * CELL_INSET + centroid[0] * expansion,
          centroid[1] + (base[1] - centroid[1]) * CELL_INSET + centroid[1] * expansion,
          centroid[2] + (base[2] - centroid[2]) * CELL_INSET + centroid[2] * expansion,
          centroid[3] + (base[3] - centroid[3]) * CELL_INSET + centroid[3] * expansion,
        ];
        writeVertex(points[v], rotatePoint(p4, angles), viewingDistance);
      }

      // Cell center in 3D, used to orient every facet outward.
      cellCenter.set(0, 0, 0);
      for (let v = 0; v < 8; v++) {
        cellCenter.x += points[v][0];
        cellCenter.y += points[v][1];
        cellCenter.z += points[v][2];
      }
      cellCenter.multiplyScalar(1 / 8);

      let cursor = c * VERTS_PER_CELL;
      for (let f = 0; f < CUBE_QUADS.length; f++) {
        const quad = CUBE_QUADS[f];
        for (let k = 0; k < 4; k++) {
          const p = points[quad[k]];
          corner[k].set(p[0], p[1], p[2]);
        }

        edge1.subVectors(corner[1], corner[0]);
        edge2.subVectors(corner[3], corner[0]);
        normal.crossVectors(edge1, edge2);
        faceCenter
          .copy(corner[0])
          .add(corner[1])
          .add(corner[2])
          .add(corner[3])
          .multiplyScalar(0.25);
        if (normal.lengthSq() < 1e-14) {
          normal.subVectors(faceCenter, cellCenter);
        }
        normal.normalize();
        if (normal.dot(a.subVectors(faceCenter, cellCenter)) < 0) normal.negate();

        // Pull each pane in from the cell edges. The cells become hollow
        // open cubes of floating mirror panes, so the sculpture reads as a
        // layered tangle rather than eight solid boxes.
        const shrink = 0.82 + 0.13 * (0.5 + 0.5 * crumple[c][f][0]);
        for (let k = 0; k < 4; k++) {
          corner[k].sub(faceCenter).multiplyScalar(shrink).add(faceCenter);
        }

        // Bilinear 3x3 grid across the planar face, then crumple the interior
        // points along the face normal. The rim stays exact, so the cell
        // silhouette is still the projected 4D cube face.
        const offsets = crumple[c][f];
        for (let gy = 0; gy < GRID; gy++) {
          const v = gy / (GRID - 1);
          for (let gx = 0; gx < GRID; gx++) {
            const u = gx / (GRID - 1);
            const point = gridPoints[gy * GRID + gx];
            point
              .copy(corner[0])
              .multiplyScalar((1 - u) * (1 - v))
              .addScaledVector(corner[1], u * (1 - v))
              .addScaledVector(corner[2], u * v)
              .addScaledVector(corner[3], (1 - u) * v);
            const interior = gx > 0 && gx < GRID - 1 && gy > 0 && gy < GRID - 1;
            if (interior) {
              point.addScaledVector(normal, offsets[gy * GRID + gx] * FACET_CRUMPLE * CELL_INSET * 2);
            }
          }
        }

        for (let gy = 0; gy < GRID - 1; gy++) {
          for (let gx = 0; gx < GRID - 1; gx++) {
            const p00 = gridPoints[gy * GRID + gx];
            const p10 = gridPoints[gy * GRID + gx + 1];
            const p11 = gridPoints[(gy + 1) * GRID + gx + 1];
            const p01 = gridPoints[(gy + 1) * GRID + gx];
            cursor = emitTriangle(cellPositions, cellNormals, cursor, p00, p10, p11);
            cursor = emitTriangle(cellPositions, cellNormals, cursor, p00, p11, p01);
          }
        }
      }

      // Violet hairline + chrome bevel along the inset cell edges.
      let edgeIndex = c * EDGES_PER_CELL;
      for (const [i0, i1] of CELL_EDGES) {
        const p0 = points[i0];
        const p1 = points[i1];
        cellLinePositions[lineCursor++] = p0[0];
        cellLinePositions[lineCursor++] = p0[1];
        cellLinePositions[lineCursor++] = p0[2];
        cellLinePositions[lineCursor++] = p1[0];
        cellLinePositions[lineCursor++] = p1[1];
        cellLinePositions[lineCursor++] = p1[2];

        a.set(p0[0], p0[1], p0[2]);
        b.set(p1[0], p1[1], p1[2]);
        direction.subVectors(b, a);
        const length = direction.length();
        midpoint.addVectors(a, b).multiplyScalar(0.5);
        dummy.position.copy(midpoint);
        if (length > 1e-5) dummy.quaternion.setFromUnitVectors(up, direction.normalize());
        else dummy.quaternion.identity();
        dummy.scale.set(0.0075, Math.max(length, 1e-4), 0.0075);
        dummy.updateMatrix();
        cellEdgeRods.setMatrixAt(edgeIndex++, dummy.matrix);
      }
    }

    (cellGeometry.getAttribute("position") as THREE.BufferAttribute).needsUpdate = true;
    (cellGeometry.getAttribute("normal") as THREE.BufferAttribute).needsUpdate = true;
    (cellLineGeometry.getAttribute("position") as THREE.BufferAttribute).needsUpdate = true;
    cellEdgeRods.instanceMatrix.needsUpdate = true;
    facetMaterial.uniforms.uTime.value = t;

    // The orbital frame moves slowly and independently of the 4D object.
    ring.rotation.z = -0.24 + t * 0.028;
    ring.rotation.x = 1.16 + 0.05 * Math.sin(t * 0.09);
    arcA.rotation.z = 0.48 + t * 0.02;
    arcB.rotation.z = -0.9 - t * 0.016;
    spectralRing.rotation.z = 0.36 - t * 0.021;
    spectralRing.rotation.x = 1.4 + 0.06 * Math.sin(t * 0.07);
  }

  return {
    group,
    update,
    dispose: () => {
      group.traverse((obj) => {
        if (obj instanceof THREE.Mesh || obj instanceof THREE.LineSegments) {
          obj.geometry.dispose();
        }
      });
      rodMaterial.dispose();
      nodeMaterial.dispose();
      facetMaterial.dispose();
      cellLineMaterial.dispose();
      cellEdgeGeometry.dispose();
      cellEdgeMaterial.dispose();
      ringMaterial.dispose();
      spectralMaterial.dispose();
      haloMaterial.dispose();
      haloTex.dispose();
    },
  };
}
