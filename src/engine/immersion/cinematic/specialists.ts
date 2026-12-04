import {
  AdditiveBlending, BufferAttribute, BufferGeometry, DoubleSide, DynamicDrawUsage, Euler, IcosahedronGeometry, InstancedMesh,
  Matrix4, Mesh, MeshBasicMaterial, MeshStandardMaterial, Points, PointsMaterial, Quaternion, ShaderMaterial, SphereGeometry,
  TorusGeometry, Vector3, MathUtils,
} from "three";
import { attachEffect, createEffect } from "./effect";
import type { InteriorAttachment } from "../world";
import { createRng, hashSeed } from "../../math/seeded";

export function blackHole(attach: InteriorAttachment): void {
  const effect = createEffect("G04 · accretion and temporal echoes");
  effect.group.position.set(.38, 3.6, -42);
  effect.group.scale.setScalar(2.75);
  const horizon = new Mesh(effect.own(new SphereGeometry(3.4, 36, 24)),
    effect.own(new MeshBasicMaterial({ color: 0x030106, fog: false })));
  effect.group.add(horizon);
  const orbit = effect.own(new TorusGeometry(1, .016, 5, 108));
  const orbitMaterial = effect.own(new MeshBasicMaterial({
    color: 0xffc38d, transparent: true, opacity: .56, blending: AdditiveBlending, depthWrite: false, fog: false,
  }));
  const echoMaterial = effect.own(new MeshBasicMaterial({
    color: 0xd6a3f7, transparent: true, opacity: .27, blending: AdditiveBlending, depthWrite: false, fog: false,
  }));
  const rings = Array.from({ length: 8 }, (_, i) => {
    const ring = new Mesh(orbit, i < 5 ? orbitMaterial : echoMaterial);
    ring.scale.setScalar(i < 5 ? 4.0 + .37 * i : 3.57 + .16 * (i - 5));
    ring.position.z = i < 5 ? 0 : -1.1 - (i - 5) * .36;
    effect.group.add(ring);
    return ring;
  });
  // One bounded mesh outlines the silhouette. This is artistic accretion, not a light-ray model.
  const arc = effect.own(new TorusGeometry(1, .032, 6, 100, Math.PI * 1.12));
  const bridge = new Mesh(arc, orbitMaterial);
  bridge.scale.set(4.88, 3.47, 4.0);
  bridge.rotation.z = -.11;
  bridge.position.z = -.5;
  effect.group.add(bridge);

  const rng = createRng(hashSeed("cp05b-accretion"));
  const seeds = Array.from({length: 132}, () => ({ angle: rng() * 6.283, radius: 4.1 + rng() * 2.65, speed: .11 + rng() * .17, tilt: .19 + rng() * .14 }));
  const field = new BufferAttribute(new Float32Array(seeds.length * 3), 3).setUsage(DynamicDrawUsage);
  const geometry = effect.own(new BufferGeometry().setAttribute("position", field));
  const particles = new Points(geometry, effect.own(new PointsMaterial({
    color: 0xffd2ae, size: .044, opacity: .72, transparent: true, depthWrite: false, blending: AdditiveBlending, fog: false,
  })));
  particles.frustumCulled = false;
  effect.group.add(particles);
  attachEffect(attach, effect, (elapsed, age, quality, cue) => {
    const pulse = cue === "reveal" ? Math.max(0, 1 - age / 3) : 0;
    orbitMaterial.opacity = .43 + .09 * Math.sin(elapsed * .8) + .16 * pulse;
    echoMaterial.opacity = .23 + .06 * Math.sin(elapsed * .64 - .52);
    rings.forEach((ring, i) => {
      ring.visible = quality === "full" || i === 0 || i === 3 || i === 5;
      ring.rotation.set(i < 5 ? 1.22 + .02 * i : .14 * (i - 5), .18, -.23 + Math.sin(elapsed * .23 + i * .2) * .04);
    });
    particles.visible = quality === "full";
    if (!particles.visible) return;
    for (let i = 0; i < seeds.length; i++) {
      const {angle, radius, speed, tilt} = seeds[i];
      const phase = angle + elapsed * speed;
      const r = radius + .19 * Math.sin(phase * 3.4);
      field.setXYZ(i, Math.cos(phase) * r, Math.sin(phase) * r * tilt - Math.cos(phase) * r * .22, Math.sin(phase) * r * .94);
    }
    field.needsUpdate = true;
  });
}

