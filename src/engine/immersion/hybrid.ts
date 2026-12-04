import {
  Box3, BoxGeometry, Color, DataTexture, EquirectangularReflectionMapping, Group, IcosahedronGeometry, LinearSRGBColorSpace, Mesh, MeshStandardMaterial,
  PlaneGeometry, RepeatWrapping, SRGBColorSpace, Texture, Vector3,
} from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { EXRLoader } from "three/addons/loaders/EXRLoader.js";
import type { Gate } from "../nexus/registry";
import { HYBRID_ASSIGNMENTS } from "./mediaAuthority";
import type { InteriorAttachment } from "./world";
import { createEffect } from "./cinematic/effect";

const MEDIA = "/media/living/";

async function bytes(path: string, signal: AbortSignal) {
  const response = await fetch(MEDIA + path, { signal });
  if (!response.ok) throw new Error(`Scene asset returned ${response.status}`);
  return response.arrayBuffer();
}

async function studioTexture(signal: AbortSignal) {
  const loader = new EXRLoader();
  const data = loader.parse(await bytes("materials/studio-small-02.exr", signal));
  // EXRLoader.loadAsync is normally responsible for turning this parsed data into a texture.
  const texture = new DataTexture(data.data, data.width, data.height, data.format, data.type);
  texture.colorSpace = data.colorSpace ?? LinearSRGBColorSpace;
  texture.mapping = EquirectangularReflectionMapping;
  texture.needsUpdate = true;
  return texture;
}

async function concreteTexture(file: string, signal: AbortSignal, color = false) {
  const response = await fetch(MEDIA + "materials/" + file, { signal });
  if (!response.ok) throw new Error(`Material returned ${response.status}`);
  const image = await createImageBitmap(await response.blob());
  const texture = new Texture(image);
  if (color) texture.colorSpace = SRGBColorSpace;
  texture.wrapS = texture.wrapT = RepeatWrapping;
  texture.repeat.set(5, 7);
  texture.needsUpdate = true;
  return { texture, dispose: () => { texture.dispose(); image.close(); } };
}

function inspectModel(group: Group) {
  const geometry = new Set<{ dispose(): void }>();
  const materials = new Set<MeshStandardMaterial>();
  group.traverse(node => {
    if (!(node instanceof Mesh)) return;
    geometry.add(node.geometry);
    for (const material of Array.isArray(node.material) ? node.material : [node.material]) {
      if (material instanceof MeshStandardMaterial) materials.add(material);
    }
  });
  return {
    materials,
    dispose() {
      for (const item of geometry) item.dispose();
      for (const item of materials) item.dispose();
    },
  };
}

export async function attachHybridEnvironment(gate: Gate, attach: InteriorAttachment, signal: AbortSignal): Promise<void> {
  const assignment = HYBRID_ASSIGNMENTS[gate.id];
  if (!assignment || signal.aborted) return;
  const effect = createEffect(`${gate.id} · MIRROR LIBRARY assets`);
  let live = true;
  const detach = attach(effect.group, () => { live = false; effect.dispose(); }, 1);
  try {
    const [studio, diffuse, roughness, gltf] = await Promise.all([
      assignment.studio ? studioTexture(signal).catch(() => null) : null,
      assignment.concrete ? concreteTexture("painted-concrete-02.jpg", signal, true).catch(() => null) : null,
      assignment.concrete ? concreteTexture("painted-concrete-02-roughness.png", signal).catch(() => null) : null,
      assignment.model ? bytes("architecture/" + assignment.model, signal)
        .then(data => new GLTFLoader().parseAsync(data, "")).catch(() => null) : null,
    ]);
    const ownedModel = gltf && inspectModel(gltf.scene);
    if (!live || signal.aborted) {
      studio?.dispose();
      diffuse?.dispose();
      roughness?.dispose();
      ownedModel?.dispose();
      detach();
      return;
    }
    if (studio) effect.own(studio);
    if (diffuse) effect.own(diffuse);
    if (roughness) effect.own(roughness);
    if (ownedModel) effect.own(ownedModel);
    if (gltf && ownedModel) {
      for (const material of ownedModel.materials) {
        material.envMap = studio;
        material.envMapIntensity = studio ? .56 : .5;
      }
      const bounds = new Box3().setFromObject(gltf.scene);
      const size = bounds.getSize(new Vector3());
      const center = bounds.getCenter(new Vector3());
      if (Number.isFinite(bounds.min.y) && Math.max(size.x, size.y, size.z) > 0) {
        gltf.scene.position.set(-center.x, -bounds.min.y, -center.z);
        for (const placement of assignment.placements ?? []) {
          const landmark = new Group();
          landmark.add(gltf.scene.clone(true));
          landmark.position.set(...placement.point);
          landmark.rotation.set(0, placement.yaw, placement.roll ?? 0);
          landmark.scale.setScalar(placement.size / Math.max(size.x, size.y, size.z));
          effect.group.add(landmark);
        }
      }
    }
    if (diffuse) {
      const material = effect.own(new MeshStandardMaterial({
        color: new Color(0x635d68), map: diffuse.texture, roughnessMap: roughness?.texture ?? null,
        roughness: .91, metalness: .06,
      }));
      if (gate.id === "G03") {
        const floor = new Mesh(effect.own(new PlaneGeometry(36, 52)), material);
        floor.rotation.x = -Math.PI / 2;
        floor.position.set(0, -2.47, -24);
        effect.group.add(floor);
      } else {
        const slab = effect.own(new BoxGeometry(2.1, .32, 5.8));
        for (const side of [-1, 1]) for (let index = 0; index < 5; index++) {
          const plinth = new Mesh(slab, material);
          plinth.position.set(side * (7.4 + index * .33), -4.05, -9 - index * 5.5);
          effect.group.add(plinth);
        }
      }
    }
    if (gate.id === "G09" && studio) {
      const geometry = effect.own(new IcosahedronGeometry(1, 0));
      const material = effect.own(new MeshStandardMaterial({
        color: 0xa6a1b1, metalness: .88, roughness: .23, envMap: studio, envMapIntensity: .73,
      }));
      for (let index = 0; index < 4; index++) {
        const facet = new Mesh(geometry, material);
        facet.position.set((index % 2 ? 1 : -1) * (8.9 + index * .7), 2.6 - index * 1.4, -19 - index * 3.4);
        facet.scale.set(1.25, 2.4, .8);
        facet.rotation.set(index * .72, .53, index * .28);
        effect.group.add(facet);
      }
    }
    if (!effect.group.children.length) detach();
  } catch {
    detach();
  }
}
