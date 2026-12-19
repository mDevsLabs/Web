import { resolve } from 'node:path';
import { defineConfig } from 'vite';

// Chunking du jeu.
//
// POURQUOI CES RÈGLES EXISTENT
//
// Le jeu a deux audiences : le MENU (interface, ~70 Ko) et le MOTEUR (three,
// 522 Ko + les modèles du monde). Le menu doit s'afficher SANS le moteur —
// c'est la propriété que `scripts/check-bundle.mjs` vérifie, et c'est ce qui
// permet à l'hôte mAI d'afficher son interface pendant que le moteur arrive.
//
// LA RÈGLE QUI COMPTE
//
// `manualChunks` Attention : une affectation manuelle ÉCRASE le découpage
// naturel de Rollup. Un module importé DYNAMIQUEMENT et capturé par une règle
// manuelle se retrouve dans un chunk STATIQUE : le moteur est alors téléchargé
// et évalué dès l'entrée, et le contrôle du bundle échoue.
//
// C'est exactement ce qui est arrivé à la visionneuse de l'arsenal
// (`src/ui/weapon-viewer-impl.ts`) : la règle « tout `src/ui/` va dans
// `interface` » la capturait, alors qu'elle n'est chargée qu'à l'ouverture de
// l'arsenal. Elle est donc EXCLUE de la règle, et Rollup lui rend son chunk
// dynamique.
//
// `onlyExplicitManualChunks` : un module qui n'est explicitement affecté
// reste dans le découpage naturel de Rollup — c'est ce qui permet aux
// imports dynamiques de garder leur propre chunk.
function normalizeModuleId(id: string): string {
  return id.replace(/\\/g, '/');
}

const LAZY_UI_MODULES = [
  '/src/ui/weapon-viewer-impl.ts',
  '/src/ui/bw-overlay.ts',
  '/src/ui/bw-overlay-helpers.ts',
  '/src/ui/bw-map-overlay.ts',
  '/src/ui/bw-missions-overlay.ts',
  '/src/ui/bw-phone.ts',
  '/src/ui/bw-phone-app.tsx',
  '/src/ui/phone/phone-types.tsx',
  '/src/ui/phone/phone-tabs-world.tsx',
  '/src/ui/phone/phone-tabs-combat.tsx',
  '/src/ui/phone/phone-tabs-social.tsx',
  '/src/ui/phone-icons.ts',
  '/src/ui/phone-nav.ts',
  '/src/ui/bw-session-style.ts',
  '/src/ui/minimap-bw.ts',
  '/src/ui/vehicle-card.ts',
  '/src/ui/arsenal.ts',
  '/src/ui/pages/shop.ts',
  '/src/ui/pages/quests.ts',
  '/src/ui/pages/classic.ts',
  '/src/ui/pages/guide.ts',
];

const INTERFACE_CORE_MODULES = [
  '/src/blackworld/difficulty.ts',
  '/src/blackworld/house-room-ids.ts',
  '/src/blackworld/blackworld-boosts.ts',
  '/src/blackworld/district-meta.ts',
  '/src/blackworld/garage-slots.ts',
  '/src/game/perf-telemetry.ts',
  '/src/storage.ts',
  '/src/ui.ts',
  '/src/input.ts',
  '/src/landscape.ts',
  '/src/preload.ts',
  '/src/root.ts',
  '/src/math.ts',
  '/src/types.ts',
  '/src/keybindings.ts',
  '/src/progression.ts',
  '/src/save-vault.ts',
  '/src/settings-normalize.ts',
  '/src/skin-catalog.ts',
  '/src/graphics-policy.ts',
  '/src/touch-controls.ts',
  '/src/aim-optics.ts',
  '/src/combat-motion.ts',
  '/src/tactical-hud.ts',
  '/src/traversal.ts',
  '/src/spatial.ts',
  '/src/interiors.ts',
  '/src/maps.ts',
  '/src/maps/catalog.ts',
  '/src/maps/classic.ts',
  '/src/maps/expansion.ts',
  '/src/maps/props.ts',
  '/src/squad.ts',
  '/src/match-stats.ts',
  '/src/quests/achievements.ts',
  '/src/quests/quest-types.ts',
];

const WEAPON_MODEL_MODULES = [
  '/src/skins.ts',
  '/src/surfaces.ts',
  '/src/viewmodel.ts',
  '/src/equipment.ts',
  '/src/render/primitives.ts',
  '/src/render/surface-generator.ts',
  '/src/render/weapon-common.ts',
  '/src/render/weapon-detail.ts',
  '/src/render/weapons-heavy.ts',
  '/src/render/weapons.ts',
  '/src/render/pistol.ts',
  '/src/render/rifles.ts',
  '/src/render/special-weapons.ts',
  '/src/render/optic-detail.ts',
];

