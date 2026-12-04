import * as THREE from "three";
import { smooth, type JourneyFrame } from "../BreachJourney";
import { createRadialTexture } from "./materials";
import { createGatePlacement, GATE_COUNT } from "../nexus/placement";
import { createNexusDecorations } from "../nexus/Decorations";
import { createGatewayGlyphs } from "../nexus/GatewayGlyphs";
import { GATES, type GateId } from "../nexus/registry";

export interface GateProjection {
  id: GateId;
  x: number;
  y: number;
  visible: boolean;
}

const lerp = THREE.MathUtils.lerp;

export function createBreachCamera() {
  // The increasing distance between knots supplies the acceleration. The last
  // knots compress again as the observer starts to resolve the doorways.
  const path = new THREE.CatmullRomCurve3([
    [0.78, 4.44, 7.1], [0.74, 4.61, 2.8], [0.25, 4.79, -3],
    [-0.95, 6.05, -11], [1.45, 4.8, -25], [-2.15, 7.1, -47],
    [0.85, 5.9, -72], [0.26, 5.35, -89], [0, 5.5, -94],
  ].map(([x, y, z]) => new THREE.Vector3(x, y, z)), false, "catmullrom", 0.46);
  const aim = new THREE.CatmullRomCurve3([
    [0.78, 4.47, -2.9], [0.45, 4.73, -7.2], [-0.53, 5.9, -13],
    [0.49, 5.1, -23], [0.15, 6.6, -42], [-0.65, 6.4, -65],
    [0.31, 5.4, -90], [0.1, 5.3, -115], [0, 5.35, -125],
  ].map(([x, y, z]) => new THREE.Vector3(x, y, z)), false, "catmullrom", 0.46);
  const look = new THREE.Vector3();

  return (camera: THREE.PerspectiveCamera, frame: JourneyFrame, time: number, pointer: THREE.Vector2, exploration: THREE.Vector3) => {
    const p = frame.reduced ? 1 : frame.progress;
    const arrival = smooth(0.78, 1, p);
    const intensity = smooth(0.15, 0.57, p) * (1 - smooth(0.67, 0.94, p));
    const drift = frame.reduced ? 0 : arrival;
    path.getPoint(p, camera.position);
    aim.getPoint(p, look);
    camera.position.x += drift * (pointer.x * 0.56 + Math.sin(time * 0.23) * 0.12);
    camera.position.x += arrival * exploration.x * 0.6;
    camera.position.y += arrival * exploration.y * 0.42;
    camera.position.z -= arrival * exploration.z;
    camera.position.y += drift * Math.sin(time * 0.31) * 0.105;
    look.x += drift * pointer.x * 1.8 + arrival * exploration.x;
    look.y -= drift * pointer.y * 1.25;
    look.y += arrival * exploration.y;
    camera.lookAt(look);
    camera.rotateZ(intensity * (0.38 * Math.sin(p * 15.4) + 0.105 * Math.sin(p * 34)));
    const narrow = camera.aspect < 0.82;
    camera.fov = 50 + 20 * intensity + arrival * (narrow ? 17 : 4);
    camera.updateProjectionMatrix();
  };
}

const MERCURY_VERTEX = /* glsl */ `
  varying vec2 paneUv;
  varying vec3 worldPos;
  varying vec3 worldNormal;
  varying vec3 alloy;

  void main() {
    vec4 point = modelMatrix * instanceMatrix * vec4(position, 1.0);
    paneUv = uv;
    worldPos = point.xyz;
    worldNormal = normalize(mat3(modelMatrix * instanceMatrix) * normal);
    alloy = instanceColor;
    gl_Position = projectionMatrix * viewMatrix * point;
  }
`;

