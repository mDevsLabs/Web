import * as T from 'three';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import type { Game } from '../game.ts';
import type { Quality } from '../types.ts';

/** Retient le tampon réellement utilisé par la passe scène, avant les échanges du composeur. */
export class SceneDepthPass extends RenderPass {
  onDepth?: (depth: T.DepthTexture | null) => void;

  override render(renderer: T.WebGLRenderer, writeBuffer: T.WebGLRenderTarget, readBuffer: T.WebGLRenderTarget): void {
    super.render(renderer, writeBuffer, readBuffer, 0, false);
    this.onDepth?.(this.renderToScreen ? null : readBuffer.depthTexture);
  }
}

/** La conversion couleur peut réutiliser le tampon scène : ne pas effacer sa profondeur. */
export class ColorOnlyOutputPass extends OutputPass {
  constructor() {
    super();
    this.material.depthTest = false;
    this.material.depthWrite = false;
  }

  override render(renderer: T.WebGLRenderer, writeBuffer: T.WebGLRenderTarget, readBuffer: T.WebGLRenderTarget, deltaTime: number, maskActive: boolean): void {
    const autoClear = renderer.autoClear;
    renderer.autoClear = false;
    try {
      super.render(renderer, writeBuffer, readBuffer, deltaTime, maskActive);
    } finally {
      renderer.autoClear = autoClear;
    }
  }
}

const projected = new T.Vector3();
const drawSize = new T.Vector2();

/**
 * Occlusion ambiante (GTAO) réservée à l'Ultra sur ordinateur. La passe n'est créée
 * qu'à l'activation et détruite en quittant l'Ultra : ses tampons (normales, profondeur,
 * débruitage) ne restent pas en mémoire en Équilibré / Performance. En mode par défaut
 * (`gtaoQuality === 'half'`), la passe tourne en demi-résolution (4× moins de texels).
 */
function aoTargetSize(game: Game): { w: number; h: number; halfRes: boolean } {
  game.renderer.getDrawingBufferSize(drawSize);
  const halfRes = game.settings.gtaoQuality !== 'full';
  const div = halfRes ? 2 : 1;
  return {
    w: Math.max(1, Math.floor(Math.max(1, drawSize.x) / div)),
    h: Math.max(1, Math.floor(Math.max(1, drawSize.y) / div)),
    halfRes,
  };
}

export function resizeAmbientOcclusion(game: Game): void {
  if (!game.aoPass) return;
  const { w, h, halfRes } = aoTargetSize(game);
  game.aoPass.setSize(w, h);
  (game.aoPass as GTAOPass & { userData?: { aoHalfRes?: boolean } }).userData = { aoHalfRes: halfRes };
}

export function syncAmbientOcclusion(game: Game, quality: Quality): void {
  const wanted = quality === 'ultra' && !game.mobile;
  if (!wanted) {
    if (game.aoPass) {
      game.composer.removePass(game.aoPass);
      game.aoPass.dispose();
      game.aoPass = null;
    }
    return;
  }
  const { w, h, halfRes } = aoTargetSize(game);
  if (!game.aoPass) {
    const pass = new GTAOPass(game.scene, game.camera, w, h);
    pass.blendIntensity = 0.85;
    pass.updateGtaoMaterial({ radius: 0.6, distanceExponent: 1, thickness: 1, scale: 1, samples: halfRes ? 10 : 12, distanceFallOff: 1 });
    (pass as GTAOPass & { userData?: { aoHalfRes?: boolean } }).userData = { aoHalfRes: halfRes };
    game.composer.insertPass(pass, 1);
    game.aoPass = pass;
  } else {
    const prevHalf = (game.aoPass as GTAOPass & { userData?: { aoHalfRes?: boolean } }).userData?.aoHalfRes;
    if (prevHalf !== halfRes) {
      game.aoPass.updateGtaoMaterial({ radius: 0.6, distanceExponent: 1, thickness: 1, scale: 1, samples: halfRes ? 10 : 12, distanceFallOff: 1 });
      game.aoPass.setSize(w, h);
      (game.aoPass as GTAOPass & { userData?: { aoHalfRes?: boolean } }).userData = { aoHalfRes: halfRes };
    }
  }
  game.aoPass.enabled = true;
}

/** Synchronise chaque frame l'étalonnage de quartier, le flou lointain depth-aware et le halo solaire. */
export function updatePostFx(game: Game): void {
  const u = game.film.uniforms;
  const open = game.config.mode === 'blackworld' ? game.world.openWorld : null;
  if (u.cameraNear) u.cameraNear.value = game.camera.near;
  if (u.cameraFar) u.cameraFar.value = game.camera.far;

  if (!open) {
    (u.grade.value as T.Color).setRGB(1, 1, 1);
    u.sunHalo.value = 0;
    if (u.hasDepth) u.hasDepth.value = 0;
    if (u.blurStrength) u.blurStrength.value = 0;
    return;
  }

  // Flou doux progressif au loin (netteté maximale sur la vue proche, économie de détails lointains)
  if (u.blurStart) u.blurStart.value = game.mobile ? 64 : 92;
  if (u.blurEnd) u.blurEnd.value = game.mobile ? 175 : 245;
  if (u.blurStrength) u.blurStrength.value = game.mobile ? 0.78 : 0.85;

  const fx = open.postFx;
  (u.grade.value as T.Color).copy(fx.grade);
  const cam = game.camera;
  projected.copy(fx.sunDir).multiplyScalar(400).add(cam.position).project(cam);
  const inFront = projected.z < 1 && Math.abs(projected.x) < 1.25 && Math.abs(projected.y) < 1.25;
  (u.sunScreen.value as T.Vector2).set(projected.x * 0.5 + 0.5, projected.y * 0.5 + 0.5);
  u.sunHalo.value = inFront && !game.indoor ? fx.sunVisible : 0;
}
