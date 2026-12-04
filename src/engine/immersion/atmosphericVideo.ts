import {
  DataTexture, LinearFilter, MathUtils, Mesh, MeshBasicMaterial, PlaneGeometry, SRGBColorSpace, Texture, TextureLoader, VideoTexture,
} from "three";
import type { GateId } from "../nexus/registry";
import { CLIP_SLOTS, clipSlotForGate, type ClipSlot } from "./mediaAuthority";
import { createEffect } from "./cinematic/effect";
import type { InteriorAttachment } from "./world";

interface Clip { poster: string; video?: string }
type Catalog = Partial<Record<ClipSlot, Clip>>;
const BASE = "/media/living/atmosphere/";

// Placement stays fixed in the world, behind the authored geometry and science.
const PROJECTION = {
  G03: { position: [0, 2, -8], width: 108, yaw: -.04, roll: .005, sweep: .87, tint: 0xb3c0d0, opacity: .40 },
  G04: { position: [0, 1.5, -8], width: 105, yaw: 0, roll: -.06, sweep: .84, tint: 0xd9b9a6, opacity: .58 },
  G05: { position: [0, 1, -8], width: 104, yaw: .06, roll: -.13, sweep: .85, tint: 0xd6c1f3, opacity: .52 },
  G06: { position: [0, 1, -10], width: 110, yaw: -.12, roll: .14, sweep: .86, tint: 0xa1acd5, opacity: .36 },
  G07: { position: [0, 2, -8], width: 114, yaw: .075, roll: -.06, sweep: .91, tint: 0xb4afdf, opacity: .55 },
  G09: { position: [0, 2, -9], width: 108, yaw: -.075, roll: .12, sweep: .87, tint: 0xb5bedc, opacity: .38 },
  G10: { position: [0, 2, -10], width: 111, yaw: .03, roll: -.08, sweep: .83, tint: 0xebcfc3, opacity: .44 },
  G11: { position: [0, 3, -11], width: 112, yaw: -.045, roll: .06, sweep: .89, tint: 0xc1b6e6, opacity: .54 },
} as const satisfies Partial<Record<GateId, {
  position: readonly [number, number, number]; width: number; yaw: number; roll: number;
  sweep: number; tint: number; opacity: number;
}>>;

export function readClipCatalog(value: unknown): Catalog {
  const catalog: Catalog = {};
  if (!value || typeof value !== "object") return catalog;
  const entries = value as Record<string, unknown>;
  for (const slot of Object.keys(CLIP_SLOTS) as ClipSlot[]) {
    const clip = entries[slot];
    if (!clip || typeof clip !== "object" || !("poster" in clip) || typeof clip.poster !== "string" ||
        !/^[a-z0-9][a-z0-9_-]*\.(webp|jpe?g|png)$/i.test(clip.poster)) continue;
    const video = "video" in clip && typeof clip.video === "string" && /^[a-z0-9][a-z0-9_-]*\.(mp4|webm)$/i.test(clip.video)
      ? clip.video : undefined;
    catalog[slot] = { poster: clip.poster, video };
  }
  return catalog;
}

let catalog: Promise<Catalog> | undefined;
let currentDecoder: (() => void) | undefined;

async function availableClips(): Promise<Catalog> {
  return catalog ??= fetch(BASE + "index.json")
    .then(response => response.ok ? response.json() : {})
    .then(readClipCatalog)
    .catch(() => ({}));
}

