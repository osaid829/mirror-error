import * as THREE from "three";
import { smooth } from "../BreachJourney";
import { createRng, hashSeed } from "../math/seeded";
import type { Gate } from "../nexus/registry";
import { createArchitectureLayers } from "./architecture";
import { WORLD_IDENTITIES } from "./identity";
import type { VisualCue, VisualQuality } from "./cinematic/effect";

const veilVertex = /* glsl */ `
  varying vec2 positionOnVeil;
  void main(){
    positionOnVeil = uv * 2.0 - 1.0;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const veilFragment = /* glsl */ `
  uniform vec3 primary;
  uniform vec3 secondary;
  uniform float time;
  uniform float strata;
  varying vec2 positionOnVeil;
  void main(){
    vec2 p = positionOnVeil;
    float flow = p.y + sin(p.x * 4.8 + time * .09) * .16;
    float band = exp(-abs(flow + p.x * .22) * 4.4);
    float counterband = exp(-abs(p.y - p.x * .54) * 6.2);
    float horizon = exp(-length(p * vec2(1.15, 1.8)) * 2.6);
    float folds = pow(.5 + .5 * sin(p.x * 17.0 + p.y * 26.0 + cos(p.y * 12.0) + time * .10), 3.0);
    float taper = 1.0 - smoothstep(.58, 1.0, length(p));
    vec3 color = primary * (band * .50 + horizon * .6) + secondary * counterband * (.25 + strata * folds * .42);
    gl_FragColor = vec4(color, taper * (.15 + horizon * .58));
    #include <colorspace_fragment>
  }
