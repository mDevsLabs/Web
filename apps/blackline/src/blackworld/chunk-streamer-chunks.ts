import * as T from 'three';
import { clamp, damp } from '../math.ts';
import { nextPaint } from '../preload.ts';
import { environmentMaps, clearEnvironmentTextureCaches } from '../render/environment-surfaces.ts';
import { skyMaterial, SUN_POSITION } from '../render/lighting.ts';
import { Batch, geometries, material } from '../render/primitives.ts';
import { snapShadowAnchor } from './shadow-snap.ts';
import { SignAtlas } from '../render/sign-atlas.ts';
import { applyTextureAnisotropy } from '../render/texture-filtering.ts';
import { simplifyMaterials, disposeSimplifiedMaterials } from '../render/material-simplify.ts';
import { createLodDither } from '../render/lod-dither.ts';
import { collectTextures } from '../render/texture-warmup.ts';
import {
  getBushPrototype,
  getEssencePrototype,
  getGrassTuftPrototype,
  getPinePrototype,
  getTreePrototype,
  disposeVegetationCaches,
  type TreeEssence,
  updateWindUniforms,
} from '../render/vegetation.ts';
import { clearNoiseTextureCaches } from '../render/textures.ts';
import { waterFragment, waterVertex } from '../scenery.ts';
import type { Box, DistrictId, Prop, Quality, Vec3 } from '../types.ts';
import { AmbientDynamicsSystem } from './ambient-dynamics.ts';
import { ObjectivePropSystem, type ObjectivePropKind, type ObjectivePropPoint } from './objective-props.ts';
import { BuildingDoorSystem } from './building-doors.ts';
import { DestructiblePropSystem } from './destructible-props.ts';
import { GlassPanelSystem } from './glass-panels.ts';
import {
  parkedCarKey,
  VehicleNightLightPool,
  type HeadlightSourceSample,
  type VehicleDamageMask,
  type VehiclePartId,
} from './vehicle-destructibles.ts';
import type { CarPlacement, LampPlacement } from './city-layout.ts';
import {
  buildingHeight,
  createBuildingMaterials,
  renderBuildingMeshes,
  type BuildingMaterials,
} from './buildings.ts';
import { computeBuildingSignPlacement } from './buildings-data.ts';
import { chunkCoords, type BlackowlCityData, type ChunkContent } from './city-generator.ts';
import { BLACKOWL_SIZE, CHUNK_SIZE, CITY_HALF, CITY_SIZE, districtAt, DISTRICTS, OWL_RADIUS, sampleAtmosphere } from './districts.ts';
import { getMetroPortalCutouts } from './metro-layout.ts';
import { getGroundCutouts, terrainHeightAt, waterLevelAt, type GroundCutoutSpec } from './terrain.ts';
import { renderEastQuay } from './east-quay.ts';
import {
  buildBiomeTerrainChunkGeometry,
  buildChunkWaterGeometry,
  createBiomeRenderMaterials,
  createBiomeTerrainMaterial,
  createLakeWaterMaterial,
  renderBiomePropsChunk,
  updateWaterUniforms,
  type BiomeRenderMaterials,
} from './terrain-mesh.ts';
import {
  createLandscapeMaterials,
  renderLandscapeChunk,
  type LandscapeMaterials,
} from './landscape-decor.ts';
import { chunkEdgeDistance, chunkTier, streamingLead } from './visual-lod.ts';
import type { AerialCallbacks, AerialTrafficSystem } from './aerial-traffic.ts';
import {
  createRecreationMaterials,
  renderRecreationZones,
  type RecreationMaterials,
} from './recreation-props.ts';
import { renderDistrictFlavor, disposeDistrictFlavorMaterials } from './district-flavor.ts';
import type { RoadTrafficSystem, TrafficCallbacks } from './road-traffic.ts';
import { PLAYER_HOUSE_ID, PLAYER_HOUSE_LOT } from './player-house-layout.ts';
import { PlayerHouseDynamicRig, type PlayerHouseVisualState } from './player-house-meshes.ts';
import { defaultHouseLights } from './player-house-interactions.ts';
import { createLampHaloAssets, lampKey, StreetLightPool, streetLightBudget } from './street-lights.ts';
import {
  realTimeDayFactor,
  realTimeSolarSwing,
  windowOccupancy,
  type WorldPhase,
  worldPhaseLabel,
} from './world-time.ts';

export type { TrafficCallbacks } from './road-traffic.ts';
import { sampleWind, type WindSample } from './wind-physics.ts';
import {
  createStreetMaterials,
  renderCars,
  renderRoundabouts,
  renderTrafficLights,
  renderUrbanProps,
  type StreetMaterials,
} from './street-props.ts';

