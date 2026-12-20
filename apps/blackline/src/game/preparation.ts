import * as T from 'three';
import { normalizeCareer } from '../../lib/game/career.js';
import type { Game } from '../game.ts';
import { compileStage, nextPaint, nextTask } from '../preload.ts';
import type { Quality } from '../types.ts';
import { WEAPONS } from '../types.ts';
import { benchmarkQuality, median } from './auto-quality.ts';
import { syncAmbientOcclusion } from './post-fx.ts';
import { targetFPS } from './performance-policy.ts';
import { createSoldier, createWeapon, disposeModel } from '../world.ts';
import { collectTextures } from '../render/texture-warmup.ts';
import { environmentMaps } from '../render/environment-surfaces.ts';
import { noiseTexture } from '../render/textures.ts';
import { surfaceMaps } from '../surfaces.ts';

const benchmarked = new WeakSet<Game>();
const CALIBRATION_STORAGE_KEY = 'blackline-gpu-calibration-v1';
const CALIBRATION_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;

interface StoredGpuCalibration {
  version: 1;
  renderer: string;
  mobile: boolean;
  software: boolean;
  displayHz: number;
  quality: Exclude<Quality, 'auto'>;
  medianMs: number;
  savedAt: number;
}

function calibrationRendererName(game: Game): string {
  try {
    return String(game.deviceHints?.gpu ?? '').slice(0, 120);
  } catch {
    return '';
  }
}

function calibrationResolutionKey(game: Game): string {
  const dpr = typeof window !== 'undefined' ? (window.devicePixelRatio || 1) : 1;
  const w = game.renderer?.domElement?.width ?? 0;
  const h = game.renderer?.domElement?.height ?? 0;
  return `${Math.round(w)}x${Math.round(h)}@${Math.round(dpr * 100)}`;
}