export async function attachAtmosphericVideo(gate: GateId, attach: InteriorAttachment, signal: AbortSignal): Promise<void> {
  const slot = clipSlotForGate(gate);
  const projection = PROJECTION[gate as keyof typeof PROJECTION];
  if (!slot || !projection || signal.aborted) return;
  const clip = (await availableClips())[slot];
  if (!clip || signal.aborted) return;
  let poster: Texture;
  try { poster = await new TextureLoader().loadAsync(BASE + clip.poster); } catch { return; }
  if (signal.aborted) { poster.dispose(); return; }
  poster.colorSpace = SRGBColorSpace;
  const effect = createEffect(`${gate} · ${slot} atmosphere`);
  effect.own(poster);
  const width = 64;
  const weights = new Uint8Array(width * width * 4);
  for (let y = 0; y < width; y++) for (let x = 0; x < width; x++) {
    const horizontal = Math.min(x, width - 1 - x);
    const vertical = Math.min(y, width - 1 - y);
    const fade = MathUtils.smoothstep(horizontal, 0, 12) * MathUtils.smoothstep(vertical, 0, 11);
    const offset = (x + y * width) * 4;
    // World-space side wings keep the entire central science sightline clear.
    const wings = MathUtils.smoothstep(Math.abs(x / (width - 1) - .5), .19, .36);
    weights.fill(Math.round(255 * fade * wings), offset, offset + 4);
  }
  const feather = effect.own(new DataTexture(weights, width, width));
  feather.minFilter = feather.magFilter = LinearFilter;
  feather.needsUpdate = true;
  const material = effect.own(new MeshBasicMaterial({
    map: poster, alphaMap: feather, transparent: true, opacity: projection.opacity,
    color: projection.tint, depthWrite: false, fog: true,
  }));
  const geometry = effect.own(new PlaneGeometry(projection.width, projection.width * 9 / 16, 32, 12));
  const positions = geometry.attributes.position;
  // The clip's 16:9 proportions follow the arc length. This is a partial surround.
  const radius = projection.width / (2 * projection.sweep);
  for (let i = 0; i < positions.count; i++) {
    const angle = positions.getX(i) / radius;
    const y = positions.getY(i);
    const depth = radius - y * y * .006;
    positions.setXYZ(i, depth * Math.sin(angle), y, -depth * Math.cos(angle));
  }
  const surface = new Mesh(geometry, material);
  surface.name = "Peripheral atmosphere";
  const [x, y, z] = projection.position;
  surface.position.set(x, y, z);
  surface.rotation.set(0, projection.yaw, projection.roll);
  effect.group.add(surface);

  let video: HTMLVideoElement | undefined;
  let texture: VideoTexture | undefined;
  let failed = false;
  let allowed = false;
  let disposed = false;
  let elapsed = 0;
  let collapseAge = Infinity;
  const releaseDecoder = () => {
    if (currentDecoder === releaseDecoder) currentDecoder = undefined;
    material.map = poster;
    texture?.dispose();
    texture = undefined;
    const element = video;
    video = undefined;
    if (element) {
      element.onplaying = element.onerror = element.onwaiting = null;
      element.pause();
      element.removeAttribute("src");
      element.load();
    }
  };
  const sync = () => {
    if (!allowed || document.hidden || !clip.video || disposed || signal.aborted) { releaseDecoder(); return; }
    if (failed || video) return;
    currentDecoder?.();
    currentDecoder = releaseDecoder;
    const element = document.createElement("video");
    element.muted = true;
    element.playsInline = true;
    element.loop = true;
    element.preload = "metadata";
    const fail = () => {
      if (video !== element) return;
      failed = true;
      releaseDecoder();
    };
    element.onplaying = () => {
      if (video !== element) return;
      texture ??= new VideoTexture(element);
      texture.colorSpace = SRGBColorSpace;
      material.map = texture;
    };
    element.onwaiting = () => { if (video === element) material.map = poster; };
    element.onerror = fail;
    video = element;
    element.src = BASE + clip.video;
    void element.play().catch(fail);
  };
  const dispose = () => {
    disposed = true;
    releaseDecoder();
    document.removeEventListener("visibilitychange", sync);
    signal.removeEventListener("abort", releaseDecoder);
    effect.dispose();
  };
  attach(effect.group, dispose, 2, (delta, quality, reduced) => {
    const next = quality === "full" && !reduced;
    if (allowed !== next) { allowed = next; sync(); }
    elapsed += delta;
    collapseAge += delta;
    const collapse = reduced ? 0 : MathUtils.smoothstep(collapseAge, 2.4, 4.8) * (1 - MathUtils.smoothstep(collapseAge, 5.5, 9.5));
    const drift = gate === "G04" ? .005 : .023;
    surface.rotation.y = projection.yaw + (reduced ? 0 : drift * Math.sin(elapsed * .16));
    material.opacity = projection.opacity * (quality === "full" ? 1 : .83) * (1 - .64 * collapse);
  }, (cue) => {
    if (gate === "G11" && cue === "reveal") collapseAge = 0;
  });
  if (!disposed) {
    document.addEventListener("visibilitychange", sync);
    signal.addEventListener("abort", releaseDecoder, { once: true });
  }
}
