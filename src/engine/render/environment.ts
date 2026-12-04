/**
 * Self-generated studio/architecture environment.
 *
 * No external HDRI or texture is used. A small equirectangular canvas is
 * painted procedurally, then prefiltered with Three.js PMREMGenerator for
 * physically based chrome. The same canvas is kept as a plain sampler for the
 * custom optical-glass shader, which needs equirectangular lookups rather
 * than a PMREM cube.
 */

import * as THREE from "three";

export interface ProceduralEnvironment {
  envMap: THREE.Texture;
  equirect: THREE.Texture;
  restore: () => void;
  dispose: () => void;
}

function paintEquirect(): HTMLCanvasElement {
  const width = 2048;
  const height = 1024;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("2D canvas unavailable");

  // Hard-edged, extreme-contrast panorama. Chrome reads as chrome only when
  // it reflects a scene that is mostly black with a few blown openings; a
  // smooth grey gradient turns the metal into plastic.
  ctx.fillStyle = "#000000";
  ctx.fillRect(0, 0, width, height);

  // ------------------------------------------------------------------
  // Sky band: bright at the zenith, cut by dark cloud bars.
  // ------------------------------------------------------------------
  const sky = ctx.createLinearGradient(0, 0, 0, height * 0.2);
  sky.addColorStop(0, "#eef1f6");
  sky.addColorStop(0.45, "#aeb6c6");
  sky.addColorStop(1, "#000000");
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, width, height * 0.2);

  for (let i = 0; i < 26; i++) {
    const y = (i * 0.0068 + 0.005) * height;
    const h = (0.004 + ((i * 7) % 5) * 0.0035) * height;
    const x = ((i * 311) % 2048) - 300;
    const w = 380 + ((i * 173) % 700);
    const g = ctx.createLinearGradient(0, y, 0, y + h);
    g.addColorStop(0, "rgba(0,0,0,0)");
    g.addColorStop(0.5, `rgba(6,7,10,${0.5 + (i % 3) * 0.16})`);
    g.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = g;
    ctx.fillRect(x, y, w, h);
  }

  // ------------------------------------------------------------------
  // Sixteen bays: pure black piers framing hard, tall lit arches.
  // ------------------------------------------------------------------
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

    // Mullions cut the opening into slivers of light.
    ctx.fillStyle = "rgba(0,0,0,0.92)";
    ctx.fillRect(cx - 1.6, windowTop, 3.2, windowBottom - windowTop);
    ctx.fillRect(cx - archRadius, height * 0.365, ww, 3);
    ctx.restore();

    // A single hard violet edge on one side of every fifth bay.
    if (violet) {
      ctx.fillStyle = "rgba(196,183,232,0.85)";
      ctx.fillRect(cx + archRadius - 2, archCenterY, 2, windowBottom - archCenterY);
    }
  }

  // ------------------------------------------------------------------
  // Cornice bands: hard horizontal lines that chrome turns into streaks.
  // ------------------------------------------------------------------
  ctx.fillStyle = "rgba(222,226,236,0.85)";
  ctx.fillRect(0, height * 0.186, width, 2.5);
  ctx.fillStyle = "rgba(222,226,236,0.6)";
  ctx.fillRect(0, height * 0.462, width, 3.5);
  ctx.fillStyle = "rgba(150,156,170,0.3)";
  ctx.fillRect(0, height * 0.474, width, 1.5);

  // ------------------------------------------------------------------
  // The great opening: the single brightest object in the panorama.
  // ------------------------------------------------------------------
  const opening = ctx.createLinearGradient(0, height * 0.02, 0, height * 0.47);
  opening.addColorStop(0, "rgba(255,255,252,1)");
  opening.addColorStop(0.55, "rgba(255,253,245,0.96)");
  opening.addColorStop(1, "rgba(248,244,234,0.5)");
  ctx.fillStyle = opening;
  ctx.fillRect(width * 0.468, height * 0.02, width * 0.064, height * 0.45);

  // ------------------------------------------------------------------
  // Ground: near black, with a wet strip of mirrored verticals.
  // ------------------------------------------------------------------
  const ground = ctx.createLinearGradient(0, height * 0.5, 0, height);
  ground.addColorStop(0, "rgba(28,30,36,1)");
  ground.addColorStop(0.35, "rgba(8,8,11,1)");
  ground.addColorStop(1, "rgba(0,0,0,1)");
  ctx.fillStyle = ground;
  ctx.fillRect(0, height * 0.5, width, height * 0.5);

  for (let i = 0; i < bays; i++) {
    const cx = (i + 0.5) * bayW;
    const streak = ctx.createLinearGradient(cx - bayW * 0.11, 0, cx + bayW * 0.11, 0);
    streak.addColorStop(0, "rgba(190,196,210,0)");
    streak.addColorStop(0.5, "rgba(190,196,210,0.24)");
    streak.addColorStop(1, "rgba(190,196,210,0)");
    ctx.fillStyle = streak;
    ctx.fillRect(cx - bayW * 0.11, height * 0.5, bayW * 0.22, height * 0.28);
  }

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
