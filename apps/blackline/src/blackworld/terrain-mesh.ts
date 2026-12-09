/**
 * ============================================================================
 * MAILLAGES TERRAIN 3D, SHADER EAU HAUTE FIDÉLITÉ & PROPS DES BIOMES
 * ============================================================================
 */

import * as T from 'three';
import { environmentMaps } from '../render/environment-surfaces.ts';
import { Batch, material as sharedMat } from '../render/primitives.ts';
import type { BiomePropSpec } from './biome-layouts.ts';
import { CHUNK_SIZE, CITY_HALF } from './districts.ts';
import {
  FOREST_STREAM_WATER_Y,
  forestStreamCenterX,
  LAKE_WATER_Y,
  terrainHeightAt,
  terrainNormalAt,
  terrainSurfaceAt,
  waterLevelAt,
  ZOO_POOL_WATER_Y,
  ZOO_WATER_POOLS,
  type TerrainSurfaceKind,
} from './terrain.ts';

export const WATER_UNIFORMS = {
  uTime: { value: 0 },
  uDayFactor: { value: 1 },
  uSunDir: { value: new T.Vector3(0.45, 0.72, 0.52).normalize() },
};

export function updateWaterUniforms(time: number, dayFactor: number): void {
  WATER_UNIFORMS.uTime.value = time;
  WATER_UNIFORMS.uDayFactor.value = dayFactor;
}

const SURFACE_PALETTE: Readonly<Record<TerrainSurfaceKind, [number, number, number]>> = {
  city: [0.36, 0.41, 0.35],
  forest_floor: [0.23, 0.36, 0.19],
  grass: [0.3, 0.5, 0.24],
  gravel_path: [0.64, 0.56, 0.44],
  snow: [0.91, 0.95, 0.99],
  sled_track: [0.83, 0.92, 0.98],
  rock: [0.4, 0.43, 0.47],
  sand: [0.82, 0.72, 0.53],
  lakebed: [0.16, 0.34, 0.37],
  zoo_path: [0.74, 0.68, 0.58],
  ice_pond: [0.66, 0.87, 0.96],
};

function zooEnclosureTint(x: number, z: number): [number, number, number] | null {
  if (z < CITY_HALF + 35) return null;
  if (z >= 556 && z <= 698) {
    if (x >= -470 && x <= -250) return [0.76, 0.62, 0.35]; // Savane dorée
    if (x >= -224 && x <= -16) return [0.88, 0.94, 0.98];  // Banquise blanche
    if (x >= 16 && x <= 224) return [0.56, 0.46, 0.35];    // Canyon rocailleux
    if (x >= 250 && x <= 470) return [0.27, 0.44, 0.23];   // Marais émeraude
  }
  if (z >= 726 && z <= 816) {
    if (x >= -458 && x <= -20) return [0.34, 0.51, 0.26];  // Volière luxuriante
    if (x >= 20 && x <= 458) return [0.78, 0.72, 0.55];    // Plage du Lagon
  }
  return null;
}

/**
 * Construit un maillage terrain 3D continu (hauteurs, normales exactes et couleurs par biome)
 * pour un chunk de `size × size` m centré en `(centerX, centerZ)`.
 */
export function buildBiomeTerrainChunkGeometry(
  centerX: number,
  centerZ: number,
  size = CHUNK_SIZE,
  segments = 44
): T.BufferGeometry {
  const geo = new T.PlaneGeometry(size, size, segments, segments);
  geo.rotateX(-Math.PI / 2);

  const pos = geo.attributes.position as T.BufferAttribute;
  const norm = geo.attributes.normal as T.BufferAttribute;
  const colors = new Float32Array(pos.count * 3);

  for (let i = 0; i < pos.count; i++) {
    const lx = pos.getX(i);
    const lz = pos.getZ(i);
    const wx = centerX + lx;
    const wz = centerZ + lz;
    const h = terrainHeightAt(wx, wz);
    const n = terrainNormalAt(wx, wz);
    const surf = terrainSurfaceAt(wx, wz);
    pos.setY(i, h);
    norm.setXYZ(i, n.x, n.y, n.z);

    let [r, g, b] = SURFACE_PALETTE[surf];
    if (surf === 'grass' || surf === 'forest_floor' || surf === 'sand') {
      const enc = zooEnclosureTint(wx, wz);
      if (enc) {
        [r, g, b] = enc;
      }
    }
    // Micro-variation naturelle organique & ombrage de pente
    const micro = Math.sin(wx * 0.19) * Math.cos(wz * 0.21) * 0.045 + Math.sin((wx + wz) * 0.43) * 0.025;
    const slopeRock = surf === 'snow' && n.y < 0.84 ? Math.min(1, (0.84 - n.y) * 5.2) : 0;
    if (slopeRock > 0) {
      r = r * (1 - slopeRock) + 0.42 * slopeRock;
      g = g * (1 - slopeRock) + 0.45 * slopeRock;
      b = b * (1 - slopeRock) + 0.5 * slopeRock;
    }
    colors[i * 3] = Math.max(0.05, Math.min(1.0, r + micro));
    colors[i * 3 + 1] = Math.max(0.05, Math.min(1.0, g + micro * 1.1));
    colors[i * 3 + 2] = Math.max(0.05, Math.min(1.0, b + micro * 0.8));
  }

  geo.setAttribute('color', new T.BufferAttribute(colors, 3));
  geo.computeBoundingSphere();
  return geo;
}

