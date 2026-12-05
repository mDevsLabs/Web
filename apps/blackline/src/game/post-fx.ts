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
 * qu'à l'activation et détruite en quittant l'Ultra : ses tampons pleine définition
 * (normales, profondeur, débruitage) ne restent pas en mémoire en Équilibré / Performance.
 */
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
  if (!game.aoPass) {
    game.renderer.getDrawingBufferSize(drawSize);
    const pass = new GTAOPass(game.scene, game.camera, Math.max(1, drawSize.x), Math.max(1, drawSize.y));
    pass.blendIntensity = 0.85;
    pass.updateGtaoMaterial({ radius: 0.6, distanceExponent: 1, thickness: 1, scale: 1, samples: 12, distanceFallOff: 1 });
    game.composer.insertPass(pass, 1);
    game.aoPass = pass;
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
