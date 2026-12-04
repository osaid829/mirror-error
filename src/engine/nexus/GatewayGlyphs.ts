import * as THREE from "three";
import { smooth } from "../BreachJourney";
import { GATES, type Glyph } from "./registry";

type Segment = readonly [number, number, number, number];
type Point = readonly [number, number];

function motif(id: Glyph): Segment[] {
  const lines: Segment[] = [];
  function path(points: Point[], closed = false) {
    for (let i = 1; i < points.length; i++) lines.push([...points[i - 1], ...points[i]]);
    if (closed) lines.push([...points[points.length - 1], ...points[0]]);
  }
  function ellipse(rx: number, ry: number, z = 0, lobes = 0) {
    path(Array.from({ length: 24 }, (_, n) => {
      const t = n * Math.PI / 12;
      const r = lobes ? 0.80 + 0.20 * Math.cos(lobes * t) : 1;
      return [Math.cos(t) * rx * r, z + Math.sin(t) * ry * r];
    }), true);
  }
  function box(x: number, y: number, size: number) {
    const p = [[x - size, y - size], [x + size, y - size], [x + size, y + size], [x - size, y + size]] as Point[];
    path(p, true);
    return p;
  }

  switch (id) {
    case "line":
      path([[-1, 0], [1, 0]]);
      path([[-0.65, -0.15], [-0.65, 0.15]]);
      path([[0.65, -0.15], [0.65, 0.15]]);
      ellipse(0.15, 0.15);
      break;
    case "section":
      ellipse(0.7, 0.7);
      path([[-0.98, -0.26], [0.51, -0.26], [0.98, 0.26], [-0.51, 0.26]], true);
      break;
    case "cube":
    case "tesseract": {
      const a = id === "cube" ? box(-0.27, -0.23, 0.45) : box(0, 0, 0.64);
      const b = id === "cube" ? box(0.32, 0.32, 0.45) : box(0, 0, 0.26);
      a.forEach((p, i) => path([p, b[i]]));
      break;
    }
    case "cone":
      path([[-0.66, -0.78], [0, 0], [0.66, 0.78], [-0.66, 0.78], [0, 0], [0.66, -0.78], [-0.66, -0.78]]);
      ellipse(0.27, 0.27);
      break;
    case "projection":
      path([[-0.88, -0.53], [-0.88, 0.54], [-0.43, 0.86], [0.16, 0.54]]);
      path([[-0.49, -0.77], [0.25, -0.77], [0.66, -0.45], [0.66, 0.38]]);
      path([[-0.9, 0.1], [0.28, 0.1]]);
      box(0.34, 0.57, 0.15);
      box(0.78, 0.66, 0.09);
      break;
    case "membrane":
      ellipse(0.87, 0.87, 0, 5);
      ellipse(0.55, 0.55, 0, 5);
      path([[-1.0, -0.38], [0.98, 0.38]]);
      break;
    case "lattice":
      for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) box(i * 0.49, j * 0.49, 0.245);
      break;
    case "symmetry":
      for (let i = 0; i < 8; i++) {
        const at = (j: number): Point => [Math.cos(j * Math.PI / 4) * 0.85, Math.sin(j * Math.PI / 4) * 0.85];
        path([at(i), at(i + 1), at(i + 3), [0, 0], at(i)]);
      }
      break;
    case "strings":
      for (const phase of [0, Math.PI]) path(Array.from({ length: 29 }, (_, n) => {
        const x = n / 14 - 1;
        return [x, Math.sin(x * 6 + phase) * 0.46];
      }));
      break;
    case "circle":
      ellipse(0.92, 0.47);
      ellipse(0.47, 0.87);
      ellipse(0.33, 0.33);
      break;
  }
  return lines;
}

export function createGatewayGlyphs() {
  const motifs = GATES.map(gate => motif(gate.glyph));
  const size = motifs.reduce((sum, lines) => sum + lines.length * 6, 0);
  const vertices = new Float32Array(size);
  const colors = new Float32Array(size);
  const geometry = new THREE.BufferGeometry();
  const position = new THREE.BufferAttribute(vertices, 3).setUsage(THREE.DynamicDrawUsage);
  const color = new THREE.BufferAttribute(colors, 3).setUsage(THREE.DynamicDrawUsage);
  geometry.setAttribute("position", position);
  geometry.setAttribute("color", color);
  const material = new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 0, fog: false, toneMapped: false, depthWrite: false });
  const mesh = new THREE.LineSegments(geometry, material);
  mesh.frustumCulled = false;
  mesh.name = "Batched procedural gateway glyphs";
  const point = new THREE.Vector3();
  const tint = new THREE.Color();
  let cursor = 0;

  return {
    mesh,
    begin(p: number) {
      const visibility = smooth(0.91, 0.999, p);
      mesh.visible = visibility > 0.002;
      material.opacity = visibility * 0.89;
      cursor = 0;
    },
    put(index: number, transform: THREE.Matrix4, width: number, height: number, focus: number) {
      if (!mesh.visible) return;
      tint.set(index % 3 === 1 ? 0xaf9fd8 : 0xd8d6d1).multiplyScalar(0.32 + 0.68 * focus);
      for (const [ax, ay, bx, by] of motifs[index]) {
        for (let side = 0; side < 2; side++) {
          point.set((side ? bx : ax) * width * 0.32, (side ? by : ay) * height * 0.15, 0.05).applyMatrix4(transform);
          vertices[cursor] = point.x;
          vertices[cursor + 1] = point.y;
          vertices[cursor + 2] = point.z;
          colors[cursor++] = tint.r;
          colors[cursor++] = tint.g;
          colors[cursor++] = tint.b;
        }
      }
    },
    end() {
      if (!mesh.visible) return;
      position.needsUpdate = true;
      color.needsUpdate = true;
    },
    dispose() { geometry.dispose(); material.dispose(); },
  };
}
