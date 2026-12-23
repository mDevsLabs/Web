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
import { chunkCoords, clearCachedBlackowlCity, type BlackowlCityData, type ChunkContent } from './city-generator.ts';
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

import { DISTRICT_GRADE, LOD_SETTINGS, LOD_SETTINGS_MOBILE, type StreamedChunk, applyRebuildNow, disposeChunk, finishLodFade, lodConfig as lodConfigImpl, rebuildChunkAt as rebuildChunkAtImpl, streamAround as streamAroundImpl, warmChunkAssets as warmChunkAssetsImpl } from './chunk-streamer-chunks.ts';
import { finalizeRootSetup, initBaseTerrainAndDynamics, initMaterialsAndSky } from './chunk-streamer-terrain.ts';

export class BlackowlWorldRenderer {
  readonly root = new T.Group();
  buildingMats!: BuildingMaterials;
  streetMats!: StreetMaterials;
  landscapeMats!: LandscapeMaterials;
  recreationMats!: RecreationMaterials;
  biomeTerrainMat!: T.MeshStandardMaterial;
  biomeWaterMat!: T.ShaderMaterial;
  biomeMats!: BiomeRenderMaterials;
  sky!: T.ShaderMaterial;
  skyMesh!: T.Mesh;
  sun!: T.DirectionalLight;
  readonly sunTarget = new T.Object3D();
  hemi!: T.HemisphereLight;
  waterMat!: T.ShaderMaterial;
  plazaMat!: T.MeshStandardMaterial;
  particles!: T.Points;
  particleMat!: T.PointsMaterial;
  particlePositions!: Float32Array;
  particleVel!: Float32Array;
  readonly gpsBeaconGroup = new T.Group();
  gpsRing!: T.Mesh;
  gpsBeam!: T.Mesh;
  readonly missionBeaconGroup = new T.Group();
  readonly objectiveProps = new ObjectivePropSystem();
  missionRing!: T.Mesh;
  missionBeam!: T.Mesh;

  readonly chunks = new Map<string, StreamedChunk>();
  readonly pendingTextureWarmup = new Map<string, Set<T.Texture>>();
  readonly pendingShaderWarmup = new Set<StreamedChunk>();
  shaderCompileRunning = false;
  readonly warmedTextures = new WeakSet<T.Texture>();
  readonly ownedMaterials: T.Material[] = [];
  readonly ownedGeometries: T.BufferGeometry[] = [];
  readonly ownedTextures: T.Texture[] = [];
  signAtlas!: SignAtlas;
  lampPoleGeo!: T.CylinderGeometry;
  lampHeadGeo!: T.BoxGeometry;
  lampPoleMat!: T.MeshStandardMaterial;
  lampGlowMat!: T.MeshStandardMaterial;
  aerialTraffic: AerialTrafficSystem | null = null;
  roadTraffic: RoadTrafficSystem | null = null;
  doors!: BuildingDoorSystem;
  destructibles!: DestructiblePropSystem;
  glassPanels!: GlassPanelSystem;
  ambientDynamics!: AmbientDynamicsSystem;
  readonly vehicleLights = new VehicleNightLightPool();
  readonly streetLights = new StreetLightPool();
  lampHaloGeo!: T.PlaneGeometry;
  lampHaloMat!: T.MeshBasicMaterial;
  readonly damagedParkedCars = new Map<string, VehicleDamageMask>();
  readonly brokenLampKeys = new Set<string>();
  vehicleHeadlightHook: ((pos: Vec3) => HeadlightSourceSample[]) | null = null;
  readonly dynamicColliderCache: Box[] = [];
  garageDoorProp: Prop | null = null;
  playerHouseRig!: PlayerHouseDynamicRig;
  disposed = false;
  houseVisualState: Omit<PlayerHouseVisualState, 'nightFactor'> = {
    lights: defaultHouseLights(),
    garageDoorOpen: true,
    hasUnreadMail: true,
    tvOn: true,
    pcOn: true,
  };
  houseImpulseHook: ((origin: Vec3, radius: number, force: number) => number) | null = null;
  lastWind: WindSample = sampleWind(0, 0, 0, 'owl');
  readonly rotatingProps: T.Object3D[] = [];
  readonly buoys: { mesh: T.Object3D; baseY: number; phase: number }[] = [];