/** Matériau PBR du relief terrain avec détail minéral et scintillement subtil de la neige au soleil. */
export function createBiomeTerrainMaterial(): T.MeshStandardMaterial {
  const stoneMaps = environmentMaps('moss_stone');
  const mat = new T.MeshStandardMaterial({
    color: 0xffffff,
    map: stoneMaps.color,
    normalMap: stoneMaps.normal,
    normalScale: new T.Vector2(0.35, 0.35),
    roughnessMap: stoneMaps.roughness,
    roughness: 0.9,
    metalness: 0.02,
    vertexColors: true,
  });

  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uSunDir = WATER_UNIFORMS.uSunDir;
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
varying vec3 vTerrainWorldPos;`
      )
      .replace(
        '#include <worldpos_vertex>',
        `#include <worldpos_vertex>
vec4 twp = vec4(transformed, 1.0);
#ifdef USE_INSTANCING
twp = instanceMatrix * twp;
#endif
twp = modelMatrix * twp;
vTerrainWorldPos = twp.xyz;`
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
varying vec3 vTerrainWorldPos;`
      )
      .replace(
        '#include <dithering_fragment>',
        `
float luma = dot(gl_FragColor.rgb, vec3(0.299, 0.587, 0.114));
if (luma > 0.78 && vTerrainWorldPos.x < -505.0) {
  float glintCell = fract(sin(dot(floor(vTerrainWorldPos.xz * 7.5), vec2(12.9898, 78.233))) * 43758.5453);
  float sparkle = smoothstep(0.955, 0.998, glintCell) * smoothstep(0.78, 0.95, luma);
  gl_FragColor.rgb += vec3(0.16, 0.20, 0.24) * sparkle;
}
#include <dithering_fragment>`
      );
  };
  mat.customProgramCacheKey = () => 'biome-terrain-pbr-v1';
  return mat;
}

/**
 * Construit un maillage de surface d'eau pour un chunk contenant Lac Nord, Ruisseau Est ou bassin Zoo,
 * avec profondeur analytique encodée par sommet (`aDepth`) pour transparence, caustiques & écume.
 */
export function buildChunkWaterGeometry(
  centerX: number,
  centerZ: number,
  size = CHUNK_SIZE,
  segments = 24
): T.BufferGeometry | null {
  // Détermine rapidement si le chunk contient une surface aquatique
  let hasWater = false;
  let targetY = LAKE_WATER_Y;
  if (centerZ < -CITY_HALF + 20) {
    hasWater = true;
    targetY = LAKE_WATER_Y;
  } else if (centerX > CITY_HALF - 10 && Math.abs(centerX - forestStreamCenterX(centerZ)) < 68) {
    hasWater = true;
    targetY = FOREST_STREAM_WATER_Y;
  } else if (centerZ > CITY_HALF + 10) {
    for (const pool of ZOO_WATER_POOLS) {
      if (
        Math.abs(centerX - pool.x) < pool.rx + size * 0.65 &&
        Math.abs(centerZ - pool.z) < pool.rz + size * 0.65
      ) {
        hasWater = true;
        targetY = ZOO_POOL_WATER_Y;
        break;
      }
    }
  }
  if (!hasWater) return null;

  const geo = new T.PlaneGeometry(size, size, segments, segments);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position as T.BufferAttribute;
  const depths = new Float32Array(pos.count);
  let wetCount = 0;

  for (let i = 0; i < pos.count; i++) {
    const wx = centerX + pos.getX(i);
    const wz = centerZ + pos.getZ(i);
    const wl = waterLevelAt(wx, wz) ?? targetY;
    const terrainY = terrainHeightAt(wx, wz);
    const d = wl - terrainY;
    pos.setY(i, wl);
    depths[i] = d;
    if (d > -0.15) wetCount++;
  }
  if (wetCount === 0) {
    geo.dispose();
    return null;
  }
  geo.setAttribute('aDepth', new T.BufferAttribute(depths, 1));
  geo.computeVertexNormals();
  return geo;
}

/**
 * Shader Eau Haute Fidélité : vagues multi-octaves, caustiques sous-marines animées,
 * transparence graduelle selon la profondeur (`aDepth`), écume de rivage et reflets Fresnel.
 */