const WORLD_TERRAIN_MODULES = [
  '/src/blackworld/terrain.ts',
  '/src/blackworld/water-physics.ts',
  '/src/blackworld/vehicle-footprint.ts',
];

const WORLD_MODEL_MODULES = [
  '/src/architecture.ts',
  '/src/world.ts',
  '/src/scenery.ts',
  '/src/blackworld/vehicle-destructibles.ts',
  '/src/blackworld/visual-lod.ts',
  '/src/blackworld/npc-disposition.ts',
];

const BLACKWORLD_DATA_MODULES = [
  '/src/blackworld/districts.ts',
  '/src/blackworld/buildings-data.ts',
  '/src/blackworld/city-layout.ts',
  '/src/blackworld/city-layout-types.ts',
  '/src/blackworld/city-buildings-and-zones.ts',
  '/src/blackworld/city-roads-and-props.ts',
  '/src/blackworld/city-generator.ts',
  '/src/blackworld/missions.ts',
  '/src/blackworld/mission-catalog.ts',
  '/src/blackworld/mission-contracts.ts',
  '/src/blackworld/player-house-layout.ts',
  '/src/blackworld/player-house-interactions.ts',
  '/src/blackworld/vehicle-catalog.ts',
  '/src/blackworld/world-time.ts',
  '/src/blackworld/blackworld-pass.ts',
  '/src/blackworld/biome-layouts.ts',
  '/src/blackworld/biome-layout-types.ts',
  '/src/blackworld/biome-forest-mountain.ts',
  '/src/blackworld/biome-lake-zoo.ts',
  '/src/blackworld/landscape-layout.ts',
  '/src/blackworld/flavor-layout.ts',
  '/src/blackworld/seating.ts',
  '/src/blackworld/dialogue-catalog.ts',
  '/src/blackworld/dialogue-tree.ts',
  '/src/blackworld/npc-identities.ts',
  '/src/blackworld/npc-identities-types.ts',
  '/src/blackworld/npc-identities-featured.ts',
  '/src/blackworld/npc-identities-civic.ts',
  '/src/blackworld/npc-reactions.ts',
  '/src/blackworld/npc-routines.ts',
  '/src/blackworld/provocation.ts',
  '/src/blackworld/shootout-director.ts',
  '/src/blackworld/squad-balancer.ts',
  '/src/blackworld/world-navigation.ts',
  '/src/blackworld/building-activities.ts',
  '/src/blackworld/metro-entrance-siting.ts',
  '/src/blackworld/safe-travel.ts',
  '/src/blackworld/logistics-contracts.ts',
  '/src/blackworld/wind-physics.ts',
  '/src/blackworld/portal-cutout.ts',
  '/src/blackworld/tram-layout.ts',
  '/src/blackworld/tram-layout-types.ts',
  '/src/blackworld/tram-layout-builders.ts',
  '/src/blackworld/tram-physics.ts',
  '/src/blackworld/tram-physics-types.ts',
  '/src/blackworld/tram-switches.ts',
  '/src/blackworld/rail-interlocking.ts',
  '/src/blackworld/vehicle-collision-3d.ts',
  '/src/blackworld/metro-layout.ts',
  '/src/blackworld/metro-layout-tracks.ts',
  '/src/blackworld/bus-layout.ts',
  '/src/blackworld/bus-layout-types.ts',
  '/src/blackworld/bus-layout-routes.ts',
  '/src/blackworld/bus-physics.ts',
  '/src/blackworld/truck-layout.ts',
  '/src/blackworld/truck-physics.ts',
];

const BLACKWORLD_TRANSIT_MODULES = [
  '/src/blackworld/transit-runtime.ts',
  '/src/blackworld/transit-surfaces.ts',
  '/src/blackworld/road-traffic.ts',
  '/src/blackworld/road-traffic-meshes.ts',
  '/src/blackworld/aerial-traffic.ts',
  '/src/blackworld/vehicle-controller.ts',
  '/src/blackworld/vehicle-controller-sim.ts',
  '/src/blackworld/vehicle-occupant-mesh.ts',
  '/src/blackworld/vehicle-physics.ts',
  '/src/blackworld/vehicle-health.ts',
  '/src/blackworld/tram-controller.ts',
  '/src/blackworld/tram-controller-step.ts',
  '/src/blackworld/tram-mesh.ts',
  '/src/blackworld/tram-rails.ts',
  '/src/blackworld/metro-controller.ts',
  '/src/blackworld/metro-mesh.ts',
  '/src/blackworld/metro-stations.ts',
  '/src/blackworld/metro-station-builders.ts',
  '/src/blackworld/bus-controller.ts',
  '/src/blackworld/bus-controller-step.ts',
  '/src/blackworld/bus-mesh.ts',
  '/src/blackworld/bus-stops.ts',
  '/src/blackworld/truck-controller.ts',
  '/src/blackworld/truck-controller-step.ts',
  '/src/blackworld/truck-mesh.ts',
];