  quality: Quality = 'ultra';
  time = 0;
  lastAnchorX = Infinity;
  previousStreamFocus?: { x: number; z: number };
  /** Décalage soleil→cible recalculé chaque frame selon `dayFactor` (soleil mobile + lune la nuit). */
  readonly sunOffset = SUN_POSITION.clone();
  readonly skySunDir = new T.Vector3();
  readonly moonDir = new T.Vector3();
  roadMat: T.MeshStandardMaterial | null = null;
  /** Données lues par le post-traitement (étalonnage par quartier, halo solaire). */
  readonly postFx = { grade: new T.Color(1, 1, 1), sunDir: this.skySunDir, sunVisible: 1 };
  lastAnchorZ = Infinity;
  currentParticleKind = 'urban';
  readonly pendingRebuildKeys = new Set<string>();
  /** Compteurs remis à zéro à chaque passage de `streamAround`, consommés par la télémétrie. */
  readonly streamingStats = {
    builtThisFrame: 0,
    rebuiltThisFrame: 0,
    evictedThisFrame: 0,
    buildMs: 0,
    budgetMs: 0,
    budgetExceeded: false,
  };

  getStreamingStats() {
    let pendingTextures = 0;
    for (const textures of this.pendingTextureWarmup.values()) pendingTextures += textures.size;
    return {
      activeChunks: this.chunks.size,
      builtThisFrame: this.streamingStats.builtThisFrame,
      rebuiltThisFrame: this.streamingStats.rebuiltThisFrame,
      evictedThisFrame: this.streamingStats.evictedThisFrame,
      buildMs: Math.round(this.streamingStats.buildMs * 10) / 10,
      budgetMs: this.streamingStats.budgetMs,
      budgetExceeded: this.streamingStats.budgetExceeded,
      pendingTextures,
      pendingShaders: this.pendingShaderWarmup.size + (this.shaderCompileRunning ? 1 : 0),
    };
  }

  constructor(
    readonly scene: T.Scene,
    readonly city: BlackowlCityData,
    readonly mobile = false,
    readonly software = false,
    opts?: { deferInit?: boolean }
  ) {
    if (!opts?.deferInit) {
      initMaterialsAndSky(this);
      initBaseTerrainAndDynamics(this);
      streamAroundImpl(this, { x: -44, y: 0, z: 42 }, 9);
      finalizeRootSetup(this);
    }
  }

  /** Instanciation coopérative en étapes afin de préserver la réactivité de l'interface lors du lancement BlackWorld. */
  static async createAsync(
    scene: T.Scene,
    city: BlackowlCityData,
    mobile = false,
    software = false,
    onProgress?: (label: string, fraction: number) => void
  ): Promise<BlackowlWorldRenderer> {
    const renderer = new BlackowlWorldRenderer(scene, city, mobile, software, { deferInit: true });
    onProgress?.('Matériaux et ciel Blackowl…', 0.25);
    initMaterialsAndSky(renderer);
    await nextPaint();
    onProgress?.('Relief et infrastructures…', 0.55);
    initBaseTerrainAndDynamics(renderer);
    await nextPaint();
    onProgress?.('Streaming initial du quartier…', 0.85);
    streamAroundImpl(renderer, { x: -44, y: 0, z: 42 }, 9);
    finalizeRootSetup(renderer);
    return renderer;
  }

  /** Branche paresseusement le trafic routier et aérien une fois `blackworld-transit` chargé. */
  attachTransit(
    AerialCtor: typeof import('./aerial-traffic.ts').AerialTrafficSystem,
    RoadCtor: typeof import('./road-traffic.ts').RoadTrafficSystem
  ): void {
    if (this.disposed || this.roadTraffic) return;
    this.aerialTraffic = new AerialCtor();
    this.roadTraffic = new RoadCtor(this.streetMats);
    this.root.add(this.aerialTraffic.root, this.roadTraffic.root);
    if (this.software) {
      simplifyMaterials(this.aerialTraffic.root);
      simplifyMaterials(this.roadTraffic.root);
    }
  }