export function readMemoizedCalibration(game: Game): StoredGpuCalibration | null {
  try {
    if (typeof localStorage === 'undefined') return null;
    const raw = localStorage.getItem(CALIBRATION_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredGpuCalibration & { resKey?: string }> | null;
    if (!parsed || parsed.version !== 1) return null;
    if (parsed.renderer !== calibrationRendererName(game)) return null;
    if (parsed.mobile !== game.mobile || parsed.software !== game.software) return null;
    if (parsed.resKey !== calibrationResolutionKey(game)) return null;
    if (parsed.quality !== 'performance' && parsed.quality !== 'balanced' && parsed.quality !== 'ultra') return null;
    if (typeof parsed.savedAt !== 'number' || Date.now() - parsed.savedAt > CALIBRATION_MAX_AGE_MS) return null;
    if (typeof parsed.displayHz === 'number' && Math.abs(parsed.displayHz - (game.displayHz || 60)) > 24) return null;
    return parsed as StoredGpuCalibration;
  } catch {
    return null;
  }
}

function writeMemoizedCalibration(game: Game, quality: Exclude<Quality, 'auto'>, medianMs: number): void {
  try {
    if (typeof localStorage === 'undefined') return;
    const entry: StoredGpuCalibration & { resKey: string } = {
      version: 1,
      renderer: calibrationRendererName(game),
      mobile: game.mobile,
      software: game.software,
      resKey: calibrationResolutionKey(game),
      displayHz: game.displayHz || 60,
      quality,
      medianMs: Math.round(medianMs * 100) / 100,
      savedAt: Date.now(),
    };
    localStorage.setItem(CALIBRATION_STORAGE_KEY, JSON.stringify(entry));
  } catch {
    // Stockage plein ou restreint : ignoré sans échec.
  }
}

function applyCalibratedTier(game: Game, tier: Exclude<Quality, 'auto'>): void {
  const governor = game.autoQuality;
  if (!governor) return;
  governor.ceiling = tier;
  if (tier !== governor.tier) {
    governor.tier = tier;
    game.applySettings(game.settings);
  }
}

function weaponCacheEntry(game: Game, weaponSpec: (typeof WEAPONS)[number]): { gun: T.Group; key: string } {
  const skin = game.progress[weaponSpec.id]?.skin ?? 'factory';
  const up = game.progress[weaponSpec.id]?.equipped ?? [];
  const upKey = up.join(',');
  const key = upKey ? `${weaponSpec.id}:${skin}:${upKey}` : `${weaponSpec.id}:${skin}`;
  let gun = game.gunCache.get(key);
  if (!gun) {
    gun =
      game.gun?.userData?.weaponId === weaponSpec.id &&
      (game.gun.userData.skin ?? 'factory') === skin &&
      (game.gun.userData.upgradesKey ?? '') === upKey
        ? game.gun
        : createWeapon(weaponSpec, true, skin, up);
    gun.userData.upgradesKey = upKey;
    game.gunCache.set(key, gun);
  }
  return { gun, key };
}

/** Préchauffage complet historique (conservé pour compatibilité directe). */
export async function warmup(this: Game, progress: (value: number, label: string) => void = () => {}) {
  this.career ??= normalizeCareer({});
  const equipped = WEAPONS.filter((w) => this.career.loadout.includes(w.id));
  const preview = new T.Scene();
  preview.environment = this.scene.environment;
  for (const object of this.gunScene.children) if (object instanceof T.Light) preview.add(object.clone());
  for (const w of equipped) {
    await nextTask();
    const { gun } = weaponCacheEntry(this, w);
    const clone = gun.clone(true);
    clone.getObjectByName('muzzle-flash')?.traverse((o) => (o.visible = true));
    clone.visible = true;
    preview.add(clone);
  }
  progress(0.2, 'ARMES ÉQUIPÉES PRÉPARÉES');
  const samples = [
    createSoldier(0, equipped[0] ?? WEAPONS[0], this.career.appearance.self, this.progress[equipped[0]?.id]?.skin),
    createSoldier(1, WEAPONS[0], this.career.appearance.enemy),
  ];
  for (const sample of samples) {
    sample.root.position.set(10000, 0, 10000);
    this.scene.add(sample.root);
  }
  const pending = [...collectTextures([this.scene, preview])];
  for (let i = 0; i < pending.length; i++) {
    this.renderer.initTexture?.(pending[i]);
    if (i % 3 === 2) await nextTask();
  }
  progress(0.4, 'TEXTURES ULTRA PRÊTES');
  await nextPaint();
  const worldReady = await compileStage(
    () => this.renderer.compileAsync(this.scene, this.camera),
    () => {
      for (const sample of samples) {
        this.scene.remove(sample.root);
        disposeModel(sample.root);
      }
    },
    3500
  );
  progress(0.72, worldReady ? 'TERRAIN ET TENUES PRÉPARÉS' : 'PRÉPARATION GRAPHIQUE PARTIELLE');
  if (!worldReady) {
    this.hooks?.event('notice', {
      text: 'Préparation GPU partielle. Les shaders restants seront compilés à leur première utilisation.',
    });
    progress(1, 'PRÊT · PRÉPARATION PARTIELLE');
    this.invalidate?.();
    return;
  }
  const gunsReady = await compileStage(
    () => this.renderer.compileAsync(preview, this.gunCamera),
    () => {
      preview.clear();
    },
    1500
  );
  if (!gunsReady) this.hooks?.event('notice', { text: 'Préparation des optiques partielle. Le jeu reste disponible.' });
  if (!this.software && this.settings?.quality === 'auto' && !this.settings.batterySaver && this.autoQuality && !benchmarked.has(this)) {
    benchmarked.add(this);
    progress(0.9, 'ANALYSE DES PERFORMANCES');
    await calibrateAutoQuality(this);
  }
  progress(1, gunsReady ? 'PRÊT POUR L’OPÉRATION' : 'PRÊT · PRÉPARATION PARTIELLE');
  this.invalidate?.();
}

/**
 * Préchauffage critique minimal avant d'afficher le menu cliquable :
 * ne compile que l'arme équipée du joueur et son modèle d'opérateur afin de
 * libérer `#boot` sans attendre la calibration ni tout l'arsenal.
 */
export async function warmupCritical(this: Game, progress: (value: number, label: string) => void = () => {}) {
  this.career ??= normalizeCareer({});
  const equipped = WEAPONS.filter((w) => this.career.loadout.includes(w.id));
  const activeWeapon = equipped[0] ?? WEAPONS[0];
  const preview = new T.Scene();
  preview.environment = this.scene.environment;
  for (const object of this.gunScene.children) if (object instanceof T.Light) preview.add(object.clone());

  const { gun } = weaponCacheEntry(this, activeWeapon);
  const gunClone = gun.clone(true);
  gunClone.getObjectByName('muzzle-flash')?.traverse((o) => (o.visible = true));
  gunClone.visible = true;
  preview.add(gunClone);
  progress(0.3, 'ARME ÉQUIPÉE PRÊTE');

  const selfSample = createSoldier(0, activeWeapon, this.career.appearance.self, this.progress[activeWeapon.id]?.skin);
  selfSample.root.position.set(10000, 0, 10000);
  this.scene.add(selfSample.root);

  const pending = new Set<T.Texture>(collectTextures([this.scene, preview]));
  if (typeof document !== 'undefined') {
    for (const [k, s] of [['concrete', 13], ['metal', 71], ['sand', 24]] as const) pending.add(noiseTexture(k, s));
    for (const k of ['metal', 'polymer', 'fabric', 'camo'] as const) {
      const m = surfaceMaps(k);
      pending.add(m.color);
      pending.add(m.normal);
      pending.add(m.roughness);
    }
    for (const k of ['masonry', 'asphalt'] as const) {
      const m = environmentMaps(k);
      pending.add(m.color);
      pending.add(m.normal);
      pending.add(m.roughness);
    }
  }
  for (const tex of pending) {
    this.renderer.initTexture?.(tex);
  }
  progress(0.6, 'SHADERS CRITIQUES');
  await nextPaint();

  await compileStage(
    () => this.renderer.compileAsync(this.scene, this.camera),
    () => {
      this.scene.remove(selfSample.root);
      disposeModel(selfSample.root);
    },
    1800
  );
  if (this.disposed) {
    preview.clear();
    return;
  }
  await compileStage(
    () => this.renderer.compileAsync(preview, this.gunCamera),
    () => {
      preview.clear();
    },
    1000
  );

  // Applique immédiatement une calibration déjà mémoïsée sans rejouer les readPixels bloquants.
  if (!this.software && this.settings?.quality === 'auto' && !this.settings.batterySaver && this.autoQuality) {
    const memo = readMemoizedCalibration(this);
    if (memo) {
      benchmarked.add(this);
      applyCalibratedTier(this, memo.quality);
    }
  }
  progress(1, 'PRÊT POUR L’OPÉRATION');
  this.invalidate?.();
}

/**
 * Poursuit la préparation GPU en tâche de fond (1 arme/stage par frame idle) une
 * fois le menu interactif affiché : armes restantes, ennemi, passes Ultra et calibration.
 */
export async function warmupDeferred(
  this: Game,
  shouldContinue: () => boolean = () => !this.disposed,
  deferredTextures: readonly T.Texture[] = []
): Promise<{ calibrationMs: number }> {
  let calibrationMs = 0;
  this.career ??= normalizeCareer({});
  const equipped = WEAPONS.filter((w) => this.career.loadout.includes(w.id));

  for (let i = 0; i < deferredTextures.length; i++) {
    if (!shouldContinue() || this.disposed) return { calibrationMs };
    this.renderer.initTexture?.(deferredTextures[i]);
    if (i % 3 === 2) await nextTask();
  }

  for (let i = 1; i < equipped.length; i++) {
    if (!shouldContinue() || this.disposed) return { calibrationMs };
    await nextTask();
    if (!shouldContinue() || this.disposed) return { calibrationMs };
    const { gun } = weaponCacheEntry(this, equipped[i]);
    const preview = new T.Scene();
    preview.environment = this.scene.environment;
    for (const object of this.gunScene.children) if (object instanceof T.Light) preview.add(object.clone());
    const clone = gun.clone(true);
    clone.getObjectByName('muzzle-flash')?.traverse((o) => (o.visible = true));
    clone.visible = true;
    preview.add(clone);
    for (const tex of collectTextures([preview])) this.renderer.initTexture?.(tex);
    await compileStage(() => this.renderer.compileAsync(preview, this.gunCamera), () => preview.clear(), 800);
  }

  if (!shouldContinue() || this.disposed) return { calibrationMs };
  await nextTask();
  if (!shouldContinue() || this.disposed) return { calibrationMs };

  const enemySample = createSoldier(1, WEAPONS[0], this.career.appearance.enemy);
  enemySample.root.position.set(10000, 0, 10000);
  this.scene.add(enemySample.root);
  for (const tex of collectTextures([enemySample.root])) this.renderer.initTexture?.(tex);
  await compileStage(
    () => this.renderer.compileAsync(this.scene, this.camera),
    () => {
      this.scene.remove(enemySample.root);
      disposeModel(enemySample.root);
    },
    1200
  );

  // Pré-allocation anticipée du GTAO et shadow map 4096 uniquement si Ultra explicite
  // sur une machine desktop non contrainte (évite les gels GPU au lancement).
  const isConstrainedDesktop =
    this.deviceHints?.memory !== undefined &&
    this.deviceHints.memory > 0 &&
    this.deviceHints.memory <= 4;
  if (
    !this.software &&
    !this.mobile &&
    !isConstrainedDesktop &&
    this.settings.quality === 'ultra'
  ) {
    syncAmbientOcclusion(this, 'ultra');
    this.world.root.traverse((o) => {
      if (o instanceof T.DirectionalLight && o.castShadow && o.shadow.mapSize.x !== 4096) {
        o.shadow.mapSize.set(4096, 4096);
        o.shadow.map?.dispose();
        o.shadow.map = null;
        o.shadow.needsUpdate = true;
      }
    });
  }

  // BL-34 : ne calibrer qu'en état `menu` pour éviter tout readPixels / switch en pleine partie.
  if (
    shouldContinue() &&
    !this.disposed &&
    this.state === 'menu' &&
    !this.software &&
    this.settings?.quality === 'auto' &&
    !this.settings.batterySaver &&
    this.autoQuality &&
    !benchmarked.has(this)
  ) {
    benchmarked.add(this);
    const memo = readMemoizedCalibration(this);
    if (memo) {
      applyCalibratedTier(this, memo.quality);
    } else {
      const tCal = performance.now();
      await calibrateAutoQuality(this, () => shouldContinue() && this.state === 'menu');
      calibrationMs = performance.now() - tCal;
    }
  }
  this.invalidate?.();
  return { calibrationMs };
}

/** Rend quelques frames réelles (ombres à demi-cadence comme en jeu) et ajuste le palier Auto. */
async function calibrateAutoQuality(game: Game, shouldContinue: () => boolean = () => !game.disposed && game.state === 'menu') {
  try {
    const gl = game.renderer.getContext(),
      pixel = new Uint8Array(4),
      times: number[] = [];
    for (let i = 0; i < 10; i++) {
      if (!shouldContinue() || game.disposed || game.state !== 'menu') return;
      if (i % 3 === 0) await nextTask();
      if (!shouldContinue() || game.disposed || game.state !== 'menu') return;
      const start = performance.now();
      game.renderer.shadowMap.needsUpdate = i % 2 === 0;
      if (game.lowSpec) {
        game.renderer.render(game.scene, game.camera);
      } else {
        game.composer.render();
      }
      gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
      if (i >= 2) times.push(performance.now() - start);
    }
    const governor = game.autoQuality;
    const med = median(times);
    const next = benchmarkQuality(governor.tier, med, targetFPS('playing', game.settings, false, game.displayHz), game.deviceHints);
    writeMemoizedCalibration(game, next, med);
    applyCalibratedTier(game, next);
  } catch {
    /* Mesure impossible : on garde l'estimation matérielle. */
  }
}