import type { BlackowlWorldRenderer } from './chunk-streamer.ts';

export interface StreamedChunk {
  key: string;
  content: ChunkContent;
  lod0: T.Group;
  lod1: T.Group;
  hasLod0: boolean;
  trees: T.InstancedMesh[];
  lamps: T.InstancedMesh[];
  biomeMeshes: T.Mesh[];
  grassMesh: T.InstancedMesh | null;
  signs: { x: number; z: number; y: number }[];
  signKeys: string[];
  signGroup: T.Group;
  tier?: 'detail' | 'shell' | 'far' | 'cull';
  shadowOn?: boolean;
  detailWaitUntil?: number;
  shaderWarmup?: 'queued' | 'running' | 'done';
  lodFade?: { effect: ReturnType<typeof createLodDither>; time: number };
  disposed: boolean;
}

export const LOD_SETTINGS: Record<Quality, { lod0: number; lod1: number; treeDist: number; particles: number }> = {
  ultra: { lod0: 102, lod1: 240, treeDist: 195, particles: 340 },
  balanced: { lod0: 84, lod1: 198, treeDist: 162, particles: 200 },
  performance: { lod0: 44, lod1: 112, treeDist: 84, particles: 60 },
};

export const LOD_SETTINGS_MOBILE: Record<Quality, { lod0: number; lod1: number; treeDist: number; particles: number }> = {
  ultra: { lod0: 76, lod1: 170, treeDist: 135, particles: 150 },
  balanced: { lod0: 62, lod1: 138, treeDist: 108, particles: 90 },
  performance: { lod0: 34, lod1: 80, treeDist: 60, particles: 24 },
};

/** Étalonnage colorimétrique discret propre à chaque quartier (multiplicateur RVB post-traitement). */
export const DISTRICT_GRADE: Record<DistrictId, readonly [number, number, number]> = {
  owl: [1.02, 1.0, 0.98],
  sylva: [0.97, 1.04, 0.95],
  givremur: [0.94, 1.0, 1.07],
  braise: [1.08, 0.97, 0.9],
  port_aigue: [0.95, 1.01, 1.05],
  apex_chantier: [1.04, 1.0, 0.94],
  foret_est: [0.95, 1.06, 0.93],
  montagnes_ouest: [0.93, 0.99, 1.08],
  lac_nord: [0.94, 1.03, 1.07],
  zoo_sud: [1.03, 1.02, 0.95],
};

/** Essences complémentaires par quartier (bouleaux givrés, cyprès du centre, saules de Sylva…). */
export const DISTRICT_ESSENCES: Record<DistrictId, readonly TreeEssence[]> = {
  owl: ['cypress', 'birch'],
  sylva: ['willow', 'birch'],
  givremur: ['birch'],
  braise: ['cypress'],
  port_aigue: ['willow', 'cypress'],
  apex_chantier: ['birch'],
  foret_est: ['oak', 'beech', 'birch', 'willow', 'maple', 'giant_spruce'],
  montagnes_ouest: ['snow_pine'],
  lac_nord: ['willow', 'birch'],
  zoo_sud: ['oak', 'acacia', 'palm'],
};


export function discardBatch(
    self: BlackowlWorldRenderer,batch: Batch): void {
    for (const list of batch.entries.values()) {
      for (let i = 0; i < list.length; i++) list[i].dispose();
    }
    batch.entries.clear();
  }