  rebuildChunkAt(x: number, z: number): void { rebuildChunkAtImpl(this, x, z); }
  warmChunkAssets(renderer: T.WebGLRenderer, camera: T.Camera, target: T.WebGLRenderTarget): void { warmChunkAssetsImpl(this, renderer, camera, target); }
  streamAround(playerPos: Vec3, maxBuildsPerFrame = 2, cameraDir?: { x: number; z: number }, lead?: { x: number; z: number }): void { streamAroundImpl(this, playerPos, maxBuildsPerFrame, cameraDir, lead); }


  shadowRefreshPending = false;
  lastCelestialSig = -999;

  consumeShadowRefresh(): boolean {
    const pending = this.shadowRefreshPending;
    this.shadowRefreshPending = false;
    return pending;
  }

  /**
   * Place la lumière clé au-dessus de la dernière ancre, alignée sur la grille de
   * texels de sa shadow map : les bords d'ombre ne grésillent plus aux recalages.
   */
  placeSun(): void {
    const ax = Number.isFinite(this.lastAnchorX) ? this.lastAnchorX : 0;
    const az = Number.isFinite(this.lastAnchorZ) ? this.lastAnchorZ : 0;
    const cam = this.sun.shadow.camera;
    const texel = (cam.right - cam.left) / Math.max(1, this.sun.shadow.mapSize.x);
    const p = snapShadowAnchor(ax, az, this.sunOffset, texel);
    this.sunTarget.position.set(p.x, p.y, p.z);
    this.sun.position.set(p.x + this.sunOffset.x, p.y + this.sunOffset.y, p.z + this.sunOffset.z);
    this.sunTarget.updateMatrixWorld();
    this.sun.updateMatrixWorld();
  }

  setBeacon(_pos: Vec3 | null, _color = 0xffb347): void {
    // Balise unique supprimée : les fusillades se dispersent par escouades sans point de ralliement central.
  }

  setGpsBeacon(pos: Vec3 | null): void {
    if (!pos) {
      this.gpsBeaconGroup.visible = false;
      return;
    }
    this.gpsBeaconGroup.visible = true;
    this.gpsBeaconGroup.position.set(pos.x, pos.y, pos.z);
  }

  /** Affiche les caches / charges de l'étape courante (liste vide ou `null` : masque tout). */
  setObjectiveProps(kind: ObjectivePropKind | null, points: readonly ObjectivePropPoint[]): void {
    this.objectiveProps.sync(kind, points);
  }

  setMissionBeacon(pos: Vec3 | null): void {
    if (!pos) {
      this.missionBeaconGroup.visible = false;
      return;
    }
    this.missionBeaconGroup.visible = true;
    this.missionBeaconGroup.position.set(pos.x, pos.y, pos.z);
  }

  /** Luminosité du monde, toujours alignée sur l'heure locale réelle et la date. */
  dayFactor(): number {
    return realTimeDayFactor();
  }

  phaseLabel(): WorldPhase {
    return worldPhaseLabel();
  }

