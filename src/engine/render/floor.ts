/**
 * Wet obsidian floor and dais.
 *
 * The planar reflection is the single permitted secondary pass (spec §8):
 * one 512² render target, updated at ~30 Hz, never recursive. Three.js
 * Reflector (MIT) provides the bounded mirror; its onBeforeRender hook is
 * wrapped so the pass cannot exceed the budget. If quality drops, the
 * reflector is hidden and a non-reflective polished floor remains.
 */

import * as THREE from "three";
import { Reflector } from "three/addons/objects/Reflector.js";
import {
  createObsidianMaterial,
  createRadialTexture,
  createTrimMaterial,
  createVioletEmissive,
} from "./materials";

export interface MirrorFloor {
  group: THREE.Group;
  update: (time: number) => void;
  setReflectionEnabled: (enabled: boolean) => void;
  dispose: () => void;
}

const REFLECTION_SIZE = 512;

export function createMirrorFloor(): MirrorFloor {
  const group = new THREE.Group();
  group.name = "mirror-floor";

  // Non-reflective fallback, visible only when reflection is downgraded.
  const fallbackMaterial = new THREE.MeshStandardMaterial({
    color: 0x08080b,
    roughness: 0.18,
    metalness: 0.55,
    envMapIntensity: 0.4,
  });
  const fallback = new THREE.Mesh(new THREE.PlaneGeometry(190, 190), fallbackMaterial);
  fallback.rotation.x = -Math.PI / 2;
  fallback.position.y = -0.002;
  fallback.renderOrder = 0;
  fallback.visible = false;
  group.add(fallback);

  const reflector = new Reflector(new THREE.PlaneGeometry(190, 190), {
    clipBias: 0.003,
    textureWidth: REFLECTION_SIZE,
    textureHeight: REFLECTION_SIZE,
    color: 0xa9afbe,
    multisample: 0,
  });
  const reflectionMaterial = reflector.material as THREE.ShaderMaterial;
  reflectionMaterial.fragmentShader = reflectionMaterial.fragmentShader.replace(
    "vec4 base = texture2DProj( tDiffuse, vUv );",
    `vec2 uv = vUv.xy / vUv.w;
     vec2 grain = vec2(sin(uv.y * 510.0), sin(uv.x * 440.0 + uv.y * 120.0)) * 0.00115;
     vec2 texel = vec2(1.0 / ${REFLECTION_SIZE}.0, 0.0);
     vec4 base = texture2D(tDiffuse, uv + grain) * 0.5
       + texture2D(tDiffuse, uv + grain - texel) * 0.25
       + texture2D(tDiffuse, uv + grain + texel) * 0.25;`,
  );
  reflector.rotation.x = -Math.PI / 2;
  reflector.position.y = 0;
  reflector.renderOrder = 0;

  let reflectionEnabled = true;
  let lastReflection = -1000;
  const originalOnBeforeRender = reflector.onBeforeRender;
  reflector.onBeforeRender = function (
    renderer,
    scene,
    camera,
    geometry,
    material,
    renderGroup,
  ) {
    if (!reflectionEnabled) return;
    const now = performance.now();
    if (now - lastReflection < 1000 / 30) return;
    lastReflection = now;
    originalOnBeforeRender.call(this, renderer, scene, camera, geometry, material, renderGroup);
  };
  group.add(reflector);

  // Darken and roughen the mirror into wet stone.
  const darkMaterial = new THREE.MeshBasicMaterial({
    color: 0x050506,
    transparent: true,
    opacity: 0.1,
    depthWrite: false,
  });
  const dark = new THREE.Mesh(new THREE.PlaneGeometry(190, 190), darkMaterial);
  dark.rotation.x = -Math.PI / 2;
  dark.position.y = 0.03;
  dark.renderOrder = 1;
  group.add(dark);

  const sheenTexture = createRadialTexture(
    "rgba(225,226,232,0.65)",
    "rgba(150,154,168,0.14)",
    "rgba(90,92,104,0)",
  );
  const sheenMaterial = new THREE.MeshBasicMaterial({
    map: sheenTexture,
    color: 0xaeb2bc,
    transparent: true,
    opacity: 0.16,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    toneMapped: false,
  });
  const sheen = new THREE.Mesh(new THREE.PlaneGeometry(32, 32), sheenMaterial);
  sheen.rotation.x = -Math.PI / 2;
  sheen.position.set(0.8, 0.035, 0);
  sheen.renderOrder = 2;
  group.add(sheen);

  const shadowTexture = createRadialTexture(
    "rgba(0,0,0,0.9)",
    "rgba(0,0,0,0.38)",
    "rgba(0,0,0,0)",
  );
  const shadowMaterial = new THREE.MeshBasicMaterial({
    map: shadowTexture,
    transparent: true,
    opacity: 0.38,
    depthWrite: false,
  });
  const contactShadow = new THREE.Mesh(new THREE.PlaneGeometry(12, 12), shadowMaterial);
  contactShadow.rotation.x = -Math.PI / 2;
  contactShadow.position.set(0.8, 0.04, 0);
  contactShadow.renderOrder = 2;
  group.add(contactShadow);

  // Violet pool: the anomaly bleeding into the wet floor.
  const poolTexture = createRadialTexture(
    "rgba(196,183,232,0.7)",
    "rgba(150,138,196,0.2)",
    "rgba(120,105,170,0)",
  );
  const poolMaterial = new THREE.MeshBasicMaterial({
    map: poolTexture,
    color: 0xc4b7e8,
    transparent: true,
    opacity: 0.55,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    toneMapped: false,
  });
  const pool = new THREE.Mesh(new THREE.PlaneGeometry(16, 10), poolMaterial);
  pool.rotation.x = -Math.PI / 2;
  pool.position.set(0.8, 0.02, 1.6);
  pool.renderOrder = 2;
  group.add(pool);

  // ---------------------------------------------------------------------
  // Dais
  // ---------------------------------------------------------------------
  const daisGroup = new THREE.Group();
  daisGroup.position.set(0.8, 0, 0);
  group.add(daisGroup);

  // An open ring platform: the wet floor keeps reflecting straight through
  // the centre, so the sculpture is mirrored under itself.
  const outerMaterial = createObsidianMaterial();
  const outer = new THREE.Mesh(new THREE.RingGeometry(3.45, 4.62, 96, 1), outerMaterial);
  outer.rotation.x = -Math.PI / 2;
  outer.position.y = 0.012;
  daisGroup.add(outer);

  const lipMaterial = createObsidianMaterial();
  const lip = new THREE.Mesh(new THREE.CylinderGeometry(4.62, 4.72, 0.09, 96, 1, true), lipMaterial);
  lip.position.y = 0.045;
  daisGroup.add(lip);

  const ringTrimMaterial = createTrimMaterial();
  const ringOuter = new THREE.Mesh(new THREE.TorusGeometry(3.92, 0.016, 8, 180), ringTrimMaterial);
  ringOuter.rotation.x = Math.PI / 2;
  ringOuter.position.y = 0.266;
  daisGroup.add(ringOuter);

  const ringVioletMaterial = createVioletEmissive(0.5);
  const ringViolet = new THREE.Mesh(new THREE.TorusGeometry(3.42, 0.013, 6, 160), ringVioletMaterial);
  ringViolet.rotation.x = Math.PI / 2;
  ringViolet.position.y = 0.268;
  daisGroup.add(ringViolet);

  const ringInner = new THREE.Mesh(new THREE.TorusGeometry(2.2, 0.01, 6, 140), ringVioletMaterial);
  ringInner.rotation.x = Math.PI / 2;
  ringInner.position.y = 0.268;
  daisGroup.add(ringInner);

  // Radial tick marks around the rim.
  const tickGeometry = new THREE.BoxGeometry(0.28, 0.012, 0.028);
  const tickMaterial = createTrimMaterial();
  const ticks = new THREE.InstancedMesh(tickGeometry, tickMaterial, 36);
  const tickDummy = new THREE.Object3D();
  for (let i = 0; i < 36; i++) {
    const angle = (i / 36) * Math.PI * 2;
    tickDummy.position.set(Math.cos(angle) * 3.66, 0.27, Math.sin(angle) * 3.66);
    tickDummy.rotation.set(0, -angle, 0);
    tickDummy.updateMatrix();
    ticks.setMatrixAt(i, tickDummy.matrix);
  }
  ticks.instanceMatrix.needsUpdate = true;
  daisGroup.add(ticks);

  function update(t: number): void {
    // The dais rings breathe very slightly, so the floor never reads as a
    // static plate even when the camera is still.
    ringVioletMaterial.opacity = 0.42 + 0.1 * Math.sin(t * 0.4);
    sheenMaterial.opacity = 0.085 + 0.018 * Math.sin(t * 0.22);
  }

  return {
    group,
    update,
    setReflectionEnabled: (enabled: boolean) => {
      reflectionEnabled = enabled;
      reflector.visible = enabled;
      fallback.visible = !enabled;
    },
    dispose: () => {
      fallback.geometry.dispose();
      fallbackMaterial.dispose();
      reflector.dispose();
      dark.geometry.dispose();
      darkMaterial.dispose();
      sheen.geometry.dispose();
      sheenMaterial.dispose();
      sheenTexture.dispose();
      contactShadow.geometry.dispose();
      shadowMaterial.dispose();
      shadowTexture.dispose();
      group.traverse((obj) => {
        if (obj instanceof THREE.Mesh && obj !== fallback) {
          obj.geometry.dispose();
        }
      });
      outer.material.dispose();
      lipMaterial.dispose();
      pool.geometry.dispose();
      poolMaterial.dispose();
      poolTexture.dispose();
      ringTrimMaterial.dispose();
      ringVioletMaterial.dispose();
      tickMaterial.dispose();
    },
  };
}
