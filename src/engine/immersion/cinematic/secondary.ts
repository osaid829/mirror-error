import {
  AdditiveBlending, BoxGeometry, BufferAttribute, BufferGeometry, Color, DoubleSide, DynamicDrawUsage, Euler, Group,
  IcosahedronGeometry, InstancedMesh, LineBasicMaterial, LineSegments, Matrix4, Mesh, MeshBasicMaterial,
  MeshStandardMaterial, PlaneGeometry, Points, PointsMaterial, Quaternion, Vector3, MathUtils,
} from "three";
import { attachEffect, createEffect } from "./effect";
import type { InteriorAttachment } from "../world";
import { createRng, hashSeed } from "../../math/seeded";

export function filaments(attach: InteriorAttachment): void {
  const effect = createEffect("G01 · traveling coordinate-light");
  const rng = createRng(hashSeed("cp05b-line"));
  const count = 60;
  const strands = Array.from({length: count}, (_, i) => ({
    x: -15 - rng() * 13, length: 35 + rng() * 44, y: (rng() - .5) * 14,
    z: -7 - i * .84, phase: rng(), speed: .042 + rng() * .05,
  }));
  const linePositions = new Float32Array(count * 6);
  const colors = new Float32Array(count * 6);
  strands.forEach(({x, length, y, z, phase}, i) => {
    linePositions.set([x,y,z,x+length,y,z], i * 6);
    const tint = new Color(i % 4 ? 0xc6b4df : 0xffe2cb).multiplyScalar(.13 + .48 * phase ** 2);
    colors.set([tint.r,tint.g,tint.b,tint.r*.42,tint.g*.42,tint.b*.42], i * 6);
  });
  const geometry = effect.own(new BufferGeometry().setAttribute("position", new BufferAttribute(linePositions,3))
    .setAttribute("color", new BufferAttribute(colors,3)));
  const lines = new LineSegments(geometry, effect.own(new LineBasicMaterial({
    vertexColors: true, transparent: true, opacity: .64, depthWrite: false,
  })));
  const buffer = new BufferAttribute(new Float32Array(count * 3), 3).setUsage(DynamicDrawUsage);
  const moving = effect.own(new BufferGeometry().setAttribute("position",buffer));
  const lights = new Points(moving, effect.own(new PointsMaterial({
    color: 0xffeadc,size:.16,transparent:true,depthWrite:false, blending:AdditiveBlending, opacity:.65,
  })));
  lights.frustumCulled = false;
  effect.group.add(lines, lights);
  attachEffect(attach, effect, (elapsed, age, quality, cue) => {
    const visible = quality === "full" ? count : 36;
    moving.setDrawRange(0, visible);
    geometry.setDrawRange(0, visible * 2);
    for (let i = 0; i < visible; i++) {
      const {x, length, y, z, phase, speed} = strands[i];
      buffer.setXYZ(i, x + length * ((elapsed * speed + phase) % 1), y, z);
    }
    lights.material.opacity = .59 + (cue ? .34 * Math.max(0, 1 - age / 1.7) : 0);
    buffer.needsUpdate = true;
  });
}

export function cathedral(attach: InteriorAttachment): void {
  const effect = createEffect("G03 · mercury cathedral");
  const box = effect.own(new BoxGeometry(1, 1, 1));
  const graphite = effect.own(new MeshStandardMaterial({ color:0x353a4a, roughness:.58, metalness:.39, emissive:0x263445, emissiveIntensity:.22 }));
  const chrome = effect.own(new MeshStandardMaterial({ color:0xb7c8e3, roughness:.24, metalness:.88, envMapIntensity:.92, emissive:0x697994, emissiveIntensity:.13 }));
  const pillars = effect.own(new InstancedMesh(box, graphite, 36));
  const cubes = effect.own(new InstancedMesh(box, chrome, 20));
  cubes.instanceMatrix.setUsage(DynamicDrawUsage);
  cubes.frustumCulled = false;
  const matrix = new Matrix4(), p = new Vector3(), scale = new Vector3(), q = new Quaternion(), angle = new Euler();
  for (let i=0; i<18; i++) for (const side of [-1,1]) {
    matrix.makeScale(1.46, 11.5 + i * .34, 2.3);
    matrix.setPosition(side * (8 + i*.56), 1.5, -7.4 - i * 4.6);
    pillars.setMatrixAt(2*i+(side===1?1:0), matrix);
  }
  effect.group.add(pillars,cubes);
  const surface = effect.own(new PlaneGeometry(3.15,2.74));
  for (const offset of [0,3.45]) {
    const screen = new Mesh(surface, effect.own(new MeshBasicMaterial({
      color:offset ? 0x9380b6 : 0x8d9eb8, side:DoubleSide, transparent:true, depthWrite:false, opacity:.075,
    })));
    screen.position.set(offset,.32,-2.65);
    effect.group.add(screen);
  }
  const anchors = Array.from({length:20}, (_,i) => ({
    x:(i%2?1:-1)*(6.6 + (i%5)*1.14),y:2.7 + Math.sin(i*1.42)*2.15,z:-8.3-i*2.75,phase:i*1.27,size:.52+(i%4)*.31,
  }));
  attachEffect(attach,effect,(elapsed,_age,quality) => {
    cubes.count=quality==="full"?20:10;
    for(let i=0;i<cubes.count;i++){
      const {x,y,z,phase,size}=anchors[i];
      q.setFromEuler(angle.set(phase+elapsed*.16, phase*.53-elapsed*.13, elapsed*.11 + phase * .17));
      cubes.setMatrixAt(i,matrix.compose(p.set(x,y+.47*Math.sin(elapsed*.38+phase),z),q,scale.setScalar(size)));
    }
    cubes.instanceMatrix.needsUpdate=true;
  });
}