export function corruption(attach: InteriorAttachment): void {
  const effect = createEffect("G06 · split mercury fragments");
  const rng = createRng(hashSeed("cp05b-mercury-fragments"));
  const rock = effect.own(new IcosahedronGeometry(1, 0));
  const material = effect.own(new MeshStandardMaterial({
    color: 0x929cb0, metalness: .87, roughness: .25, envMapIntensity: .86, emissive: 0x655b88, emissiveIntensity: .27,
  }));
  const count = 58;
  const shards = effect.own(new InstancedMesh(rock, material, count));
  const prisms = [0xaddaef, 0xc478c1].map(color => effect.own(new InstancedMesh(rock,
    effect.own(new MeshBasicMaterial({color, transparent: true, depthWrite: false, blending: AdditiveBlending, opacity: .16})), count / 2)));
  const data = Array.from({ length: count }, (_, i) => ({
    x: (i % 2 ? 1 : -1) * (5.9 + rng() * 8.2),
    y: (rng() - .5) * 11, z: -7.2 - rng() * 42, phase: rng() * 6.283,
    sx: .13 + rng() * .78, sy: .18 + rng() * .95, sz: .08 + rng() * .69,
  }));
  for (const mesh of [shards, ...prisms]) {
    mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    mesh.frustumCulled = false;
    effect.group.add(mesh);
  }
  const p = new Vector3(), scale = new Vector3(), rotation = new Quaternion();
  const angle = new Euler(), matrix = new Matrix4();
  attachEffect(attach, effect, (elapsed, age, quality, cue) => {
    const event = cue ? .39 * Math.max(0, 1 - age / .75) : 0;
    const burst = Math.max(0, Math.sin(elapsed * 2.3) - .88) * 2.1 + event;
    const n = quality === "full" ? count : 28;
    shards.count = n;
    for (const prism of prisms) prism.visible = quality === "full";
    for (let i = 0; i < n; i++) {
      const {x, y, z, phase, sx, sy, sz} = data[i];
      const segment = Math.sin(phase * 3.4 + Math.floor(elapsed * 3.7));
      p.set(x + .63 * Math.sin(elapsed * .51 + phase) + segment * burst, y + .75 * Math.sin(elapsed * .36 + phase), z);
      rotation.setFromEuler(angle.set(phase + elapsed * .21, phase * .37 + elapsed * .29, elapsed * .17));
      shards.setMatrixAt(i, matrix.compose(p, rotation, scale.set(sx, sy, sz)));
      if (i % 2 === 0 && quality === "full") {
        p.x += .27 + burst * .57;
        prisms[0].setMatrixAt(i / 2, matrix.compose(p, rotation, scale));
        p.x -= .54 + burst;
        p.y -= .13;
        prisms[1].setMatrixAt(i / 2, matrix.compose(p, rotation, scale));
      }
    }
    shards.instanceMatrix.needsUpdate = true;
    if (quality === "full") for (const prism of prisms) {
      prism.material.opacity = .11 + burst * .20;
      prism.instanceMatrix.needsUpdate = true;
    }
  });
}