export function populateChunkLod0(
    self: BlackowlWorldRenderer,chunk: StreamedChunk): void {
    if (chunk.hasLod0 || chunk.disposed) return;
    const { content, lod0, signGroup, signs, signKeys } = chunk;
    const b0 = new Batch();
    const b1Discard = new Batch();
    const keyOut = { key: '' };
    for (const b of content.buildings) {
      const cols = content.buildingColliders.get(b.id) ?? [];
      renderBuildingMeshes(b, cols, b0, b1Discard, self.buildingMats);
      const sp = computeBuildingSignPlacement(b);
      if (sp) {
        const sign = self.signAtlas.sign(
          b.name,
          sp.w,
          sp.h,
          sp.x,
          sp.y,
          sp.z,
          0,
          0xf2f7eb,
          0x152221,
          keyOut
        );
        signGroup.add(sign);
        signs.push({ x: sp.x, z: sp.z, y: sp.y });
        if (keyOut.key) signKeys.push(keyOut.key);
      }
    }
    self.signAtlas.batch(signGroup);
    signGroup.traverse((o) => {
      if (o instanceof T.Mesh) {
        o.castShadow = false;
        o.receiveShadow = false;
      }
    });
    lod0.add(signGroup);
    renderCars(content.cars, b0, b1Discard, self.streetMats, self.damagedParkedCars);
    renderTrafficLights(content.trafficLights, b0, self.streetMats);
    renderRoundabouts(content.roundabouts, b0, b1Discard, self.streetMats);
    renderUrbanProps(content.staticProps, content.plazas, b0, b1Discard, self.streetMats, self.plazaMat);
    renderRecreationZones(content.recreationZones, b0, b1Discard, self.streetMats, self.recreationMats);
    renderLandscapeChunk(content.landscape, b0, b1Discard, self.landscapeMats);
    renderDistrictFlavor(content, b0);
    renderBiomePropsChunk(content.biomeProps, b0, b1Discard, self.biomeMats);
    renderEastQuay(b0, b1Discard, content.centerZ - CHUNK_SIZE / 2, content.centerZ + CHUNK_SIZE / 2);
    discardBatch(self, b1Discard);
    b0.finish(lod0);
    lod0.traverse((o) => {
      o.updateMatrix();
      o.matrixAutoUpdate = false;
    });
    if (self.software) simplifyMaterials(lod0);
    const textures = collectTextures([lod0]);
    for (const tex of textures) if (self.warmedTextures.has(tex)) textures.delete(tex);
    if (textures.size) {
      const existing = self.pendingTextureWarmup.get(chunk.key);
      if (existing) {
        for (const t of textures) existing.add(t);
      } else {
        self.pendingTextureWarmup.set(chunk.key, textures);
      }
    }
    chunk.hasLod0 = true;
  }

