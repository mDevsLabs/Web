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

import { DISTRICT_GRADE } from './chunk-streamer-chunks.ts';
import type { BlackowlWorldRenderer } from './chunk-streamer.ts';

export function initMaterialsAndSky(
    self: BlackowlWorldRenderer,): void {
    self.buildingMats = createBuildingMaterials();
    self.streetMats = createStreetMaterials();
    self.landscapeMats = createLandscapeMaterials();
    applyMetroPortalDiscard(self, self.landscapeMats.gravel);
    applyMetroPortalDiscard(self, self.landscapeMats.naturalStone);
    applyMetroPortalDiscard(self, self.landscapeMats.rugBase);
    applyMetroPortalDiscard(self, self.landscapeMats.rugAccent);
    self.recreationMats = createRecreationMaterials();
    for (const groundMat of [
      self.recreationMats.grassA,
      self.recreationMats.grassB,
      self.recreationMats.lawn,
      self.recreationMats.lineWhite,
      self.recreationMats.courtBlue,
      self.recreationMats.courtLightBlue,
      self.recreationMats.courtClay,
      self.recreationMats.courtGreen,
      self.recreationMats.softMat,
      self.recreationMats.sand,
      self.recreationMats.concretePad,
      self.recreationMats.stonePad,
      self.recreationMats.courtWood,
    ]) {
      applyMetroPortalDiscard(self, groundMat);
    }
    self.biomeTerrainMat = createBiomeTerrainMaterial();
    applyMetroPortalDiscard(self, self.biomeTerrainMat);
    self.biomeWaterMat = createLakeWaterMaterial();
    self.biomeMats = createBiomeRenderMaterials();
    self.signAtlas = new SignAtlas(self.mobile);
    self.ownedTextures.push(self.signAtlas.texture);
    self.ownedMaterials.push(self.signAtlas.material);

    const cobble = environmentMaps('cobble_plaza');
    self.plazaMat = new T.MeshStandardMaterial({
      color: 0xaab0a8,
      map: cobble.color,
      normalMap: cobble.normal,
      normalScale: new T.Vector2(0.55, 0.55),
      roughness: 0.78,
      metalness: 0.06,
    });
    applyMetroPortalDiscard(self, self.plazaMat);
    self.ownedMaterials.push(self.plazaMat);

    // 1. Ciel & brouillard atmosphérique (pilotés en continu par sampleAtmosphere)
    const owl = DISTRICTS.owl;
    self.scene.fog = new T.FogExp2(owl.fogColor, owl.fogDensity);
    self.scene.background = new T.Color(owl.fogColor);
    self.sky = skyMaterial(true);
    self.sky.uniforms.top.value.setHex(owl.skyTop);
    self.sky.uniforms.bottom.value.setHex(owl.skyHorizon);
    self.ownedMaterials.push(self.sky);
    // Rayon strictement inférieur à camera.far (620 m desktop / 420 m mobile) et recentré
    // en continu sur la caméra pour éviter tout clipping polygonal au viseur.
    const skyGeo = new T.SphereGeometry(self.mobile ? 370 : 540, 36, 20);
    self.ownedGeometries.push(skyGeo);
    self.skyMesh = new T.Mesh(skyGeo, self.sky);
    self.skyMesh.position.y = -12;
    self.skyMesh.frustumCulled = false;
    self.skyMesh.renderOrder = -1000;
    self.root.add(self.skyMesh);

    // 2. Éclairage directionnel + frustum d'ombres glissant haute définition
    self.hemi = new T.HemisphereLight(owl.hemiSky, owl.hemiGround, 1.72);
    self.root.add(self.hemi);
    self.sun = new T.DirectionalLight(owl.sunColor, owl.sunIntensity);
    self.sun.position.copy(SUN_POSITION);
    self.sun.castShadow = true;
    self.sun.shadow.mapSize.set(self.mobile ? 1024 : 2048, self.mobile ? 1024 : 2048);
    Object.assign(self.sun.shadow.camera, {
      left: -62,
      right: 62,
      top: 62,
      bottom: -62,
      near: 1,
      far: 240,
    });
    self.sun.shadow.normalBias = 0.025;
    self.sun.shadow.bias = -0.0002;
    self.root.add(self.sunTarget);
    self.sun.target = self.sunTarget;
    self.root.add(self.sun);

    // 3. Sol polaire exact des 6 quartiers + routes + trottoirs + eau Fresnel + flaques
    self.waterMat = new T.ShaderMaterial({
      uniforms: { time: { value: 0 } },
      vertexShader: waterVertex,
      fragmentShader: waterFragment,
    });
    self.ownedMaterials.push(self.waterMat);
  }

