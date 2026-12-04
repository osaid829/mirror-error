/**
 * Atmosphere: seeded dust, a cold backlight inside the arch, a narrow shaft
 * and a low floor haze. All animation is continuous and deterministic.
 */

import * as THREE from "three";
import { createRadialTexture } from "./materials";

export interface Atmosphere {
  group: THREE.Group;
  update: (time: number) => void;
  dispose: () => void;
}

const BEAM_VERTEX = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const BEAM_FRAGMENT = /* glsl */ `
  uniform float uTime;
  uniform float uIntensity;
  uniform float uWidth;
  varying vec2 vUv;

  void main() {
    float x = abs(vUv.x - 0.5) * 2.0;
    float beam = pow(max(0.0, 1.0 - x / uWidth), 3.4);
    float vertical = smoothstep(0.0, 0.44, vUv.y) * (1.0 - smoothstep(0.93, 1.0, vUv.y));
    float breathe = 0.94 + 0.06 * sin(uTime * 0.55 + vUv.y * 2.0);

    vec3 cold = mix(vec3(0.24, 0.25, 0.29), vec3(0.93, 0.92, 0.88), beam);
    float violet = pow(max(0.0, 1.0 - abs(vUv.x - 0.8) * 5.5), 2.0);
    cold += vec3(0.52, 0.45, 0.74) * violet * 0.22;

    float alpha = (0.04 + beam * 0.62) * vertical * breathe * uIntensity;
    gl_FragColor = vec4(cold, alpha);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

function beamMaterial(intensity: number, width: number): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uIntensity: { value: intensity },
      uWidth: { value: width },
    },
    vertexShader: BEAM_VERTEX,
    fragmentShader: BEAM_FRAGMENT,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    toneMapped: true,
  });
}

export function createAtmosphere(rng: () => number): Atmosphere {
  const group = new THREE.Group();
  group.name = "atmosphere";

  // ---------------------------------------------------------------------
  // Luminous opening behind the hall: the cold sky the architecture frames.
  // ---------------------------------------------------------------------
  const skyTexture = createSkyTexture();
  const skyMaterial = new THREE.MeshBasicMaterial({
    map: skyTexture,
    fog: false,
    toneMapped: false,
    depthWrite: true,
  });
  const sky = new THREE.Mesh(new THREE.PlaneGeometry(18.4, 40), skyMaterial);
  sky.position.set(0, 19.5, -44.5);
  sky.renderOrder = 0;
  group.add(sky);

  // Two smaller openings behind the flanking arches.
  for (const side of [-1, 1]) {
    const panel = new THREE.Mesh(
      new THREE.PlaneGeometry(5.6, 13.4),
      new THREE.MeshBasicMaterial({
        map: skyTexture,
        color: 0xcfd4e0,
        fog: false,
        toneMapped: false,
      }),
    );
    panel.position.set(side * 14.6, 6.4, -31.2);
    panel.renderOrder = 0;
    group.add(panel);
  }

  // A narrow shaft of light falling from the opening into the nave.
  const shaft = new THREE.Mesh(new THREE.PlaneGeometry(6.2, 25), beamMaterial(0.64, 0.68));
  shaft.position.set(0.55, 13, -8.2);
  shaft.renderOrder = 2;
  group.add(shaft);

  // ---------------------------------------------------------------------
  // Low haze over the processional floor.
  // ---------------------------------------------------------------------
  const hazeTexture = createRadialTexture(
    "rgba(210,213,222,0.55)",
    "rgba(150,154,168,0.12)",
    "rgba(90,92,104,0)",
  );
  const hazeMaterial = new THREE.MeshBasicMaterial({
    map: hazeTexture,
    color: 0x9fa3b0,
    transparent: true,
    opacity: 0.12,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    toneMapped: false,
  });
  const haze = new THREE.Mesh(new THREE.PlaneGeometry(34, 34), hazeMaterial);
  haze.rotation.x = -Math.PI / 2;
  haze.position.set(0, 0.045, -5);
  haze.renderOrder = 2;
  group.add(haze);

  // ---------------------------------------------------------------------
  // Dust — two densities, one draw call each.
  // ---------------------------------------------------------------------
  const dustCount = 620;
  const dustBase = new Float32Array(dustCount * 3);
  const dustPhase = new Float32Array(dustCount);
  const dustSpeed = new Float32Array(dustCount);
  const dustColors = new Float32Array(dustCount * 3);
  const dustPositions = new Float32Array(dustCount * 3);
  const ivory = new THREE.Color(0xd8d6cf);
  const anomaly = new THREE.Color(0xc4b7e8);

  for (let i = 0; i < dustCount; i++) {
    dustBase[i * 3] = -15 + rng() * 30;
    dustBase[i * 3 + 1] = 0.2 + rng() * 15;
    dustBase[i * 3 + 2] = -32 + rng() * 38;
    dustPhase[i] = rng() * Math.PI * 2;
    dustSpeed[i] = 0.3 + rng() * 0.9;
    const violet = rng() < 0.11;
    const c = violet ? anomaly : ivory;
    const brightness = 0.35 + rng() * 0.65;
    dustColors[i * 3] = c.r * brightness;
    dustColors[i * 3 + 1] = c.g * brightness;
    dustColors[i * 3 + 2] = c.b * brightness;
    dustPositions[i * 3] = dustBase[i * 3];
    dustPositions[i * 3 + 1] = dustBase[i * 3 + 1];
    dustPositions[i * 3 + 2] = dustBase[i * 3 + 2];
  }

  const dustGeometry = new THREE.BufferGeometry();
  dustGeometry.setAttribute("position", new THREE.BufferAttribute(dustPositions, 3));
  dustGeometry.setAttribute("color", new THREE.BufferAttribute(dustColors, 3));
  const dustSprite = createDustSpriteTexture();
  const dustMaterial = new THREE.PointsMaterial({
    size: 0.055,
    map: dustSprite,
    vertexColors: true,
    transparent: true,
    opacity: 0.58,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    sizeAttenuation: true,
    toneMapped: false,
  });
  const dust = new THREE.Points(dustGeometry, dustMaterial);
  dust.frustumCulled = false;
  dust.renderOrder = 7;
  group.add(dust);

  // Ground mist drifting through the columns.
  const mistTexture = createRadialTexture(
    "rgba(198,202,214,0.42)",
    "rgba(150,154,168,0.1)",
    "rgba(90,92,104,0)",
  );
  const mistMaterial = new THREE.MeshBasicMaterial({
    map: mistTexture,
    color: 0xb8bcc8,
    transparent: true,
    opacity: 0.16,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    toneMapped: false,
  });
  const mistPlanes: THREE.Mesh[] = [];

  // Camera-facing light blooms give the hall depth without post-processing.
  const glowTexture = createRadialTexture(
    "rgba(240,238,232,0.5)",
    "rgba(170,175,190,0.12)",
    "rgba(90,92,104,0)",
  );
  const glows: THREE.Sprite[] = [
    { x: 0, y: 10.5, z: -31, size: 27, color: 0xdcdde2, opacity: 0.3 },
    { x: -8.5, y: 7, z: -24, size: 15, color: 0xbfc4d4, opacity: 0.16 },
    { x: 7.5, y: 5.5, z: -18, size: 12, color: 0xc4b7e8, opacity: 0.14 },
  ].map((cfg) => {
    const material = new THREE.SpriteMaterial({
      map: glowTexture,
      color: cfg.color,
      transparent: true,
      opacity: cfg.opacity,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });
    const sprite = new THREE.Sprite(material);
    sprite.position.set(cfg.x, cfg.y, cfg.z);
    sprite.scale.setScalar(cfg.size);
    sprite.renderOrder = 2;
    group.add(sprite);
    return sprite;
  });
  for (let i = 0; i < 3; i++) {
    const mist = new THREE.Mesh(new THREE.PlaneGeometry(26 + i * 10, 15 + i * 4), mistMaterial);
    mist.position.set(i === 1 ? 5 : -4 + i * 3, 0.9 + i * 0.55, -13 - i * 8);
    mist.renderOrder = 3;
    group.add(mist);
    mistPlanes.push(mist);
  }

  function update(t: number): void {
    (shaft.material as THREE.ShaderMaterial).uniforms.uTime.value = t;
    mistMaterial.opacity = 0.16 + 0.027 * Math.sin(t * 0.08);
    mistPlanes.forEach((mist, i) => {
      mist.position.x = (i === 1 ? 5 : -4 + i * 3) + Math.sin(t * 0.035 + i * 1.7) * 2.4;
    });

    for (let i = 0; i < dustCount; i++) {
      const p = dustPhase[i];
      const s = dustSpeed[i];
      dustPositions[i * 3] =
        dustBase[i * 3] + Math.sin(t * 0.035 * s + p) * 0.5;
      dustPositions[i * 3 + 1] =
        dustBase[i * 3 + 1] + Math.sin(t * 0.028 * s + p * 1.6) * 0.34;
      dustPositions[i * 3 + 2] =
        dustBase[i * 3 + 2] + Math.cos(t * 0.031 * s + p) * 0.42;
    }
    (dustGeometry.getAttribute("position") as THREE.BufferAttribute).needsUpdate = true;
  }

  return {
    group,
    update,
    dispose: () => {
      shaft.geometry.dispose();
      (shaft.material as THREE.Material).dispose();
      haze.geometry.dispose();
      hazeMaterial.dispose();
      hazeTexture.dispose();
      sky.geometry.dispose();
      skyMaterial.dispose();
      skyTexture.dispose();
      for (const mist of mistPlanes) mist.geometry.dispose();
      mistMaterial.dispose();
      mistTexture.dispose();
      for (const glow of glows) (glow.material as THREE.Material).dispose();
      glowTexture.dispose();
      dustGeometry.dispose();
      dustMaterial.dispose();
      dustSprite.dispose();
    },
  };
}

/** A cold, structured cloud field: the light the hall is built around. */
function createSkyTexture(): THREE.Texture {
  const width = 1024;
  const height = 1024;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("2D canvas unavailable");

  const base = ctx.createLinearGradient(0, 0, 0, height);
  base.addColorStop(0.0, "#f6f7fa");
  base.addColorStop(0.28, "#dfe4ee");
  base.addColorStop(0.55, "#aeb6c6");
  base.addColorStop(0.8, "#767f92");
  base.addColorStop(1.0, "#3c424f");
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, width, height);

  // Layered cloud banks: bright crowns, cold grey undersides.
  let seed = 20261128;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296;
  };
  for (let i = 0; i < 130; i++) {
    const x = rand() * width;
    const y = rand() * height * 0.72;
    const r = 40 + rand() * 190;
    const bright = rand() > 0.42;
    const g = ctx.createRadialGradient(x, y - r * 0.25, 0, x, y, r);
    if (bright) {
      g.addColorStop(0, `rgba(255,255,255,${0.16 + rand() * 0.3})`);
      g.addColorStop(0.55, `rgba(232,236,244,${0.08 + rand() * 0.14})`);
    } else {
      g.addColorStop(0, `rgba(78,86,102,${0.1 + rand() * 0.18})`);
      g.addColorStop(0.6, `rgba(120,128,145,${0.06 + rand() * 0.1})`);
    }
    g.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.ellipse(x, y, r, r * (0.42 + rand() * 0.34), 0, 0, Math.PI * 2);
    ctx.fill();
  }

  // The sun, just above the arch crown.
  const sun = ctx.createRadialGradient(width * 0.5, height * 0.3, 0, width * 0.5, height * 0.3, width * 0.34);
  sun.addColorStop(0, "rgba(255,253,246,1)");
  sun.addColorStop(0.18, "rgba(255,250,236,0.72)");
  sun.addColorStop(0.55, "rgba(232,234,240,0.18)");
  sun.addColorStop(1, "rgba(210,214,224,0)");
  ctx.fillStyle = sun;
  ctx.fillRect(0, 0, width, height);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

/** Local sprite keeps the dust independent of the glass material module. */
function createDustSpriteTexture(): THREE.Texture {
  const size = 64;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("2D canvas unavailable");
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  g.addColorStop(0, "rgba(255,255,255,1)");
  g.addColorStop(0.25, "rgba(255,255,255,0.7)");
  g.addColorStop(0.6, "rgba(255,255,255,0.1)");
  g.addColorStop(1, "rgba(255,255,255,0)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}
