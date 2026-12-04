import * as THREE from "three";
import { smooth } from "../BreachJourney";

const FRAGMENT = /* glsl */ `
  uniform sampler2D image;
  uniform float aspect;
  uniform float energy;
  uniform float progress;
  varying vec2 screenUV;

  vec2 rotate(vec2 point, float angle) {
    float c = cos(angle), s = sin(angle);
    return mat2(c, s, -s, c) * point;
  }

  vec2 screen(vec2 p) {
    return clamp(p / vec2(aspect, 1.0) + 0.5, vec2(0.002), vec2(0.998));
  }

  void main() {
    vec2 p = (screenUV - 0.5) * vec2(aspect, 1.0);
    float radius = length(p);
    float side = smoothstep(0.11, 0.69, radius);
    vec2 lens = rotate(p * (1.0 - 0.21 * energy * radius * radius),
      energy * (0.17 + radius * 0.32) * sin(progress * 8.0));
    float angle = atan(p.y, p.x + 0.00001);
    float sector = 0.78539816;
    float phase = progress * 3.2 + radius * 0.72;
    float fold = abs(mod(angle + phase + sector, sector * 2.0) - sector) - phase;
    vec2 mirror = vec2(cos(fold), sin(fold)) * radius * (0.84 + radius * 0.16);
    vec2 uv = screen(lens);
    vec2 fringe = p * (0.0095 * energy * (0.24 + side)) / vec2(aspect, 1.0);
    vec4 center = texture2D(image, uv);
    vec3 refracted = vec3(texture2D(image, uv + fringe).r, center.g, texture2D(image, uv - fringe).b);
    vec4 folded = texture2D(image, screen(mirror));
    float mirrorWeight = side * energy * 0.42;
    vec3 current = mix(refracted, folded.rgb, mirrorWeight);
    vec3 trail = texture2D(image, screen(lens * (0.91 - 0.07 * energy))).rgb;
    vec3 bloom = max(trail - vec3(0.25), vec3(0.0));
    current += bloom * vec3(0.58, 0.47, 0.76) * energy * 0.23;
    current *= 1.0 - 0.25 * energy * side;
    gl_FragColor = vec4(current, max(mix(center.a, folded.a, mirrorWeight), length(bloom) * energy * 0.15));
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

/** One off-screen scene render and one presentation quad on the existing renderer. */
export function createBreachOptics() {
  const target = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType });
  target.texture.name = "Breach optical input";
  const scene = new THREE.Scene();
  const camera = new THREE.Camera();
  const geometry = new THREE.PlaneGeometry(2, 2);
  const material = new THREE.ShaderMaterial({
    uniforms: {
      image: { value: target.texture }, aspect: { value: 1 }, energy: { value: 0 }, progress: { value: 0 },
    },
    vertexShader: `varying vec2 screenUV;
      void main() { screenUV = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`,
    fragmentShader: FRAGMENT,
    depthTest: false,
    depthWrite: false,
  });
  const screen = new THREE.Mesh(geometry, material);
  screen.frustumCulled = false;
  scene.add(screen);
  const size = new THREE.Vector2();

  return {
    prepare(renderer: THREE.WebGLRenderer, world: THREE.Scene, eye: THREE.PerspectiveCamera) {
      const canCompile = renderer.extensions.has("KHR_parallel_shader_compile");
      const halfFloat = renderer.extensions.has("EXT_color_buffer_float") || renderer.extensions.has("EXT_color_buffer_half_float");
      if (!canCompile || !halfFloat) return;
      const previousTarget = renderer.getRenderTarget();
      try {
        renderer.setRenderTarget(target);
        void renderer.compileAsync(world, eye).catch(() => undefined);
      } finally {
        renderer.setRenderTarget(previousTarget);
      }
      void renderer.compileAsync(scene, camera).catch(() => undefined);
    },
    render(renderer: THREE.WebGLRenderer, world: THREE.Scene, eye: THREE.PerspectiveCamera, p: number) {
      const energy = smooth(0.12, 0.61, p) * (1 - smooth(0.72, 0.94, p));
      const halfFloat = renderer.extensions.has("EXT_color_buffer_float") || renderer.extensions.has("EXT_color_buffer_half_float");
      if (energy < 0.008 || !halfFloat) {
        renderer.render(world, eye);
        return false;
      }
      renderer.getDrawingBufferSize(size);
      const bound = Math.min(1, 1120 / Math.max(size.x, size.y), 720 / Math.min(size.x, size.y));
      target.setSize(Math.max(1, Math.floor(size.x * bound)), Math.max(1, Math.floor(size.y * bound)));
      material.uniforms.aspect.value = eye.aspect;
      material.uniforms.energy.value = energy;
      material.uniforms.progress.value = p;
      const previousTarget = renderer.getRenderTarget();
      try {
        renderer.setRenderTarget(target);
        renderer.render(world, eye);
      } finally {
        renderer.setRenderTarget(previousTarget);
      }
      renderer.render(scene, camera);
      return true;
    },
    dispose() {
      target.dispose();
      material.dispose();
      geometry.dispose();
    },
  };
}