  /**
   * Course du soleil liée à `dayFactor` : élévation/azimut pour le ciel, lumière clé
   * (ombres) qui bascule en douceur vers la lune quand le soleil passe sous l'horizon.
   */
  updateCelestial(day: number): void {
    const s = clamp((day - 0.58) / 0.42, -1, 1);
    const swing = realTimeSolarSwing();
    const elev = 0.1 + s * 0.92;
    const az = -2.26 + swing * 1.15;
    this.skySunDir.set(Math.cos(elev) * Math.cos(az), Math.sin(elev), Math.cos(elev) * Math.sin(az));
    const mAz = az + Math.PI * 0.82;
    this.moonDir.set(Math.cos(0.78) * Math.cos(mAz), Math.sin(0.78), Math.cos(0.78) * Math.sin(mAz));
    const lightElev = Math.max(elev, 0.36);
    const sunW = clamp((elev + 0.08) / 0.24, 0, 1);
    this.sunOffset
      .set(Math.cos(lightElev) * Math.cos(az), Math.sin(lightElev), Math.cos(lightElev) * Math.sin(az))
      .multiplyScalar(sunW)
      .addScaledVector(this.moonDir, 1 - sunW)
      .normalize()
      .multiplyScalar(92);
    const celestialSig = Math.round(this.sunOffset.x * 20) + Math.round(this.sunOffset.y * 20) * 1e3 + Math.round(this.sunOffset.z * 20) * 1e6;
    if (celestialSig !== this.lastCelestialSig) {
      this.lastCelestialSig = celestialSig;
      this.shadowRefreshPending = true;
    }
    (this.sky.uniforms.sun.value as T.Vector3).copy(this.skySunDir);
    (this.sky.uniforms.moon.value as T.Vector3).copy(this.moonDir);
    this.sky.uniforms.night.value = clamp((0.5 - day) / 0.3, 0, 1);
    // Le repère de la lumière a tourné : on réaligne l'ancre sur sa nouvelle grille de texels.
    this.placeSun();
  }

  setQuality(quality: Quality): void {
    this.quality = quality;
    const texSet = collectTextures([this.root]);
    for (let i = 0; i < this.ownedTextures.length; i++) texSet.add(this.ownedTextures[i]);
    applyTextureAnisotropy(texSet, quality);
    const cfg = (this.mobile ? LOD_SETTINGS_MOBILE : LOD_SETTINGS)[quality];
    this.particles.geometry.setDrawRange(0, cfg.particles);
    this.particles.visible = quality !== 'performance';
    this.buildingMats.setWeathering(quality !== 'performance');
    this.streetLights.setBudget(streetLightBudget(quality, this.mobile));
  }

  /** Lampadaires des chunks actuellement chargés (candidats à l'éclairage dynamique). */
  *loadedLamps(): Generator<LampPlacement> {
    for (const chunk of this.chunks.values()) yield* chunk.content.lamps;
  }

  setHouseImpulseHook(fn: ((origin: Vec3, radius: number, force: number) => number) | null): void {
    this.houseImpulseHook = fn;
  }

  setVehicleHeadlightHook(fn: ((pos: Vec3) => HeadlightSourceSample[]) | null): void {
    this.vehicleHeadlightHook = fn;
  }

  /** Éteint la tête lumineuse d'un lampadaire cassé par balle. */
  extinguishLampAt(x: number, z: number): void {
    const key = `${Math.round(x * 10)}:${Math.round(z * 10)}`;
    this.brokenLampKeys.add(key);
    const chunk = this.chunks.get(chunkCoords(x, z).key);
    if (!chunk || chunk.lamps.length < 2) return;
    const heads = chunk.lamps[1];
    const zeroMat = new T.Matrix4().makeScale(0, 0, 0);
    for (let i = 0; i < chunk.content.lamps.length; i++) {
      const l = chunk.content.lamps[i];
      if (Math.abs(l.x - x) < 0.35 && Math.abs(l.z - z) < 0.35) {
        // Clé exacte du lampadaire : la lumière dynamique et le halo s'éteignent aussi.
        this.brokenLampKeys.add(lampKey(l.x, l.z));
        for (const mesh of chunk.lamps.slice(1)) {
          mesh.setMatrixAt(i, zeroMat);
          mesh.instanceMatrix.needsUpdate = true;
        }
      }
    }
  }

  /** Retrouve la voiture garée correspondant au collider statique touché. */
  findParkedCarByBox(box: Box | null | undefined): { placement: CarPlacement; key: string; mask: VehicleDamageMask } | null {
    if (!box) return null;
    if (box.kind !== 'car' && box.kind !== 'truck' && box.kind !== 'bus' && box.kind !== 'motorcycle') return null;
    const content = this.city.chunks.get(chunkCoords(box.x, box.z).key);
    if (!content) return null;
    const placement = content.cars.find((c) => Math.abs(c.x - box.x) < 0.25 && Math.abs(c.z - box.z) < 0.25);
    if (!placement) return null;
    const key = parkedCarKey(placement);
    let mask = this.damagedParkedCars.get(key);
    if (!mask) {
      mask = {};
      this.damagedParkedCars.set(key, mask);
    }
    return { placement, key, mask };
  }

