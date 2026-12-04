import { BoxGeometry, BufferGeometry, Color, Euler, Group, InstancedMesh, LineBasicMaterial, LineSegments, Matrix4, Mesh, MeshStandardMaterial, Quaternion, Vector3 } from "three";
import type { WORLD_IDENTITIES } from "./identity";

type Identity = (typeof WORLD_IDENTITIES)[keyof typeof WORLD_IDENTITIES];
type Own = <T extends { dispose(): void }>(resource: T) => T;
type Beam = { start: Vector3; end: Vector3; width: number; phase: number };

export function createArchitectureLayers(layers: readonly Group[], identity: Identity, random: () => number, own: Own) {
  const volume = identity.architecture === "volume";
  if (!volume && identity.architecture !== "grid") return () => {};

  const metal = own(new MeshStandardMaterial({
    color: new Color(identity.backdrop).lerp(new Color(identity.accent), .09),
    emissive: identity.secondary, emissiveIntensity: .032,
    metalness: .62, roughness: .34, envMapIntensity: .37,
  }));
  const ribbon = own(new LineBasicMaterial({
    color: new Color(identity.accent).multiplyScalar(.44),
    transparent: true, opacity: volume ? .32 : .56, depthWrite: false,
  }));
  const geometry = own(new BoxGeometry(1, 1, 1));
  const metalEdge = own(new MeshStandardMaterial({
    color: identity.secondary, emissive: identity.accent, emissiveIntensity: .19,
    metalness: .65, roughness: .29, envMapIntensity: .23,
  }));
  const stem = new Vector3(0, 1, 0);
  const vector = new Vector3(), midpoint = new Vector3(), scale = new Vector3();
  const rotation = new Quaternion(), matrix = new Matrix4();
  const animation: ((seconds: number) => void)[] = [];

  layers.forEach((layer, depth) => {
    const beams: Beam[] = [];
    const lines: Vector3[] = [];
    const point = (x: number, y: number, z: number) => new Vector3(x, y, z);
    const beam = (a: Vector3, b: Vector3, width: number) => {
      beams.push({ start: a, end: b, width, phase: random() * 6.28 });
    };
    const frame = (x: number, y: number, z: number, w: number, h: number, roll: number, width: number) => {
      const angle = new Euler(0, 0, roll);
      const center = point(x, y, z);
      const vertices = [[-w, -h], [w, -h], [w, h], [-w, h]].map(([px, py]) => point(px, py, 0).applyEuler(angle).add(center));
      for (let side = 0; side < 4; side++) {
        const a = vertices[side], b = vertices[(side + 1) % 4];
        beam(a, b, width);
        lines.push(a.clone().add(point(0, .08, .07)), b.clone().add(point(0, .08, .07)));
      }
    };
    const start = (volume ? [-10, -27, -52] : [-2.7, -13, -38])[depth];
    const step = [4.4, 7, 10][depth];
    const count = (volume ? [1, 2, 2] : [3, 4, 6])[depth];
    for (let index = 0; index < count; index++) {
      const z = start - step * index;
      const width = 6.4 + depth * 2.3 + index * .44;
      if (volume) {
        frame(-width * 1.05, .35, z, 2.65, 3.7, .14 + index * .08, .13);
        frame(width * 1.13, -.20, z - 2.8, 2.8, 3.95, -.26 - index * .08, .12);
      } else {
        frame(0, -.2, z, width, width * .74, 0, .17);
        for (const side of [-1, 1]) {
          const x = side * (width - 1.4);
          beam(point(x, -4.2, z), point(x * 1.16, -4.2, z - step), .25);
          lines.push(point(x - side, 3.8, z), point(x * 1.16 - side, 3.8, z - step));
        }
      }
    }

    function place(mesh: InstancedMesh, index: number, item: Beam, movement = 0) {
      vector.subVectors(item.end, item.start);
      const length = vector.length();
      rotation.setFromUnitVectors(stem, vector.divideScalar(length));
      midpoint.addVectors(item.start, item.end).multiplyScalar(.5);
      midpoint.y += movement;
      scale.set(item.width, length, item.width);
      matrix.compose(midpoint, rotation, scale);
      mesh.setMatrixAt(index, matrix);
    }

    const structure = own(new InstancedMesh(geometry, metal, beams.length));
    structure.name = "Architectural ribs";
    const shade = new Color();
    beams.forEach((item, i) => {
      place(structure, i, item);
      shade.setScalar(.68 + random() * .32);
      structure.setColorAt(i, shade);
    });
    layer.add(structure, new LineSegments(own(new BufferGeometry().setFromPoints(lines)), ribbon));

    const detached = beams.filter((_, index) => index % 5 === 2);
    if (volume || depth === 2 || !detached.length) return;
    const trims = own(new InstancedMesh(geometry, metalEdge, detached.length));
    trims.name = "Suspended architectural fragments";
    trims.frustumCulled = false;
    for (const item of detached) {
      item.start = item.start.clone().lerp(item.end, .19).add(point(.05, .18, .16));
      item.end = item.end.clone().lerp(item.start, .23).add(point(.05, .18, .16));
      item.width *= .38;
    }
    const move = (seconds: number) => {
      detached.forEach((item, i) => place(trims, i, item, Math.sin(seconds * (.22 + i % 4 * .058) + item.phase) * .28));
      trims.instanceMatrix.needsUpdate = true;
    };
    move(0);
    layer.add(trims);
    animation.push(move);
  });

  if (volume) {
    const base = new Mesh(geometry, metal);
    base.position.set(0, -3.35, -21);
    base.scale.set(37, .20, 52);
    layers[1].add(base);
  }
  return (seconds: number) => animation.forEach(update => update(seconds));
}
