import * as THREE from "three";
import { smooth } from "../BreachJourney";
import { createMercuryMaterial, createRadialTexture } from "../manifest/render/materials";

export const GENESIS_DURATION = 3.5;
export const GENESIS_REDUCED_DURATION = 0.55;
export const GENESIS_RESOLVE = 1.4;
const SECTORS = 6;
const SHARDS_PER_SECTOR = 10;
const FILAMENT_STEPS = 58;
const TURN = Math.PI * 2;

function mercuryRing() {
  const geometry = new THREE.TorusGeometry(1, 0.21, 16, 80);
  const position = geometry.attributes.position;
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i), y = position.getY(i);
    const angle = Math.atan2(y, x);
    const radius = 1 + 0.14 * Math.cos(3 * angle);
    position.setXYZ(i, x * radius, y * radius * 0.75,
      position.getZ(i) + 0.32 * Math.sin(3 * angle));
  }
  geometry.computeVertexNormals();
  return geometry;
}

export class Genesis {
  readonly entrance = new THREE.Group();
  readonly projection = { x: 0.68, y: 0.62 };
  readonly anchor = new THREE.Vector3();
  readonly fold = new THREE.Group();

  private readonly chrome = createMercuryMaterial();
  private readonly ringGeometry = mercuryRing();
  private readonly ring = new THREE.Mesh(this.ringGeometry, this.chrome);
  private readonly orbitGeometry = new THREE.RingGeometry(1.46, 1.47, 128);
  private readonly orbitMaterial = new THREE.MeshBasicMaterial({ color: 0xb49bfa, side: THREE.DoubleSide, fog: false });
  private readonly orbits = new THREE.Group();
  private readonly shardGeometry = new THREE.BufferGeometry();
  private readonly shardMaterial = createMercuryMaterial();
  private readonly shards = new THREE.InstancedMesh(this.shardGeometry, this.shardMaterial, SECTORS * SHARDS_PER_SECTOR);
  private readonly filamentGeometry = new THREE.BufferGeometry();
  private readonly filamentMaterial = new THREE.LineBasicMaterial({
    color: 0xc9b1ff, transparent: true, depthWrite: false, fog: false,
  });
  private readonly filaments = new THREE.LineSegments(this.filamentGeometry, this.filamentMaterial);
  private readonly glowTexture = createRadialTexture("rgba(246,235,255,0.96)", "rgba(152,105,237,0.34)", "rgba(90,46,155,0)");
  private readonly glowMaterial = new THREE.SpriteMaterial({
    map: this.glowTexture, depthTest: false, depthWrite: false, blending: THREE.AdditiveBlending, fog: false,
  });
  private readonly singularity = new THREE.Sprite(this.glowMaterial);
  private readonly lip = new THREE.Mesh(this.orbitGeometry, this.orbitMaterial);
  private orbitTime = 0;
  private readonly dummy = new THREE.Object3D();
  private readonly projected = new THREE.Vector3();
  private readonly initialEye = new THREE.Vector3();
  private readonly initialRotation = new THREE.Quaternion();
  private readonly targetEye = new THREE.Vector3();
  private readonly offset = new THREE.Vector3();
  private readonly aim = new THREE.Object3D();

  constructor() {
    this.entrance.name = "MANIFEST anomaly";
    this.entrance.visible = false;
    this.chrome.fog = false;
    this.chrome.emissive.setHex(0x58417f);
    this.chrome.emissiveIntensity = 0.24;
    this.ring.rotation.set(0.32, -0.24, 0.26);
    const outer = new THREE.Mesh(this.orbitGeometry, this.orbitMaterial);
    outer.scale.set(1.13, 0.47, 1);
    outer.rotation.set(0.38, -0.20, -0.31);
    const inner = new THREE.Mesh(this.orbitGeometry, this.orbitMaterial);
    inner.scale.set(0.95, 0.62, 1);
    inner.rotation.set(-0.40, 0.25, 0.57);
    this.orbits.add(outer, inner);
    this.entrance.add(this.ring, this.orbits);

    this.shardGeometry.setAttribute("position", new THREE.Float32BufferAttribute([
      -0.72, -0.21, 0, 0.17, -0.32, 0, 0.07, 0.03, 0.17,
      0.17, -0.32, 0, 0.83, 0.08, 0, 0.07, 0.03, 0.17,
      0.83, 0.08, 0, -0.15, 0.32, 0, 0.07, 0.03, 0.17,
      -0.15, 0.32, 0, -0.72, -0.21, 0, 0.07, 0.03, 0.17,
    ], 3));
    this.shardGeometry.computeVertexNormals();
    this.shardMaterial.fog = false;
    this.shardMaterial.envMapIntensity = 2.0;
    this.shards.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.shards.frustumCulled = false;
    const tint = new THREE.Color();
    for (let i = 0; i < this.shards.count; i++) {
      tint.setHex(i % 3 === 0 ? 0xf3ecff : i % 3 === 1 ? 0xcfbcec : 0xa492c6);
      this.shards.setColorAt(i, tint);
    }
    const lines = new Float32Array(FILAMENT_STEPS * SECTORS * 6);
    let cursor = 0;
    for (let step = 0; step < FILAMENT_STEPS; step++) {
      for (let arm = 0; arm < SECTORS; arm++) {
        for (let endpoint = 0; endpoint < 2; endpoint++) {
          const t = (step + endpoint) / FILAMENT_STEPS;
          const angle = arm * TURN / SECTORS + 3.8 * t;
          const radius = 0.08 + 4.5 * t * t;
          lines[cursor++] = Math.cos(angle) * radius;
          lines[cursor++] = Math.sin(angle) * radius;
          lines[cursor++] = -t * 1.6;
        }
      }
    }
    this.filamentGeometry.setAttribute("position", new THREE.BufferAttribute(lines, 3));
    this.fold.name = "GENESIS folded space";
    this.singularity.position.z = 0.15;
    this.singularity.renderOrder = 2;
    this.fold.add(this.shards, this.filaments, this.lip, this.singularity);
    this.fold.visible = false;
  }