export function buildChunk(
    self: BlackowlWorldRenderer,content: ChunkContent, includeLod0 = true): StreamedChunk {
    const lod0 = new T.Group();
    const lod1 = new T.Group();
    const b0 = new Batch();
    const b1 = new Batch();

    const signGroup = new T.Group();
    const signs: StreamedChunk['signs'] = [];
    const signKeys: string[] = [];
    const keyOut = { key: '' };
    for (const b of content.buildings) {
      const cols = content.buildingColliders.get(b.id) ?? [];
      renderBuildingMeshes(b, cols, b0, b1, self.buildingMats);
      if (includeLod0) {
        const sp = computeBuildingSignPlacement(b);
        if (sp) {
          const sign = self.signAtlas.sign(
            b.name,
            sp.w,
            sp.h,
            sp.x,
            sp.y,
            sp.z,
            0,
            0xf2f7eb,
            0x152221,
            keyOut
          );
          signGroup.add(sign);
          signs.push({ x: sp.x, z: sp.z, y: sp.y });
          if (keyOut.key) signKeys.push(keyOut.key);
        }
      }
    }
    if (includeLod0) {
      // Une enseigne par bâtiment devient un seul mesh par chunk : un draw call
      // partagé au lieu d'un par façade, et l'atlas reste stable pendant le streaming.
      self.signAtlas.batch(signGroup);
      signGroup.traverse((o) => {
        if (o instanceof T.Mesh) {
          o.castShadow = false;
          o.receiveShadow = false;
        }
      });
      lod0.add(signGroup);
    }

    // Voitures garées détaillées, feux tricolores, ronds-points, places/fontaines, kiosques, bancs, stades & décors paysagers
    renderCars(content.cars, b0, b1, self.streetMats, self.damagedParkedCars);
    if (includeLod0) renderTrafficLights(content.trafficLights, b0, self.streetMats);
    renderRoundabouts(content.roundabouts, b0, b1, self.streetMats);
    renderUrbanProps(content.staticProps, content.plazas, b0, b1, self.streetMats, self.plazaMat);
    renderRecreationZones(content.recreationZones, b0, b1, self.streetMats, self.recreationMats);
    renderLandscapeChunk(content.landscape, b0, b1, self.landscapeMats);
    if (includeLod0) renderDistrictFlavor(content, b0);
    renderBiomePropsChunk(content.biomeProps, b0, b1, self.biomeMats);
    // Quai pilote de Port-Aigue (tronçon Est) : décor visuel branché par chunk.
    renderEastQuay(b0, b1, content.centerZ - CHUNK_SIZE / 2, content.centerZ + CHUNK_SIZE / 2);

    const biomeMeshes: T.Mesh[] = [];
    if (Math.abs(content.centerX) > CITY_HALF || Math.abs(content.centerZ) > CITY_HALF) {
      const terrainGeo = buildBiomeTerrainChunkGeometry(
        content.centerX,
        content.centerZ,
        CHUNK_SIZE,
        self.mobile ? 24 : 38
      );
      const terrainMesh = new T.Mesh(terrainGeo, self.biomeTerrainMat);
      terrainMesh.position.set(content.centerX, 0, content.centerZ);
      terrainMesh.receiveShadow = true;
      self.root.add(terrainMesh);
      biomeMeshes.push(terrainMesh);

      const waterGeo = buildChunkWaterGeometry(
        content.centerX,
        content.centerZ,
        CHUNK_SIZE,
        self.mobile ? 18 : 26
      );
      if (waterGeo) {
        const waterMesh = new T.Mesh(waterGeo, self.biomeWaterMat);
        waterMesh.position.set(content.centerX, 0, content.centerZ);
        waterMesh.renderOrder = 2;
        self.root.add(waterMesh);
        biomeMeshes.push(waterMesh);
      }
    }

    if (includeLod0) {
      b0.finish(lod0);
    } else {
      discardBatch(self, b0);
      lod0.visible = false;
    }
    b1.finish(lod1);
    // Une enveloppe lointaine ne projette pas d'ombre : seuls les chunks en
    // détail participent à la shadow map, sur décision de `streamAround`.
    lod1.traverse((o) => {
      if (o instanceof T.Mesh) {
        o.castShadow = false;
        o.receiveShadow = false;
      }
    });

    // Végétation instanciée variée par quartier & essence (2 silhouettes feuillues, conifères, buissons)
    const trees: T.InstancedMesh[] = [];
    const byKey = new Map<
      string,
      {
        district: DistrictId;
        kind: 'deciduous' | 'pine' | 'bush' | TreeEssence;
        variant: number;
        list: typeof content.trees;
      }
    >();
    for (let ti = 0; ti < content.trees.length; ti++) {
      const t = content.trees[ti];
      const baseKind = t.kind ?? 'deciduous';
      const essences = DISTRICT_ESSENCES[t.district];
      const pick = Math.abs(Math.round(t.x * 7.3 + t.z * 13.1)) % 3;
      const kind =
        baseKind === 'deciduous' && pick === 0 && essences.length
          ? essences[Math.abs(Math.round(t.x + t.z * 3)) % essences.length]
          : baseKind;
      const variant = kind === 'deciduous' ? Math.abs(Math.round(t.x + t.z)) % 2 : 0;
      const k = `${t.district}:${kind}:${variant}`;
      let entry = byKey.get(k);
      if (!entry) {
        entry = { district: t.district, kind, variant, list: [] };
        byKey.set(k, entry);
      }
      entry.list.push(t);
    }
    const mat4 = new T.Matrix4();
    const quat = new T.Quaternion();
    const pos = new T.Vector3();
    const scale = new T.Vector3();
    const euler = new T.Euler();

    for (const { district, kind, variant, list } of byKey.values()) {
      if (!list.length) continue;
      const proto =
        kind === 'pine'
          ? getPinePrototype(district)
          : kind === 'bush'
            ? getBushPrototype(district)
            : kind === 'deciduous'
              ? getTreePrototype(district, variant)
              : getEssencePrototype(district, kind);
      const barkInst = new T.InstancedMesh(proto.barkGeometry, proto.barkMaterial, list.length);
      const leafInst = new T.InstancedMesh(proto.leavesGeometry, proto.leavesMaterial, list.length);
      const lowPlant =
        kind === 'bush' ||
        kind === 'fern' ||
        kind === 'reed' ||
        kind === 'berry_bush' ||
        kind === 'flowering_bush' ||
        kind === 'mossy_stump';
      barkInst.castShadow = !lowPlant;
      barkInst.receiveShadow = true;
      leafInst.castShadow = !lowPlant;
      leafInst.receiveShadow = true;
      for (let i = 0; i < list.length; i++) {
        const t = list[i];
        pos.set(t.x, t.y ?? 0, t.z);
        euler.set(0, t.rotY, 0);
        quat.setFromEuler(euler);
        scale.setScalar(t.scale);
        mat4.compose(pos, quat, scale);
        barkInst.setMatrixAt(i, mat4);
        leafInst.setMatrixAt(i, mat4);
      }
      barkInst.instanceMatrix.needsUpdate = true;
      leafInst.instanceMatrix.needsUpdate = true;
      barkInst.computeBoundingSphere();
      leafInst.computeBoundingSphere();
      self.root.add(barkInst, leafInst);
      trees.push(barkInst, leafInst);
    }

    // Touffes d'herbes & fleurs des bois instanciées GPU (1 seul draw call par chunk)
    let grassMesh: T.InstancedMesh | null = null;
    if (content.biomeGrass.length > 0) {
      const grassProto = getGrassTuftPrototype();
      grassMesh = new T.InstancedMesh(grassProto.geometry, grassProto.material, content.biomeGrass.length);
      grassMesh.receiveShadow = true;
      grassMesh.castShadow = false;
      for (let i = 0; i < content.biomeGrass.length; i++) {
        const g = content.biomeGrass[i];
        pos.set(g.x, g.y, g.z);
        euler.set(0, g.rotY, 0);
        quat.setFromEuler(euler);
        scale.setScalar(g.scale);
        mat4.compose(pos, quat, scale);
        grassMesh.setMatrixAt(i, mat4);
      }
      grassMesh.instanceMatrix.needsUpdate = true;
      grassMesh.computeBoundingSphere();
      self.root.add(grassMesh);
    }

    // Lampadaires instanciés
    const lamps: T.InstancedMesh[] = [];
    if (content.lamps.length > 0) {
      const poles = new T.InstancedMesh(self.lampPoleGeo, self.lampPoleMat, content.lamps.length);
      const heads = new T.InstancedMesh(self.lampHeadGeo, self.lampGlowMat, content.lamps.length);
      // Halo lumineux au sol (index 2 de `lamps`, éteint avec la tête si le lampadaire est brisé)
      const halos = new T.InstancedMesh(self.lampHaloGeo, self.lampHaloMat, content.lamps.length);
      halos.renderOrder = 2;
      const zeroHead = new T.Matrix4().makeScale(0, 0, 0);
      poles.castShadow = true;
      for (let i = 0; i < content.lamps.length; i++) {
        const l = content.lamps[i];
        pos.set(l.x, 0, l.z);
        euler.set(0, l.rotY, 0);
        quat.setFromEuler(euler);
        scale.setScalar(1);
        mat4.compose(pos, quat, scale);
        poles.setMatrixAt(i, mat4);
        const lKey = `${Math.round(l.x * 10)}:${Math.round(l.z * 10)}`;
        heads.setMatrixAt(i, self.brokenLampKeys.has(lKey) ? zeroHead : mat4);
        halos.setMatrixAt(i, self.brokenLampKeys.has(lKey) ? zeroHead : mat4);
      }
      poles.instanceMatrix.needsUpdate = true;
      heads.instanceMatrix.needsUpdate = true;
      poles.computeBoundingSphere();
      heads.computeBoundingSphere();
      halos.instanceMatrix.needsUpdate = true;
      halos.computeBoundingSphere();
      self.root.add(poles, heads, halos);
      lamps.push(poles, heads, halos);
    }

    self.root.add(lod0, lod1);
    const freezeStaticMatrices = (obj: T.Object3D) => {
      obj.traverse((o) => {
        o.updateMatrix();
        o.matrixAutoUpdate = false;
      });
    };
    if (includeLod0) freezeStaticMatrices(lod0);
    freezeStaticMatrices(lod1);
    for (let i = 0; i < trees.length; i++) freezeStaticMatrices(trees[i]);
    for (let i = 0; i < lamps.length; i++) freezeStaticMatrices(lamps[i]);
    if (grassMesh) freezeStaticMatrices(grassMesh);
    for (let i = 0; i < biomeMeshes.length; i++) freezeStaticMatrices(biomeMeshes[i]);
    const streamed: StreamedChunk = {
      key: content.key,
      content,
      lod0,
      lod1,
      hasLod0: includeLod0,
      trees,
      lamps,
      biomeMeshes,
      grassMesh,
      signs,
      signKeys,
      signGroup,
      disposed: false,
    };
    self.chunks.set(content.key, streamed);
    const textures = collectTextures([
      ...(includeLod0 ? [lod0] : []),
      lod1,
      ...trees,
      ...lamps,
      ...biomeMeshes,
      ...(grassMesh ? [grassMesh] : []),
    ]);
    for (const texture of textures) if (self.warmedTextures.has(texture)) textures.delete(texture);
    if (textures.size) self.pendingTextureWarmup.set(content.key, textures);
    // Rendu logiciel : les nouveaux meshes du chunk passent en Lambert.
    if (self.software) {
      if (includeLod0) simplifyMaterials(lod0);
      simplifyMaterials(lod1);
      for (const t of trees) simplifyMaterials(t);
      for (const l of lamps) simplifyMaterials(l);
      if (grassMesh) simplifyMaterials(grassMesh);
      for (const bm of biomeMeshes) simplifyMaterials(bm);
    }
    return streamed;
  }