`;

export function createImmersionWorld(gate: Gate, seed: string, aspect: number) {
  const identity = WORLD_IDENTITIES[gate.id];
  const random = createRng(hashSeed(`${seed}:world:${gate.id}`));
  const group = new THREE.Group();
  group.name = `${gate.id} immersive environment / ${gate.template}`;
  const resources = new Set<{ dispose(): void }>();
  const own = <T extends { dispose(): void }>(resource: T) => {
    resources.add(resource);
    return resource;
  };
  const layers = ["Near", "Middle", "Distant"].map(name => {
    const layer = new THREE.Group();
    layer.name = `${name} spatial layer`;
    group.add(layer);
    return layer;
  });
  const [near, middle, distant] = layers;
  const animateArchitecture = createArchitectureLayers(layers, identity, random, own);

  const background = new THREE.Color(identity.backdrop).multiplyScalar(gate.id === "G01" || gate.id === "G04" ? .24 : .65);
  const flagship = gate.id === "G04" || gate.id === "G05" || gate.id === "G10" || gate.id === "G11";
  const fog = new THREE.FogExp2(background, flagship ? .018 : .026);
  const key = new THREE.PointLight(identity.accent, 46, 26, 2);
  key.position.set(5, 2.4, 1);
  const fill = new THREE.PointLight(identity.secondary, 27, 26, 2);
  fill.position.set(-6, -1, -4);
  middle.add(key, fill);
  if (flagship) {
    const raking = new THREE.DirectionalLight(0xe6e9f0, .9);
    raking.position.set(7, 9, 4);
    middle.add(raking);
  }

  const glaze = own(new THREE.ShaderMaterial({
    vertexShader: veilVertex, fragmentShader: veilFragment,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    uniforms: {
      primary: { value: new THREE.Color(identity.secondary).multiplyScalar(.14) },
      secondary: { value: new THREE.Color(identity.accent).multiplyScalar(.11) },
      time: { value: 0 },
      strata: { value: gate.template === "S" ? .15 : .83 },
    },
  }));
  const atmosphere = new THREE.Mesh(own(new THREE.PlaneGeometry(112, 65)), glaze);
  atmosphere.name = "Spectral depth haze";
  atmosphere.position.set(0, .5, -62);
  distant.add(atmosphere);

  const motif = createMotif(identity, own);
  middle.add(motif);
  const dust = new Float32Array(160 * 3);
  for (let i = 0; i < dust.length; i += 3) {
    dust[i] = (random() - .5) * 85;
    dust[i + 1] = (random() - .5) * 30;
    dust[i + 2] = -8 - random() * 70;
  }
  const particles = new THREE.Points(own(new THREE.BufferGeometry().setAttribute("position", new THREE.BufferAttribute(dust, 3))),
    own(new THREE.PointsMaterial({ color: identity.accent, size: .065, transparent: true, opacity: .53, depthWrite: false })));
  distant.add(particles);

  const echoAnchor = new THREE.Group();
  echoAnchor.name = "ECHO orb anchor";
  const orb = new THREE.Mesh(own(new THREE.SphereGeometry(.108, 14, 10)),
    own(new THREE.MeshBasicMaterial({color: 0xf1e6ff, transparent: true, depthWrite: false})));
  const orbRim = new THREE.Mesh(own(new THREE.TorusGeometry(.122, .009, 5, 32)),
    own(new THREE.MeshBasicMaterial({color: identity.accent, transparent: true, opacity: .6})));
  const echoGlass = new THREE.Group();
  const shardGeometry = own(new THREE.TetrahedronGeometry(.034));
  const shardMaterial = own(new THREE.MeshBasicMaterial({ color: 0xc5a5ee, transparent: true, depthWrite: false, opacity: .7 }));
  for (let i = 0; i < 4; i++) {
    const shard = new THREE.Mesh(shardGeometry, shardMaterial);
    const angle = i * Math.PI / 2;
    shard.position.set(.18 * Math.cos(angle), .12 * Math.sin(angle), .09 * Math.sin(angle));
    shard.scale.set(.65, 1.4, .5);
    shard.rotation.z = angle;
    echoGlass.add(shard);
  }
  echoAnchor.add(orb, orbRim, echoGlass);
  near.add(echoAnchor);

  const attachments = new Map<() => void, { tick?: (delta: number, quality: VisualQuality, reduced: boolean) => void; cue?: (kind: VisualCue, value?: number) => void }>();
  let disposed = false;
  let lastQuality: VisualQuality = "full";
  let lastReduced = false;
  let needsAttachmentFrame = false;
  const echoMin = new THREE.Vector3(-5, -1.5, -5);
  const echoMax = new THREE.Vector3(5, 3, 3);
  const echoHome = new THREE.Vector3();
  const echoTarget = new THREE.Vector3();
  const echoLocal = new THREE.Vector3();
  const echoScreen = new THREE.Vector3();
  const equationScreen = new THREE.Vector3();
  const focusScreen = new THREE.Vector3();
  let echoLevel = 0;
  let echoState: "idle" | "listening" | "thinking" | "speaking" = "idle";
  const doorway = new THREE.Group();
  doorway.name = "Anomalous doorway";
  const doorwayGeometry = own(new THREE.BoxGeometry(1, 1, 1));
  const rim = own(new THREE.MeshBasicMaterial({ color: identity.accent, transparent: true, depthWrite: false }));
  const recess = own(new THREE.MeshBasicMaterial({ color: identity.backdrop, transparent: true, depthWrite: false }));
  for (const x of [-.61, .61]) {
    const jamb = new THREE.Mesh(doorwayGeometry, rim);
    jamb.position.x = x;
    jamb.scale.set(.075, 2.6, .075);
    doorway.add(jamb);
  }
  for (const y of [-1.29, 1.29]) {
    const lintel = new THREE.Mesh(doorwayGeometry, rim);
    lintel.position.y = y;
    lintel.scale.set(1.28, .075, .075);
    doorway.add(lintel);
  }
  const aperture = new THREE.Mesh(own(new THREE.PlaneGeometry(1.16, 2.49)), recess);
  aperture.position.z = -.06;
  doorway.add(aperture);
  doorway.visible = false;
  near.add(doorway);

  const equation = new THREE.Vector3();
  const doorPosition = doorway.position;
  const projected = new THREE.Vector3();
  const ray = new THREE.Raycaster();
  const cursor = new THREE.Vector2();
  const anomalyAt = 13 + random() * 7;

  function layout(ratio: number) {
    const narrow = ratio < 1.05;
    equation.set(narrow ? 0 : 1.73, narrow ? 2.97 : 1.94, .15);
    echoHome.set(narrow ? 1.2 : 4.0, narrow ? 2.6 : .85, .1);
    echoAnchor.position.copy(echoHome);
    doorPosition.set(narrow ? Math.min(2.3, ratio * 3.15) : 6.0, narrow ? .9 : .18, narrow ? -.6 : -2.2);
    doorway.rotation.y = -.16;
  }
  layout(aspect);

  return {
    group, background, fog, echoAnchor, doorPosition, equation: identity.equation,
    layout,
    updateEcho(camera: THREE.Camera, target: THREE.Vector3 | null, seconds: number, delta: number, veil: number, reduced: boolean, state: typeof echoState, level: number) {
      echoState = state;
      echoLevel = THREE.MathUtils.lerp(echoLevel, level, .24);
      echoTarget.copy(echoHome);
      if (target) {
        near.worldToLocal(echoTarget.copy(target));
        const orbit = reduced ? 0 : seconds * (echoState === "speaking" ? 1.8 : .95);
        echoTarget.x += (echoTarget.x < 0 ? -1 : 1) * (.72 + .14 * Math.cos(orbit));
        echoTarget.y += .49 + .12 * Math.sin(orbit);
        echoTarget.z += .24 * Math.sin(orbit);
      } else {
        near.worldToLocal(echoLocal.copy(camera.position));
        echoTarget.x += THREE.MathUtils.clamp(echoLocal.x * .35, -.9, .9);
        echoTarget.y += THREE.MathUtils.clamp(echoLocal.y * .3, -.45, .45);
        if (!reduced) echoTarget.y += Math.sin(seconds * 1.15) * .09;
      }
      echoTarget.clamp(echoMin, echoMax);
      const overlaps = (position: THREE.Vector3) => {
        echoScreen.copy(position).project(camera);
        const x = echoScreen.x, y = echoScreen.y;
        if (echoScreen.z < -1 || echoScreen.z > 1 || Math.abs(x) > .91 || Math.abs(y) > .79) return true;
        equationScreen.copy(equation).project(camera);
        if (Math.abs(x - equationScreen.x) < .28 && Math.abs(y - equationScreen.y) < .17) return true;
        if (target) {
          focusScreen.copy(target).project(camera);
          if (Math.abs(x - focusScreen.x) < .13 && Math.abs(y - focusScreen.y) < .14) return true;
        }
        return false;
      };
      if (overlaps(echoTarget)) echoTarget.set(.79, .24, .97).unproject(camera);
      if (overlaps(echoTarget)) echoTarget.set(-.78, .31, .97).unproject(camera);
      echoAnchor.position.lerp(echoTarget, reduced || !echoAnchor.visible ? 1 : 1 - Math.exp(-delta * 4));
      const visibility = 1 - THREE.MathUtils.clamp(veil, 0, 1);
      echoAnchor.visible = visibility > .025 && !overlaps(echoAnchor.position);
      echoAnchor.scale.setScalar((.4 + .6 * visibility) * (1 + echoLevel * .26));
      orb.material.color.setHex(echoState === "thinking" ? 0xa991dd : echoState === "listening" ? 0xded0ff : 0xf1e6ff);
      orb.material.opacity = visibility;
      orbRim.material.opacity = visibility * (.55 + .32 * echoLevel);
      shardMaterial.opacity = visibility * (.48 + echoLevel * .42);
      if (!reduced) {
        orbRim.rotation.set(seconds * .55, seconds * .55 + echoLevel * .18, 0);
        echoGlass.rotation.set(.38, seconds * .82, seconds * .34 + echoLevel * .24);
      }
    },
    attach(object: THREE.Object3D, release: () => void, layer: 0 | 1 | 2 | "echo" = 1, tick?: (delta: number, quality: VisualQuality, reduced: boolean) => void, cue?: (kind: VisualCue, value?: number) => void) {
      if (disposed) { release(); return () => {}; }
      const parent = layer === "echo" ? echoAnchor : layers[layer];
      parent.add(object);
      const detach = () => {
        if (!attachments.delete(detach)) return;
        parent.remove(object);
        release();
      };
      attachments.set(detach, { tick, cue });
      needsAttachmentFrame = true;
      return detach;
    },
    cue(kind: VisualCue, value?: number) {
      for (const attachment of attachments.values()) attachment.cue?.(kind, value);
    },
    update(seconds: number, age: number, revealDoor: boolean, reduced: boolean, delta = 0, quality: VisualQuality = "full") {
      animateArchitecture(seconds);
      glaze.uniforms.time.value = seconds;
      particles.position.x = Math.sin(seconds * .06) * 1.45;
      particles.position.y = Math.sin(seconds * .035) * .54;
      motif.rotation.z = Math.sin(seconds * .12) * .06;
      motif.rotation.y = Math.sin(seconds * .085) * .145;
      if (identity.architecture === "strings") motif.children.forEach((child, i) => {
        child.position.y = Math.sin(seconds * (.38 + i * .025) + i * .71) * .33;
        child.rotation.z = Math.cos(seconds * .16 + i * 1.84) * .065;
      });
      key.intensity = 46 + Math.sin(seconds * .32) * 8;
      const opening = revealDoor || (reduced && age >= anomalyAt + 2) ? 1 :
        reduced ? 0 : smooth(anomalyAt, anomalyAt + 2, age);
      doorway.visible = opening > .02;
      rim.opacity = opening * (.63 + Math.sin(seconds * 1.1) * .14);
      recess.opacity = opening * .68;
      if (!reduced || quality !== lastQuality || reduced !== lastReduced || needsAttachmentFrame) {
        needsAttachmentFrame = false;
        for (const { tick } of attachments.values()) tick?.(reduced ? 0 : delta, quality, reduced);
      }
      lastReduced = reduced;
      lastQuality = quality;
      return opening >= .65;
    },
    projectEquation(camera: THREE.Camera) {
      projected.copy(equation).project(camera);
      const x = .5 + projected.x * .5, y = .5 - projected.y * .5;
      return { x, y, visible: projected.z > -1 && projected.z < 1
        && x > .14 && x < .86 && y > .085 && y < .78 };
    },
    pickDoor(camera: THREE.Camera, x: number, y: number) {
      if (!doorway.visible) return false;
      cursor.set(x, y);
      ray.setFromCamera(cursor, camera);
      return ray.intersectObject(aperture, false).length > 0;
    },
    dispose() {
      disposed = true;
      for (const detach of attachments.keys()) detach();
      group.removeFromParent();
      group.clear();
      for (const resource of resources) resource.dispose();
      resources.clear();
    },
  };
}

export type InteriorAttachment = ReturnType<typeof createImmersionWorld>["attach"];

type Identity = (typeof WORLD_IDENTITIES)[keyof typeof WORLD_IDENTITIES];
type Own = <T extends { dispose(): void }>(resource: T) => T;

function createMotif(identity: Identity, own: Own) {
  const group = new THREE.Group();
  group.name = "Gate-specific atmospheric sculpture";
  group.position.set(0, .05, -10);
  const line = (points: THREE.Vector3[], color: number, opacity: number) =>
    new THREE.Line(own(new THREE.BufferGeometry().setFromPoints(points)),
      own(new THREE.LineBasicMaterial({ color, transparent: true, opacity, depthWrite: false, fog: true })));
  const point = (x: number, y: number, z: number) => new THREE.Vector3(x,y,z);
  const variant = identity.architecture;
  if (variant === "line" || variant === "fold" || variant === "error" || variant === "membrane" || variant === "crystal") return group;
  if (variant === "plane") {
    const material = own(new THREE.MeshBasicMaterial({
      color: identity.secondary, side: THREE.DoubleSide, transparent: true, opacity: .115, depthWrite: false,
    }));
    const slab = own(new THREE.PlaneGeometry(9.3, 3.1));
    for (const sign of [-1, 1]) {
      const sheet = new THREE.Mesh(slab, material);
      sheet.position.set(sign * 6, -.05, 1.5);
      sheet.rotation.set(-.42, sign * .3, sign * -.28);
      group.add(sheet);
    }
  }
  if (variant === "strings") {
    for (const side of [-1, 1]) {
      const color = side === -1 ? identity.accent : identity.secondary;
      const material = own(new THREE.MeshBasicMaterial({ color, transparent: true, opacity: .42 }));
      for (let thread = 0; thread < 3; thread++) {
        const points = Array.from({ length: 34 }, (_, i) => {
          const t = i / 33;
          const theta = t * Math.PI * (2.95 + .25 * thread) + thread * 1.92;
          return point(side * (4.15 + (1 - t) * 3.3 + Math.cos(theta) * 1.28),
            Math.sin(theta) * (1.3 + .7 * t) + side * .73, 6.8 - t * 34);
        });
        const path = new THREE.CatmullRomCurve3(points);
        const string = new THREE.Mesh(own(new THREE.TubeGeometry(path, 78, .035 - thread * .006, 5, false)), material);
        group.add(string);
      }
    }
  } else if (variant === "clock" || variant === "circle") {
    const clock = variant === "clock";
    for (let row = 0; row < (clock ? 3 : 4); row++) {
      const points = Array.from({ length: 145 }, (_, i) => {
        const t = i / 144 * Math.PI * 2;
        const radius = clock ? 6.3 + row * 1.1 : 7.5 + row * .94;
        return point(
          Math.cos(t) * radius,
          Math.sin(t) * radius * (clock ? .88 : .62),
          Math.sin(t) * (row % 2 ? 1.8 : -2.55) + Math.cos(t * 3 + row) * .21,
        );
      });
      group.add(line(points, row % 2 === 0 ? identity.accent : identity.secondary, clock ? .21 : .23));
    }
  } else {
    for (let row = 0; row < 4; row++) {
      const span = 16 + row;
      const points = Array.from({ length: 37 }, (_, i) => {
        const x = (i / 36 - .5) * span;
        const phase = i / 36 * Math.PI * 2;
        const y = -3.5 + row * .48 + Math.sin(phase + row) * .74;
        return point(x, y, Math.cos(phase * 2) * 1.7);
      });
      group.add(line(points, row % 2 ? identity.secondary : identity.accent, .38));
    }
  }
  return group;
}