  updateEntrance(camera: THREE.PerspectiveCamera, time: number, still: boolean, frozen: boolean) {
    const portrait = camera.aspect < 0.82;
    const depth = 30;
    const span = Math.tan((portrait ? 67 : 54) * Math.PI / 360) * depth;
    this.anchor.set((portrait ? 0.42 : 0.46) * span * camera.aspect,
      5.5 - depth * 0.0048 + (portrait ? 0.16 : -0.18) * span, -94 - depth);
    this.entrance.position.copy(this.anchor);
    this.entrance.scale.setScalar(portrait ? 0.78 : 1.31);
    if (!frozen) this.orbitTime = time;
    this.entrance.rotation.y = still ? 0 : 0.19 * Math.sin(this.orbitTime * 0.55);
    this.orbits.rotation.z = still ? 0 : this.orbitTime * 0.13;
    camera.updateMatrixWorld();
    this.projected.copy(this.anchor).project(camera);
    this.projection.x = THREE.MathUtils.clamp((this.projected.x + 1) * 0.5, 0.21, 0.79);
    this.projection.y = THREE.MathUtils.clamp((1 - this.projected.y) * 0.5, 0.29, 0.69);
  }

  begin(camera: THREE.PerspectiveCamera) {
    this.initialEye.copy(camera.position);
    this.initialRotation.copy(camera.quaternion);
  }

  suspend(camera: THREE.PerspectiveCamera, seconds: number, still: boolean) {
    const approach = still ? 0 : smooth(0, 0.98, seconds);
    this.targetEye.lerpVectors(this.initialEye, this.anchor, 0.63);
    camera.position.lerpVectors(this.initialEye, this.targetEye, approach);
    this.aim.position.copy(camera.position);
    this.aim.lookAt(this.anchor);
    // A camera's forward axis is opposite an Object3D's look axis.
    this.aim.rotateY(Math.PI);
    camera.quaternion.copy(this.initialRotation).slerp(this.aim.quaternion, approach);
  }

  fracture(camera: THREE.PerspectiveCamera, seconds: number, laboratory: boolean, compact: boolean) {
    const collapse = smooth(0.65, 1.43, seconds);
    const unfolding = smooth(1.4, 2.53, seconds);
    const opening = smooth(0.39, 0.79, seconds);
    const strength = opening * (1 - unfolding);
    this.fold.visible = strength > 0.006;
    if (!this.fold.visible) return;
    this.fold.position.copy(this.offset.set(0, 0, -5.3).applyQuaternion(camera.quaternion)).add(camera.position);
    this.fold.quaternion.copy(camera.quaternion);
    this.glowMaterial.opacity = strength * (0.16 + 0.54 * collapse);
    this.singularity.scale.setScalar(0.55 + collapse * 1.67 + unfolding * 0.66);
    this.lip.scale.setScalar(0.26 + 0.92 * (1 - collapse) + 0.7 * unfolding);
    this.lip.rotation.set(0.25 * strength, 0.13, -0.48);
    const rows = compact ? 6 : SHARDS_PER_SECTOR;
    this.shards.count = rows * SECTORS;
    for (let row = 0; row < rows; row++) {
      const depth = row / (rows - 1);
      const radius = (0.34 + depth * 6.9) * (1 - 0.88 * collapse) + 4.4 * unfolding;
      const spiral = collapse * (1.1 + 2.9 * depth) + unfolding * 0.72 + depth * 1.33;
      const size = strength * (0.22 + depth * 2.4);
      for (let sector = 0; sector < SECTORS; sector++) {
        const theta = sector * TURN / SECTORS + spiral;
        this.dummy.position.set(Math.cos(theta) * radius, Math.sin(theta) * radius,
          -depth * 3.1 + collapse * depth * 2.0 - unfolding * 2.7);
        this.dummy.rotation.set(depth * 1.6 - collapse, 1.5 * collapse + depth, theta + depth * 0.68);
        this.dummy.scale.set(size, size * (0.53 + 0.42 * depth), size);
        this.dummy.updateMatrix();
        this.shards.setMatrixAt(row * SECTORS + sector, this.dummy.matrix);
      }
    }
    this.shards.instanceMatrix.needsUpdate = true;
    this.filamentMaterial.opacity = strength * (laboratory ? 0.72 : 0.44);
    this.filamentGeometry.setDrawRange(0, Math.floor(FILAMENT_STEPS * (laboratory ? unfolding : opening)) * SECTORS * 2);
    this.filaments.rotation.z = collapse * 1.9;
  }

  release() {
    this.fold.removeFromParent();
    this.fold.visible = false;
  }

  dispose() {
    this.release();
    this.entrance.removeFromParent();
    this.shards.dispose();
    this.shardGeometry.dispose();
    this.shardMaterial.dispose();
    this.ringGeometry.dispose();
    this.chrome.dispose();
    this.orbitGeometry.dispose();
    this.orbitMaterial.dispose();
    this.filamentGeometry.dispose();
    this.filamentMaterial.dispose();
    this.glowMaterial.dispose();
    this.glowTexture.dispose();
  }
}