export function applyRebuildNow(
    self: BlackowlWorldRenderer,chunk: StreamedChunk): void {
    const { tier, shadowOn, detailWaitUntil, shaderWarmup, hasLod0 } = chunk;
    disposeChunk(self, chunk);
    const fresh = buildChunk(self, chunk.content, hasLod0 || tier === 'detail');
    fresh.tier = tier;
    fresh.detailWaitUntil = detailWaitUntil;
    fresh.shaderWarmup = shaderWarmup;
    if (tier) {
      fresh.lod0.visible = fresh.hasLod0 && tier === 'detail';
      fresh.lod1.visible = !fresh.hasLod0 || tier === 'shell' || tier === 'far';
    }
    if (!shadowOn) {
      fresh.lod0.traverse((o) => {
        if (o instanceof T.Mesh) o.castShadow = false;
      });
    }
    fresh.shadowOn = shadowOn;
  }

  /**
   * Planifie la reconstruction du chunk contenant (x, z) dans la file budgétée (jamais
   * en pleine frame de physique) : voiture garée déplacée, vitre ou décor brisé.
   */
export function rebuildChunkAt(
    self: BlackowlWorldRenderer,x: number, z: number): void {
    const key = chunkCoords(x, z).key;
    if (!self.chunks.has(key)) return;
    self.pendingRebuildKeys.add(key);
  }

  /** Prépare au plus une texture par image, puis lance une compilation à la fois. */