  /** Enregistre le bris d'une vitre ou d'un phare sur une voiture garée et rafraîchit son chunk. */
  damageParkedCarPart(placement: CarPlacement, part: VehiclePartId): void {
    const key = parkedCarKey(placement);
    let mask = this.damagedParkedCars.get(key);
    if (!mask) {
      mask = {};
      this.damagedParkedCars.set(key, mask);
    }
    if (mask[part]) return;
    mask[part] = true;
    this.rebuildChunkAt(placement.x, placement.z);
  }

  getParkedCarDamage(key: string): VehicleDamageMask | undefined {
    return this.damagedParkedCars.get(key);
  }

  consumeParkedCarDamage(key: string): VehicleDamageMask | undefined {
    const mask = this.damagedParkedCars.get(key);
    this.damagedParkedCars.delete(key);
    return mask;
  }

  /** Transmet une impulsion physique (tir / explosion) aux petits accessoires décoratifs mobiles. */
  impulsePropsAt(origin: Vec3, radius: number, force: number): number {
    return this.ambientDynamics.impulseAt(origin, radius, force) + (this.houseImpulseHook?.(origin, radius, force) ?? 0);
  }

  /** Retourne les paramètres sonores ambiants autour du joueur (vent, fontaines/bassins/lac, carillons, nature). */
  sampleAmbience(playerPos: Vec3): { windStrength: number; fountainProximity: number; chimeProximity: number; natureProximity: number } {
    const prox = this.ambientDynamics.sampleSoundProximity(playerPos);
    const d = districtAt(playerPos.x, playerPos.z);
    const onWater = waterLevelAt(playerPos.x, playerPos.z) !== null ? 0.85 : 0;
    const nearLakeShore = d === 'lac_nord' ? 0.55 : d === 'foret_est' ? 0.35 : 0;
    const natureProximity = d === 'foret_est' ? 0.92 : d === 'zoo_sud' ? 0.72 : d === 'lac_nord' ? 0.55 : 0;
    return {
      windStrength: this.lastWind.strength + Math.max(0, (playerPos.y - 8) * 0.015),
      fountainProximity: Math.max(prox.fountainProximity, onWater, nearLakeShore),
      chimeProximity: prox.chimeProximity,
      natureProximity,
    };
  }

  /** Synchronise instantanément l'état visuel et collisionnel initial de la porte du garage. */
  syncGarageDoorInitial(open: boolean): void {
    this.houseVisualState.garageDoorOpen = open;
    this.playerHouseRig.snapGarageDoor(open);
    if (this.garageDoorProp) {
      this.garageDoorProp.solid = !open;
      this.garageDoorProp.y = 0;
      this.garageDoorProp.h = PLAYER_HOUSE_LOT.garageDoorHeight;
    }
  }

  /** Boîtes de collision dynamiques actives (véhicules routiers + portes fermées + porte garage). */
  dynamicColliders(): Box[] {
    const out = this.dynamicColliderCache;
    out.length = 0;
    if (this.roadTraffic) for (const c of this.roadTraffic.getColliders()) out.push(c);
    for (const c of this.doors.getColliders()) out.push(c);
    if (this.garageDoorProp && this.garageDoorProp.solid !== false) {
      out.push(this.garageDoorProp);
    }
    return out;
  }

