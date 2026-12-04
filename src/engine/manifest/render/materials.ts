/**
 * Metaphysical Brutalism materials for MANIFEST.
 *
 * Adapted from MIRROR / ERROR `app/src/engine/render/materials.ts`.
 * Optical glass incorporates MIT-licensed Fresnel phase and bounded equirectangular
 * refraction techniques documented from Pardesco (`IridescentMaterial.js`, MIT) and
 * The Substance (`RefractionMaterial.js`, MIT).
 */

import * as THREE from "three";
import type { MaterialPreset } from "../spec/manifestSpec";

export const PALETTE = {
  void: 0x050506,
  obsidian: 0x151619,
  graphite: 0x34363b,
  mercury: 0x969aa3,
  ivory: 0xe7e5df,
  anomaly: 0xc4b7e8,
} as const;

export function createMercuryMaterial(): THREE.MeshPhysicalMaterial {
  return new THREE.MeshPhysicalMaterial({
    color: 0xd0d4db,
    metalness: 0.96,
    roughness: 0.11,
    envMapIntensity: 1.5,
    clearcoat: 0.45,
    clearcoatRoughness: 0.12,
    side: THREE.DoubleSide,
  });
}

export function createObsidianMaterial(): THREE.MeshStandardMaterial {
  const material = new THREE.MeshStandardMaterial({
    color: 0x1e2028,
    roughness: 0.34,
    metalness: 0.62,
    envMapIntensity: 1.15,
    side: THREE.DoubleSide,
  });
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vStonePosition;")
      .replace(
        "#include <begin_vertex>",
        "#include <begin_vertex>\nvStonePosition = (modelMatrix * vec4(transformed, 1.0)).xyz;",
      );
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vStonePosition;")
      .replace(
        "#include <color_fragment>",
        `#include <color_fragment>
        vec3 stone = vStonePosition;
        float striation = sin(stone.y * 9.0 + sin(stone.x * 1.7 + stone.z * 0.6) * 1.5);
        float fracture = sin(stone.x * 3.4 + stone.z * 5.7 + stone.y * 1.2);
        diffuseColor.rgb *= 0.90 + 0.09 * striation + 0.08 * fracture;
      `,
      );
  };
  return material;
}

export function createTrimMaterial(): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    color: 0xc2c7d0,
    roughness: 0.2,
    metalness: 0.95,
    envMapIntensity: 1.4,
  });
}

export function createVioletEmissive(opacity = 0.5): THREE.MeshBasicMaterial {
  return new THREE.MeshBasicMaterial({
    color: PALETTE.anomaly,
    transparent: true,
    opacity,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    toneMapped: false,
  });
}

const GLASS_VERTEX = /* glsl */ `
  attribute float aCell;
  varying vec3 vWorldPosition;
  varying vec3 vWorldNormal;
  varying float vCell;

  void main() {
    vec4 worldPosition = modelMatrix * vec4(position, 1.0);
    vWorldPosition = worldPosition.xyz;
    vWorldNormal = normalize(mat3(modelMatrix) * normal);
    vCell = aCell;
    gl_Position = projectionMatrix * viewMatrix * worldPosition;
  }
`;

const GLASS_FRAGMENT = /* glsl */ `
  uniform sampler2D uEnv;
  uniform vec3 uTintA;
  uniform vec3 uTintB;
  uniform float uOpacity;
  uniform float uTime;

  varying vec3 vWorldPosition;
  varying vec3 vWorldNormal;
  varying float vCell;

  const float PI = 3.141592653589793;

  vec2 equirectUv(vec3 direction) {
    vec3 d = normalize(direction);
    return vec2(
      atan(d.z, d.x) / (2.0 * PI) + 0.5,
      asin(clamp(d.y, -1.0, 1.0)) / PI + 0.5
    );
  }

  void main() {
    vec3 N = normalize(vWorldNormal);
    if (!gl_FrontFacing) N = -N;
    vec3 V = normalize(cameraPosition - vWorldPosition);

    float facing = clamp(dot(N, V), 0.0, 1.0);
    float fresnel = pow(1.0 - facing, 2.25);

    vec3 reflected = texture2D(uEnv, equirectUv(reflect(-V, N))).rgb;
    vec3 refracted = refract(-V, N, 1.0 / 1.47);
    float dispersion = 0.008 + 0.022 * fresnel;
    float r = texture2D(uEnv, equirectUv(normalize(refracted + N * dispersion))).r;
    float g = texture2D(uEnv, equirectUv(refracted)).g;
    float b = texture2D(uEnv, equirectUv(normalize(refracted - N * dispersion))).b;
    vec3 transmitted = vec3(r, g, b);

    vec3 tint = mix(uTintA, uTintB, smoothstep(0.2, 0.95, vCell));
    vec3 keyDir = normalize(vec3(0.32, 0.86, 0.4));
    float keyDiffuse = max(dot(N, keyDir), 0.0);
    float keySpec = pow(max(dot(reflect(-V, N), keyDir), 0.0), 42.0);

    float phase = fresnel * 2.2 + vCell * 1.4 + uTime * 0.04;
    vec3 spectral = 0.5 + 0.5 * cos(6.28318 * (phase + vec3(0.0, 0.12, 0.28)));
    vec3 optical = mix(tint, spectral * tint * 1.6, 0.24);

    vec3 color = transmitted * 0.42;
    color += reflected * (0.36 + fresnel * 1.35);
    color += optical * fresnel * 0.65;
    color += tint * keyDiffuse * 0.14;
    color += vec3(1.0, 0.98, 0.94) * keySpec * 1.15;
    color += tint * 0.03;

    float alpha = uOpacity * (0.38 + fresnel * 0.56);
    gl_FragColor = vec4(color, alpha);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

export function createGlassMaterial(equirect: THREE.Texture, opacity = 0.92): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uEnv: { value: equirect },
      uTintA: { value: new THREE.Color(0x9aa1b0) },
      uTintB: { value: new THREE.Color(PALETTE.anomaly) },
      uOpacity: { value: opacity },
      uTime: { value: 0 },
    },
    vertexShader: GLASS_VERTEX,
    fragmentShader: GLASS_FRAGMENT,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.NormalBlending,
    toneMapped: true,
  });
}

export function createRadialTexture(
  inner = "rgba(255,255,255,1)",
  mid = "rgba(255,255,255,0.2)",
  outer = "rgba(255,255,255,0)",
): THREE.Texture {
  const size = 128;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("2D canvas unavailable");
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  g.addColorStop(0, inner);
  g.addColorStop(0.42, mid);
  g.addColorStop(1, outer);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

export function createSculptureMaterial(
  preset: MaterialPreset,
  equirect: THREE.Texture,
): THREE.Material {
  switch (preset) {
    case "mercury":
      return createMercuryMaterial();
    case "obsidian":
      return createObsidianMaterial();
    case "glass":
      return createGlassMaterial(equirect);
    case "anomaly-wire":
      return new THREE.MeshStandardMaterial({
        color: 0x161420,
        emissive: 0x3b2f59,
        emissiveIntensity: 0.45,
        roughness: 0.35,
        metalness: 0.7,
        transparent: true,
        opacity: 0.58,
        side: THREE.DoubleSide,
      });
  }
}
