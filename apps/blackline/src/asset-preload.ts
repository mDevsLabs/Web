import * as T from 'three';
import { nextTask } from './preload.ts';
import { environmentMaps, type EnvironmentSurface } from './render/environment-surfaces.ts';
import { noiseTexture } from './render/textures.ts';
import { allowedSkin } from './skin-catalog.ts';
import { skinMap } from './skins.ts';
import { surfaceMaps } from './surfaces.ts';
import type { Profile } from './types.ts';

interface AssetJob {
  label: string;
  critical: boolean;
  skipLowEndDeferred?: boolean;
  run: () => T.Texture[];
}

const DEFERRED_ENV_SURFACES: readonly EnvironmentSurface[] = [
  'cobble_plaza',
  'brick_warm',
  'plaster_facade',
  'facade_glass',
  'steel_deck',
  'ice',
  'basalt_ember',
  'moss_stone',
  'interior_wood',
  'interior_tile',
];

function buildAssetJobs(profile: Profile): AssetJob[] {
  const equippedWeapon = profile.weapon || (profile.career?.loadout?.[0] ?? 'ar');
  const equippedSkin = allowedSkin(profile.weaponProgress?.[equippedWeapon]?.skin, 20, profile.collection);
  const jobs: AssetJob[] = [
    ...(['concrete', 'metal', 'sand'] as const).map((kind, i) => ({
      label: 'TEXTURE ' + kind.toUpperCase(),
      critical: true,
      run: () => [noiseTexture(kind, [13, 71, 24][i])],
    })),
    ...(['metal', 'polymer', 'fabric', 'camo'] as const).map((kind) => ({
      label: 'MATÉRIAU ' + kind.toUpperCase(),
      critical: true,
      run: () => {
        const m = surfaceMaps(kind);
        return [m.color, m.normal, m.roughness];
      },
    })),
    ...(['masonry', 'asphalt', 'bark', 'sand'] as const).map((kind, i) => ({
      label: 'SURFACE ' + kind.toUpperCase(),
      // `masonry` et `asphalt` servent dès les premières scènes/arènes ;
      // `bark` et `sand` complètent la passe critique sur appareil standard.
      critical: i < 2,
      run: () => {
        const m = environmentMaps(kind);
        return [m.color, m.normal, m.roughness];
      },
    })),
    {
      label: 'FINITION ' + equippedSkin.toUpperCase(),
      critical: true,
      run: () => [skinMap(equippedSkin)],
    },
    ...DEFERRED_ENV_SURFACES.map((kind) => ({
      label: 'SURFACE ' + kind.toUpperCase(),
      critical: false,
      run: () => {
        const m = environmentMaps(kind);
        return [m.color, m.normal, m.roughness];
      },
    })),
  ];
  const skins = new Set((profile.career?.loadout ?? ['ar']).map((id) => allowedSkin(profile.weaponProgress?.[id]?.skin, 20, profile.collection)));
  for (const skin of skins) {
    if (skin === equippedSkin) continue;
    jobs.push({
      label: 'FINITION ' + skin.toUpperCase(),
      critical: false,
      skipLowEndDeferred: true,
      run: () => [skinMap(skin)],
    });
  }
  return jobs;
}

/** Précharge toutes les textures critiques du démarrage avant l'affichage du menu jouable. */
export async function preloadCriticalAssets(
  profile: Profile,
  progress: (fraction: number, label: string) => void = () => {},
  lowEnd = false
) {
  const effective = buildAssetJobs(profile).filter((j) => j.critical || (!lowEnd && (j.label === 'SURFACE BARK' || j.label === 'SURFACE SAND')));
  for (let i = 0; i < effective.length; i++) {
    if (i % 2 === 0) await nextTask();
    effective[i].run();
    progress((i + 1) / effective.length, effective[i].label);
  }
}

/** Précharge les surfaces BlackWorld et finitions restantes en tâche de fond sans bloquer le menu. */
export async function preloadDeferredAssets(
  profile: Profile,
  lowEnd = false,
  shouldContinue: () => boolean = () => true
): Promise<T.Texture[]> {
  const preloaded: T.Texture[] = [];
  const criticalSet = new Set(
    buildAssetJobs(profile)
      .filter((j) => j.critical || (!lowEnd && (j.label === 'SURFACE BARK' || j.label === 'SURFACE SAND')))
      .map((j) => j.label)
  );
  const deferred = buildAssetJobs(profile).filter((j) => !criticalSet.has(j.label) && !(lowEnd && j.skipLowEndDeferred));
  for (let i = 0; i < deferred.length; i++) {
    if (!shouldContinue()) return preloaded;
    await nextTask();
    if (!shouldContinue()) return preloaded;
    preloaded.push(...deferred[i].run());
  }
  return preloaded;
}

/** Génère l'ensemble des textures de démarrage pour l'initialisation GPU synchrone au boot. */
export function collectCriticalStartupTextures(profile: Profile, lowEnd = false): T.Texture[] {
  const out: T.Texture[] = [];
  for (const job of buildAssetJobs(profile)) {
    if (job.critical || (!lowEnd && (job.label === 'SURFACE BARK' || job.label === 'SURFACE SAND'))) {
      out.push(...job.run());
    }
  }
  return out;
}

// Generate the procedural sources in separate idle slices before allocating the WebGL scene.
export async function preloadAssets(
  profile: Profile,
  progress: (fraction: number, label: string) => void = () => {},
  lowEnd = false
) {
  const jobs = buildAssetJobs(profile);
  const effective = lowEnd ? jobs.filter((j) => !j.skipLowEndDeferred) : jobs;
  for (let i = 0; i < effective.length; i++) {
    await nextTask();
    effective[i].run();
    progress((i + 1) / effective.length, effective[i].label);
  }
}