export default defineConfig({
  base: './',
  build: {
    target: 'es2022',
    sourcemap: false,
    // BL-75 : seuil abaissé sous les gros chunks moteur pour rendre l'alerte utile.
    chunkSizeWarningLimit: 550,
    // BL-75 : politique modulePreload explicite — aucun chunk lourd/paresseux préchargé.
    modulePreload: { polyfill: false },
    rolldownOptions: {
      preserveEntrySignatures: 'allow-extension',
      input: {
        main: resolve(import.meta.dirname, 'index.html'),
        mount: resolve(import.meta.dirname, 'src/mount.ts'),
      },
      output: {
        entryFileNames: (chunk) =>
          chunk.name === 'mount' ? 'assets/blackline.js' : 'assets/[name]-[hash].js',
        chunkFileNames: 'assets/[name]-[hash].js',
        assetFileNames: 'assets/[name]-[hash][extname]',
        codeSplitting: {
          includeDependenciesRecursively: false,
          groups: [
            {
              name: 'rolldown-runtime',
              priority: 40,
              test: (id) => normalizeModuleId(id).includes('rolldown/runtime'),
            },
            {
              name: 'three-effects',
              priority: 30,
              test: (id) => normalizeModuleId(id).includes('node_modules/three/examples'),
            },
            {
              name: 'three-core',
              priority: 25,
              test: (id) => {
                const p = normalizeModuleId(id);
                return p.includes('node_modules/three') && !p.includes('node_modules/three/examples');
              },
            },
            {
              name: 'quests-catalog',
              priority: 22,
              test: (id) => {
                const p = normalizeModuleId(id);
                return (
                  p.includes('/src/quests/quotidiennes.json') ||
                  p.includes('/src/quests/hebdomadaires.json') ||
                  p.endsWith('/src/quests/quest-catalog.ts')
                );
              },
            },
            {
              name: 'weapon-models',
              priority: 20,
              test: (id) => {
                const p = normalizeModuleId(id);
                return WEAPON_MODEL_MODULES.some((suffix) => p.endsWith(suffix));
              },
            },
            {
              name: 'page-arsenal',
              priority: 19,
              test: (id) => normalizeModuleId(id).endsWith('/src/ui/arsenal.ts'),
            },
            {
              name: 'page-shop',
              priority: 19,
              test: (id) => normalizeModuleId(id).endsWith('/src/ui/pages/shop.ts'),
            },
            {
              name: 'page-quests',
              priority: 19,
              test: (id) => normalizeModuleId(id).endsWith('/src/ui/pages/quests.ts'),
            },
            {
              name: 'page-classic',
              priority: 19,
              test: (id) => normalizeModuleId(id).endsWith('/src/ui/pages/classic.ts'),
            },
            {
              name: 'page-guide',
              priority: 19,
              test: (id) => normalizeModuleId(id).endsWith('/src/ui/pages/guide.ts'),
            },
            {
              name: 'interface',
              priority: 18,
              test: (id) => {
                const p = normalizeModuleId(id);
                if (LAZY_UI_MODULES.some((suffix) => p.endsWith(suffix))) return false;
                return (
                  INTERFACE_CORE_MODULES.some((suffix) => p.endsWith(suffix)) ||
                  p.includes('/lib/game/') ||
                  p.includes('/src/ui/')
                );
              },
            },
            {
              name: 'world-terrain',
              priority: 16,
              test: (id) => {
                const p = normalizeModuleId(id);
                return WORLD_TERRAIN_MODULES.some((suffix) => p.endsWith(suffix));
              },
            },
            {
              name: 'world-models',
              priority: 15,
              test: (id) => {
                const p = normalizeModuleId(id);
                return (
                  p.includes('/src/world/') ||
                  p.includes('/src/render/') ||
                  WORLD_MODEL_MODULES.some((suffix) => p.endsWith(suffix))
                );
              },
            },
            {
              name: 'blackworld-data',
              priority: 12,
              test: (id) => {
                const p = normalizeModuleId(id);
                return BLACKWORLD_DATA_MODULES.some((suffix) => p.endsWith(suffix));
              },
            },
            {
              name: 'blackworld-transit',
              priority: 10,
              test: (id) => {
                const p = normalizeModuleId(id);
                return BLACKWORLD_TRANSIT_MODULES.some((suffix) => p.endsWith(suffix));
              },
            },
            {
              name: 'blackworld-world',
              priority: 5,
              test: (id) => normalizeModuleId(id).includes('/src/blackworld/'),
            },
          ],
        },
      },
    },
  },
});
