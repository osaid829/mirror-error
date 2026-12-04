/**
 * Procedural studio/cathedral equirectangular environment for MANIFEST.
 * Adapted from MIRROR / ERROR production `app/src/engine/render/environment.ts`.
 * No external HDRI or texture assets are loaded.
 */

import * as THREE from "three";

export interface ProceduralEnvironment {
  envMap: THREE.Texture;
  equirect: THREE.Texture;
  restore: () => void;
  dispose: () => void;
}

function paintEquirect(): HTMLCanvasElement {
  const width = 1024;
  const height = 512;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("2D canvas unavailable");

  ctx.fillStyle = "#000000";
  ctx.fillRect(0, 0, width, height);

  const sky = ctx.createLinearGradient(0, 0, 0, height * 0.22);
  sky.addColorStop(0, "#eef1f6");
  sky.addColorStop(0.45, "#aeb6c6");
  sky.addColorStop(1, "#000000");
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, width, height * 0.22);

  const bays = 16;
  const bayW = width / bays;
  const windowTop = 0.195 * height;
  const windowBottom = 0.455 * height;

  for (let i = 0; i < bays; i++) {
    const cx = (i + 0.5) * bayW;
    const violet = i % 5 === 2;
    const warm = i % 7 === 4;
    const tint = violet ? "206,192,242" : warm ? "252,244,226" : "242,245,250";

    const ww = bayW * 0.3;
    const archRadius = ww / 2;
    const archCenterY = windowTop + archRadius;

    ctx.save();
    ctx.beginPath();
    ctx.moveTo(cx - archRadius, windowBottom);
    ctx.lineTo(cx - archRadius, archCenterY);
    ctx.arc(cx, archCenterY, archRadius, Math.PI, 0, false);
    ctx.lineTo(cx + archRadius, windowBottom);
    ctx.closePath();
    ctx.clip();

    const win = ctx.createLinearGradient(0, windowTop, 0, windowBottom);
    win.addColorStop(0, `rgba(${tint},1)`);
    win.addColorStop(0.62, `rgba(${tint},0.94)`);
    win.addColorStop(1, `rgba(${tint},0.4)`);
    ctx.fillStyle = win;
    ctx.fillRect(cx - archRadius, windowTop, ww, windowBottom - windowTop);

    ctx.fillStyle = "rgba(0,0,0,0.92)";
    ctx.fillRect(cx - 1, windowTop, 2, windowBottom - windowTop);
    ctx.fillRect(cx - archRadius, height * 0.365, ww, 2);
    ctx.restore();

    if (violet) {
      ctx.fillStyle = "rgba(196,183,232,0.85)";
      ctx.fillRect(cx + archRadius - 1.5, archCenterY, 1.5, windowBottom - archCenterY);
    }
  }

  ctx.fillStyle = "rgba(222,226,236,0.85)";
  ctx.fillRect(0, height * 0.186, width, 1.5);
  ctx.fillStyle = "rgba(222,226,236,0.6)";
  ctx.fillRect(0, height * 0.462, width, 2);

  const opening = ctx.createLinearGradient(0, height * 0.02, 0, height * 0.47);
  opening.addColorStop(0, "rgba(255,255,252,1)");
  opening.addColorStop(0.55, "rgba(255,253,245,0.96)");
  opening.addColorStop(1, "rgba(248,244,234,0.5)");
  ctx.fillStyle = opening;
  ctx.fillRect(width * 0.468, height * 0.02, width * 0.064, height * 0.45);

  const ground = ctx.createLinearGradient(0, height * 0.5, 0, height);
  ground.addColorStop(0, "rgba(28,30,36,1)");
  ground.addColorStop(0.35, "rgba(8,8,11,1)");
  ground.addColorStop(1, "rgba(0,0,0,1)");
  ctx.fillStyle = ground;
  ctx.fillRect(0, height * 0.5, width, height * 0.5);

  return canvas;
}

export function createProceduralEnvironment(renderer: THREE.WebGLRenderer): ProceduralEnvironment {
  const canvas = paintEquirect();
  const equirect = new THREE.CanvasTexture(canvas);
  equirect.colorSpace = THREE.SRGBColorSpace;
  equirect.mapping = THREE.EquirectangularReflectionMapping;
  equirect.wrapS = THREE.RepeatWrapping;
  equirect.wrapT = THREE.ClampToEdgeWrapping;
  equirect.needsUpdate = true;

  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();
  const target = pmrem.fromEquirectangular(equirect);
  pmrem.dispose();

  return {
    envMap: target.texture,
    equirect,
    restore: () => {
      const generator = new THREE.PMREMGenerator(renderer);
      try {
        generator.fromEquirectangular(equirect, target);
      } finally {
        generator.dispose();
      }
    },
    dispose: () => {
      target.dispose();
      equirect.dispose();
    },
  };
}