export function initBaseTerrainAndDynamics(
    self: BlackowlWorldRenderer,): void {
    buildBaseTerrainAndSkyline(self, );

    // 4. Géométries partagées pour lampadaires instanciés
    self.lampPoleGeo = new T.CylinderGeometry(0.09, 0.12, 6.8, 7);
    self.lampPoleGeo.translate(0, 3.4, 0);
    self.lampHeadGeo = new T.BoxGeometry(0.95, 0.14, 0.28);
    self.lampHeadGeo.translate(0.45, 6.75, 0);
    self.ownedGeometries.push(self.lampPoleGeo, self.lampHeadGeo);
    self.lampPoleMat = new T.MeshStandardMaterial({ color: 0x2a3335, metalness: 0.45, roughness: 0.56 });
    self.lampGlowMat = new T.MeshStandardMaterial({ color: 0xffdfad, emissive: 0xffca82, emissiveIntensity: 3.1 });
    self.ownedMaterials.push(self.lampPoleMat, self.lampGlowMat);
    const halo = createLampHaloAssets();
    self.lampHaloGeo = halo.geometry;
    self.lampHaloMat = halo.material;
    self.ownedGeometries.push(halo.geometry);
    self.ownedMaterials.push(halo.material);
    self.ownedTextures.push(halo.texture);
    self.streetLights.setBudget(streetLightBudget(self.quality, self.mobile));

    // 5. Particules ambiantes locales (suivent le joueur : neige, braises, pollen, embruns, néon)
    const maxParticles = 360;
    self.particlePositions = new Float32Array(maxParticles * 3);
    self.particleVel = new Float32Array(maxParticles * 3);
    for (let i = 0; i < maxParticles; i++) {
      self.particlePositions[i * 3] = (Math.random() - 0.5) * 90;
      self.particlePositions[i * 3 + 1] = Math.random() * 24 + 0.5;
      self.particlePositions[i * 3 + 2] = (Math.random() - 0.5) * 90;
      self.particleVel[i * 3] = (Math.random() - 0.5) * 1.4;
      self.particleVel[i * 3 + 1] = -0.8 - Math.random() * 1.1;
      self.particleVel[i * 3 + 2] = (Math.random() - 0.5) * 1.4;
    }
    const pGeo = new T.BufferGeometry();
    pGeo.setAttribute('position', new T.BufferAttribute(self.particlePositions, 3));
    self.ownedGeometries.push(pGeo);
    const pCanvas = document.createElement('canvas');
    pCanvas.width = pCanvas.height = 64;
    const pCtx = pCanvas.getContext('2d');
    if (pCtx) {
      const grad = pCtx.createRadialGradient(32, 32, 0, 32, 32, 32);
      grad.addColorStop(0, '#ffffffdd');
      grad.addColorStop(1, '#ffffff00');
      pCtx.fillStyle = grad;
      pCtx.fillRect(0, 0, 64, 64);
    }
    const pTex = new T.CanvasTexture(pCanvas);
    self.ownedTextures.push(pTex);
    self.particleMat = new T.PointsMaterial({
      color: DISTRICTS.owl.particleColor,
      map: pTex,
      size: 0.24,
      transparent: true,
      opacity: 0.55,
      depthWrite: false,
    });
    self.ownedMaterials.push(self.particleMat);
    self.particles = new T.Points(pGeo, self.particleMat);
    self.particles.frustumCulled = false;
    self.root.add(self.particles);

    // 6. Balise 3D du marqueur GPS personnel (touche [M])
    const ringGeo = new T.RingGeometry(4.2, 4.8, 40);
    ringGeo.rotateX(-Math.PI / 2);
    const beamGeo = new T.CylinderGeometry(0.18, 0.75, 42, 16, 1, true);
    beamGeo.translate(0, 21, 0);
    self.ownedGeometries.push(ringGeo, beamGeo);

    const gpsRingMat = new T.MeshBasicMaterial({ color: 0x46e8c8, side: T.DoubleSide, transparent: true, opacity: 0.9, depthWrite: false });
    const gpsBeamMat = new T.MeshBasicMaterial({ color: 0x46e8c8, side: T.DoubleSide, transparent: true, opacity: 0.24, depthWrite: false });
    self.ownedMaterials.push(gpsRingMat, gpsBeamMat);
    self.gpsRing = new T.Mesh(ringGeo, gpsRingMat);
    self.gpsRing.position.y = 0.09;
    self.gpsBeam = new T.Mesh(beamGeo, gpsBeamMat);
    self.gpsBeaconGroup.add(self.gpsRing, self.gpsBeam);
    self.gpsBeaconGroup.visible = false;
    self.root.add(self.gpsBeaconGroup);

    // 6b. Balise 3D dorée de la mission active ([J])
    const msRingMat = new T.MeshBasicMaterial({ color: 0xf2c954, side: T.DoubleSide, transparent: true, opacity: 0.92, depthWrite: false });
    const msBeamMat = new T.MeshBasicMaterial({ color: 0xf2c954, side: T.DoubleSide, transparent: true, opacity: 0.28, depthWrite: false });
    self.ownedMaterials.push(msRingMat, msBeamMat);
    self.missionRing = new T.Mesh(ringGeo, msRingMat);
    self.missionRing.position.y = 0.11;
    self.missionBeam = new T.Mesh(beamGeo, msBeamMat);
    self.missionBeaconGroup.add(self.missionRing, self.missionBeam);
    self.missionBeaconGroup.visible = false;
    self.root.add(self.missionBeaconGroup);
    self.root.add(self.objectiveProps.root);

    // 6c. Portes interactives & sécurité + fontaines/carillons/micro-physique (trafic chargé via attachTransit)
    self.doors = new BuildingDoorSystem(self.city.buildings);
    self.destructibles = new DestructiblePropSystem(self.city);
    self.glassPanels = new GlassPanelSystem(self.city);
    self.ambientDynamics = new AmbientDynamicsSystem(
      self.city.landscape.waterFeatures,
      self.city.landscape.accessories,
      self.city.landscape.movableProps,
      self.city.map.props
    );
    self.playerHouseRig = new PlayerHouseDynamicRig();
    self.garageDoorProp =
      self.city.map.props.find((p) => p.kind === 'garage_door' && p.buildingId === PLAYER_HOUSE_ID) ?? null;
    self.root.add(
      self.doors.root,
      self.destructibles.root,
      self.glassPanels.root,
      self.vehicleLights.root,
      self.streetLights.root
    );
    self.root.add(self.ambientDynamics.root, self.playerHouseRig.root);
  }