const MERCURY_FRAGMENT = /* glsl */ `
  uniform sampler2D panorama;
  uniform float energy;
  uniform float visibility;
  uniform float doorway;
  uniform float clock;
  varying vec2 paneUv;
  varying vec3 worldPos;
  varying vec3 worldNormal;
  varying vec3 alloy;

  void main() {
    vec3 normal = normalize(worldNormal) * (gl_FrontFacing ? 1.0 : -1.0);
    vec3 eye = worldPos - cameraPosition;
    float distance = length(eye);
    vec3 incident = eye / max(distance, 0.001);
    vec3 mirror = reflect(incident, normal);
    vec2 uv = vec2(atan(mirror.z, mirror.x) * 0.15915494 + 0.5,
      asin(clamp(mirror.y, -1.0, 1.0)) * 0.31830989 + 0.5);
    vec3 reflected = texture2D(panorama, uv).rgb;
    float edge = min(min(paneUv.x, 1.0 - paneUv.x), min(paneUv.y, 1.0 - paneUv.y));
    float bevel = 1.0 - smoothstep(0.003, 0.048, edge);
    float rim = pow(1.0 - abs(dot(normal, incident)), 2.7);
    float faceLight = pow(max(0.0, dot(normal, normalize(vec3(-0.4, 0.8, 0.28)))), 3.0);
    float pulse = 0.65 + 0.35 * sin(worldPos.z * 0.24 + worldPos.x * 0.63 - clock * 3.0);
    vec3 violet = vec3(0.55, 0.34, 1.0);
    vec3 metal = alloy * (0.023 + 0.068 * faceLight + reflected * (0.75 + 0.3 * energy));
    metal += bevel * (alloy * (0.11 + 0.23 * faceLight) + violet * energy * pulse * 0.72);
    metal += violet * energy * pow(pulse, 5.0) * (0.15 * reflected.r + 0.18 * faceLight);
    metal += violet * rim * (0.03 + energy * 0.20);
    vec3 obsidian = alloy * (0.018 + reflected * 0.18 + 0.08 * faceLight);
    obsidian += bevel * mix(vec3(0.38, 0.38, 0.44), violet, rim) * (0.49 + rim * 0.35);
    float fog = exp(-distance * mix(0.016, 0.022, doorway));
    gl_FragColor = vec4(mix(metal, obsidian, doorway) * fog * visibility, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

function mercury(panorama: THREE.Texture) {
  return new THREE.ShaderMaterial({
    uniforms: {
      panorama: { value: panorama }, energy: { value: 0 }, visibility: { value: 0 },
      doorway: { value: 0 }, clock: { value: 0 },
    },
    vertexShader: MERCURY_VERTEX,
    fragmentShader: MERCURY_FRAGMENT,
  });
}

export const NEXUS_DOOR_COUNT = GATE_COUNT;

export function createBreachSpace(panorama: THREE.Texture, random: () => number, seed: string) {
  const layout = createGatePlacement(seed);
  let lastAspect = 16 / 9;
  let doors = layout(lastAspect);
  const group = new THREE.Group();
  group.name = "Breach and floorless Nexus";
  group.visible = false;
  const decorations = createNexusDecorations(seed);
  group.add(decorations.group);
  const glyphs = createGatewayGlyphs();
  group.add(glyphs.mesh);
  const strengths = new Float32Array(GATE_COUNT);
  const motionTime = new Float64Array(GATE_COUNT);
  let wasNexus = false;
  let nexusAge = 0;
  const transforms = GATES.map(() => new THREE.Matrix4());
  const projections: GateProjection[] = GATES.map(({ id }) => ({ id, x: 0, y: 0, visible: false }));
  const world = new THREE.Vector3();
  const local = new THREE.Vector3();
  const inverse = new THREE.Matrix4();
  const pointer = new THREE.Vector2();
  const plane = new THREE.Plane(new THREE.Vector3(0, 0, 1), -0.42);
  const ray = new THREE.Ray();
  const raycaster = new THREE.Raycaster();
  const box = new THREE.BoxGeometry();
  const paneMaterial = mercury(panorama);
  const doorMaterial = mercury(panorama);
  const seamMaterial = new THREE.MeshBasicMaterial({ toneMapped: false, transparent: true, opacity: 0, depthWrite: false, fog: false });
  const tint = new THREE.Color();
  const dummy = new THREE.Object3D();
  const frame = new THREE.Object3D();
  const matrix = new THREE.Matrix4();

  // Four irregularly sized wings per fold. Vertical surfaces, lintels and thin
  // seams stay related to one another as each assembly folds on a different axis.
  const bays = Array.from({ length: 16 }, (_, index) => ({
    z: 1 - index * 5.75 + (index > 0 ? (random() - 0.5) * 2.7 : 0),
    angle: (random() - 0.5) * 0.89 + Math.sin(index * 1.9) * 0.18,
    radius: 3.3 + random() * 1.8 + index * 0.095,
    x: Math.sin(index * 1.13) * Math.min(2, index * 0.25),
    y: 4.8 + Math.sin(index * 0.77) * 1.2,
    phase: random() * 6.28,
  }));
  const panels = bays.flatMap(() => Array.from({ length: 20 }, (_, index) => {
    const side = Math.floor(index / 5);
    const row = index % 5 - 2;
    return { side, row, span: 0.8 + random() * 1.9, depth: 0.9 + random() * 2.8,
      tilt: (random() - 0.5) * 0.8, inset: (random() - 0.5) * 1.75, silver: 0.28 + random() * 0.64 };
  }));
  const panes = new THREE.InstancedMesh(box, paneMaterial, panels.length);
  panes.name = "Folded architectural plates";
  panes.frustumCulled = false;
  panes.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  panels.forEach((panel, i) => panes.setColorAt(i, tint.setRGB(panel.silver * 0.82, panel.silver * 0.8, panel.silver)));
  group.add(panes);

  const gateBars = new THREE.InstancedMesh(box, doorMaterial, GATE_COUNT * 8);
  const seams = new THREE.InstancedMesh(box, seamMaterial, GATE_COUNT * 3);
  gateBars.name = "Eleven forming obsidian gateways";
  seams.name = "Recessed gateway seam light";
  for (const mesh of [gateBars, seams]) {
    mesh.frustumCulled = false;
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    group.add(mesh);
  }
  for (let i = 0; i < GATE_COUNT; i++) {
    const lilac = i === 2 || (i % 3 === 1 && i !== 4);
    for (let j = 0; j < 8; j++) gateBars.setColorAt(i * 8 + j, tint.set(j < 4 ? 0x777486 : 0xa6a0b5));
    for (let j = 0; j < 3; j++) seams.setColorAt(i * 3 + j, tint.set(lilac ? 0xb59cef : 0xd2c9cf));
  }

  const halo = createRadialTexture("rgba(229,215,255,0.95)", "rgba(151,117,220,0.37)", "rgba(70,53,110,0)");
  const flareMaterial = new THREE.SpriteMaterial({ map: halo, color: 0xa779ef, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending, toneMapped: false, fog: false });
  const flare = new THREE.Sprite(flareMaterial);
  flare.name = "Breach convergence light";
  group.add(flare);
  const nucleusMaterial = flareMaterial.clone();
  nucleusMaterial.color.set(0xe4d3ff);
  const nucleus = new THREE.Sprite(nucleusMaterial);
  group.add(nucleus);
  const haze = [
    [-10, 9, -153, 40, 27, 0x866bad], [13, -3, -173, 51, 36, 0x766aa3],
    [3.1, 8.8, -134, 19, 25, 0x8a74bc], [-4, -7, -135, 29, 15, 0x6f638e],
  ].map(([x, y, z, w, h, color]) => {
    const material = new THREE.SpriteMaterial({ map: halo, color, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false, fog: false });
    const sprite = new THREE.Sprite(material);
    sprite.position.set(x, y, z);
    sprite.scale.set(w, h, 1);
    group.add(sprite);
    return sprite;
  });

  function updatePanels(p: number, time: number, compact: boolean): void {
    const fracture = smooth(0.16, 0.52, p);
    const formation = smooth(0.72, 0.96, p);
    const fade = smooth(0.015, 0.18, p) * (1 - smooth(0.79, 0.965, p));
    panes.visible = fade > 0.002;
    if (!panes.visible) return;
    paneMaterial.uniforms.visibility.value = fade;
    paneMaterial.uniforms.energy.value = fracture * (1 - formation);
    paneMaterial.uniforms.clock.value = time;
    // Reduced quality retains the silhouette with three plates per wing.
    let cursor = 0;
    panels.forEach((panel, index) => {
      if (compact && Math.abs(panel.row) === 2) return;
      if (compact) panes.setColorAt(cursor, tint.setRGB(panel.silver * 0.82, panel.silver * 0.8, panel.silver));
      const bay = bays[Math.floor(index / 20)];
      const beat = p * 7.6 + bay.phase;
      const hinge = panel.side * Math.PI * 0.5 + bay.angle + fracture * 0.77 * Math.sin(beat);
      const radius = bay.radius + panel.inset + fracture * Math.sin(beat + panel.side) * 1.05 + formation * 4;
      const tangent = panel.row * (1.05 + bay.radius * 0.13);
      dummy.position.set(bay.x + Math.cos(hinge) * radius - Math.sin(hinge) * tangent,
        bay.y + Math.sin(hinge) * radius + Math.cos(hinge) * tangent,
        bay.z + panel.inset + fracture * Math.cos(beat * 1.3 + panel.row) * 1.4);
      dummy.rotation.set(fracture * panel.tilt * Math.sin(beat), fracture * (0.35 + panel.tilt) * Math.cos(beat + panel.row), hinge);
      dummy.scale.set(0.1 + (panel.row === 0 ? 0.28 : 0), panel.span, panel.depth * (1 + fracture * 0.62));
      dummy.updateMatrix();
      panes.setMatrixAt(cursor++, dummy.matrix);
    });
    panes.count = cursor;
    panes.instanceMatrix.needsUpdate = true;
    if (compact && panes.instanceColor) panes.instanceColor.needsUpdate = true;
  }

  function updateGates(p: number, time: number, aspect: number, still: boolean, focus: GateId | null, delta: number, selected: GateId | null, motionScale: number): void {
    const gather = smooth(0.66, 0.998, p);
    const appearance = smooth(0.68, 0.985, p);
    const detail = smooth(0.82, 0.995, p);
    gateBars.visible = appearance > 0.002;
    seams.visible = detail > 0.005;
    glyphs.begin(p);
    if (!gateBars.visible) return;
    doorMaterial.uniforms.doorway.value = gather;
    doorMaterial.uniforms.visibility.value = appearance;
    doorMaterial.uniforms.energy.value = (1 - gather) * 1.1;
    doorMaterial.uniforms.clock.value = time;
    seamMaterial.opacity = detail * 0.97;
    if (lastAspect !== aspect && !selected) {
      lastAspect = aspect;
      doors = layout(aspect);
    }
    const nexus = p === 1;
    nexusAge = nexus ? nexusAge + delta : 0;
    const lift = 1 + 0.42 * smooth(0, 0.8, nexusAge);
    doors.forEach((door, i) => {
      const [x, y, z, w, h, yaw, tilt] = door.anchor;
      const fragment = 1 - gather;
      const step = i * 2.39996;
      const held = nexus && wasNexus && !still && GATES[i].id === (selected ?? focus);
      if (!nexus || !wasNexus) motionTime[i] = time;
      else if (!still && !held) motionTime[i] += delta * motionScale * 1.65;
      const hover = (nexus ? motionTime[i] : time) * door.speed + door.phase;
      const boost = THREE.MathUtils.damp(strengths[i], focus === GATES[i].id ? 1 : 0, 8.5, delta);
      strengths[i] = boost;
      const amplitude = still ? 0 : detail * door.translation * (nexus ? lift : 1 - boost * 0.75);
      const spin = still ? 0 : detail * door.rotation * (nexus ? 1 : 1 - boost * 0.75);
      if (held) {
        frame.matrix.copy(transforms[i]);
      } else {
        frame.position.set(x + Math.sin(step) * fragment * 8 + Math.sin(hover * 0.7) * amplitude,
          y + Math.cos(step) * fragment * 6 + Math.sin(hover) * amplitude,
          z + fragment * (21 + i * 2) + Math.cos(hover * 0.5) * amplitude);
        frame.rotation.set(fragment * Math.sin(step) * 1.65 + Math.sin(hover * 0.6) * spin,
          yaw + fragment * Math.cos(step) * 1.33 + Math.cos(hover * 0.5) * spin,
          tilt + fragment * Math.sin(step + 1) * 1.9 + Math.sin(hover * 0.4) * spin);
        frame.updateMatrix();
      }
      transforms[i].copy(frame.matrix);
      glyphs.put(i, frame.matrix, w, h, boost);
      for (let j = 0; j < 8; j++) {
        const side = j % 4;
        const trim = j >= 4;
        const vertical = side < 2;
        const sign = side % 2 ? 1 : -1;
        const border = trim ? 0.065 : w * 0.12;
        const offset = trim ? -w * 0.079 : 0;
        dummy.position.set(vertical ? sign * (w * 0.5 + offset) : 0,
          vertical ? 0 : sign * (h * 0.5 + offset), trim ? 0.24 : 0);
        dummy.position.z += fragment * Math.sin(step + side * 3.1) * (trim ? 3 : 6.4);
        dummy.rotation.set(fragment * Math.sin(step + side) * 0.8, 0, fragment * Math.cos(step - side) * 1.2);
        dummy.scale.set(vertical ? border : w + (trim ? -0.18 : border), vertical ? h : border, trim ? 0.16 : lerp(1.6, 0.54, gather));
        dummy.updateMatrix();
        gateBars.setMatrixAt(i * 8 + j, matrix.multiplyMatrices(frame.matrix, dummy.matrix));
      }
      for (let j = 0; j < 3; j++) {
        const vertical = j < 2;
        dummy.position.set(vertical ? (j ? 1 : -1) * (w * 0.5 - w * 0.104) : 0, vertical ? 0 : h * 0.5 - w * 0.105, 0.42);
        dummy.rotation.set(0, 0, 0);
        const thickness = 0.054 + 0.065 * boost;
        dummy.scale.set(vertical ? thickness : w * 0.79, vertical ? h - w * 0.21 : thickness, 0.024);
        tint.set(i === 4 || i % 3 === 1 ? 0xc4b7e8 : 0xe7e5df).multiplyScalar(0.70 + boost * 0.44);
        seams.setColorAt(i * 3 + j, tint);
        dummy.updateMatrix();
        seams.setMatrixAt(i * 3 + j, matrix.multiplyMatrices(frame.matrix, dummy.matrix));
      }
    });
    wasNexus = nexus;
    gateBars.instanceMatrix.needsUpdate = true;
    seams.instanceMatrix.needsUpdate = true;
    if (seams.instanceColor) seams.instanceColor.needsUpdate = true;
    glyphs.end();
  }

  return {
    group,
    update(p: number, time: number, aspect: number, compact: boolean, still: boolean, focus: GateId | null, delta: number, selected: GateId | null = null, motionScale = 1) {
      updatePanels(p, time, compact);
      updateGates(p, time, aspect, still, focus, delta, selected, motionScale);
      decorations.update(p);
      const flarePower = smooth(0.05, 0.52, p) * (1 - smooth(0.65, 0.91, p));
      flare.visible = flarePower > 0.004;
      nucleus.visible = flare.visible;
      flareMaterial.opacity = flarePower * 0.47;
      nucleusMaterial.opacity = flarePower * 0.62;
      flare.position.set(0.35, 5.7, -21 - 82 * p);
      nucleus.position.copy(flare.position);
      flare.scale.setScalar(11 + 23 * flarePower);
      nucleus.scale.setScalar(2 + 5.2 * flarePower);
      const lift = smooth(0.74, 0.995, p);
      haze.forEach((sprite, i) => {
        sprite.visible = lift > 0.003;
        sprite.material.opacity = lift * (i === 2 ? 0.34 : 0.45);
      });
    },
    project(camera: THREE.PerspectiveCamera) {
      camera.updateMatrixWorld();
      projections.forEach((mark, index) => {
        const height = doors[index].anchor[4];
        world.set(0, -height * 0.54, 0.55).applyMatrix4(transforms[index]).project(camera);
        mark.visible = Math.abs(world.x) < 0.96 && Math.abs(world.y) < 0.93 && world.z < 1;
        mark.x = (world.x + 1) / 2;
        mark.y = (1 - world.y) / 2;
      });
      return projections;
    },
    pick(camera: THREE.PerspectiveCamera, x: number, y: number, pixelHeight: number): GateId | null {
      pointer.set(x, y);
      raycaster.setFromCamera(pointer, camera);
      let nearest = Infinity;
      let selected: GateId | null = null;
      doors.forEach(({ anchor }, index) => {
        inverse.copy(transforms[index]).invert();
        ray.copy(raycaster.ray).applyMatrix4(inverse);
        if (!ray.intersectPlane(plane, local)) return;
        world.copy(local).applyMatrix4(transforms[index]);
        const distance = camera.position.distanceTo(world);
        const minimum = distance * Math.tan(camera.fov * Math.PI / 360) * 44 / pixelHeight;
        if (distance < nearest && Math.abs(local.x) <= Math.max(anchor[3] * 0.51, minimum) &&
          Math.abs(local.y) <= Math.max(anchor[4] * 0.51, minimum)) {
          nearest = distance;
          selected = GATES[index].id;
        }
      });
      return selected;
    },
    gateMatrix(id: GateId): THREE.Matrix4 | undefined {
      return transforms[GATES.findIndex(gate => gate.id === id)];
    },
    dispose() {
      glyphs.dispose();
      decorations.dispose();
      panes.dispose();
      gateBars.dispose();
      seams.dispose();
      box.dispose();
      paneMaterial.dispose();
      doorMaterial.dispose();
      seamMaterial.dispose();
      flareMaterial.dispose();
      nucleusMaterial.dispose();
      haze.forEach((sprite) => sprite.material.dispose());
      halo.dispose();
    },
  };
}
