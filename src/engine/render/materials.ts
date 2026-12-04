/**
 * Materials for the invitation environment.
 *
 * The optical-glass shader adapts two licensed techniques:
 * - Pardesco `IridescentMaterial.js` (MIT, commit 7a5d340): Fresnel edge
 *   phase and a restrained view-dependent tint.
 * - The Substance `RefractionMaterial.js` (MIT, commit 501e050): a
 *   view-dependent refract() lookup. The original screen-space back-face pass
 *   is replaced by a bounded equirectangular lookup so Phase 01 never starts a
 *   second scene render for glass and never aliases a render target.
 */

import * as THREE from "three";

export const PALETTE = {
  void: 0x050506,
  obsidian: 0x151619,
  graphite: 0x34363b,
  mercury: 0x969aa3,
  ivory: 0xe7e5df,
  anomaly: 0xc4b7e8,
} as const;

export function createChromeMaterial(roughness = 0.09): THREE.MeshPhysicalMaterial {
  return new THREE.MeshPhysicalMaterial({
    color: 0xd0d4db,
    metalness: 1,
    roughness,
    envMapIntensity: 1.4,
    clearcoat: 0.35,
    clearcoatRoughness: 0.12,
  });
}

export function createObsidianMaterial(): THREE.MeshStandardMaterial {
  const material = new THREE.MeshStandardMaterial({
    color: 0x1c1e24,
    roughness: 0.58,
    metalness: 0.3,
    envMapIntensity: 0.5,
  });
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vStonePosition;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvStonePosition = (modelMatrix * vec4(transformed, 1.0)).xyz;");
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vStonePosition;")
      .replace("#include <color_fragment>", `#include <color_fragment>
        vec3 stone = vStonePosition;
        float striation = sin(stone.y * 9.0 + sin(stone.x * 1.7 + stone.z * 0.6) * 1.5);
        float fracture = sin(stone.x * 3.4 + stone.z * 5.7 + stone.y * 1.2);
        float grain = sin(stone.x * 51.0 + stone.z * 38.0) * sin(stone.y * 57.0 + stone.z * 42.0);
        float grainFilter = 1.0 - smoothstep(0.15, 1.0, length(fwidth(stone)) * 19.0);
        diffuseColor.rgb *= 0.88 + 0.09 * striation + 0.10 * fracture + 0.11 * grain * grainFilter;
      `);
  };
  return material;
}

export function createGraphiteMaterial(): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    color: 0x4a4e58,
    roughness: 0.42,
    metalness: 0.46,
    envMapIntensity: 0.75,
  });
}

export function createTrimMaterial(): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    color: 0xc2c7d0,
    roughness: 0.2,
    metalness: 0.95,
    envMapIntensity: 1.4,
  });
}

export function createVioletEmissive(opacity = 0.55): THREE.MeshBasicMaterial {
  return new THREE.MeshBasicMaterial({
    color: PALETTE.anomaly,
    transparent: true,
    opacity,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    toneMapped: false,
  });
}