export function warmChunkAssets(
    self: BlackowlWorldRenderer,renderer: T.WebGLRenderer, camera: T.Camera, target: T.WebGLRenderTarget): void {
    if (!self.shaderCompileRunning) {
      for (const chunk of self.pendingShaderWarmup) {
        if (self.pendingTextureWarmup.has(chunk.key)) continue;
        self.pendingShaderWarmup.delete(chunk);
        if (!renderer.extensions.has('KHR_parallel_shader_compile')) {
          chunk.shaderWarmup = 'done';
          break;
        }
        chunk.shaderWarmup = 'running';
        self.shaderCompileRunning = true;
        const finish = () => {
          chunk.shaderWarmup = 'done';
          self.shaderCompileRunning = false;
        };
        const previousTarget = renderer.getRenderTarget();
        const previousFace = renderer.getActiveCubeFace();
        const previousLevel = renderer.getActiveMipmapLevel();
        try {
          // Compile les variantes du rendu monde (éclairage et cible HDR), pas celles de l’écran.
          renderer.setRenderTarget(target);
          void renderer.compileAsync(chunk.lod0, camera, self.scene).then(finish, finish);
        } catch {
          finish();
        } finally {
          renderer.setRenderTarget(previousTarget, previousFace, previousLevel);
        }
        return;
      }
    }
    for (const [key, pending] of self.pendingTextureWarmup) {
      for (const texture of pending) {
        pending.delete(texture);
        if (self.warmedTextures.has(texture)) continue;
        if (!pending.size) self.pendingTextureWarmup.delete(key);
        try {
          renderer.initTexture(texture);
          self.warmedTextures.add(texture);
        } catch {
          // Le préchauffage est facultatif : le rendu conserve son chemin normal.
        }
        return;
      }
      self.pendingTextureWarmup.delete(key);
    }
  }

export function disposeChunk(
    self: BlackowlWorldRenderer,chunk: StreamedChunk): void {
    if (chunk.disposed) return;
    chunk.disposed = true;
    self.pendingRebuildKeys.delete(chunk.key);
    self.signAtlas.releaseChunkSigns(chunk.signKeys);
    finishLodFade(self, chunk);
    self.pendingTextureWarmup.delete(chunk.key);
    self.pendingShaderWarmup.delete(chunk);
    const sharedGeos = new Set(geometries.values());
    const cleanGroup = (g: T.Group) => {
      self.root.remove(g);
      g.traverse((o) => {
        if (o instanceof T.Mesh && !sharedGeos.has(o.geometry)) {
          o.geometry.dispose();
        }
      });
    };
    cleanGroup(chunk.lod0);
    cleanGroup(chunk.lod1);
    for (const m of chunk.trees) {
      self.root.remove(m);
      m.dispose();
    }
    for (const m of chunk.lamps) {
      self.root.remove(m);
      m.dispose();
    }
    for (const m of chunk.biomeMeshes) {
      self.root.remove(m);
      m.geometry.dispose();
    }
    if (chunk.grassMesh) {
      self.root.remove(chunk.grassMesh);
      chunk.grassMesh.dispose();
    }
    self.chunks.delete(chunk.key);
  }

export function finishLodFade(
    self: BlackowlWorldRenderer,chunk: StreamedChunk): void {
    chunk.lodFade?.effect.dispose();
    chunk.lodFade = undefined;
  }