export function finalizeRootSetup(
    self: BlackowlWorldRenderer,): void {
    self.scene.add(self.root);
    self.root.updateMatrixWorld(true);
    // Rendu logiciel : matériaux PBR → Lambert (coût par fragment réduit).
    if (self.software) simplifyMaterials(self.root);
  }

  /**
   * Découpe proprement dans le shader de sol/place/trottoir/route/biome les trémies
   * rectangulaires des bouches de Métro et les portails de tunnels alpins (vrai « trou noir » ouvert).
   */
export function applyMetroPortalDiscard(
    self: BlackowlWorldRenderer,mat: T.MeshStandardMaterial): void {
    void self;
    if (mat.userData?.__metroPortalApplied) return;
    // S'assure que le réseau métro est initialisé pour remplir les découpes
    const metroCutouts = getMetroPortalCutouts();
    const extraCutouts = getGroundCutouts();
    type CutoutBox = Omit<GroundCutoutSpec, "id"> & {
      id?: string;
      maxY?: number;
      minY?: number;
      rotY?: number;
    };
    const allCutouts: CutoutBox[] = [];
    const seen = new Set<string>();
    for (const c of metroCutouts) {
      const cutout = c as CutoutBox;
      const k = `${cutout.x.toFixed(1)}:${cutout.z.toFixed(1)}`;
      if (!seen.has(k)) {
        seen.add(k);
        allCutouts.push(cutout);
      }
    }
    for (const c of extraCutouts) {
      const k = `${c.x.toFixed(1)}:${c.z.toFixed(1)}`;
      if (!seen.has(k)) {
        seen.add(k);
        allCutouts.push(c);
      }
    }
    if (!allCutouts.length) return;
    // Boîte englobante globale : rejette > 99 % des pixels en une seule comparaison
    // avant de parcourir les découpes individuelles (préserve les performances GPU/ANGLE).
    let minX = Infinity;
    let maxX = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;
    for (const c of allCutouts) {
      const reach = Math.hypot(c.w * 0.5, c.d * 0.5) + 0.5;
      if (c.x - reach < minX) minX = c.x - reach;
      if (c.x + reach > maxX) maxX = c.x + reach;
      if (c.z - reach < minZ) minZ = c.z - reach;
      if (c.z + reach > maxZ) maxZ = c.z + reach;
    }
    // Chaque découpe est exprimée dans SON repère : centrée, tournée sur le
    // lacet du portail, et — quand les bornes existent — limitée en altitude.
    // On précalcule cos/sin côté CPU et on génère une fonction GLSL explicite
    // (sans opérateur virgule) pour éviter les échecs de compilation ANGLE/Mesa
    // et les gels GPU (TDR) sur les pilotes WebGL stricts.
    const checkStatements = allCutouts
      .map((c) => {
        const hw = (c.w * 0.5).toFixed(2);
        const hd = (c.d * 0.5).toFixed(2);
        const rot = c.rotY ?? 0;
        const cosR = Math.cos(rot).toFixed(5);
        const sinR = Math.sin(rot).toFixed(5);
        const parts = [
          `abs(q.x) < ${hw}`,
          `abs(q.y) < ${hd}`,
        ];
        if (c.minY !== undefined) {
          parts.push(`pos.y > ${c.minY.toFixed(2)}`);
        }
        if (c.maxY !== undefined) {
          parts.push(`pos.y < ${c.maxY.toFixed(2)}`);
        }
        return (
          `  p = pos.xz - vec2(${c.x.toFixed(2)}, ${c.z.toFixed(2)});\n` +
          `  q = vec2(${cosR} * p.x + ${sinR} * p.y, -${sinR} * p.x + ${cosR} * p.y);\n` +
          `  if (${parts.join(' && ')}) return true;`
        );
      })
      .join('\n');
    const cutoutFn =
      `varying vec3 vMetroCutPos;\n` +
      `bool isInsideMetroCutout(vec3 pos) {\n` +
      `  if (pos.x < ${minX.toFixed(2)} || pos.x > ${maxX.toFixed(2)} || pos.z < ${minZ.toFixed(2)} || pos.z > ${maxZ.toFixed(2)}) return false;\n` +
      `  vec2 p;\n  vec2 q;\n` +
      `${checkStatements}\n` +
      `  return false;\n` +
      `}`;
    const prevCompile = mat.onBeforeCompile;
    const prevKeyFn = mat.customProgramCacheKey;
    // Empreinte FNV-1a courte (au lieu d'une clé de plusieurs Ko).
    const rawSig = allCutouts
      .map((c) => `${c.x.toFixed(1)},${c.z.toFixed(1)},${(c.rotY ?? 0).toFixed(3)},${c.minY ?? ''},${c.maxY ?? ''}`)
      .join('|');
    let hash = 2166136261;
    for (let i = 0; i < rawSig.length; i++) {
      hash ^= rawSig.charCodeAt(i);
      hash = Math.imul(hash, 16777619);
    }
    const cutKey = `metro-cut-v2-${(hash >>> 0).toString(16)}`;
    mat.userData = { ...mat.userData, __metroPortalApplied: true };
    mat.onBeforeCompile = function (this: T.Material, shader, renderer) {
      if (typeof prevCompile === 'function') {
        prevCompile.call(this, shader, renderer);
      }
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vMetroCutPos;')
        .replace(
          '#include <worldpos_vertex>',
          `#include <worldpos_vertex>
vec4 metroCutWorldPos = vec4(transformed, 1.0);
#ifdef USE_BATCHING
  metroCutWorldPos = batchingMatrix * metroCutWorldPos;
#endif
#ifdef USE_INSTANCING
  metroCutWorldPos = instanceMatrix * metroCutWorldPos;
#endif
vMetroCutPos = (modelMatrix * metroCutWorldPos).xyz;`
        );
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>\n${cutoutFn}`)
        .replace(
          '#include <clipping_planes_fragment>',
          '#include <clipping_planes_fragment>\nif (isInsideMetroCutout(vMetroCutPos)) discard;'
        );
    };
    // Chaîne la clé existante (ex. `biome-terrain-pbr-v1`) avec le hash des découpes.
    // `customProgramCacheKey` de Three.js lit `this.onBeforeCompile` : préserver le receveur `this`.
    mat.customProgramCacheKey = function (this: T.Material) {
      const prev = typeof prevKeyFn === 'function' ? prevKeyFn.call(this) : '';
      return prev ? `${prev}|${cutKey}` : cutKey;
    };
    mat.needsUpdate = true;
  }

export function buildBaseTerrainAndSkyline(
    self: BlackowlWorldRenderer,): void {
    const asphalt = environmentMaps('asphalt');
    const cobble = environmentMaps('cobble_plaza');
    const ice = environmentMaps('ice');
    const basalt = environmentMaps('basalt_ember');
    const moss = environmentMaps('moss_stone');
    const steel = environmentMaps('steel_deck');

    const sectorMaterial = (
      surface: ReturnType<typeof environmentMaps>,
      tint: number,
      roughness: number,
      metalness = 0.06,
      emissive = 0,
      emissiveIntensity = 0
    ) => {
      const m = new T.MeshStandardMaterial({
        color: tint,
        map: surface.color,
        normalMap: surface.normal,
        normalScale: new T.Vector2(0.55, 0.55),
        roughnessMap: surface.roughness,
        roughness,
        metalness,
        ...(emissive ? { emissive: new T.Color(emissive), emissiveIntensity } : {}),
      });
      applyMetroPortalDiscard(self, m);
      self.ownedMaterials.push(m);
      return m;
    };

    // Socle urbain strictement borné à la métropole centrale [-500, +500]² (évite tout chevauchement sous les lacs et rivières)
    const baseMat = new T.MeshStandardMaterial({
      color: 0x4b5456,
      roughness: 0.9,
      metalness: 0.05,
    });
    applyMetroPortalDiscard(self, baseMat);
    self.ownedMaterials.push(baseMat);
    const baseGeo = new T.PlaneGeometry(CITY_SIZE + 2, CITY_SIZE + 2);
    self.ownedGeometries.push(baseGeo);
    const baseGround = new T.Mesh(baseGeo, baseMat);
    baseGround.rotation.x = -Math.PI / 2;
    baseGround.position.y = -0.055;
    baseGround.receiveShadow = true;
    self.root.add(baseGround);

    // ── SOLS POLAIRES EXACTS DES 6 QUARTIERS (ZÉRO Z-FIGHTING, 1:1 avec districtAt()) ──
    // Note : après rotationX(-PI/2), un point (r cos θ, r sin θ, 0) devient (r cos θ, 0, -r sin θ),
    // donc atan2(z, x) = -θ → un secteur [deg0, deg1] dans districtAt correspond à θ ∈ [-deg1, -deg0] !
    // Le tiling UV est porté par la géométrie (0 clonage de textures GPU).
    const deg = (v: number) => (v * Math.PI) / 180;
    const addPolarWedge = (deg0: number, deg1: number, mat: T.Material, uvRepeat: number) => {
      const startTheta = deg(-deg1);
      const lengthTheta = deg(deg1 - deg0);
      const geo = new T.RingGeometry(OWL_RADIUS, 710, 28, 1, startTheta, lengthTheta);
      // Borner les secteurs urbains à l'emprise exacte [-CITY_HALF, +CITY_HALF]² pour laisser libres les 4 biomes
      const pos = geo.attributes.position;
      const uv = geo.attributes.uv;
      for (let i = 0; i < pos.count; i++) {
        const cx = clamp(pos.getX(i), -CITY_HALF, CITY_HALF);
        const cy = clamp(pos.getY(i), -CITY_HALF, CITY_HALF);
        pos.setXY(i, cx, cy);
        uv.setXY(i, ((cx + CITY_HALF) / CITY_SIZE) * uvRepeat, ((cy + CITY_HALF) / CITY_SIZE) * uvRepeat);
      }
      self.ownedGeometries.push(geo);
      const mesh = new T.Mesh(geo, mat);
      mesh.rotation.x = -Math.PI / 2;
      mesh.position.y = -0.025;
      mesh.receiveShadow = true;
      mesh.updateMatrix();
      mesh.matrixAutoUpdate = false;
      self.root.add(mesh);
    };

    // 1. Disque central OWL (pavés & béton urbain soigné, rayon exactement OWL_RADIUS)
    const owlDiskGeo = new T.CircleGeometry(OWL_RADIUS + 0.2, 64);
    const owlPos = owlDiskGeo.attributes.position;
    const owlUv = owlDiskGeo.attributes.uv;
    for (let i = 0; i < owlPos.count; i++) {
      owlUv.setXY(
        i,
        ((owlPos.getX(i) + OWL_RADIUS) / (OWL_RADIUS * 2)) * 28,
        ((owlPos.getY(i) + OWL_RADIUS) / (OWL_RADIUS * 2)) * 28
      );
    }
    self.ownedGeometries.push(owlDiskGeo);
    const owlDisk = new T.Mesh(owlDiskGeo, sectorMaterial(cobble, 0x7d847e, 0.84, 0.08));
    owlDisk.rotation.x = -Math.PI / 2;
    owlDisk.position.y = -0.018;
    owlDisk.receiveShadow = true;
    owlDisk.updateMatrix();
    owlDisk.matrixAutoUpdate = false;
    self.root.add(owlDisk);

    // 2. Sylva [-162°, -90°] — pierre & mousse verdoyante
    addPolarWedge(-162, -90, sectorMaterial(moss, 0x6f8f5f, 0.94), 75);
    // 3. Givremur [-90°, -18°] — glace & neige PBR haute spécularité clearcoat
    const iceMat = new T.MeshPhysicalMaterial({
      color: 0xd9eef7,
      map: ice.color,
      normalMap: ice.normal,
      roughnessMap: ice.roughness,
      roughness: 0.15,
      clearcoat: 1,
      clearcoatRoughness: 0.08,
      metalness: 0.06,
    });
    applyMetroPortalDiscard(self, iceMat);
    self.ownedMaterials.push(iceMat);
    addPolarWedge(-90, -18, iceMat, 72);
    // 4. Apex-Chantier [-18°, +54°] — dalles acier & béton industriel
    addPolarWedge(-18, 54, sectorMaterial(steel, 0x616c75, 0.62, 0.34), 75);
    // 5. Port-Aigue [+54°, +126°] — dalles portuaires & quais gris-bleu
    addPolarWedge(54, 126, sectorMaterial(asphalt, 0x69767d, 0.82, 0.14), 78);
    // 6. Braise [+126°, +198°] — basalte calciné & veines incandescentes
    addPolarWedge(126, 198, sectorMaterial(basalt, 0x8f6b5c, 0.88, 0.08, 0xff4c18, 0.28), 74);

    // Fissures de lave lumineuses dans Braise (exclusivement dans les cours d'îlots hors routes/bâtiments)
    const lavaGlow = new T.MeshStandardMaterial({
      color: 0xff6b29,
      emissive: 0xff4512,
      emissiveIntensity: 2.9,
      roughness: 0.32,
    });
    self.ownedMaterials.push(lavaGlow);
    for (const [lx, lz, lw, ld, rot] of [
      [-180, 180, 26, 2.2, 0.35],
      [-300, 300, 30, 2.4, -0.4],
      [-420, 180, 28, 2.2, 0.25],
      [-420, 300, 32, 2.5, -0.3],
      [-300, 60, 24, 2.0, 0.48],
    ] as const) {
      const g = new T.PlaneGeometry(lw, ld);
      self.ownedGeometries.push(g);
      const fissure = new T.Mesh(g, lavaGlow);
      fissure.rotation.x = -Math.PI / 2;
      fissure.rotation.z = rot;
      fissure.position.set(lx, 0.005, lz);
      self.root.add(fissure);
    }

    // Flaques d'eau réfléchissantes (clearcoat) dans les cours d'îlots & places d'Owl et Port-Aigue
    const puddleMat = new T.MeshPhysicalMaterial({
      color: 0x5c757d,
      metalness: 0.05,
      roughness: 0.05,
      clearcoat: 1,
      clearcoatRoughness: 0.04,
      ior: 1.33,
      transparent: true,
      opacity: 0.56,
    });
    self.ownedMaterials.push(puddleMat);
    const puddleGeo = new T.CircleGeometry(1, 20);
    self.ownedGeometries.push(puddleGeo);
    for (const [px, pz, sx, sz] of [
      [-34, 42, 2.8, 1.6],
      [-55, 62, 2.4, 1.5],
      [60, -60, 2.9, 1.6],
      [-60, -60, 2.6, 1.5],
      [172, 286, 3.2, 1.8],
      [60, 300, 2.8, 1.6],
    ] as const) {
      const m = new T.Mesh(puddleGeo, puddleMat);
      m.rotation.x = -Math.PI / 2;
      m.scale.set(sx, sz, 1);
      m.position.set(px, 0.052, pz);
      self.root.add(m);
    }

    // ── Grand réseau routier orthogonal batché (segments disjoints + trottoirs par îlot) ──
    const roadBatch = new Batch();
    const roadMat = new T.MeshStandardMaterial({
      color: 0x262e32,
      map: asphalt.color,
      normalMap: asphalt.normal,
      normalScale: new T.Vector2(0.42, 0.42),
      roughnessMap: asphalt.roughness,
      roughness: 0.76,
      metalness: 0.14,
    });
    const sidewalkMat = new T.MeshStandardMaterial({
      color: 0x9aa39c,
      map: cobble.color,
      normalMap: cobble.normal,
      roughness: 0.84,
      metalness: 0.05,
    });
    // Marquages à 2 mm au-dessus de la chaussée : sans décalage de profondeur, ils
    // se battent avec l'asphalte dès ~20 m (scintillement). Clones dédiés : le cache
    // partagé de `material()` ne doit pas hériter du polygonOffset.
    const decal = (base: T.MeshStandardMaterial) => {
      const m = base.clone();
      m.polygonOffset = true;
      m.polygonOffsetFactor = -2;
      m.polygonOffsetUnits = -4;
      return m;
    };
    const paintMat = decal(material(0xe3d28f, 0.05, 0.78));
    const whitePaint = decal(material(0xdfe6dc, 0.05, 0.8));
    applyMetroPortalDiscard(self, roadMat);
    applyMetroPortalDiscard(self, sidewalkMat);
    self.ownedMaterials.push(roadMat, sidewalkMat, paintMat, whitePaint);
    self.roadMat = roadMat;

    // 1. Chaussées orthogonales sans aucun chevauchement (niveau uniforme y <= 0.002)
    for (const r of self.city.roads) {
      roadBatch.box(r.w, 0.022, r.d, r.x, -0.009, r.z, roadMat, r.rotY, 0, true);
    }

    // 2. Trottoirs périmétriques strictement contenus autour de chaque îlot (top = 0.044)
    for (const sw of self.city.sidewalks) {
      roadBatch.box(sw.w, 0.044, sw.d, sw.x, 0.022, sw.z, sidewalkMat, 0, 0, true);
    }

    // 3. Marquages centraux, voies spécialisées à côté du tramway et cases de parking en créneau
    for (const r of self.city.roads) {
      if (r.kind !== 'main' && r.kind !== 'secondary') continue;
      const isHoriz = r.w > r.d;
      const roadW = isHoriz ? r.d : r.w;
      const halfW = roadW / 2;
      const span = (isHoriz ? r.w : r.d) - 18;
      // Ligne axiale discontinue
      for (let off = -span / 2; off <= span / 2; off += 14) {
        if (isHoriz) {
          roadBatch.box(5.0, 0.003, 0.22, r.x + off, 0.0025, r.z, paintMat);
        } else {
          roadBatch.box(0.22, 0.003, 5.0, r.x, 0.0025, r.z + off, paintMat);
        }
      }
      // Voies spécialisées latérales sur boulevards élargis (>= 18 m) : séparation couloir tramway / voie véhicules-bus
      if (roadW >= 17.5 && span > 10) {
        for (const side of [-1, 1] as const) {
          const laneSep = side * 4.35;
          if (isHoriz) {
            roadBatch.box(span, 0.003, 0.16, r.x, 0.0026, r.z + laneSep, whitePaint);
          } else {
            roadBatch.box(0.16, 0.003, span, r.x + laneSep, 0.0026, r.z, whitePaint);
          }
        }
      }
      // Bandes et cases de parking marquées le long des bordures (toutes rues élargies >= 13.5 m)
      if (roadW >= 13.5 && span > 16) {
        const parkLineOff = halfW - 2.35;
        const parkTickCenter = halfW - 1.2;
        const parkSpan = span - 10;
        for (const side of [-1, 1] as const) {
          if (isHoriz) {
            roadBatch.box(parkSpan, 0.003, 0.11, r.x, 0.0024, r.z + side * parkLineOff, whitePaint);
            for (let off = -parkSpan / 2; off <= parkSpan / 2; off += 7.0) {
              roadBatch.box(0.11, 0.003, 2.25, r.x + off, 0.0024, r.z + side * parkTickCenter, whitePaint);
            }
          } else {
            roadBatch.box(0.11, 0.003, parkSpan, r.x + side * parkLineOff, 0.0024, r.z, whitePaint);
            for (let off = -parkSpan / 2; off <= parkSpan / 2; off += 7.0) {
              roadBatch.box(2.25, 0.003, 0.11, r.x + side * parkTickCenter, 0.0024, r.z + off, whitePaint);
            }
          }
        }
      }
    }

    // 4. Passages piétons blancs zébrés aux branches de chaque carrefour
    for (const cw of self.city.crosswalks) {
      for (let s = -cw.spanHalf; s <= cw.spanHalf + 0.05; s += 1.15) {
        if (cw.horizontal) {
          roadBatch.box(0.45, 0.003, 2.3, cw.x + s, 0.0028, cw.z, whitePaint);
        } else {
          roadBatch.box(2.3, 0.003, 0.45, cw.x, 0.0028, cw.z + s, whitePaint);
        }
      }
    }

    roadBatch.finish(self.root);

    // LOD 2 permanent : skyline lointaine des gratte-ciels + cimes alpines Ouest + lisière forestière Est
    const skyline = new Batch();
    const skySilhouetteMat = material(0x4a555e, 0.25, 0.78);
    const skyGlassMat = material(0x3a5261, 0.45, 0.35);
    const skyBeaconMat = self.buildingMats.getAccent(0xff4234, 2.6);
    const snowPeakMat = material(0xdcecf5, 0.05, 0.7);
    const granPeakMat = material(0x525b63, 0.1, 0.85);
    const farForestMat = material(0x28542a, 0.02, 0.88);
    for (const b of self.city.buildings) {
      const h = buildingHeight(b);
      if (b.archetype === 'hq_tower') {
        skyline.cylinder(0.5, 22, b.x, h + 11, b.z, self.buildingMats.getAccent(0xe6c15c, 1.8));
      }
      if (b.archetype === 'skyscraper' || b.floors >= 10) {
        if (b.shape === 'cylinder_tower') {
          const rad = Math.min(b.w, b.d) * 0.46;
          skyline.cylinder(rad, h, b.x, h / 2, b.z, skyGlassMat, 0, 0, 10);
        } else {
          skyline.box(b.w * 0.85, h, b.d * 0.85, b.x, h / 2, b.z, skyGlassMat);
        }
        skyline.cylinder(0.35, 12, b.x, h + 6, b.z, skySilhouetteMat, 0, 0, 6);
        skyline.box(0.8, 0.8, 0.8, b.x, h + 12.2, b.z, skyBeaconMat);
      }
      if (b.archetype === 'construction' && b.floors >= 3) {
        skyline.box(1.1, 14, 1.1, b.x - b.w * 0.25, h + 7, b.z - b.d * 0.2, skySilhouetteMat);
      }
    }
    // Silhouettes de sommets enneigés à l'Ouest & couronne de forêt profonde à l'Est
    for (let i = 0; i < 12; i++) {
      const pz = -520 + i * 95;
      const peakH = 74 + (i % 3) * 18;
      skyline.cone(68 + (i % 2) * 18, peakH, -880, peakH * 0.42, pz, granPeakMat, 7);
      skyline.cone(38 + (i % 2) * 10, peakH * 0.45, -880, peakH * 0.72, pz, snowPeakMat, 7);
    }
    for (let i = 0; i < 16; i++) {
      const fz = -520 + i * 68;
      skyline.cylinder(34, 18, 868, 9, fz, farForestMat, 0, 0, 7, 26);
    }
    skyline.finish(self.root);

    // ── Landmarks signature & vie urbaine animée dans les quartiers ──
    // 1. Flèches de grues rotatives dans Apex-Chantier (au-dessus des chantiers pré-disposés)
    const boomGeo = new T.BoxGeometry(16, 0.75, 0.85);
    const craneMat = material(0xe3a83e, 0.35, 0.52);
    self.ownedGeometries.push(boomGeo);
    for (const [cx, cz, cy] of [[300, 26, 22], [394, 34, 19], [206, 152, 20]] as const) {
      const pivot = new T.Group();
      pivot.position.set(cx, cy, cz);
      const boom = new T.Mesh(boomGeo, craneMat);
      boom.position.x = 5;
      pivot.add(boom);
      self.rotatingProps.push(pivot);
      self.root.add(pivot);
    }

    // 2. Cristaux de glace prismatiques à Givremur (dans les parcs/esplanades hors voirie)
    const crystalGeo = new T.OctahedronGeometry(2.2, 0);
    const crystalMat = new T.MeshPhysicalMaterial({ color: 0x9ae8ff, emissive: 0x3ba4d4, emissiveIntensity: 0.9, roughness: 0.08, clearcoat: 1, transparent: true, opacity: 0.86 });
    self.ownedGeometries.push(crystalGeo);
    self.ownedMaterials.push(crystalMat);
    for (const [gx, gz, sc] of [[167, -294, 1.2], [193, -294, 1.2], [180, -180, 1.4]] as const) {
      const crystal = new T.Mesh(crystalGeo, crystalMat);
      crystal.position.set(gx, sc * 2.0, gz);
      crystal.scale.set(sc * 0.7, sc * 1.4, sc * 0.7);
      self.root.add(crystal);
    }
  }