  update(
    dt: number,
    playerPos?: Vec3,
    aerialCallbacks?: AerialCallbacks,
    trafficCallbacks?: TrafficCallbacks,
    cameraDir?: { x: number; z: number }
  ): void {
    this.time += dt;
    // Palier Performance : on coupe les systèmes purement visuels (trafic aérien,
    // grues, bouées, micro-physique, vitres, halos de phares) qui ne portent aucun
    // gameplay mais coûtent chaque frame sur un CPU.
    const lite = this.quality === 'performance';
    this.sky.uniforms.time.value = this.time;
    this.waterMat.uniforms.time.value = this.time;
    if (this.gpsBeaconGroup.visible) {
      const pulse = 1 + Math.cos(this.time * 4.5) * 0.16;
      this.gpsRing.scale.setScalar(pulse);
    }
    if (this.missionBeaconGroup.visible) {
      const pulse = 1 + Math.sin(this.time * 4.2) * 0.18;
      this.missionRing.scale.setScalar(pulse);
    }
    this.objectiveProps.update(dt);

    // Animation urbaine continue : trafic aérien, trafic routier, grues d'Apex, bouées portuaires
    if (!lite) this.aerialTraffic?.update(dt, playerPos, aerialCallbacks);
    this.roadTraffic?.update(dt, playerPos, trafficCallbacks);
    if (!lite) {
      for (let i = 0; i < this.rotatingProps.length; i++) {
        this.rotatingProps[i].rotation.y = Math.sin(this.time * 0.18 + i) * 0.9;
      }
      for (const b of this.buoys) {
        b.mesh.position.y = b.baseY + Math.sin(this.time * 2.1 + b.phase) * 0.16;
        b.mesh.rotation.z = Math.sin(this.time * 1.7 + b.phase) * 0.08;
      }
    }

    const focus = playerPos ?? { x: -44, y: 0, z: 42 };
    const previous = this.previousStreamFocus;
    const lead = playerPos && previous ? streamingLead(focus.x - previous.x, focus.z - previous.z, dt) : undefined;
    this.previousStreamFocus = playerPos ? { x: focus.x, z: focus.z } : undefined;
    // Recentrage de la sphère céleste sur la caméra : élimine le disque gris
    // de clipping far-plane dès qu'on s'éloigne de l'origine dans Blackowl.
    this.skyMesh.position.set(focus.x, focus.y - 12, focus.z);
    this.streamAround(focus, 2, cameraDir, lead);

    const atm = sampleAtmosphere(focus.x, focus.z);
    const day = this.dayFactor();
    const eveningFactor = clamp(1 - (day - 0.16) / 0.72, 0, 1);
    const wind = sampleWind(this.time, focus.x, focus.z, atm.district);
    this.lastWind = wind;
    updateWindUniforms(this.time, wind.dirX, wind.dirZ, wind.strength);
    updateWaterUniforms(this.time, day);
    this.landscapeMats.setEveningFactor(eveningFactor);
    if (!lite) {
      this.ambientDynamics.update(dt, focus, wind, eveningFactor);
      this.glassPanels.update(dt, focus);
    }
    if (!lite) {
      const hlSources = [
        ...(this.roadTraffic?.headlightSources(focus) ?? []),
        ...(this.vehicleHeadlightHook?.(focus) ?? []),
      ];
      this.vehicleLights.update(eveningFactor, hlSources);
    }

    const duskGlow = Math.max(0, 1 - Math.abs(day - 0.5) * 3.2);
    const lightTintR = day + duskGlow * 0.25;
    const lightTintG = day + duskGlow * 0.06;
    const lightTintB = Math.max(0.28, day);

    this.lampGlowMat.emissiveIntensity = 1.6 + (1 - day) * 4.2;
    this.updateCelestial(day);
    const houseNight = clamp((0.62 - day) / 0.36, 0, 1);
    this.buildingMats.setNightFactor(houseNight);
    this.buildingMats.setWindowOccupancy(windowOccupancy());
    // Éclairage public : halos au sol + vraies lumières sur les lampadaires proches.
    this.lampHaloMat.opacity = houseNight * (this.quality === 'performance' ? 0.4 : 0.55);
    this.streetLights.update(dt, focus, houseNight, () => this.loadedLamps(), (k) => this.brokenLampKeys.has(k));
    this.playerHouseRig.update(dt, { ...this.houseVisualState, nightFactor: houseNight }, focus);
    if (this.garageDoorProp) {
      const frac = this.playerHouseRig.garageDoorFraction;
      const blocking = !this.houseVisualState.garageDoorOpen || frac < 0.72;
      this.garageDoorProp.solid = blocking;
      const liftY = blocking ? clamp(frac * 2.95, 0, this.houseVisualState.garageDoorOpen ? 2.15 : 1.75) : 0;
      this.garageDoorProp.y = liftY;
      this.garageDoorProp.h = Math.max(0.45, PLAYER_HOUSE_LOT.garageDoorHeight - liftY);
    }
    const fxOn = this.quality !== 'performance';
    const g = DISTRICT_GRADE[atm.district] ?? DISTRICT_GRADE.owl;
    const gradeMix = fxOn ? 1 : 0;
    this.postFx.grade.r = damp(this.postFx.grade.r, 1 + (g[0] - 1) * gradeMix, 1.4, dt);
    this.postFx.grade.g = damp(this.postFx.grade.g, 1 + (g[1] - 1) * gradeMix, 1.4, dt);
    this.postFx.grade.b = damp(this.postFx.grade.b, 1 + (g[2] - 1) * gradeMix, 1.4, dt);
    this.postFx.sunVisible = clamp((this.skySunDir.y + 0.04) / 0.2, 0, 1) * clamp(day * 1.3 - 0.2, 0, 1);
    if (this.roadMat) {
      // Chaussée humide au crépuscule / la nuit (reflets des lampadaires), plus marquée au port et à Sylva.
      const damp0 = atm.district === 'port_aigue' || atm.district === 'sylva' ? 0.35 : 0.15;
      const wet = fxOn ? clamp(damp0 + eveningFactor * 0.55, 0, 0.85) : 0;
      this.roadMat.roughness = damp(this.roadMat.roughness, 0.76 - wet * 0.36, 0.8, dt);
    }

    const fog = this.scene.fog as T.FogExp2 | null;
    if (fog) {
      fog.color.r = damp(fog.color.r, atm.fogColor[0] * clamp(lightTintR, 0.2, 1.15), 2.2, dt);
      fog.color.g = damp(fog.color.g, atm.fogColor[1] * clamp(lightTintG, 0.2, 1.05), 2.2, dt);
      fog.color.b = damp(fog.color.b, atm.fogColor[2] * clamp(lightTintB + (1 - day) * 0.18, 0.26, 1.05), 2.2, dt);
      const fogBoost = this.mobile ? 1.32 : 1.18;
      fog.density = damp(fog.density, atm.fogDensity * fogBoost * (1 + (1 - day) * 0.25), 2.2, dt);
      if (this.scene.background instanceof T.Color) {
        this.scene.background.copy(fog.color);
      }
    }
    const top = this.sky.uniforms.top.value as T.Color;
    const hor = this.sky.uniforms.bottom.value as T.Color;
    top.r = damp(top.r, atm.skyTop[0] * clamp(day, 0.18, 1), 2.0, dt);
    top.g = damp(top.g, atm.skyTop[1] * clamp(day, 0.2, 1), 2.0, dt);
    top.b = damp(top.b, atm.skyTop[2] * clamp(day + 0.16, 0.34, 1), 2.0, dt);
    hor.r = damp(hor.r, atm.skyHorizon[0] * clamp(lightTintR, 0.22, 1.1), 2.0, dt);
    hor.g = damp(hor.g, atm.skyHorizon[1] * clamp(lightTintG, 0.22, 1), 2.0, dt);
    hor.b = damp(hor.b, atm.skyHorizon[2] * clamp(lightTintB + 0.08, 0.3, 1), 2.0, dt);

    this.sun.color.r = damp(this.sun.color.r, atm.sunColor[0] * clamp(1 + duskGlow * 0.18, 0.85, 1.2), 2.0, dt);
    this.sun.color.g = damp(this.sun.color.g, atm.sunColor[1] * clamp(0.6 + day * 0.4, 0.55, 1), 2.0, dt);
    this.sun.color.b = damp(this.sun.color.b, atm.sunColor[2] * clamp(0.45 + day * 0.55, 0.45, 1), 2.0, dt);
    this.sun.intensity = damp(this.sun.intensity, atm.sunIntensity * clamp(0.32 + day * 0.72, 0.3, 1.05), 2.0, dt);

    this.hemi.color.r = damp(this.hemi.color.r, atm.hemiSky[0] * clamp(0.38 + day * 0.62, 0.35, 1), 2.0, dt);
    this.hemi.color.g = damp(this.hemi.color.g, atm.hemiSky[1] * clamp(0.42 + day * 0.58, 0.38, 1), 2.0, dt);
    this.hemi.color.b = damp(this.hemi.color.b, atm.hemiSky[2] * clamp(0.55 + day * 0.45, 0.5, 1), 2.0, dt);

    if (this.particles.visible) {
      if (this.currentParticleKind !== atm.particleKind) {
        this.currentParticleKind = atm.particleKind;
        this.particleMat.color.setHex(atm.particleColor);
        this.particleMat.size = atm.particleKind === 'snow' ? 0.34 : atm.particleKind === 'ember' ? 0.28 : 0.2;
      }
      const posAttr = this.particles.geometry.attributes.position as T.BufferAttribute;
      const arr = this.particlePositions;
      const count = lodConfigImpl(this).particles;
      const yDir =
        atm.particleKind === 'ember'
          ? 1.8
          : atm.particleKind === 'snow'
            ? -2.6
            : atm.particleKind === 'pollen'
              ? 0.25
              : -0.35;
      for (let i = 0; i < count; i++) {
        const k = i * 3;
        const windPush = 1.65 * wind.strength;
        arr[k] += (this.particleVel[k] + wind.dirX * windPush) * dt;
        arr[k + 1] += (yDir + Math.sin(this.time * 1.8 + i) * 0.18 * wind.gust) * dt;
        arr[k + 2] += (this.particleVel[k + 2] + wind.dirZ * windPush) * dt;
        if (arr[k] - focus.x > 45) arr[k] -= 90;
        else if (arr[k] - focus.x < -45) arr[k] += 90;
        if (arr[k + 2] - focus.z > 45) arr[k + 2] -= 90;
        else if (arr[k + 2] - focus.z < -45) arr[k + 2] += 90;
        if (arr[k + 1] - focus.y < 0.4) arr[k + 1] = focus.y + 24;
        else if (arr[k + 1] - focus.y > 25) arr[k + 1] = focus.y + 0.6;
      }
      posAttr.needsUpdate = true;
    }
  }