export function showChunkLod(
    self: BlackowlWorldRenderer,chunk: StreamedChunk, detail: boolean, shell: boolean, allowFade: boolean): void {
    const target = detail ? 1 : 0;
    if (!allowFade || (!detail && !shell) || !chunk.lod0.children.length || !chunk.lod1.children.length) {
      finishLodFade(self, chunk);
    } else {
      if (!chunk.lodFade && chunk.lod0.visible !== chunk.lod1.visible && chunk.lod0.visible !== detail) {
        const effect = createLodDither(chunk.lod0, chunk.lod1);
        effect.mix.value = chunk.lod0.visible ? 1 : 0;
        chunk.lodFade = { effect, time: self.time };
      }
      const fade = chunk.lodFade;
      if (fade) {
        const step = Math.max(0, self.time - fade.time) / 0.18;
        fade.time = self.time;
        const value = fade.effect.mix.value;
        fade.effect.mix.value = target === 1 ? Math.min(1, value + step) : Math.max(0, value - step);
        if (fade.effect.mix.value !== target) {
          chunk.lod0.visible = true;
          chunk.lod1.visible = true;
          return;
        }
        finishLodFade(self, chunk);
      }
    }
    chunk.lod0.visible = detail;
    chunk.lod1.visible = shell;
  }

export function lodConfig(
    self: BlackowlWorldRenderer,) {
    return (self.mobile ? LOD_SETTINGS_MOBILE : LOD_SETTINGS)[self.quality];
  }

