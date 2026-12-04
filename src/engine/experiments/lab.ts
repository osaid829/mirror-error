import * as THREE from "three";

export const IVORY = 0xe7e5df;
export const VIOLET = 0xc4a5f7;
export const MERCURY = 0x949cab;
export type Point = readonly [number, number, number];
export type Segment = readonly [Point, Point];

export function lab(signal: AbortSignal) {
  signal.throwIfAborted();
  const group = new THREE.Group();
  group.name = "Dimensional experiment";
  const first = new THREE.Group(), second = new THREE.Group();
  group.add(first, second);
  const resources = new Set<{ dispose(): void }>();
  const own = <T extends { dispose(): void }>(value: T): T => {
    resources.add(value);
    return value;
  };

  const mesh = (parent: THREE.Group, geometry: THREE.BufferGeometry, color: number, opacity = 1) => {
    const object = new THREE.Mesh(own(geometry), own(new THREE.MeshBasicMaterial({
      color, opacity, transparent: opacity < 1, side: THREE.DoubleSide, fog: false,
      depthWrite: opacity === 1, toneMapped: false,
    })));
    parent.add(object);
    return object;
  };

  const lines = (parent: THREE.Group, capacity: number, color: number, opacity = 1) => {
    const buffer = new THREE.BufferAttribute(new Float32Array(capacity * 6), 3).setUsage(THREE.DynamicDrawUsage);
    const geometry = own(new THREE.BufferGeometry());
    geometry.setAttribute("position", buffer);
    const object = new THREE.LineSegments(geometry, own(new THREE.LineBasicMaterial({
      color, opacity, transparent: opacity < 1, fog: false, toneMapped: false,
    })));
    object.frustumCulled = false;
    parent.add(object);
    return {
      object,
      set(segments: readonly Segment[]) {
        if (segments.length > capacity) throw new RangeError("Experiment line geometry exceeds its budget.");
        let i = 0;
        for (const [a, b] of segments) {
          buffer.setXYZ(i++, a[0], a[1], a[2]);
          buffer.setXYZ(i++, b[0], b[1], b[2]);
        }
        geometry.setDrawRange(0, i);
        buffer.needsUpdate = true;
      },
    };
  };

  const rods = (parent: THREE.Group, capacity: number, color: number, radius: number) => {
    const geometry = own(new THREE.CylinderGeometry(radius, radius, 1, 6, 1, true));
    const material = own(new THREE.MeshStandardMaterial({
      color, emissive: color, emissiveIntensity: .34, roughness: .25, metalness: .61, envMapIntensity: .94, fog: false,
    }));
    const object = own(new THREE.InstancedMesh(geometry, material, capacity));
    object.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    object.frustumCulled = false;
    parent.add(object);
    const unit = new THREE.Vector3(0, 1, 0);
    const start = new THREE.Vector3(), end = new THREE.Vector3(), direction = new THREE.Vector3();
    const scale = new THREE.Vector3(), rotation = new THREE.Quaternion(), matrix = new THREE.Matrix4();
    return {
      object,
      set(segments: readonly Segment[]) {
        if (segments.length > capacity) throw new RangeError("Experiment rod geometry exceeds its budget.");
        let count = 0;
        for (const [a, b] of segments) {
          start.set(...a);
          end.set(...b);
          direction.subVectors(end, start);
          const length = direction.length();
          if (length < 1e-8) continue;
          rotation.setFromUnitVectors(unit, direction.divideScalar(length));
          scale.set(1, length + radius * .4, 1);
          object.setMatrixAt(count++, matrix.compose(start.lerp(end, .5), rotation, scale));
        }
        object.count = count;
        object.instanceMatrix.needsUpdate = true;
      },
    };
  };

  return {
    group, first, second, mesh, lines, rods, own,
    layout(aspect: number) {
      const narrow = aspect < 1.05;
      group.position.set(narrow ? 0 : 1.7, narrow ? 1.68 : 0.1, 0);
      const scale = narrow ? Math.min(0.69, aspect * 1.43) : Math.min(1.0, aspect * 0.76);
      const spread = narrow ? scale * 1.44 : scale * 1.67;
      first.position.x = -spread;
      second.position.x = spread;
      first.scale.setScalar(scale);
      second.scale.setScalar(scale);
    },
    dispose() {
      group.clear();
      for (const resource of resources) resource.dispose();
      resources.clear();
    },
  };
}

export function loop(radius: number, z = 0, count = 48): Segment[] {
  const point = (index: number): Point => [
    radius * Math.cos(index * Math.PI * 2 / count),
    radius * Math.sin(index * Math.PI * 2 / count), z,
  ];
  return Array.from({ length: count }, (_, i) => [point(i), point(i + 1)]);
}