export function createLakeWaterMaterial(): T.ShaderMaterial {
  return new T.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    // `FrontSide` : le plan d'eau (PlaneGeometry rotateX(-π/2), face avant vers +Y)
    // n'est rendu que vu du dessus. Vu de dessous (cabine de métro sous le Grand Lac
    // Boréal), il est culled → plus de « nappe d'eau » visible depuis le souterrain.
    side: T.FrontSide,
    uniforms: {
      uTime: WATER_UNIFORMS.uTime,
      uDayFactor: WATER_UNIFORMS.uDayFactor,
      uSunDir: WATER_UNIFORMS.uSunDir,
    },
    vertexShader: `
      attribute float aDepth;
      uniform float uTime;
      varying vec3 vWorldPos;
      varying float vDepth;
      void main() {
        vDepth = aDepth;
        vec3 p = position;
        vec4 wp = modelMatrix * vec4(p, 1.0);
        float swell = smoothstep(0.05, 1.8, max(0.0, aDepth));
        wp.y += (sin(wp.x * 0.35 + uTime * 1.45) * 0.028 + cos(wp.z * 0.42 - uTime * 1.15) * 0.024) * swell;
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform float uDayFactor;
      uniform vec3 uSunDir;
      varying vec3 vWorldPos;
      varying float vDepth;

      void main() {
        if (vDepth < -0.02) discard;
        vec2 uv = vWorldPos.xz;
        float d = clamp(vDepth, 0.0, 6.0);

        // Normales de vaguelettes animées (4 octaves)
        float w1 = sin(uv.x * 0.8 + uTime * 1.9 + sin(uv.y * 0.45));
        float w2 = cos(uv.y * 0.95 - uTime * 1.6 + cos(uv.x * 0.5));
        float w3 = sin((uv.x + uv.y) * 1.65 + uTime * 2.5);
        float w4 = cos((uv.x - uv.y) * 2.3 - uTime * 2.1);
        vec3 N = normalize(vec3(
          (w1 * 0.05 + w3 * 0.035 + w4 * 0.02),
          1.0,
          (w2 * 0.05 - w3 * 0.03 + w4 * 0.025)
        ));

        vec3 V = normalize(cameraPosition - vWorldPos);
        float fresnel = pow(1.0 - max(dot(N, V), 0.0), 3.6);
        vec3 H = normalize(uSunDir + V);
        float spec = pow(max(dot(N, H), 0.0), 96.0) * (0.45 + uDayFactor * 0.85);

        // Couleur eau : turquoise clair sur hauts-fonds -> bleu-saphir profond au large
        vec3 shallowCol = mix(vec3(0.07, 0.16, 0.20), vec3(0.16, 0.46, 0.49), uDayFactor);
        vec3 deepCol = mix(vec3(0.02, 0.06, 0.12), vec3(0.05, 0.21, 0.31), uDayFactor);
        vec3 waterCol = mix(shallowCol, deepCol, smoothstep(0.15, 2.8, d));

        // Caustiques sous-marines lumineuses visibles en eau claire
        float caust1 = sin(uv.x * 1.7 + uTime * 1.5) * cos(uv.y * 1.8 - uTime * 1.2);
        float caust2 = sin((uv.x - uv.y) * 2.4 - uTime * 1.8);
        float caustic = smoothstep(0.35, 0.92, (caust1 + caust2) * 0.5 + 0.3) * (1.0 - smoothstep(0.6, 3.2, d));
        waterCol += vec3(0.14, 0.28, 0.26) * caustic * (0.3 + uDayFactor * 0.7);

        // Reflet ciel + soleil
        vec3 skyReflect = mix(vec3(0.10, 0.15, 0.24), vec3(0.56, 0.76, 0.92), uDayFactor);
        waterCol = mix(waterCol, skyReflect, clamp(fresnel * 0.78, 0.0, 0.82));
        waterCol += vec3(1.0, 0.94, 0.78) * spec;

        // Écume douce de berge (bord de sable et îles)
        float foamWave = 0.08 + 0.05 * sin(uTime * 2.2 + uv.x * 0.7 + uv.y * 0.6);
        float foam = (1.0 - smoothstep(0.0, foamWave + 0.14, d)) * smoothstep(-0.01, 0.04, d);
        waterCol = mix(waterCol, vec3(0.88, 0.94, 0.97) * (0.45 + 0.55 * uDayFactor), foam * 0.7);

        float alpha = clamp(0.34 + smoothstep(0.0, 2.2, d) * 0.52 + fresnel * 0.14 + foam * 0.28, 0.22, 0.93);
        gl_FragColor = vec4(waterCol, alpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
}

export interface BiomeRenderMaterials {
  woodDark: T.MeshStandardMaterial;
  woodWarm: T.MeshStandardMaterial;
  plank: T.MeshStandardMaterial;
  granite: T.MeshStandardMaterial;
  sandstone: T.MeshStandardMaterial;
  steel: T.MeshStandardMaterial;
  zooGlass: T.MeshPhysicalMaterial;
  aviaryMesh: T.MeshStandardMaterial;
  lanternGlow: T.MeshStandardMaterial;
  plaqueFace: T.MeshStandardMaterial;
  redWhitePaint: T.MeshStandardMaterial;
  greenLily: T.MeshStandardMaterial;
  dispose: () => void;
}

export function createBiomeRenderMaterials(): BiomeRenderMaterials {
  const owned: T.Material[] = [];
  const reg = <M extends T.Material>(m: M): M => {
    owned.push(m);
    return m;
  };
  const woodMaps = environmentMaps('interior_wood');
  const stoneMaps = environmentMaps('moss_stone');
  const steelMaps = environmentMaps('steel_deck');

  const woodDark = reg(new T.MeshStandardMaterial({ color: 0x523926, map: woodMaps.color, roughness: 0.85 }));
  const woodWarm = reg(new T.MeshStandardMaterial({ color: 0x87603a, map: woodMaps.color, roughness: 0.78 }));
  const plank = reg(new T.MeshStandardMaterial({ color: 0x9b744d, map: woodMaps.color, roughness: 0.76 }));
  const granite = reg(new T.MeshStandardMaterial({ color: 0x6f7579, map: stoneMaps.color, normalMap: stoneMaps.normal, roughness: 0.88 }));
  const sandstone = reg(new T.MeshStandardMaterial({ color: 0x9f7553, map: stoneMaps.color, roughness: 0.86 }));
  const steel = reg(new T.MeshStandardMaterial({ color: 0x455059, map: steelMaps.color, metalness: 0.72, roughness: 0.36 }));
  const zooGlass = reg(
    new T.MeshPhysicalMaterial({
      color: 0xaee6f7,
      transparent: true,
      opacity: 0.3,
      roughness: 0.08,
      metalness: 0.1,
      clearcoat: 1,
    })
  );
  const aviaryMesh = reg(
    new T.MeshStandardMaterial({
      color: 0xb7d1cc,
      transparent: true,
      opacity: 0.18,
      wireframe: false,
      roughness: 0.4,
      side: T.DoubleSide,
    })
  );
  const lanternGlow = reg(
    new T.MeshStandardMaterial({
      color: 0xffe4a8,
      emissive: 0xffb94d,
      emissiveIntensity: 1.85,
      roughness: 0.25,
    })
  );
  const plaqueFace = reg(
    new T.MeshStandardMaterial({
      color: 0x264b3b,
      emissive: 0x3ba87a,
      emissiveIntensity: 0.55,
      roughness: 0.4,
    })
  );
  const redWhitePaint = reg(new T.MeshStandardMaterial({ color: 0xd94436, roughness: 0.6 }));
  const greenLily = reg(new T.MeshStandardMaterial({ color: 0x3b7a38, roughness: 0.72 }));

  return {
    woodDark,
    woodWarm,
    plank,
    granite,
    sandstone,
    steel,
    zooGlass,
    aviaryMesh,
    lanternGlow,
    plaqueFace,
    redWhitePaint,
    greenLily,
    dispose: () => {
      for (const m of owned) m.dispose();
    },
  };
}

/**
 * Ajoute la géométrie 3D détaillée de tous les accessoires et ouvrages d'art d'un chunk biome
 * dans `lod0` / `lod1` (ponts, pontons, enclos, volière, pylônes, plaques, bancs, rochers…).
 */
export function renderBiomePropsChunk(
  list: readonly BiomePropSpec[],
  lod0: Batch,
  lod1: Batch,
  mats: BiomeRenderMaterials
): void {
  for (const p of list) {
    const { x, y, z, w, h, d, rotY } = p;
    switch (p.kind) {
      case 'wood_bridge': {
        // Tablier planches + longerons porteurs + rambardes + culées pierre
        lod0.box(w, 0.22, d, x, y - 0.05, z, mats.plank, rotY, 0, true);
        lod1.box(w, 0.35, d, x, y - 0.08, z, mats.woodDark, rotY);
        const cos = Math.cos(rotY);
        const sin = Math.sin(rotY);
        for (const sz of [-d / 2 + 0.16, d / 2 - 0.16]) {
          lod0.box(w, 0.12, 0.14, x + sin * sz, y + 0.92, z + cos * sz, mats.woodWarm, rotY);
          lod0.box(w, 0.1, 0.12, x + sin * sz, y + 0.5, z + cos * sz, mats.woodDark, rotY);
          const posts = Math.max(4, Math.floor(w / 2.6));
          for (let i = 0; i <= posts; i++) {
            const lx = -w / 2 + (w * i) / posts;
            lod0.box(0.16, 1.05, 0.16, x + lx * cos + sin * sz, y + 0.52, z - lx * sin + cos * sz, mats.woodDark, rotY);
          }
        }
        lod0.box(1.4, 2.2, d + 0.6, x - (w / 2) * cos, y - 1.1, z + (w / 2) * sin, mats.granite, rotY);
        lod0.box(1.4, 2.2, d + 0.6, x + (w / 2) * cos, y - 1.1, z - (w / 2) * sin, mats.granite, rotY);
        break;
      }

      case 'pier': {
        // Tablier principal sur pilotis chêne plongeant dans l'eau + T-head d'amarrage
        lod0.box(w, 0.24, d, x, y - 0.04, z, mats.plank, rotY, 0, true);
        lod1.box(w, 0.28, d, x, y - 0.05, z, mats.woodWarm, rotY);
        const rows = Math.max(2, Math.floor(d / 6.5));
        for (let i = 0; i <= rows; i++) {
          const pz = z - d / 2 + (d * i) / rows;
          for (const sx of [-w / 2 + 0.35, w / 2 - 0.35]) {
            lod0.cylinder(0.18, 4.8, x + sx, y - 2.2, pz, mats.woodDark, 0, 0, 8);
          }
          // Traverses
          lod0.box(w - 0.2, 0.18, 0.22, x, y - 0.2, pz, mats.woodDark);
        }
        if (d > 24) {
          // Plateforme terminale T-head en bout de grand ponton
          const headZ = z - d / 2 - 3.1;
          lod0.box(11.4, 0.24, 6.2, x, y - 0.04, headZ, mats.plank, 0, 0, true);
          lod1.box(11.4, 0.28, 6.2, x, y - 0.05, headZ, mats.woodWarm);
          for (const bx of [-5.2, -1.8, 1.8, 5.2]) {
            lod0.cylinder(0.18, 4.9, x + bx, y - 2.2, headZ - 2.7, mats.woodDark, 0, 0, 8);
            lod0.cylinder(0.16, 0.85, x + bx, y + 0.42, headZ - 2.85, mats.steel, 0, 0, 8);
          }
          // Bouée de sauvetage rouge vif fixée sur un poteau
          lod0.box(0.55, 0.55, 0.14, x + 5.2, y + 0.72, headZ - 2.55, mats.redWhitePaint);
        }
        break;
      }

      case 'zoo_arch': {
        // Grande Arche monumentale Bio-Zoo (piliers pierre + poutres bois + frise émeraude)
        for (const sx of [-7.8, 7.8]) {
          lod0.box(2.1, 6.4, 2.6, x + sx, y + 3.2, z, mats.sandstone, 0, 0, true);
          lod0.box(2.5, 0.45, 3.0, x + sx, y + 6.45, z, mats.granite);
          lod1.box(2.2, 6.6, 2.6, x + sx, y + 3.3, z, mats.sandstone);
        }
        lod0.box(w, 1.35, 1.4, x, y + 6.5, z, mats.woodDark);
        lod0.box(w - 2.4, 0.55, 1.55, x, y + 6.5, z, sharedMat(0x2b6e49, 0.1, 0.5));
        lod0.box(w - 3.2, 0.16, 1.65, x, y + 6.02, z, mats.lanternGlow);
        lod1.box(w, 1.4, 1.4, x, y + 6.5, z, mats.woodDark);
        break;
      }

      case 'zoo_fence_wood': {
        lod0.box(w, 0.12, Math.max(0.16, d), x, y + h * 0.48, z, mats.woodWarm, rotY);
        lod0.box(w, 0.14, Math.max(0.18, d), x, y + h * 0.9, z, mats.woodDark, rotY);
        const span = Math.max(w, d);
        const vertical = d > w;
        const count = Math.max(2, Math.floor(span / 4.2));
        for (let i = 0; i <= count; i++) {
          const offset = -span / 2 + (span * i) / count;
          const px = vertical ? x : x + offset;
          const pz = vertical ? z + offset : z;
          lod0.box(0.22, h + 0.18, 0.22, px, y + h / 2, pz, mats.woodDark);
        }
        lod1.box(Math.max(0.2, w), h * 0.45, Math.max(0.2, d), x, y + h * 0.55, z, mats.woodDark, rotY);
        break;
      }

      case 'zoo_fence_rock': {
        lod0.box(Math.max(0.45, w), h * 0.72, Math.max(0.45, d), x, y + h * 0.36, z, mats.sandstone, rotY, 0, true);
        lod0.box(Math.max(0.2, w), 0.14, Math.max(0.2, d), x, y + h, z, mats.woodDark, rotY);
        lod1.box(Math.max(0.4, w), h * 0.7, Math.max(0.4, d), x, y + h * 0.35, z, mats.sandstone, rotY);
        break;
      }

      case 'zoo_glass': {
        lod0.box(Math.max(0.32, w), 0.55, Math.max(0.32, d), x, y + 0.28, z, mats.granite, rotY);
        lod0.box(Math.max(0.08, w), h - 0.55, Math.max(0.08, d), x, y + 0.55 + (h - 0.55) / 2, z, mats.zooGlass, rotY);
        lod0.box(Math.max(0.14, w), 0.12, Math.max(0.14, d), x, y + h, z, mats.steel, rotY);
        const span = Math.max(w, d);
        const vertical = d > w;
        const mullions = Math.max(2, Math.floor(span / 6.0));
        for (let i = 0; i <= mullions; i++) {
          const off = -span / 2 + (span * i) / mullions;
          lod0.box(0.16, h + 0.06, 0.16, vertical ? x : x + off, y + h / 2, vertical ? z + off : z, mats.steel);
        }
        lod1.box(Math.max(0.25, w), 0.6, Math.max(0.25, d), x, y + 0.3, z, mats.granite, rotY);
        break;
      }

      case 'aviary_rib': {
        // Arceau parabolique de Grande Volière + voûte maillée translucide
        const halfD = d / 2;
        const segs = 10;
        for (let s = 0; s < segs; s++) {
          const t0 = -1 + (2 * s) / segs;
          const t1 = -1 + (2 * (s + 1)) / segs;
          const z0 = z + t0 * halfD;
          const z1 = z + t1 * halfD;
          const y0 = y + (1 - t0 * t0) * h;
          const y1 = y + (1 - t1 * t1) * h;
          const dz = z1 - z0;
          const dy = y1 - y0;
          const len = Math.hypot(dz, dy);
          const pitch = Math.atan2(dy, dz);
          lod0.box(0.45, 0.45, len + 0.1, x, (y0 + y1) / 2, (z0 + z1) / 2, mats.steel, 0, 0, false, -pitch);
          lod1.box(0.5, 0.5, len, x, (y0 + y1) / 2, (z0 + z1) / 2, mats.steel, 0, 0, false, -pitch);
        }
        // Pannes longitudinales sur les flancs
        for (const mz of [-halfD * 0.65, 0, halfD * 0.65]) {
          const t = mz / halfD;
          lod0.box(44, 0.18, 0.18, x, y + (1 - t * t) * h, z + mz, mats.steel);
        }
        lod0.box(42, 0.12, d * 0.72, x, y + h * 0.88, z, mats.aviaryMesh);
        break;
      }

      case 'chairlift_pylon': {
        lod0.cylinder(0.42, h, x, y + h / 2, z, mats.steel, 0, rotY, 8, 0.24);
        lod1.cylinder(0.46, h, x, y + h / 2, z, mats.steel, 0, rotY, 6, 0.28);
        // Traverse supérieure & roues à câble
        const sx = Math.cos(rotY);
        const sz = -Math.sin(rotY);
        lod0.box(5.6, 0.36, 0.42, x, y + h - 0.35, z, mats.steel, rotY);
        for (const side of [-2.4, 2.4]) {
          lod0.cylinder(0.45, 0.2, x + sx * side, y + h - 0.15, z + sz * side, mats.redWhitePaint, Math.PI / 2, rotY, 10);
        }
        break;
      }

      case 'chairlift_station': {
        lod0.box(w, 0.45, d, x, y + 0.22, z, mats.plank, rotY, 0, true);
        lod0.box(w - 0.6, 0.25, d - 0.6, x, y + h, z, mats.woodDark, rotY);
        for (const sx of [-w * 0.4, w * 0.4]) {
          for (const sz of [-d * 0.4, d * 0.4]) {
            const cos = Math.cos(rotY);
            const sin = Math.sin(rotY);
            lod0.box(0.32, h, 0.32, x + sx * cos + sz * sin, y + h / 2, z - sx * sin + sz * cos, mats.steel);
          }
        }
        lod1.box(w, 0.6, d, x, y + h, z, mats.woodDark, rotY);
        break;
      }

      case 'sled_gate': {
        const bannerMat = sharedMat(p.accent ?? 0x35c9ff, 0.15, 0.55);
        const cos = Math.cos(rotY);
        const sin = Math.sin(rotY);
        for (const side of [-w / 2, w / 2]) {
          lod0.box(0.42, h, 0.42, x + cos * side, y + h / 2, z - sin * side, mats.woodDark, rotY);
          lod1.box(0.46, h, 0.46, x + cos * side, y + h / 2, z - sin * side, mats.woodDark, rotY);
        }
        lod0.box(w + 0.6, 1.05, 0.26, x, y + h - 0.45, z, bannerMat, rotY);
        lod1.box(w + 0.6, 1.05, 0.26, x, y + h - 0.45, z, bannerMat, rotY);
        break;
      }

      case 'sled_ramp': {
        lod0.box(w, 0.3, d, x, y + 0.45, z, mats.plank, rotY, 0, false, -0.18);
        lod1.box(w, 0.3, d, x, y + 0.45, z, mats.woodWarm, rotY, 0, false, -0.18);
        break;
      }

      case 'sled_banner': {
        const mat = sharedMat(p.accent ?? 0xff6e2b, 0.2, 0.55);
        lod0.cylinder(0.06, h, x, y + h / 2, z, mats.woodDark, 0, 0, 6);
        lod0.box(0.12, 0.85, d, x, y + h * 0.62, z, mat, rotY);
        break;
      }

      case 'zoo_plaque': {
        lod0.box(0.16, 1.0, 0.16, x, y + 0.5, z, mats.steel);
        lod0.box(0.95, 0.65, 0.1, x, y + 1.12, z, mats.woodDark, rotY, 0, false, -0.52);
        lod0.box(0.84, 0.54, 0.04, x, y + 1.14, z + 0.05, mats.plaqueFace, rotY, 0, false, -0.52);
        break;
      }

      case 'zoo_station': {
        lod0.box(w, 0.25, d, x, y + 0.12, z, mats.granite, rotY);
        lod0.box(w, 0.24, d, x, y + h, z, mats.woodDark, rotY);
        lod0.box(w * 0.72, 0.14, 0.32, x, y + h - 0.18, z, mats.lanternGlow, rotY);
        for (const sx of [-w * 0.42, w * 0.42]) {
          const cos = Math.cos(rotY);
          const sin = Math.sin(rotY);
          lod0.cylinder(0.12, h, x + sx * cos, y + h / 2, z - sx * sin, mats.steel, 0, 0, 8);
        }
        lod1.box(w, 0.35, d, x, y + h, z, mats.woodDark, rotY);
        break;
      }

      case 'track_rail': {
        const cos = Math.cos(rotY);
        const sin = Math.sin(rotY);
        for (const off of [-0.52, 0.52]) {
          lod0.box(0.08, 0.08, d, x + cos * off, y + 0.04, z - sin * off, mats.steel, rotY);
        }
        lod1.box(w, 0.06, d, x, y + 0.02, z, mats.granite, rotY);
        break;
      }

      case 'park_bench': {
        lod0.box(w, 0.1, 0.48, x, y + 0.45, z, mats.woodWarm, rotY);
        lod0.box(w, 0.42, 0.1, x - Math.sin(rotY) * 0.2, y + 0.72, z - Math.cos(rotY) * 0.2, mats.woodWarm, rotY);
        lod0.box(0.12, 0.45, 0.45, x - Math.cos(rotY) * (w * 0.4), y + 0.22, z + Math.sin(rotY) * (w * 0.4), mats.steel, rotY);
        lod0.box(0.12, 0.45, 0.45, x + Math.cos(rotY) * (w * 0.4), y + 0.22, z - Math.sin(rotY) * (w * 0.4), mats.steel, rotY);
        break;
      }

      case 'picnic_table': {
        lod0.box(w, 0.1, 0.95, x, y + 0.74, z, mats.woodWarm, rotY);
        for (const sz of [-0.72, 0.72]) {
          lod0.box(w, 0.08, 0.32, x - Math.sin(rotY) * sz, y + 0.44, z + Math.cos(rotY) * sz, mats.plank, rotY);
        }
        lod0.box(0.16, 0.74, 1.4, x, y + 0.37, z, mats.woodDark, rotY);
        break;
      }

      case 'lantern_post': {
        lod0.cylinder(0.1, h, x, y + h / 2, z, mats.steel, 0, 0, 8);
        lod0.box(0.36, 0.42, 0.36, x, y + h + 0.15, z, mats.lanternGlow);
        lod0.cone(0.32, 0.24, x, y + h + 0.44, z, mats.steel, 6);
        break;
      }

      case 'boulder': {
        lod0.box(w, h, d, x, y + h * 0.42, z, mats.granite, rotY, 0.12, true, 0.08);
        lod1.box(w, h, d, x, y + h * 0.42, z, mats.granite, rotY);
        break;
      }

      case 'log_pile': {
        lod0.cylinder(0.28, d, x, y + 0.24, z, mats.woodDark, Math.PI / 2, rotY, 8);
        lod0.cylinder(0.22, d * 0.78, x + 0.22, y + 0.46, z, mats.woodWarm, Math.PI / 2, rotY + 0.1, 8);
        break;
      }

      case 'trail_sign': {
        lod0.cylinder(0.08, h, x, y + h / 2, z, mats.woodDark, 0, 0, 6);
        lod0.box(1.15, 0.26, 0.08, x, y + h - 0.35, z, mats.woodWarm, rotY);
        lod0.box(0.95, 0.22, 0.08, x, y + h - 0.68, z, mats.woodWarm, rotY + 0.45);
        break;
      }

      case 'brazier': {
        lod0.cylinder(0.48, 0.75, x, y + 0.38, z, mats.steel, 0, 0, 10, 0.56);
        lod0.dome(0.42, x, y + 0.72, z, sharedMat(0xff6b1c, 0.1, 0.3), 10, 0.8);
        break;
      }

      case 'buoy': {
        const col = sharedMat(p.accent ?? 0xff4938, 0.2, 0.45);
        lod0.cylinder(0.44, 0.4, x, y + 0.15, z, col, 0, 0, 10);
        lod0.cone(0.32, 1.15, x, y + 0.9, z, col, 8);
        lod0.box(0.22, 0.22, 0.22, x, y + 1.52, z, mats.lanternGlow);
        break;
      }

      case 'lilypad': {
        lod0.cylinder(w * 0.5, 0.05, x, y, z, mats.greenLily, 0, rotY, 10);
        break;
      }

      case 'lighthouse': {
        lod0.cylinder(1.5, 11.5, x, y + 5.75, z, mats.granite, 0, 0, 12, 2.2);
        lod0.cylinder(1.75, 0.45, x, y + 11.6, z, mats.steel, 0, 0, 12);
        lod0.cylinder(1.2, 1.8, x, y + 12.7, z, mats.lanternGlow, 0, 0, 10);
        lod0.cone(1.65, 1.5, x, y + 14.3, z, mats.redWhitePaint, 10);
        lod1.cylinder(1.6, 12, x, y + 6.0, z, mats.granite, 0, 0, 8, 2.2);
        break;
      }

      case 'gazebo': {
        lod0.box(w, 0.28, d, x, y + 0.14, z, mats.plank, rotY);
        for (const a of [0, 1, 2, 3, 4, 5]) {
          const ang = (a / 6) * Math.PI * 2;
          lod0.cylinder(0.14, 3.2, x + Math.cos(ang) * (w * 0.42), y + 1.65, z + Math.sin(ang) * (d * 0.42), mats.woodDark, 0, 0, 8);
        }
        lod0.cone(w * 0.58, 1.9, x, y + 4.15, z, mats.woodWarm, 8);
        lod1.cone(w * 0.58, 2.0, x, y + 4.15, z, mats.woodWarm, 6);
        break;
      }

      case 'snowman': {
        const snowMat = sharedMat(0xf2f7fb, 0.02, 0.9);
        const coalMat = sharedMat(0x1b1e22, 0.1, 0.85);
        const carrotMat = sharedMat(0xeb6e1f, 0.05, 0.65);
        const scarfMat = sharedMat(p.accent ?? 0xd93b32, 0.04, 0.82);
        const cos = Math.cos(rotY);
        const sin = Math.sin(rotY);
        // 3 boules de neige empilées (corps + torse + tête)
        lod0.dome(0.56, x, y + 0.48, z, snowMat, 10, 1.0);
        lod0.dome(0.42, x, y + 1.12, z, snowMat, 10, 1.0);
        lod0.dome(0.28, x, y + 1.62, z, snowMat, 9, 1.0);
        lod1.cylinder(0.45, 1.6, x, y + 0.8, z, snowMat, 0, 0, 8);
        // Écharpe colorée + pan pendant
        lod0.cylinder(0.26, 0.11, x, y + 1.4, z, scarfMat, 0, 0, 10);
        lod0.box(0.14, 0.36, 0.08, x + sin * 0.25 + cos * 0.12, y + 1.24, z + cos * 0.25 - sin * 0.12, scarfMat, rotY);
        // Chapeau haut-de-forme noir
        lod0.cylinder(0.32, 0.06, x, y + 1.86, z, coalMat, 0, 0, 10);
        lod0.cylinder(0.2, 0.28, x, y + 2.02, z, coalMat, 0, 0, 10);
        lod0.cylinder(0.21, 0.05, x, y + 1.92, z, scarfMat, 0, 0, 10);
        // Nez carotte, yeux et boutons charbon
        lod0.box(0.06, 0.06, 0.28, x + sin * 0.34, y + 1.63, z + cos * 0.34, carrotMat, rotY);
        for (const ex of [-0.09, 0.09]) {
          lod0.box(0.055, 0.055, 0.055, x + sin * 0.26 + cos * ex, y + 1.7, z + cos * 0.26 - sin * ex, coalMat, rotY);
        }
        for (const byOff of [0.98, 1.15, 1.3]) {
          lod0.box(0.06, 0.06, 0.06, x + sin * 0.4, y + byOff, z + cos * 0.4, coalMat, rotY);
        }
        // Bras en branches
        for (const side of [-1, 1]) {
          lod0.box(0.62, 0.055, 0.055, x + cos * side * 0.58, y + 1.2, z - sin * side * 0.58, mats.woodDark, rotY, side * 0.32);
        }
        break;
      }

      case 'snow_groomer': {
        // Dameuse alpine statique (non conduisible) : double chenille large, cabine vitrée, lame chasse-neige & gyrophare
        const bodyRed = sharedMat(p.accent ?? 0xd93b2b, 0.22, 0.42);
        const trackMat = sharedMat(0x1f2429, 0.25, 0.85);
        const bladeMat = sharedMat(0xf0b829, 0.4, 0.42);
        const cos = Math.cos(rotY);
        const sin = Math.sin(rotY);
        const place = (lx: number, ly: number, lz: number, bw: number, bh: number, bd: number, m: T.Material, tiltX = 0) => {
          lod0.box(bw, bh, bd, x + lx * cos + lz * sin, y + ly, z - lx * sin + lz * cos, m, rotY, 0, false, tiltX);
        };
        // Double chenilles crantées larges
        for (const sx of [-1.25, 1.25]) {
          place(sx, 0.45, 0, 0.88, 0.82, 4.4, trackMat);
        }
        // Châssis & plateau technique arrière
        place(0, 0.92, -0.25, 2.25, 0.55, 4.1, trackMat);
        place(0, 1.35, -1.25, 2.15, 0.65, 1.85, bodyRed);
        // Cabine panoramique avant
        place(0, 1.72, 0.85, 2.15, 1.25, 1.85, bodyRed);
        place(0, 1.86, 1.76, 1.92, 0.82, 0.1, mats.zooGlass, -0.18);
        place(-1.08, 1.86, 0.88, 0.08, 0.78, 1.45, mats.zooGlass);
        place(1.08, 1.86, 0.88, 0.08, 0.78, 1.45, mats.zooGlass);
        // Gyrophare ambre & phares de travail sur le toit
        place(0, 2.48, 0.95, 0.28, 0.22, 0.28, mats.lanternGlow);
        place(-0.68, 2.38, 1.68, 0.22, 0.14, 0.12, mats.lanternGlow);
        place(0.68, 2.38, 1.68, 0.22, 0.14, 0.12, mats.lanternGlow);
        // Lame chasse-neige avant inclinée + bras hydrauliques
        place(0, 0.62, 2.75, 3.6, 0.92, 0.22, bladeMat, 0.28);
        for (const sx of [-0.65, 0.65]) {
          place(sx, 0.55, 2.15, 0.18, 0.18, 1.1, mats.steel);
        }
        // Fraise arrière de damage
        place(0, 0.36, -2.55, 3.2, 0.42, 0.55, mats.steel);
        lod1.box(3.3, 2.2, 5.0, x, y + 1.1, z, bodyRed, rotY);
        break;
      }

      case 'parked_snowmobile': {
        // Motoneige garée statique : double ski avant, carénage profilé, pare-brise, selle et chenille
        const cowlMat = sharedMat(p.accent ?? 0x2a78c9, 0.28, 0.35);
        const darkMat = sharedMat(0x1d2228, 0.2, 0.78);
        const cos = Math.cos(rotY);
        const sin = Math.sin(rotY);
        const place = (lx: number, ly: number, lz: number, bw: number, bh: number, bd: number, m: T.Material, tiltX = 0) => {
          lod0.box(bw, bh, bd, x + lx * cos + lz * sin, y + ly, z - lx * sin + lz * cos, m, rotY, 0, false, tiltX);
        };
        // Skis avant jumeaux + jambes de suspension
        for (const sx of [-0.46, 0.46]) {
          place(sx, 0.06, 0.92, 0.18, 0.08, 1.25, darkMat);
          place(sx, 0.32, 0.78, 0.1, 0.48, 0.12, mats.steel, 0.22);
        }
        // Chenille arrière & tunnel
        place(0, 0.26, -0.55, 0.56, 0.42, 1.55, darkMat);
        // Carénage avant + capot + pare-brise fumé + phare
        place(0, 0.58, 0.52, 0.82, 0.46, 1.12, cowlMat, 0.12);
        place(0, 0.95, 0.32, 0.56, 0.38, 0.08, mats.zooGlass, -0.42);
        place(0, 0.62, 1.08, 0.34, 0.14, 0.08, mats.lanternGlow);
        // Selle & guidon
        place(0, 0.72, -0.45, 0.46, 0.24, 0.98, darkMat);
        place(0, 0.96, 0.12, 0.76, 0.07, 0.07, mats.steel);
        lod1.box(1.05, 0.95, 2.4, x, y + 0.48, z, cowlMat, rotY);
        break;
      }

      case 'parked_alpine_4x4': {
        // Véhicule 4×4 de secours en montagne statique (non conduisible) : carrosserie blanche/rouge, galerie skis, gyrophare
        const paintMat = sharedMat(p.accent ?? 0xe8edf2, 0.26, 0.36);
        const rescueRed = sharedMat(0xd9382c, 0.22, 0.42);
        const darkMat = sharedMat(0x1f252b, 0.2, 0.8);
        const cos = Math.cos(rotY);
        const sin = Math.sin(rotY);
        const place = (lx: number, ly: number, lz: number, bw: number, bh: number, bd: number, m: T.Material, tiltX = 0) => {
          lod0.box(bw, bh, bd, x + lx * cos + lz * sin, y + ly, z - lx * sin + lz * cos, m, rotY, 0, false, tiltX);
        };
        // Châssis & carrosserie 4×4 haute
        place(0, 0.74, 0, 2.02, 0.72, 4.5, paintMat);
        place(0, 0.78, 0, 2.05, 0.18, 4.46, rescueRed);
        place(0, 1.44, -0.22, 1.84, 0.74, 2.55, paintMat);
        // Vitres pare-brise & latérales
        place(0, 1.42, 1.06, 1.72, 0.62, 0.09, mats.zooGlass, -0.35);
        place(0, 1.42, -1.5, 1.7, 0.58, 0.09, mats.zooGlass, 0.18);
        place(-0.93, 1.44, -0.22, 0.06, 0.56, 2.25, mats.zooGlass);
        place(0.93, 1.44, -0.22, 0.06, 0.56, 2.25, mats.zooGlass);
        // Pare-chocs renforcés & phares
        place(0, 0.46, 2.28, 2.06, 0.28, 0.24, darkMat);
        place(0, 0.46, -2.28, 2.06, 0.28, 0.24, darkMat);
        place(-0.68, 0.82, 2.26, 0.34, 0.16, 0.08, mats.lanternGlow);
        place(0.68, 0.82, 2.26, 0.34, 0.16, 0.08, mats.lanternGlow);
        // Galerie de toit + skis arrimés + rampe gyrophare secours
        for (const sx of [-0.72, 0.72]) {
          place(sx, 1.88, -0.25, 0.08, 0.08, 2.15, mats.steel);
        }
        place(-0.24, 1.94, -0.25, 0.16, 0.06, 2.35, rescueRed);
        place(0.24, 1.94, -0.25, 0.16, 0.06, 2.35, sharedMat(0x2b7ec9, 0.2, 0.4));
        place(0, 1.92, 0.72, 1.12, 0.14, 0.22, mats.lanternGlow);
        // 4 grosses roues neige
        for (const wx of [-0.98, 0.98]) {
          for (const wz of [-1.42, 1.42]) {
            const rx = x + wx * cos + wz * sin;
            const rz = z - wx * sin + wz * cos;
            lod0.box(0.32, 0.76, 0.76, rx, y + 0.38, rz, darkMat, rotY);
          }
        }
        lod1.box(2.05, 1.85, 4.5, x, y + 0.95, z, paintMat, rotY);
        break;
      }
    }
  }
}