export function streamAround(
    self: BlackowlWorldRenderer,playerPos: Vec3, maxBuildsPerFrame = 2, cameraDir?: { x: number; z: number }, lead?: { x: number; z: number }): void {
    const cfg = lodConfig(self, );
    const stats = self.streamingStats;
    stats.builtThisFrame = 0;
    stats.rebuiltThisFrame = 0;
    stats.evictedThisFrame = 0;
    stats.buildMs = 0;
    stats.budgetMs = self.quality === 'performance' ? 3 : 4.5;
    stats.budgetExceeded = false;
    const { cx: pcx, cz: pcz } = chunkCoords(playerPos.x, playerPos.z);
    const leadDistance = lead ? Math.hypot(lead.x, lead.z) : 0;
    const radiusChunks = Math.ceil((cfg.lod1 + 55 + leadDistance) / 100) + 1;
    let built = 0;

    const missing: { content: ChunkContent; dist: number; score: number }[] = [];
    for (let dz = -radiusChunks; dz <= radiusChunks; dz++) {
      for (let dx = -radiusChunks; dx <= radiusChunks; dx++) {
        const key = `${pcx + dx},${pcz + dz}`;
        const content = self.city.chunks.get(key);
        if (!content || self.chunks.has(key)) continue;
        const dist = chunkEdgeDistance(playerPos.x, playerPos.z, content.centerX, content.centerZ);
        const ahead = lead && leadDistance > 0
          ? chunkEdgeDistance(playerPos.x + lead.x, playerPos.z + lead.z, content.centerX, content.centerZ)
          : dist;
        if (Math.min(dist, ahead) <= cfg.lod1 + 55) {
          let score = dist < 85 ? dist : Math.min(dist, ahead);
          // Priorité aux chunks proches situés dans le champ de vision courant de la caméra
          if (cameraDir && dist > 1) {
            const vx = content.centerX - playerPos.x;
            const vz = content.centerZ - playerPos.z;
            const vLen = Math.max(1, Math.hypot(vx, vz));
            const dot = (vx * cameraDir.x + vz * cameraDir.z) / vLen;
            score *= dot > 0.2 ? 0.58 : dot > -0.25 ? 0.92 : 1.25;
          }
          missing.push({ content, dist, score });
        }
      }
    }
    const budgeted = maxBuildsPerFrame < 9;
    const budgetStart = typeof performance !== 'undefined' ? performance.now() : 0;
    const buildBudgetMs = stats.budgetMs;
    const budgetElapsed = () => (typeof performance !== 'undefined' ? performance.now() - budgetStart : 0);
    const budgetExhausted = () => {
      const exceeded = budgeted && budgetElapsed() > buildBudgetMs;
      if (exceeded) stats.budgetExceeded = true;
      return exceeded;
    };

    if (self.pendingRebuildKeys.size > 0) {
      for (const rKey of [...self.pendingRebuildKeys]) {
        if (budgetExhausted()) break;
        self.pendingRebuildKeys.delete(rKey);
        const existing = self.chunks.get(rKey);
        if (existing) {
          applyRebuildNow(self, existing);
          built++;
        }
      }
    }

    missing.sort((a, b) => a.score - b.score);
    // Accélère le chargement des chunks très proches (< 85 m) devant le joueur sans bloquer la frame
    const effectiveMaxBuilds = missing.length > 0 && missing[0].dist < 85 ? Math.max(maxBuildsPerFrame, 3) : maxBuildsPerFrame;
    for (const item of missing) {
      if (built >= effectiveMaxBuilds) break;
      // Soumet aussi le 1er chunk au budget temps de 4,5 ms (sauf chargement initial sync).
      if (budgetExhausted()) break;
      const includeLod0 = !budgeted || item.dist < cfg.lod0;
      buildChunk(self, item.content, includeLod0);
      built++;
    }

    const evictDist = cfg.lod1 + 125;
    for (const chunk of self.chunks.values()) {
      const dist = chunkEdgeDistance(playerPos.x, playerPos.z, chunk.content.centerX, chunk.content.centerZ);
      if (dist > evictDist) {
        disposeChunk(self, chunk);
        continue;
      }
      const previousTier = chunk.tier;
      const tier = chunkTier(dist, previousTier, cfg.lod0, cfg.lod1);
      chunk.tier = tier;
      if (tier === 'detail' && !chunk.hasLod0 && !budgetExhausted()) {
        // BL-49 : traité plus bas dans le compteur unifié (supprimé ici pour éviter double construction).
      }
      if (chunk.hasLod0 && tier === 'detail') {
        self.signAtlas.touchChunkSigns(chunk.signKeys);
      }
      const canDefer = chunk.hasLod0 && tier === 'detail' && dist > 12 && chunk.lod1.children.length > 0 &&
        !chunk.lodFade && (previousTier !== 'detail' || !chunk.lod0.visible);
      if (canDefer) {
        chunk.detailWaitUntil ??= self.time + 0.25;
        if (chunk.shaderWarmup === undefined && self.time < chunk.detailWaitUntil) {
          chunk.shaderWarmup = 'queued';
          self.pendingShaderWarmup.add(chunk);
        }
      } else {
        chunk.detailWaitUntil = undefined;
      }
      const deferDetail = canDefer && self.time < (chunk.detailWaitUntil ?? 0) &&
        (self.pendingTextureWarmup.has(chunk.key) || chunk.shaderWarmup === 'queued' || chunk.shaderWarmup === 'running');
      if (!deferDetail && chunk.shaderWarmup === 'queued') {
        self.pendingShaderWarmup.delete(chunk);
        chunk.shaderWarmup = tier === 'detail' ? 'done' : undefined;
      }
      const useLod0 = chunk.hasLod0 && tier === 'detail' && !deferDetail;
      if (tier === 'detail' && !chunk.hasLod0 && (!budgeted || (built < effectiveMaxBuilds && !budgetExhausted()))) {
        populateChunkLod0(self, chunk);
        // BL-49 : `populateChunkLod0` compte dans le même budget/compteur que `buildChunk`.
        built++;
      }
      const useLod1 = !chunk.hasLod0 || deferDetail || tier === 'shell' || tier === 'far';
      showChunkLod(self, chunk, useLod0, useLod1, self.quality !== 'performance' && dist > 12 && !deferDetail);
      const showTrees = (tier === 'detail' || tier === 'shell') && dist <= cfg.treeDist;
      const treeShadows = dist < 110;
      for (const t of chunk.trees) {
        t.visible = showTrees;
        t.castShadow = showTrees && treeShadows;
      }
      for (const l of chunk.lamps) l.visible = tier === 'detail';
      if (chunk.grassMesh) chunk.grassMesh.visible = tier === 'detail';
      const castShadow = useLod0 && dist < cfg.lod0 * 1.15;
      if (chunk.shadowOn !== castShadow) {
        chunk.shadowOn = castShadow;
        self.shadowRefreshPending = true;
        chunk.lod0.traverse((o) => {
          if (o instanceof T.Mesh) o.castShadow = castShadow;
        });
        chunk.signGroup.traverse((o) => {
          if (o instanceof T.Mesh) {
            o.castShadow = false;
            o.receiveShadow = false;
          }
        });
      }
      // BL-53 : ne scanne bâtiments/enseignes que pour les chunks à proximité immédiate (< 15 m).
      let insideChunkBuilding = false;
      let nearSign = false;
      if (useLod0 && dist < 15) {
        insideChunkBuilding = chunk.content.buildings.some(
          (b) =>
            b.enterable &&
            Math.abs(playerPos.x - b.x) < b.w / 2 &&
            Math.abs(playerPos.z - b.z) < b.d / 2 &&
            playerPos.y < buildingHeight(b) - 0.1
        );
        nearSign = chunk.signs.some(
          (s) => Math.hypot(s.x - playerPos.x, s.z - playerPos.z) < 1.5 && Math.abs(s.y - (playerPos.y + 1.6)) < 1.25
        );
      }
      chunk.signGroup.visible = useLod0 && !nearSign && !insideChunkBuilding;
    }

    if (Math.hypot(playerPos.x - self.lastAnchorX, playerPos.z - self.lastAnchorZ) > 3.5) {
      self.lastAnchorX = playerPos.x;
      self.lastAnchorZ = playerPos.z;
      self.placeSun();
      self.shadowRefreshPending = true;
    }
    self.signAtlas.flushUpload();
  }