export function lattice(attach: InteriorAttachment): void {
  const effect = createEffect("G08 · receding lattice families");
  const geometry = effect.own(new BoxGeometry(1,1,1));
  const material = effect.own(new MeshStandardMaterial({
    color:0xafbcc5, roughness:.32, metalness:.68, emissive:0xa192d3, emissiveIntensity:.12,
  }));
  const families = 8, members = 18;
  const lattice = effect.own(new InstancedMesh(geometry, material, families * members));
  const matrix = new Matrix4();
  const chroma = new Color();
  lattice.frustumCulled = false;
  for (let i=0; i<members; i++) for(let family=0;family<families;family++){
    const band=Math.floor(i/6), near=i%6, side=family%2?1:-1, column=Math.floor(family/2);
    const x=side*(5.2+band*1.55+column*.93), y=column%2?3.75:-4.15;
    matrix.makeScale(column%2?.14:2.88, column%2?5.4:.16, column>1?3.8:.21);
    matrix.setPosition(x,y,-4.6-band*20-near*(3.4+band*1.55));
    lattice.setMatrixAt(i*families+family,matrix);
    lattice.setColorAt(i*families+family,chroma.setScalar(.33));
  }
  lattice.instanceColor?.setUsage(DynamicDrawUsage);
  effect.group.add(lattice);
  let selected = 1;
  attachEffect(attach,effect,(elapsed,_age,quality,cue,value) => {
    if(cue==="edge-family" && value!==undefined) selected=value;
    lattice.count=quality==="full"?families*members:families*12;
    for(let i=0;i<lattice.count;i++){
      const family=i%families;
      const wave=.5+.5*Math.sin(elapsed*.5-i*.102);
      chroma.setHex(family===selected-1?0xc4a6fa:0x9ba6b6).multiplyScalar(.22+.27*wave+(family===selected-1?.67:0));
      lattice.setColorAt(i,chroma);
    }
    if(lattice.instanceColor) lattice.instanceColor.needsUpdate=true;
  }, cue => cue === "edge-family");
}

export function crystals(attach: InteriorAttachment): void {
  const effect = createEffect("G09 · crystalline symmetry");
  const faceted = effect.own(new IcosahedronGeometry(1,0));
  const metal = effect.own(new MeshStandardMaterial({
    color: 0xafaec8, metalness: .66, roughness: .22, envMapIntensity: .92,
    emissive: 0x7664a6, emissiveIntensity: .3,
  }));
  const luminous = effect.own(new MeshBasicMaterial({
    color: 0xffffff, wireframe: true, transparent: true, depthWrite: false, toneMapped: false, opacity: .37,
  }));
  const copies=effect.own(new InstancedMesh(faceted,metal,48));
  const edges=effect.own(new InstancedMesh(faceted,luminous,48));
  for(const mesh of [copies,edges]){
    mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    mesh.frustumCulled=false;
  }
  const optical = new Group();
  optical.add(edges);
  effect.group.add(copies,optical);
  const facetTint = new Color();
  for (let i = 0; i < 48; i++) {
    copies.setColorAt(i, facetTint.setHex(i % 3 ? 0xc0accb : 0xe9e9fa));
    edges.setColorAt(i, facetTint.setHex(i % 3 ? 0xb496ef : 0xe7eafb));
  }
  const matrix=new Matrix4(), position=new Vector3(), size=new Vector3(), rotation=new Quaternion(), angle=new Euler();
  attachEffect(attach,effect,(elapsed,age,quality,cue) => {
    const n=quality==="full"?48:30;
    copies.count=edges.count=n;
    for(let i=0;i<n;i++){
      const tier=Math.floor(i/8), spoke=i%8, azimuth=spoke*Math.PI/4+tier*.31;
      const orbit=azimuth+Math.sin(elapsed*.18+tier*.65)*.13;
      const radius=9.2+tier*1.3+.55*Math.sin(elapsed*.28+azimuth);
      position.set(Math.cos(orbit)*radius,Math.sin(orbit)*radius*.69,-9.8-tier*6.9+.52*Math.sin(elapsed*.59+azimuth));
      rotation.setFromEuler(angle.set(spoke*.39+elapsed*.23,elapsed*.26+azimuth,azimuth+.19*Math.sin(elapsed*.57+azimuth)));
      const scale=.51+(i%3)*.27;
      size.set(scale,.99+scale,scale*.71);
      copies.setMatrixAt(i,matrix.compose(position,rotation,size));
      edges.setMatrixAt(i,matrix.compose(position,rotation,size.multiplyScalar(1.065)));
    }
    copies.instanceMatrix.needsUpdate=edges.instanceMatrix.needsUpdate=true;
    const response = cue ? MathUtils.clamp(1 - age / 2.4, 0, 1) : 0;
    metal.emissiveIntensity = .30 + response * .14;
    luminous.opacity = .48 + response * .20;
  });
}
