import {
  AdditiveBlending, BoxGeometry, BufferAttribute, BufferGeometry, Color, DoubleSide, DynamicDrawUsage,
  Euler, Group, InstancedMesh, LineBasicMaterial, LineSegments, Matrix4, Mesh, MeshBasicMaterial, MeshStandardMaterial,
  PlaneGeometry, Quaternion, ShaderMaterial, TorusGeometry, Vector3, MathUtils,
} from "three";
import { attachEffect, createEffect, type VisualCue } from "./effect";
import type { InteriorAttachment } from "../world";

const listensForReveal = (cue: VisualCue) => cue === "reveal";

export function folding(attach: InteriorAttachment): void {
  const effect = createEffect("G05 · folding architecture");
  const count = 16;
  const solid = effect.own(new BoxGeometry(1, 1, 1));
  const material = effect.own(new MeshStandardMaterial({
    color: 0x4b4167, roughness: .29, metalness: .7, envMapIntensity: .75,
    emissive: 0x7961bc, emissiveIntensity: .17,
  }));
  const frames = effect.own(new InstancedMesh(solid, material, count * 4));
  frames.instanceMatrix.setUsage(DynamicDrawUsage);
  frames.frustumCulled = false;
  const poses = Array.from({ length: count }, (_, i) => ({
    x: Math.sin(i * .53) * 1.2, y: .55 + Math.sin(i * 1.23) * .95,
    z: -13.5 - i * 4.9, roll: .25 * Math.sin(i * .84),
    yaw: .28 * Math.cos(i * .45), phase: i * .42,
  }));
  const matrix = new Matrix4(), transform = new Matrix4(), beam = new Matrix4();
  const scale = new Vector3(), position = new Vector3(), rotation = new Quaternion();
  const angle = new Euler();
  effect.group.add(frames);
  attachEffect(attach, effect, (elapsed, age, quality, cue) => {
    const amount = cue === "reveal" ? Math.sin(Math.PI * MathUtils.clamp(age / 3.6, 0, 1)) : 0;
    const visible = quality === "full" ? count : 10;
    frames.count = 4 * visible;
    for (let i = 0; i < visible; i++) {
      const base = poses[i];
      const wave = Math.sin(elapsed * .35 + base.phase * (1 - amount * .85));
      const width = 7.2 + i * .22, height = 5.2 + i * .18;
      position.set(base.x + wave * .95, base.y, base.z);
      rotation.setFromEuler(angle.set(0, base.yaw + wave * .35, base.roll + wave * .11));
      transform.compose(position, rotation, scale.setScalar(1 + wave * .12));
      for (let side = 0; side < 4; side++) {
        const horizontal = side < 2, sign = side % 2 ? 1 : -1;
        beam.makeScale(horizontal ? width * 2 : .29, horizontal ? .24 : height * 2, .68);
        beam.setPosition(horizontal ? 0 : sign * width, horizontal ? sign * height : 0, 0);
        frames.setMatrixAt(i * 4 + side, matrix.multiplyMatrices(transform, beam));
      }
    }
    material.emissiveIntensity = .13 + amount * .19;
    frames.instanceMatrix.needsUpdate = true;
  }, listensForReveal);
}

// Keep the nearby strands bright and let the far ends blend into the plate.
function strandColors(count: number, segments: number, tint: Color): BufferAttribute {
  const colors = new Float32Array(count * segments * 8);
  let offset = 0;
  for (let thread = 0; thread < count; thread++) {
    const accent = thread % 3 === 0 ? 1 : .62;
    for (let segment = 0; segment < segments; segment++) {
      for (let end = 0; end < 2; end++) {
        const depth = (segment + end) / segments;
        colors[offset++] = tint.r;
        colors[offset++] = tint.g;
        colors[offset++] = tint.b;
        colors[offset++] = accent * MathUtils.lerp(.98, .10, depth);
      }
    }
  }
  return new BufferAttribute(colors, 4);
}

