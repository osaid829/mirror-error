/**
 * Independently floating fragments.
 *
 * Chrome shards use an InstancedMesh with seeded base poses; every frame's
 * offset is a continuous trigonometric function of elapsed time and a fixed
 * phase, never a fresh random pose. Mirror panels reuse the bounded optical
 * glass material. The per-instance layout follows the instanced-attribute
 * approach used by the Endless Glass Xylophone (MIT), reduced here to a
 * straightforward InstancedMesh because the shard count is small.
 */

import * as THREE from "three";
import { createChromeMaterial, createGlassMaterial } from "./materials";

interface Panel {
  mesh: THREE.Mesh;
  edge: THREE.LineSegments;
  base: THREE.Vector3;
  rotation: THREE.Euler;
  phase: number;
  drift: number;
}

export interface Fragments {
  group: THREE.Group;
  update: (time: number) => void;
  dispose: () => void;
}

export function createFragments(equirect: THREE.Texture, rng: () => number): Fragments {
  const group = new THREE.Group();
  group.name = "floating-fragments";

  const count = 30;
  const shardGeometry = new THREE.TetrahedronGeometry(1, 0);
  const shardMaterial = createChromeMaterial(0.11);
  shardMaterial.flatShading = true;
  shardMaterial.envMapIntensity = 1.75;
  const shards = new THREE.InstancedMesh(shardGeometry, shardMaterial, count);
  shards.frustumCulled = false;
  shards.renderOrder = 3;
  group.add(shards);

  const bases: THREE.Vector3[] = [];
  const scales: THREE.Vector3[] = [];
  const phases: number[] = [];
  const speeds: number[] = [];

  for (let i = 0; i < count; i++) {
    const angle = rng() * Math.PI * 2;
    const radius = 3.3 + Math.pow(rng(), 0.72) * 5.4;
    let x = 1.0 + Math.cos(angle) * radius;
    if (x < -6.8) x = -6.8 + rng() * 1.4;
    const y = 0.7 + rng() * 6.8;
    const z = Math.sin(angle) * radius * 0.62 - 0.4;

    const scale = 0.08 + Math.pow(rng(), 2.1) * 0.5;
    bases.push(new THREE.Vector3(x, y, z));
    scales.push(
      new THREE.Vector3(
        scale * (0.7 + rng() * 0.7),
        scale * (1.15 + rng() * 1.5),
        scale * 0.22,
      ),
    );
    phases.push(rng() * Math.PI * 2);
    speeds.push(0.55 + rng() * 0.7);
  }

  const dummy = new THREE.Object3D();

  // Mirror panels are individual meshes because they need the same optical
  // shader without instancing support in the custom vertex program.
  const glass = createGlassMaterial(equirect, 0.9);
  const panels: Panel[] = [];
  const panelLayout: [number, number, number, number, number, number, number, number][] = [
    [6.6, 5.2, 1.8, 2.6, 3.4, -0.2, -0.5, 0.12],
    [-6.2, 5.8, 0.9, 2.2, 3.0, 0.1, 0.55, -0.2],
    [7.8, 7.4, -4.6, 2.0, 2.8, 0.2, -0.7, 0.25],
    [-7.6, 8.0, -4.0, 1.8, 2.4, -0.15, 0.4, 0.18],
    [3.4, 8.9, -3.6, 1.3, 1.8, 0.25, -0.3, -0.2],
  ];

  const edgeMaterial = new THREE.LineBasicMaterial({
    color: 0x9fa3ad,
    transparent: true,
    opacity: 0.5,
    depthWrite: false,
    toneMapped: false,
  });

  for (let i = 0; i < panelLayout.length; i++) {
    const [x, y, z, w, h, rx, ry, rz] = panelLayout[i];
    const geometry = new THREE.PlaneGeometry(w, h);
    const tint = new Float32Array(geometry.getAttribute("position").count).fill(
      0.25 + (i / panelLayout.length) * 0.7,
    );
    geometry.setAttribute("aCell", new THREE.BufferAttribute(tint, 1));
    const mesh = new THREE.Mesh(geometry, glass);
    mesh.position.set(x, y, z);
    mesh.rotation.set(rx, ry, rz);
    mesh.renderOrder = 5;
    group.add(mesh);

    const edge = new THREE.LineSegments(new THREE.EdgesGeometry(geometry), edgeMaterial);
    edge.position.copy(mesh.position);
    edge.rotation.copy(mesh.rotation);
    edge.renderOrder = 6;
    group.add(edge);

    panels.push({
      mesh,
      edge,
      base: new THREE.Vector3(x, y, z),
      rotation: new THREE.Euler(rx, ry, rz),
      phase: rng() * Math.PI * 2,
      drift: 0.5 + rng() * 0.5,
    });
  }

  function update(t: number): void {
    for (let i = 0; i < count; i++) {
      const base = bases[i];
      const phase = phases[i];
      const speed = speeds[i];
      dummy.position.set(
        base.x + Math.sin(t * 0.21 * speed + phase) * 0.34,
        base.y + Math.sin(t * 0.16 * speed + phase * 1.7) * 0.26,
        base.z + Math.cos(t * 0.18 * speed + phase) * 0.3,
      );
      dummy.rotation.set(
        t * 0.07 * speed + phase,
        t * 0.095 * speed + phase * 2.1,
        t * 0.055 * speed + phase * 3.2,
      );
      const pulse = 1 + 0.07 * Math.sin(t * 0.28 * speed + phase);
      dummy.scale.copy(scales[i]).multiplyScalar(pulse);
      dummy.updateMatrix();
      shards.setMatrixAt(i, dummy.matrix);
    }
    shards.instanceMatrix.needsUpdate = true;

    for (const panel of panels) {
      const p = panel.phase;
      const d = panel.drift;
      panel.mesh.position.set(
        panel.base.x + Math.sin(t * 0.09 * d + p) * 0.28,
        panel.base.y + Math.sin(t * 0.12 * d + p * 1.4) * 0.22,
        panel.base.z + Math.cos(t * 0.08 * d + p) * 0.24,
      );
      panel.mesh.rotation.set(
        panel.rotation.x + Math.sin(t * 0.06 * d + p) * 0.06,
        panel.rotation.y + t * 0.012 * d,
        panel.rotation.z + Math.cos(t * 0.05 * d + p) * 0.05,
      );
      panel.edge.position.copy(panel.mesh.position);
      panel.edge.rotation.copy(panel.mesh.rotation);
    }

    glass.uniforms.uTime.value = t;
  }

  return {
    group,
    update,
    dispose: () => {
      shardGeometry.dispose();
      shardMaterial.dispose();
      glass.dispose();
      edgeMaterial.dispose();
      for (const panel of panels) {
        panel.mesh.geometry.dispose();
        panel.edge.geometry.dispose();
      }
    },
  };
}
