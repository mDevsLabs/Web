import * as T from 'three';
import { nextTask } from './preload.ts';
import { environmentMaps, type EnvironmentSurface } from './render/environment-surfaces.ts';
import { noiseTexture } from './render/textures.ts';
import { allowedSkin } from './skin-catalog.ts';
import { skinMap } from './skins.ts';
import { surfaceMaps } from './surfaces.ts';
import type { Profile } from './types.ts';

interface AssetJob {
  key: string;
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
      key: `noise:${kind}`,
      label: 'TEXTURE ' + kind.toUpperCase(),
      critical: true,
      run: () => [noiseTexture(kind, [13, 71, 24][i])],
    })),
    ...(['metal', 'polymer', 'fabric', 'camo'] as const).map((kind) => ({
      key: `surface:${kind}`,
      label: 'MATÉRIAU ' + kind.toUpperCase(),
      critical: true,
      run: () => {
        const m = surfaceMaps(kind);
        return [m.color, m.normal, m.roughness];
      },
    })),
    ...(['masonry', 'asphalt', 'bark', 'sand'] as const).map((kind, i) => ({
      key: `env:${kind}`,
      label: 'SURFACE ' + kind.toUpperCase(),
      critical: i < 2,
      run: () => {
        const m = environmentMaps(kind);
        return [m.color, m.normal, m.roughness];
      },
    })),
    {
      key: `skin:${equippedSkin}`,
      label: 'FINITION ' + equippedSkin.toUpperCase(),
      critical: true,
      run: () => [skinMap(equippedSkin)],
    },
    ...DEFERRED_ENV_SURFACES.map((kind) => ({
      key: `env:${kind}`,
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
      key: `skin:${skin}`,
      label: 'FINITION ' + skin.toUpperCase(),
      critical: false,
      skipLowEndDeferred: true,
      run: () => [skinMap(skin)],
    });
  }
  return jobs;
}

function isJobCritical(job: AssetJob, lowEnd: boolean): boolean {
  return job.critical || (!lowEnd && (job.key === 'env:bark' || job.key === 'env:sand'));
}

/** Précharge toutes les textures critiques du démarrage avant l'affichage du menu jouable. */
export async function preloadCriticalAssets(
  profile: Profile,
  progress: (fraction: number, label: string) => void = () => {},
  lowEnd = false
) {
  const effective = buildAssetJobs(profile).filter((j) => isJobCritical(j, lowEnd));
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
  // BL-76 : construit la liste une seule fois et déduplique par clé structurée `job.key`.
  const allJobs = buildAssetJobs(profile);
  const criticalKeys = new Set(allJobs.filter((j) => isJobCritical(j, lowEnd)).map((j) => j.key));
  const deferred = allJobs.filter((j) => !criticalKeys.has(j.key) && !(lowEnd && j.skipLowEndDeferred));
  for (let i = 0; i < deferred.length; i++) {
    if (!shouldContinue()) return preloaded;
    await nextTask();
    if (!shouldContinue()) return preloaded;
    preloaded.push(...deferred[i].run());
  }
  return preloaded;
}