export function strings(attach: InteriorAttachment): void {
  const effect = createEffect("G10 · dual vibrating fields");
  const vertexCount = 65;
  const perField = 18;
  const banks = [-1, 1].map(side => {
    const buffer = new BufferAttribute(new Float32Array(perField * (vertexCount - 1) * 6), 3).setUsage(DynamicDrawUsage);
    const color = strandColors(perField, vertexCount - 1, new Color(side < 0 ? 0xffe6cf : 0xc5acff));
    const geometry = effect.own(new BufferGeometry().setAttribute("position", buffer).setAttribute("color", color));
    const material = effect.own(new LineBasicMaterial({
      vertexColors: true, transparent: true, opacity: .86, depthWrite: false, fog: false, toneMapped: false,
    }));
    const lines = new LineSegments(geometry, material);
    lines.frustumCulled = false;
    effect.group.add(lines);
    return { side, buffer, geometry, material };
  });
  attachEffect(attach, effect, (elapsed, age, quality, cue) => {
    const blend = cue === "reveal" ? Math.sin(Math.PI * MathUtils.clamp(age / 5, 0, 1)) : 0;
    const count = quality === "full" ? perField : 12;
    for (const { side, buffer, geometry, material } of banks) {
      let index = 0;
      for (let thread = 0; thread < count; thread++) {
        const row = thread % 6;
        const band = Math.floor(thread / 6);
        const phase = thread * .64 * (1 - blend * .88) + (side < 0 ? 0 : 1.3 * (1 - blend));
        const offset = (row - 2.5) * .62;
        let lastX = 0, lastY = 0, lastZ = 0;
        for (let v = 0; v < vertexCount; v++) {
          const t = v / (vertexCount - 1);
          const x = side * ((6.6 + band * 1.4) * (1 - t * .40) + offset * .78 + Math.sin(t * 4.1 + band * .48) * (1.65 + band * .23));
          const y = offset * (1 - t * .48) + (band - .75) * 3.9 * (1 - t * .62) + (1.6 - t * .65) *
            Math.sin((10 + band * 2) * t - (1.52 + row * .082 * (1 - blend)) * elapsed + phase);
          const z = -3.8 - band * 4.4 - t * 58 + Math.cos(t * 5 + row * .3) * 2.5;
          if (v) {
            buffer.setXYZ(index++, lastX, lastY, lastZ);
            buffer.setXYZ(index++, x, y, z);
          }
          lastX = x;
          lastY = y;
          lastZ = z;
        }
      }
      geometry.setDrawRange(0, index);
      material.opacity = .83 + blend * .17;
      buffer.needsUpdate = true;
    }
  }, listensForReveal);
}

export function convergence(attach: InteriorAttachment): void {
  const effect = createEffect("G11 · five converging structures");
  const core = new Vector3(.2, 3.0, -25);
  const spans = 9, segments = 25;
  const material = effect.own(new LineBasicMaterial({
    vertexColors: true, transparent: true, opacity: .84, depthWrite: false, fog: false, toneMapped: false,
  }));
  const arms = Array.from({ length: 5 }, (_, i) => {
    const angle = i / 5 * Math.PI * 2 - .8;
    const object = new Group();
    const anchor = new Vector3(Math.cos(angle) * 11.8, Math.sin(angle) * 8.2, -17.5 - i * 2.8);
    const positions = new Float32Array(spans * segments * 6);
    for (let strand = 0; strand < spans; strand++) {
      const phase = strand * .56 + i;
      const point = (t: number) => {
        const radius = (2.6 + strand * .53) * (1 - t * .77);
        const sweep = phase + t * (1.9 + i * .17);
        return [Math.cos(sweep) * radius - t * 4, Math.sin(sweep) * radius * .87, 5 - t * 31];
      };
      for (let j = 0; j < segments; j++) {
        const offset = (strand * segments + j) * 6;
        positions.set(point(j / segments), offset);
        positions.set(point((j + 1) / segments), offset + 3);
      }
    }
    const color = strandColors(spans, segments, new Color(i % 2 ? 0xba9ef8 : 0xe8e4fa));
    const geometry = effect.own(new BufferGeometry().setAttribute("position", new BufferAttribute(positions, 3))
      .setAttribute("color", color));
    object.add(new LineSegments(geometry, material));
    effect.group.add(object);
    object.name = `Convergence field ${i + 1}`;
    return { object, anchor, angle, geometry };
  });
  const halo = new Mesh(effect.own(new TorusGeometry(1.42, .032, 5, 72)), effect.own(new MeshBasicMaterial({
    color: 0xe9d9ff, transparent: true, blending: AdditiveBlending, depthWrite: false, opacity: .16, fog: false,
  })));
  halo.position.copy(core);
  effect.group.add(halo);
  const rib = effect.own(new TorusGeometry(1, .028, 6, 48, Math.PI * 1.36));
  const mercury = effect.own(new MeshStandardMaterial({
    color: 0xa19cc7, roughness: .24, metalness: .82, envMapIntensity: .95,
    emissive: 0x574585, emissiveIntensity: .28,
  }));
  const ribs = effect.own(new InstancedMesh(rib, mercury, 20));
  ribs.name = "Restored convergence ribs";
  ribs.instanceMatrix.setUsage(DynamicDrawUsage);
  ribs.frustumCulled = false;
  effect.group.add(ribs);
  const ribMatrix = new Matrix4(), local = new Matrix4();
  attachEffect(attach, effect, (elapsed, age, quality, cue) => {
    const progress = cue === "reveal" ?
      MathUtils.smoothstep(age, .18, 3.8) * (1 - MathUtils.smoothstep(age, 5.8, 9.5)) : 0;
    const rings = quality === "full" ? 4 : 2;
    ribs.count = arms.length * rings;
    arms.forEach(({ object, anchor, angle, geometry }, i) => {
      object.position.lerpVectors(anchor, core, progress);
      object.position.y += Math.sin(elapsed * .52 + angle) * 1.02 * (1 - progress);
      object.rotation.set(.21 * Math.sin(elapsed * .23 + angle), angle * .11 + .25 * progress,
        angle + Math.sin(elapsed * .23 + angle) * .20 + .58 * progress);
      object.scale.setScalar(1 - .85 * progress);
      object.updateMatrix();
      for (let k = 0; k < rings; k++) {
        local.makeRotationZ(k * .28).multiply(ribMatrix.makeScale(1.85 + k * .82, 1.85 + k * .82, 1));
        local.setPosition(0, 0, -k * 2.3);
        ribs.setMatrixAt(i * rings + k, ribMatrix.multiplyMatrices(object.matrix, local));
      }
      geometry.setDrawRange(0, (quality === "full" ? spans : 5) * segments * 2);
    });
    ribs.instanceMatrix.needsUpdate = true;
    material.opacity = .84 + .16 * progress;
    halo.scale.setScalar(1.1 + .55 * progress);
    halo.material.opacity = .13 + .67 * progress;
  }, listensForReveal);
}

