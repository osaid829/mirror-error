import * as THREE from "three";
import { smooth } from "../BreachJourney";
import { createRng, hashSeed } from "../math/seeded";

/** Shared silhouettes provide depth beyond the eleven interactive gateways. */
export function createNexusDecorations(seed: string) {
  const rng = createRng(hashSeed(seed + "/nexus-depth"));
  const group = new THREE.Group();
  group.name = "Nexus dormant and distant architecture";
  const point = new THREE.Vector3();
  const rotation = new THREE.Euler();
  function outlines(count: number, dormant: boolean) {
    const vertices: number[] = [];
    const colors: number[] = [];
    const tint = new THREE.Color();
    for (let i = 0; i < count; i++) {
      const depth = dormant ? 29 + rng() * 51 : 62 + rng() * 77;
      const angle = i * 2.39996 + rng() * 0.64;
      const radius = dormant ? 0.18 + rng() * 0.36 : 0.085 + rng() * 0.56;
      const x = Math.cos(angle) * radius * depth * (1 + rng() * 0.75);
      const y = 5.5 + Math.sin(angle) * radius * depth * 0.94;
      const height = dormant ? 4.3 + rng() * 9 : 2.5 + rng() * 6;
      const width = height * (0.29 + rng() * 0.21);
      const z = -94 - depth;
      rotation.set((rng() - 0.5) * 0.7, (rng() - 0.5) * 1.7, (rng() - 0.5) * 0.65);
      tint.set(i % 4 === 0 ? 0xa090c6 : 0xaaaabd).multiplyScalar(dormant ? 0.55 : 0.35 + rng() * 0.26);
      const corners = [[-width, -height], [width, -height], [width, height], [-width, height]];
      function edge(ax: number, ay: number, bx: number, by: number, offset: number) {
        for (const [px, py] of [[ax, ay], [bx, by]]) {
          point.set(px * 0.5, py * 0.5, offset).applyEuler(rotation);
          vertices.push(point.x + x, point.y + y, point.z + z);
          colors.push(tint.r, tint.g, tint.b);
        }
      }
      for (let side = 0; side < 4; side++) {
        if (dormant && i % 3 === 0 && side === 2) continue;
        const [ax, ay] = corners[side];
        const [bx, by] = corners[(side + 1) % 4];
        edge(ax, ay, bx, by, 0);
        if (dormant) edge(ax * 0.91, ay * 0.96, bx * 0.91, by * 0.96, -0.27);
      }
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(vertices, 3));
    geometry.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
    const material = new THREE.LineBasicMaterial({
      vertexColors: true, transparent: true, opacity: 0, depthWrite: false, fog: false, toneMapped: false,
    });
    const mesh = new THREE.LineSegments(geometry, material);
    group.add(mesh);
    return mesh;
  }
  const dormant = outlines(10, true);
  const distance = outlines(84, false);
  return {
    group,
    update(p: number) {
      const opacity = smooth(0.85, 1, p);
      group.visible = opacity > 0.002;
      dormant.material.opacity = opacity * 0.25;
      distance.material.opacity = opacity * 0.18;
    },
    dispose() {
      for (const mesh of [dormant, distance]) {
        mesh.geometry.dispose();
        mesh.material.dispose();
      }
    },
  };
}