  dispose(): void {
    this.disposed = true;
    for (const chunk of [...this.chunks.values()]) {
      disposeChunk(this, chunk);
    }
    this.scene.remove(this.root);
    const sharedGeos = new Set(geometries.values());
    this.root.traverse((o) => {
      if (o instanceof T.DirectionalLight) o.shadow.dispose();
      if (o instanceof T.Mesh && !sharedGeos.has(o.geometry)) {
        o.geometry.dispose();
      }
    });
    for (const g of this.ownedGeometries) g.dispose();
    for (const m of this.ownedMaterials) m.dispose();
    for (const t of this.ownedTextures) t.dispose();
    this.aerialTraffic?.dispose();
    this.roadTraffic?.dispose();
    this.doors.dispose();
    this.destructibles.dispose();
    this.glassPanels.dispose();
    this.vehicleLights.dispose();
    this.streetLights.dispose();
    this.ambientDynamics.dispose();
    this.objectiveProps.dispose();
    this.playerHouseRig.dispose();
    this.buildingMats.dispose();
    this.streetMats.dispose();
    this.landscapeMats.dispose();
    this.recreationMats.dispose();
    this.biomeTerrainMat.dispose();
    this.biomeWaterMat.dispose();
    this.biomeMats.dispose();
    disposeDistrictFlavorMaterials();
    disposeSimplifiedMaterials();
    // Caches de prototypes/textures partagés : libérés en dernier pour ne pas
    // invalider des matériaux encore référencés par les chunks ci-dessus.
    disposeVegetationCaches();
    clearEnvironmentTextureCaches();
    clearNoiseTextureCaches();
    // BL-51 / Q6-A : libère le cache ville au démontage complet de BlackWorld.
    clearCachedBlackowlCity();
  }
}