export function planes(attach: InteriorAttachment): void {
  const effect = createEffect("G02 · translucent planar strata");
  const sheet = effect.own(new PlaneGeometry(1, 1));
  const inset = effect.own(new ShaderMaterial({
    transparent: true, side: DoubleSide, depthWrite: false, blending: AdditiveBlending,
    uniforms: { time: { value: 0 }, reveal: { value: 0 }, tint: { value: new Color(0x9481c6) } },
    vertexShader: `varying vec2 p; void main(){ p=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
    fragmentShader: `varying vec2 p; uniform float time, reveal; uniform vec3 tint;
      void main(){
        vec2 edge=min(p,1.-p);
        float rim=1.-smoothstep(.003,.025,min(edge.x,edge.y));
        float ripple=pow(.5+.5*sin(21.*p.x+11.*p.y-3.*time),5.);
        gl_FragColor=vec4(tint,.024+rim*.10+ripple*.095*reveal);
        #include <colorspace_fragment>
      }`,
  }));
  const sheets = Array.from({ length: 12 }, (_, i) => {
    const side = i % 2 ? 1 : -1;
    const mesh = new Mesh(sheet, inset);
    const anchor = new Vector3(side * (10.5 + Math.floor(i / 4) * 2.9), (i % 3 - .88) * 3.6, -8.5 - i * 4.1);
    mesh.rotation.set(-1.24 + i % 3 * .94, side * (.29 + i % 4 * .18), side * .18);
    mesh.scale.set(13.2 + i % 3 * 3.5, 4.4 + i % 4 * 2.32, 1);
    const normal = new Vector3(0, 0, 1).applyEuler(mesh.rotation);
    effect.group.add(mesh);
    return { mesh, anchor, normal };
  });
  attachEffect(attach, effect, (elapsed, age, quality, cue) => {
    inset.uniforms.time.value = elapsed;
    inset.uniforms.reveal.value = cue === "reveal" ? Math.sin(Math.PI * MathUtils.clamp(age / 3.4, 0, 1)) :
      cue === "manipulate" ? .32 * Math.max(0, 1 - age / 1.4) : 0;
    sheets.forEach(({ mesh, anchor, normal }, i) => {
      mesh.visible = quality === "full" || i < 8;
      mesh.position.copy(anchor).addScaledVector(normal, Math.sin(elapsed * (.19 + i % 4 * .04) + i * 1.27) * .62);
    });
  }, cue => cue === "reveal" || cue === "manipulate");
}