export function membranes(attach: InteriorAttachment): void {
  const effect = createEffect("G07 · iridescent shells");
  const shell = effect.own(new SphereGeometry(1, 36, 19, 0, Math.PI * 1.57, .15, Math.PI * .87));
  const material = effect.own(new ShaderMaterial({
    side: DoubleSide, transparent: true, depthWrite: false,
    uniforms: { time: { value: 0 }, strength: { value: .66 } },
    vertexShader: `
      uniform float time; varying vec3 viewVector, shellNormal; varying vec2 weave;
      void main(){
        weave=uv; vec3 p=position*(1.+.10*sin(uv.x*14.+uv.y*11.-time*.94)+.055*cos(uv.y*23.+time*.63));
        vec4 view=modelViewMatrix*vec4(p,1.); viewVector=normalize(-view.xyz);
        shellNormal=normalize(normalMatrix*normal); gl_Position=projectionMatrix*view;
      }`,
    fragmentShader: `
      uniform float time, strength; varying vec3 viewVector, shellNormal; varying vec2 weave;
      void main(){
        float grazing=1.-abs(dot(normalize(viewVector),normalize(shellNormal)));
        float rim=pow(grazing,2.8);
        float fold=.5+.5*cos(weave.x*17.-weave.y*17.+time*.58);
        float glint=pow(fold,7.);
        vec3 body=mix(vec3(.016,.013,.035),vec3(.095,.056,.22),fold);
        vec3 pearl=mix(vec3(.46,.28,.82),vec3(.88,.85,.98),glint);
        vec3 color=mix(body,pearl,clamp(.73*rim+.26*glint,0.,1.));
        gl_FragColor=vec4(color,(.19+rim*.62+glint*.17)*strength);
        #include <colorspace_fragment>
      }`,
  }));
  const shells = Array.from({ length: 8 }, (_, i) => {
    const mesh = new Mesh(shell, material);
    const side = i % 2 ? 1 : -1;
    mesh.position.set(side * (16.3 + Math.floor(i / 2) * 2.5), Math.sin(i * 1.7) * 4.8 - .85, -9 - i * 5.9);
    mesh.scale.set(8.1 + i * .25, 4.6 + i * .38, 9.4 + i * .67);
    effect.group.add(mesh);
    return mesh;
  });
  // A bounded three-scale construction suggests a distant fractal silhouette.
  const crystal = effect.own(new IcosahedronGeometry(1, 1));
  const frost = effect.own(new MeshBasicMaterial({color: 0xa8a0e1, transparent: true, opacity: .55, wireframe: true}));
  const bud = effect.own(new InstancedMesh(crystal, frost, 31));
  bud.position.set(23, 8.0, -51);
  const center = new Vector3(), orientation = new Quaternion(), size = new Vector3(), affine = new Matrix4();
  let instance = 0;
  bud.setMatrixAt(instance++, affine.makeScale(2.3, 2.3, 2.3));
  for (let i = 0; i < 6; i++) {
    const a = i * Math.PI / 3;
    center.set(Math.cos(a) * 2.3, Math.sin(a) * 2.3, .48 * Math.sin(a * 2));
    bud.setMatrixAt(instance++, affine.compose(center, orientation, size.setScalar(1.05)));
    for (let k = 0; k < 4; k++) {
      const b = k * Math.PI / 2 + a;
      const outer = new Vector3(center.x + 1.05 * Math.cos(b), center.y + 1.05 * Math.sin(b), center.z + .55 * Math.cos(b));
      bud.setMatrixAt(instance++, affine.compose(outer, orientation, size.setScalar(.39)));
    }
  }
  effect.group.add(bud);
  attachEffect(attach, effect, (elapsed, age, quality, cue) => {
    material.uniforms.time.value = elapsed;
    material.uniforms.strength.value = .66 + (cue ? (cue === "reveal" ? .15 : .07) * MathUtils.clamp(1 - age / 3.4, 0, 1) : 0);
    shells.forEach((mesh, i) => {
      mesh.visible = quality === "full" || i < 4;
      mesh.position.y = Math.sin(i * 1.7) * 4.8 - .85 + .58 * Math.sin(elapsed * .47 + i * .83);
      mesh.rotation.set(.19 * Math.sin(elapsed * .27 + i), i * .8 + elapsed * .072, (i % 2 ? 1 : -1) * .31);
    });
    bud.visible = quality === "full";
    bud.rotation.set(elapsed * .048, elapsed * .075, elapsed * .025);
  });
}