export function createIvoryEmissive(opacity = 0.4): THREE.MeshBasicMaterial {
  return new THREE.MeshBasicMaterial({
    color: PALETTE.ivory,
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
    float fresnel = pow(1.0 - facing, 2.35);

    vec3 reflected = texture2D(uEnv, equirectUv(reflect(-V, N))).rgb;

    // Bounded refraction: three IOR samples give a restrained spectral edge
    // without any screen-space back-face render target.
    vec3 refracted = refract(-V, N, 1.0 / 1.47);
    float dispersion = 0.008 + 0.022 * fresnel;
    float r = texture2D(uEnv, equirectUv(normalize(refracted + N * dispersion))).r;
    float g = texture2D(uEnv, equirectUv(refracted)).g;
    float b = texture2D(uEnv, equirectUv(normalize(refracted - N * dispersion))).b;
    vec3 transmitted = vec3(r, g, b);

    vec3 tint = mix(uTintA, uTintB, smoothstep(0.25, 0.95, vCell));

    // A hard key glint keeps the facets reading as polished crystal rather
    // than frosted acrylic. Direction matches the scene key light.
    vec3 keyDir = normalize(vec3(0.32, 0.86, 0.4));
    float keyDiffuse = max(dot(N, keyDir), 0.0);
    float keySpec = pow(max(dot(reflect(-V, N), keyDir), 0.0), 42.0);

    // Slow optical phase, borrowed from Pardesco's iridescent Fresnel but
    // confined to the violet/mercury axis.
    float phase = fresnel * 2.2 + vCell * 1.4 + uTime * 0.018;
    vec3 spectral = 0.5 + 0.5 * cos(6.28318 * (phase + vec3(0.0, 0.12, 0.28)));
    vec3 optical = mix(tint, spectral * tint * 1.6, 0.22);

    // The glass is dark by design: it transmits little and mostly carries the
    // hall's bright openings as edge reflections, like the reference chrome.
    vec3 color = transmitted * 0.40;
    color += reflected * (0.30 + fresnel * 1.35);
    color += optical * fresnel * 0.6;
    color += tint * keyDiffuse * 0.12;
    color += vec3(1.0, 0.98, 0.94) * keySpec * 1.1;
    color += tint * 0.02;

    float alpha = uOpacity * (0.28 + fresnel * 0.62);

    gl_FragColor = vec4(color, alpha);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

export function createGlassMaterial(equirect: THREE.Texture, opacity = 1): THREE.ShaderMaterial {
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

export function createDustSprite(): THREE.Texture {
  const size = 64;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("2D canvas unavailable");
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  g.addColorStop(0, "rgba(255,255,255,1)");
  g.addColorStop(0.22, "rgba(255,255,255,0.75)");
  g.addColorStop(0.55, "rgba(255,255,255,0.12)");
  g.addColorStop(1, "rgba(255,255,255,0)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

export function createRadialTexture(
  inner = "rgba(255,255,255,1)",
  mid = "rgba(255,255,255,0.2)",
  outer = "rgba(255,255,255,0)",
): THREE.Texture {
  const size = 256;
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

const FACET_VERTEX = /* glsl */ `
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

const FACET_FRAGMENT = /* glsl */ `
  uniform sampler2D uEnv;
  uniform vec3 uTint;
  uniform vec3 uAnomaly;
  uniform vec3 uVioletPos;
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
    vec3 V = normalize(cameraPosition - vWorldPosition);
    if (dot(N, V) < 0.0) N = -N;

    // Mirror sample of the same cathedral the camera sees, at full
    // resolution: each facet reflects a different window, pier or dark void.
    // A small surface warp rolls the highlights across each hard facet.
    vec3 p = vWorldPosition;
    vec3 wave = sin(p.yzx * vec3(3.5, 2.6, 3.1) + p.zxy * 1.3);
    vec3 polished = normalize(N + (wave - N * dot(wave, N)) * 0.062);
    vec3 R = reflect(-V, polished);
    vec3 env = texture2D(uEnv, equirectUv(R)).rgb;

    // Crush the midtones of the reflected hall. Polished chrome is mostly
    // black with a few blown highlights; without this the panorama's grey
    // averages turn the metal into plastic.
    env = pow(max(env, vec3(0.0)), vec3(1.85)) * 2.1;

    float facing = clamp(dot(N, V), 0.0, 1.0);
    float fresnel = pow(1.0 - facing, 3.0);

    // Directional weight: facets turned from the key fall into near-black,
    // which is what gives the sculpture its hard light/dark read.
    vec3 keyDir = normalize(vec3(0.34, 0.9, 0.42));
    float keyFacing = max(dot(N, keyDir), 0.0);
    float shade = 0.28 + 0.72 * smoothstep(-0.15, 0.85, keyFacing);

    vec3 color = env * shade;
    color = mix(color, uTint, 0.035);

    // Hard key glint on the bevels.
    float keySpec = pow(max(dot(reflect(-V, N), keyDir), 0.0), 80.0);
    color += vec3(1.0, 0.98, 0.94) * keySpec * 2.4;

    // Violet light sitting inside the sculpture, evaluated as a real point
    // source so the facets that face it glow and the rest stay cold.
    vec3 toViolet = uVioletPos - vWorldPosition;
    float violetDist2 = dot(toViolet, toViolet);
    vec3 L = toViolet * inversesqrt(max(violetDist2, 1e-4));
    float violetDiffuse = max(dot(N, L), 0.0) * 1.5 / (1.0 + violetDist2 * 0.8);
    color += uAnomaly * violetDiffuse * 0.42;

    // Faint optical phase keeps the chrome from reading as flat steel.
    float phase = fresnel * 1.8 + vCell * 1.1 + uTime * 0.02;
    vec3 spectral = 0.5 + 0.5 * cos(6.28318 * (phase + vec3(0.0, 0.1, 0.24)));
    color += spectral * uAnomaly * fresnel * 0.1;

    // Grazing-angle rim: the bright edge that tells the eye this is a solid
    // polished surface and not a flat card.
    color += vec3(0.86, 0.88, 0.94) * pow(1.0 - facing, 5.0) * 0.7;

    gl_FragColor = vec4(color, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

export function createFacetChromeMaterial(equirect: THREE.Texture): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uEnv: { value: equirect },
      uTint: { value: new THREE.Color(0xd7dbe4) },
      uAnomaly: { value: new THREE.Color(0xc4b7e8) },
      uVioletPos: { value: new THREE.Vector3(1.6, 1.1, 1.4) },
      uTime: { value: 0 },
    },
    vertexShader: FACET_VERTEX,
    fragmentShader: FACET_FRAGMENT,
    side: THREE.DoubleSide,
    toneMapped: true,
  });
}
