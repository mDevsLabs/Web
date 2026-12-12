/**
 * ============================================================================
 * MOTEUR DE RENDU BLACKOWL 2.1 — SOLS POLAIRES EXACTS, STREAMING 10×10, 8K · 140 FPS
 * ============================================================================
 *
 * Responsable de :
 *  1. Sol métropolitain SANS Z-fighting : disque central Owl (`r = 175 m`) +
 *     5 secteurs polaires exacts de 72° alignés 1:1 avec `districtAt()` ;
 *  2. Réseau routier complet (boulevards cardinaux + 2 anneaux + 8 avenues secondaires)
 *     avec trottoirs surélevés, passages piétons, marquages et flaques réfléchissantes ;
 *  3. Streaming paresseux des 100 chunks (`100 × 100 m`, 2 chunks/frame) avec LOD 0/1/2 :
 *     ~280 bâtiments colorés vitrés, 76 intérieurs décorés, ~90 voitures garées détaillées,
 *     feux tricolores, fontaines, bancs, kiosques, ~490 arbres & ~180 lampadaires instanciés ;
 *  4. Frustum d'ombres directionnelles centré sur le joueur (texel-snapping) ;
 *  5. Transition atmosphérique temps réel + particules locales + balise 3D d'évènement.
 */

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

interface StreamedChunk {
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

const LOD_SETTINGS: Record<Quality, { lod0: number; lod1: number; treeDist: number; particles: number }> = {
  ultra: { lod0: 102, lod1: 240, treeDist: 195, particles: 340 },
  balanced: { lod0: 84, lod1: 198, treeDist: 162, particles: 200 },
  performance: { lod0: 44, lod1: 112, treeDist: 84, particles: 60 },
};

const LOD_SETTINGS_MOBILE: Record<Quality, { lod0: number; lod1: number; treeDist: number; particles: number }> = {
  ultra: { lod0: 76, lod1: 170, treeDist: 135, particles: 150 },
  balanced: { lod0: 62, lod1: 138, treeDist: 108, particles: 90 },
  performance: { lod0: 34, lod1: 80, treeDist: 60, particles: 24 },
};

/** Étalonnage colorimétrique discret propre à chaque quartier (multiplicateur RVB post-traitement). */
const DISTRICT_GRADE: Record<DistrictId, readonly [number, number, number]> = {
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
const DISTRICT_ESSENCES: Record<DistrictId, readonly TreeEssence[]> = {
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

  private readonly chunks = new Map<string, StreamedChunk>();
  private readonly pendingTextureWarmup = new Map<string, Set<T.Texture>>();
  private readonly pendingShaderWarmup = new Set<StreamedChunk>();
  private shaderCompileRunning = false;
  private readonly warmedTextures = new WeakSet<T.Texture>();
  private readonly ownedMaterials: T.Material[] = [];
  private readonly ownedGeometries: T.BufferGeometry[] = [];
  private readonly ownedTextures: T.Texture[] = [];
  private signAtlas!: SignAtlas;
  private lampPoleGeo!: T.CylinderGeometry;
  private lampHeadGeo!: T.BoxGeometry;
  private lampPoleMat!: T.MeshStandardMaterial;
  private lampGlowMat!: T.MeshStandardMaterial;
  aerialTraffic: AerialTrafficSystem | null = null;
  roadTraffic: RoadTrafficSystem | null = null;
  doors!: BuildingDoorSystem;
  destructibles!: DestructiblePropSystem;
  glassPanels!: GlassPanelSystem;
  ambientDynamics!: AmbientDynamicsSystem;
  readonly vehicleLights = new VehicleNightLightPool();
  readonly streetLights = new StreetLightPool();
  private lampHaloGeo!: T.PlaneGeometry;
  private lampHaloMat!: T.MeshBasicMaterial;
  private readonly damagedParkedCars = new Map<string, VehicleDamageMask>();
  private readonly brokenLampKeys = new Set<string>();
  private vehicleHeadlightHook: ((pos: Vec3) => HeadlightSourceSample[]) | null = null;
  private readonly dynamicColliderCache: Box[] = [];
  private garageDoorProp: Prop | null = null;
  playerHouseRig!: PlayerHouseDynamicRig;
  private disposed = false;
  houseVisualState: Omit<PlayerHouseVisualState, 'nightFactor'> = {
    lights: defaultHouseLights(),
    garageDoorOpen: true,
    hasUnreadMail: true,
    tvOn: true,
    pcOn: true,
  };
  private houseImpulseHook: ((origin: Vec3, radius: number, force: number) => number) | null = null;
  private lastWind: WindSample = sampleWind(0, 0, 0, 'owl');
  private readonly rotatingProps: T.Object3D[] = [];
  private readonly buoys: { mesh: T.Object3D; baseY: number; phase: number }[] = [];

  private quality: Quality = 'ultra';
  private time = 0;
  private lastAnchorX = Infinity;
  private previousStreamFocus?: { x: number; z: number };
  /** Décalage soleil→cible recalculé chaque frame selon `dayFactor` (soleil mobile + lune la nuit). */
  private readonly sunOffset = SUN_POSITION.clone();
  private readonly skySunDir = new T.Vector3();
  private readonly moonDir = new T.Vector3();
  private roadMat: T.MeshStandardMaterial | null = null;
  /** Données lues par le post-traitement (étalonnage par quartier, halo solaire). */
  readonly postFx = { grade: new T.Color(1, 1, 1), sunDir: this.skySunDir, sunVisible: 1 };
  private lastAnchorZ = Infinity;
  private currentParticleKind = 'urban';
  private readonly pendingRebuildKeys = new Set<string>();

  constructor(
    readonly scene: T.Scene,
    readonly city: BlackowlCityData,
    readonly mobile = false,
    readonly software = false,
    opts?: { deferInit?: boolean }
  ) {
    if (!opts?.deferInit) {
      this.initMaterialsAndSky();
      this.initBaseTerrainAndDynamics();
      this.streamAround({ x: -44, y: 0, z: 42 }, 9);
      this.finalizeRootSetup();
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
    renderer.initMaterialsAndSky();
    await nextPaint();
    onProgress?.('Relief et infrastructures…', 0.55);
    renderer.initBaseTerrainAndDynamics();
    await nextPaint();
    onProgress?.('Streaming initial du quartier…', 0.85);
    renderer.streamAround({ x: -44, y: 0, z: 42 }, 9);
    renderer.finalizeRootSetup();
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

  private initMaterialsAndSky(): void {
    this.buildingMats = createBuildingMaterials();
    this.streetMats = createStreetMaterials();
    this.landscapeMats = createLandscapeMaterials();
    this.applyMetroPortalDiscard(this.landscapeMats.gravel);
    this.applyMetroPortalDiscard(this.landscapeMats.naturalStone);
    this.applyMetroPortalDiscard(this.landscapeMats.rugBase);
    this.applyMetroPortalDiscard(this.landscapeMats.rugAccent);
    this.recreationMats = createRecreationMaterials();
    for (const groundMat of [
      this.recreationMats.grassA,
      this.recreationMats.grassB,
      this.recreationMats.lawn,
      this.recreationMats.lineWhite,
      this.recreationMats.courtBlue,
      this.recreationMats.courtLightBlue,
      this.recreationMats.courtClay,
      this.recreationMats.courtGreen,
      this.recreationMats.softMat,
      this.recreationMats.sand,
      this.recreationMats.concretePad,
      this.recreationMats.stonePad,
      this.recreationMats.courtWood,
    ]) {
      this.applyMetroPortalDiscard(groundMat);
    }
    this.biomeTerrainMat = createBiomeTerrainMaterial();
    this.applyMetroPortalDiscard(this.biomeTerrainMat);
    this.biomeWaterMat = createLakeWaterMaterial();
    this.biomeMats = createBiomeRenderMaterials();
    this.signAtlas = new SignAtlas(this.mobile);
    this.ownedTextures.push(this.signAtlas.texture);
    this.ownedMaterials.push(this.signAtlas.material);

    const cobble = environmentMaps('cobble_plaza');
    this.plazaMat = new T.MeshStandardMaterial({
      color: 0xaab0a8,
      map: cobble.color,
      normalMap: cobble.normal,
      normalScale: new T.Vector2(0.55, 0.55),
      roughness: 0.78,
      metalness: 0.06,
    });
    this.applyMetroPortalDiscard(this.plazaMat);
    this.ownedMaterials.push(this.plazaMat);

    // 1. Ciel & brouillard atmosphérique (pilotés en continu par sampleAtmosphere)
    const owl = DISTRICTS.owl;
    this.scene.fog = new T.FogExp2(owl.fogColor, owl.fogDensity);
    this.scene.background = new T.Color(owl.fogColor);
    this.sky = skyMaterial(true);
    this.sky.uniforms.top.value.setHex(owl.skyTop);
    this.sky.uniforms.bottom.value.setHex(owl.skyHorizon);
    this.ownedMaterials.push(this.sky);
    // Rayon strictement inférieur à camera.far (620 m desktop / 420 m mobile) et recentré
    // en continu sur la caméra pour éviter tout clipping polygonal au viseur.
    const skyGeo = new T.SphereGeometry(this.mobile ? 370 : 540, 36, 20);
    this.ownedGeometries.push(skyGeo);
    this.skyMesh = new T.Mesh(skyGeo, this.sky);
    this.skyMesh.position.y = -12;
    this.skyMesh.frustumCulled = false;
    this.skyMesh.renderOrder = -1000;
    this.root.add(this.skyMesh);

    // 2. Éclairage directionnel + frustum d'ombres glissant haute définition
    this.hemi = new T.HemisphereLight(owl.hemiSky, owl.hemiGround, 1.72);
    this.root.add(this.hemi);
    this.sun = new T.DirectionalLight(owl.sunColor, owl.sunIntensity);
    this.sun.position.copy(SUN_POSITION);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(this.mobile ? 1024 : 4096, this.mobile ? 1024 : 4096);
    Object.assign(this.sun.shadow.camera, {
      left: -62,
      right: 62,
      top: 62,
      bottom: -62,
      near: 1,
      far: 240,
    });
    this.sun.shadow.normalBias = 0.025;
    this.sun.shadow.bias = -0.0002;
    this.root.add(this.sunTarget);
    this.sun.target = this.sunTarget;
    this.root.add(this.sun);

    // 3. Sol polaire exact des 6 quartiers + routes + trottoirs + eau Fresnel + flaques
    this.waterMat = new T.ShaderMaterial({
      uniforms: { time: { value: 0 } },
      vertexShader: waterVertex,
      fragmentShader: waterFragment,
    });
    this.ownedMaterials.push(this.waterMat);
  }

  private initBaseTerrainAndDynamics(): void {
    this.buildBaseTerrainAndSkyline();

    // 4. Géométries partagées pour lampadaires instanciés
    this.lampPoleGeo = new T.CylinderGeometry(0.09, 0.12, 6.8, 7);
    this.lampPoleGeo.translate(0, 3.4, 0);
    this.lampHeadGeo = new T.BoxGeometry(0.95, 0.14, 0.28);
    this.lampHeadGeo.translate(0.45, 6.75, 0);
    this.ownedGeometries.push(this.lampPoleGeo, this.lampHeadGeo);
    this.lampPoleMat = new T.MeshStandardMaterial({ color: 0x2a3335, metalness: 0.45, roughness: 0.56 });
    this.lampGlowMat = new T.MeshStandardMaterial({ color: 0xffdfad, emissive: 0xffca82, emissiveIntensity: 3.1 });
    this.ownedMaterials.push(this.lampPoleMat, this.lampGlowMat);
    const halo = createLampHaloAssets();
    this.lampHaloGeo = halo.geometry;
    this.lampHaloMat = halo.material;
    this.ownedGeometries.push(halo.geometry);
    this.ownedMaterials.push(halo.material);
    this.ownedTextures.push(halo.texture);
    this.streetLights.setBudget(streetLightBudget(this.quality, this.mobile));

    // 5. Particules ambiantes locales (suivent le joueur : neige, braises, pollen, embruns, néon)
    const maxParticles = 360;
    this.particlePositions = new Float32Array(maxParticles * 3);
    this.particleVel = new Float32Array(maxParticles * 3);
    for (let i = 0; i < maxParticles; i++) {
      this.particlePositions[i * 3] = (Math.random() - 0.5) * 90;
      this.particlePositions[i * 3 + 1] = Math.random() * 24 + 0.5;
      this.particlePositions[i * 3 + 2] = (Math.random() - 0.5) * 90;
      this.particleVel[i * 3] = (Math.random() - 0.5) * 1.4;
      this.particleVel[i * 3 + 1] = -0.8 - Math.random() * 1.1;
      this.particleVel[i * 3 + 2] = (Math.random() - 0.5) * 1.4;
    }
    const pGeo = new T.BufferGeometry();
    pGeo.setAttribute('position', new T.BufferAttribute(this.particlePositions, 3));
    this.ownedGeometries.push(pGeo);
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
    this.ownedTextures.push(pTex);
    this.particleMat = new T.PointsMaterial({
      color: DISTRICTS.owl.particleColor,
      map: pTex,
      size: 0.24,
      transparent: true,
      opacity: 0.55,
      depthWrite: false,
    });
    this.ownedMaterials.push(this.particleMat);
    this.particles = new T.Points(pGeo, this.particleMat);
    this.particles.frustumCulled = false;
    this.root.add(this.particles);

    // 6. Balise 3D du marqueur GPS personnel (touche [M])
    const ringGeo = new T.RingGeometry(4.2, 4.8, 40);
    ringGeo.rotateX(-Math.PI / 2);
    const beamGeo = new T.CylinderGeometry(0.18, 0.75, 42, 16, 1, true);
    beamGeo.translate(0, 21, 0);
    this.ownedGeometries.push(ringGeo, beamGeo);

    const gpsRingMat = new T.MeshBasicMaterial({ color: 0x46e8c8, side: T.DoubleSide, transparent: true, opacity: 0.9, depthWrite: false });
    const gpsBeamMat = new T.MeshBasicMaterial({ color: 0x46e8c8, side: T.DoubleSide, transparent: true, opacity: 0.24, depthWrite: false });
    this.ownedMaterials.push(gpsRingMat, gpsBeamMat);
    this.gpsRing = new T.Mesh(ringGeo, gpsRingMat);
    this.gpsRing.position.y = 0.09;
    this.gpsBeam = new T.Mesh(beamGeo, gpsBeamMat);
    this.gpsBeaconGroup.add(this.gpsRing, this.gpsBeam);
    this.gpsBeaconGroup.visible = false;
    this.root.add(this.gpsBeaconGroup);

    // 6b. Balise 3D dorée de la mission active ([J])
    const msRingMat = new T.MeshBasicMaterial({ color: 0xf2c954, side: T.DoubleSide, transparent: true, opacity: 0.92, depthWrite: false });
    const msBeamMat = new T.MeshBasicMaterial({ color: 0xf2c954, side: T.DoubleSide, transparent: true, opacity: 0.28, depthWrite: false });
    this.ownedMaterials.push(msRingMat, msBeamMat);
    this.missionRing = new T.Mesh(ringGeo, msRingMat);
    this.missionRing.position.y = 0.11;
    this.missionBeam = new T.Mesh(beamGeo, msBeamMat);
    this.missionBeaconGroup.add(this.missionRing, this.missionBeam);
    this.missionBeaconGroup.visible = false;
    this.root.add(this.missionBeaconGroup);
    this.root.add(this.objectiveProps.root);

    // 6c. Portes interactives & sécurité + fontaines/carillons/micro-physique (trafic chargé via attachTransit)
    this.doors = new BuildingDoorSystem(this.city.buildings);
    this.destructibles = new DestructiblePropSystem(this.city);
    this.glassPanels = new GlassPanelSystem(this.city);
    this.ambientDynamics = new AmbientDynamicsSystem(
      this.city.landscape.waterFeatures,
      this.city.landscape.accessories,
      this.city.landscape.movableProps,
      this.city.map.props
    );
    this.playerHouseRig = new PlayerHouseDynamicRig();
    this.garageDoorProp =
      this.city.map.props.find((p) => p.kind === 'garage_door' && p.buildingId === PLAYER_HOUSE_ID) ?? null;
    this.root.add(
      this.doors.root,
      this.destructibles.root,
      this.glassPanels.root,
      this.vehicleLights.root,
      this.streetLights.root
    );
    this.root.add(this.ambientDynamics.root, this.playerHouseRig.root);
  }

  private finalizeRootSetup(): void {
    this.scene.add(this.root);
    this.root.updateMatrixWorld(true);
    // Rendu logiciel : matériaux PBR → Lambert (coût par fragment réduit).
    if (this.software) simplifyMaterials(this.root);
  }

  /**
   * Découpe proprement dans le shader de sol/place/trottoir/route/biome les trémies
   * rectangulaires des bouches de Métro et les portails de tunnels alpins (vrai « trou noir » ouvert).
   */
  private applyMetroPortalDiscard(mat: T.MeshStandardMaterial): void {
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
    // Chaque découpe est exprimée dans SON repère : centrée, tournée sur le
    // lacet du portail, et — quand les bornes existent — limitée en altitude.
    // L'ancien test ne regardait que x/z : la colonne entière du flanc était
    // supprimée, ce qui ouvrait une cheminée dans la montagne.
    const checks = allCutouts
      .map((c) => {
        const hw = (c.w * 0.5).toFixed(2);
        const hd = (c.d * 0.5).toFixed(2);
        const rot = (c.rotY ?? 0).toFixed(5);
        const parts = [
          `abs(q.x) < ${hw}`,
          `abs(q.y) < ${hd}`,
        ];
        if (c.minY !== undefined) {
          parts.push(`vMetroCutPos.y > ${c.minY.toFixed(2)}`);
        }
        if (c.maxY !== undefined) {
          parts.push(`vMetroCutPos.y < ${c.maxY.toFixed(2)}`);
        }
        return (
          `((p = vMetroCutPos.xz - vec2(${c.x.toFixed(2)}, ${c.z.toFixed(2)})), ` +
          `(q = vec2(cos(${rot}) * p.x + sin(${rot}) * p.y, -sin(${rot}) * p.x + cos(${rot}) * p.y)), ` +
          `(${parts.join(' && ')}))`
        );
      })
      .join(' || ');
    const prevCompile = mat.onBeforeCompile;
    mat.onBeforeCompile = (shader, renderer) => {
      prevCompile?.(shader, renderer);
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vMetroCutPos;')
        .replace(
          '#include <worldpos_vertex>',
          '#include <worldpos_vertex>\nvMetroCutPos = (modelMatrix * vec4(transformed, 1.0)).xyz;'
        );
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vMetroCutPos;')
        .replace(
          '#include <clipping_planes_fragment>',
          `#include <clipping_planes_fragment>\nvec2 p; vec2 q; if (${checks}) discard;`
        );
    };
    // La clé de cache DOIT dépendre des découpes : deux matériaux identiques
    // partageant un programme alors que les uniformes diffèrent figeaient la
    // mauvaise géométrie de trou après un changement de niveau de détail.
    mat.customProgramCacheKey = () =>
      `metro-cut-${allCutouts
        .map((c) => `${c.x.toFixed(1)},${c.z.toFixed(1)},${(c.rotY ?? 0).toFixed(3)},${c.minY ?? ''},${c.maxY ?? ''}`)
        .join('|')}`;
  }

  private buildBaseTerrainAndSkyline(): void {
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
      this.applyMetroPortalDiscard(m);
      this.ownedMaterials.push(m);
      return m;
    };

    // Socle urbain strictement borné à la métropole centrale [-500, +500]² (évite tout chevauchement sous les lacs et rivières)
    const baseMat = new T.MeshStandardMaterial({
      color: 0x4b5456,
      roughness: 0.9,
      metalness: 0.05,
    });
    this.applyMetroPortalDiscard(baseMat);
    this.ownedMaterials.push(baseMat);
    const baseGeo = new T.PlaneGeometry(CITY_SIZE + 2, CITY_SIZE + 2);
    this.ownedGeometries.push(baseGeo);
    const baseGround = new T.Mesh(baseGeo, baseMat);
    baseGround.rotation.x = -Math.PI / 2;
    baseGround.position.y = -0.055;
    baseGround.receiveShadow = true;
    this.root.add(baseGround);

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
      this.ownedGeometries.push(geo);
      const mesh = new T.Mesh(geo, mat);
      mesh.rotation.x = -Math.PI / 2;
      mesh.position.y = -0.025;
      mesh.receiveShadow = true;
      mesh.updateMatrix();
      mesh.matrixAutoUpdate = false;
      this.root.add(mesh);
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
    this.ownedGeometries.push(owlDiskGeo);
    const owlDisk = new T.Mesh(owlDiskGeo, sectorMaterial(cobble, 0x7d847e, 0.84, 0.08));
    owlDisk.rotation.x = -Math.PI / 2;
    owlDisk.position.y = -0.018;
    owlDisk.receiveShadow = true;
    owlDisk.updateMatrix();
    owlDisk.matrixAutoUpdate = false;
    this.root.add(owlDisk);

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
    this.applyMetroPortalDiscard(iceMat);
    this.ownedMaterials.push(iceMat);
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
    this.ownedMaterials.push(lavaGlow);
    for (const [lx, lz, lw, ld, rot] of [
      [-180, 180, 26, 2.2, 0.35],
      [-300, 300, 30, 2.4, -0.4],
      [-420, 180, 28, 2.2, 0.25],
      [-420, 300, 32, 2.5, -0.3],
      [-300, 60, 24, 2.0, 0.48],
    ] as const) {
      const g = new T.PlaneGeometry(lw, ld);
      this.ownedGeometries.push(g);
      const fissure = new T.Mesh(g, lavaGlow);
      fissure.rotation.x = -Math.PI / 2;
      fissure.rotation.z = rot;
      fissure.position.set(lx, 0.005, lz);
      this.root.add(fissure);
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
    this.ownedMaterials.push(puddleMat);
    const puddleGeo = new T.CircleGeometry(1, 20);
    this.ownedGeometries.push(puddleGeo);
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
      this.root.add(m);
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
    this.applyMetroPortalDiscard(roadMat);
    this.applyMetroPortalDiscard(sidewalkMat);
    this.ownedMaterials.push(roadMat, sidewalkMat, paintMat, whitePaint);
    this.roadMat = roadMat;

    // 1. Chaussées orthogonales sans aucun chevauchement (niveau uniforme y <= 0.002)
    for (const r of this.city.roads) {
      roadBatch.box(r.w, 0.022, r.d, r.x, -0.009, r.z, roadMat, r.rotY, 0, true);
    }

    // 2. Trottoirs périmétriques strictement contenus autour de chaque îlot (top = 0.044)
    for (const sw of this.city.sidewalks) {
      roadBatch.box(sw.w, 0.044, sw.d, sw.x, 0.022, sw.z, sidewalkMat, 0, 0, true);
    }

    // 3. Marquages centraux, voies spécialisées à côté du tramway et cases de parking en créneau
    for (const r of this.city.roads) {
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
    for (const cw of this.city.crosswalks) {
      for (let s = -cw.spanHalf; s <= cw.spanHalf + 0.05; s += 1.15) {
        if (cw.horizontal) {
          roadBatch.box(0.45, 0.003, 2.3, cw.x + s, 0.0028, cw.z, whitePaint);
        } else {
          roadBatch.box(2.3, 0.003, 0.45, cw.x, 0.0028, cw.z + s, whitePaint);
        }
      }
    }

    roadBatch.finish(this.root);

    // LOD 2 permanent : skyline lointaine des gratte-ciels + cimes alpines Ouest + lisière forestière Est
    const skyline = new Batch();
    const skySilhouetteMat = material(0x4a555e, 0.25, 0.78);
    const skyGlassMat = material(0x3a5261, 0.45, 0.35);
    const skyBeaconMat = this.buildingMats.getAccent(0xff4234, 2.6);
    const snowPeakMat = material(0xdcecf5, 0.05, 0.7);
    const granPeakMat = material(0x525b63, 0.1, 0.85);
    const farForestMat = material(0x28542a, 0.02, 0.88);
    for (const b of this.city.buildings) {
      const h = buildingHeight(b);
      if (b.archetype === 'hq_tower') {
        skyline.cylinder(0.5, 22, b.x, h + 11, b.z, this.buildingMats.getAccent(0xe6c15c, 1.8));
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
    skyline.finish(this.root);

    // ── Landmarks signature & vie urbaine animée dans les quartiers ──
    // 1. Flèches de grues rotatives dans Apex-Chantier (au-dessus des chantiers pré-disposés)
    const boomGeo = new T.BoxGeometry(16, 0.75, 0.85);
    const craneMat = material(0xe3a83e, 0.35, 0.52);
    this.ownedGeometries.push(boomGeo);
    for (const [cx, cz, cy] of [[300, 26, 22], [394, 34, 19], [206, 152, 20]] as const) {
      const pivot = new T.Group();
      pivot.position.set(cx, cy, cz);
      const boom = new T.Mesh(boomGeo, craneMat);
      boom.position.x = 5;
      pivot.add(boom);
      this.rotatingProps.push(pivot);
      this.root.add(pivot);
    }

    // 2. Cristaux de glace prismatiques à Givremur (dans les parcs/esplanades hors voirie)
    const crystalGeo = new T.OctahedronGeometry(2.2, 0);
    const crystalMat = new T.MeshPhysicalMaterial({ color: 0x9ae8ff, emissive: 0x3ba4d4, emissiveIntensity: 0.9, roughness: 0.08, clearcoat: 1, transparent: true, opacity: 0.86 });
    this.ownedGeometries.push(crystalGeo);
    this.ownedMaterials.push(crystalMat);
    for (const [gx, gz, sc] of [[167, -294, 1.2], [193, -294, 1.2], [180, -180, 1.4]] as const) {
      const crystal = new T.Mesh(crystalGeo, crystalMat);
      crystal.position.set(gx, sc * 2.0, gz);
      crystal.scale.set(sc * 0.7, sc * 1.4, sc * 0.7);
      this.root.add(crystal);
    }
  }

  private discardBatch(batch: Batch): void {
    for (const list of batch.entries.values()) {
      for (let i = 0; i < list.length; i++) list[i].dispose();
    }
    batch.entries.clear();
  }

  private populateChunkLod0(chunk: StreamedChunk): void {
    if (chunk.hasLod0 || chunk.disposed) return;
    const { content, lod0, signGroup, signs, signKeys } = chunk;
    const b0 = new Batch();
    const b1Discard = new Batch();
    const keyOut = { key: '' };
    for (const b of content.buildings) {
      const cols = content.buildingColliders.get(b.id) ?? [];
      renderBuildingMeshes(b, cols, b0, b1Discard, this.buildingMats);
      const sp = computeBuildingSignPlacement(b);
      if (sp) {
        const sign = this.signAtlas.sign(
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
    this.signAtlas.batch(signGroup);
    signGroup.traverse((o) => {
      if (o instanceof T.Mesh) {
        o.castShadow = false;
        o.receiveShadow = false;
      }
    });
    lod0.add(signGroup);
    renderCars(content.cars, b0, b1Discard, this.streetMats, this.damagedParkedCars);
    renderTrafficLights(content.trafficLights, b0, this.streetMats);
    renderRoundabouts(content.roundabouts, b0, b1Discard, this.streetMats);
    renderUrbanProps(content.staticProps, content.plazas, b0, b1Discard, this.streetMats, this.plazaMat);
    renderRecreationZones(content.recreationZones, b0, b1Discard, this.streetMats, this.recreationMats);
    renderLandscapeChunk(content.landscape, b0, b1Discard, this.landscapeMats);
    renderDistrictFlavor(content, b0);
    renderBiomePropsChunk(content.biomeProps, b0, b1Discard, this.biomeMats);
    renderEastQuay(b0, b1Discard, content.centerZ - CHUNK_SIZE / 2, content.centerZ + CHUNK_SIZE / 2);
    this.discardBatch(b1Discard);
    b0.finish(lod0);
    lod0.traverse((o) => {
      o.updateMatrix();
      o.matrixAutoUpdate = false;
    });
    if (this.software) simplifyMaterials(lod0);
    const textures = collectTextures([lod0]);
    for (const tex of textures) if (this.warmedTextures.has(tex)) textures.delete(tex);
    if (textures.size) {
      const existing = this.pendingTextureWarmup.get(chunk.key);
      if (existing) {
        for (const t of textures) existing.add(t);
      } else {
        this.pendingTextureWarmup.set(chunk.key, textures);
      }
    }
    chunk.hasLod0 = true;
  }

  private buildChunk(content: ChunkContent, includeLod0 = true): StreamedChunk {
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
      renderBuildingMeshes(b, cols, b0, b1, this.buildingMats);
      if (includeLod0) {
        const sp = computeBuildingSignPlacement(b);
        if (sp) {
          const sign = this.signAtlas.sign(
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
      this.signAtlas.batch(signGroup);
      signGroup.traverse((o) => {
        if (o instanceof T.Mesh) {
          o.castShadow = false;
          o.receiveShadow = false;
        }
      });
      lod0.add(signGroup);
    }

    // Voitures garées détaillées, feux tricolores, ronds-points, places/fontaines, kiosques, bancs, stades & décors paysagers
    renderCars(content.cars, b0, b1, this.streetMats, this.damagedParkedCars);
    if (includeLod0) renderTrafficLights(content.trafficLights, b0, this.streetMats);
    renderRoundabouts(content.roundabouts, b0, b1, this.streetMats);
    renderUrbanProps(content.staticProps, content.plazas, b0, b1, this.streetMats, this.plazaMat);
    renderRecreationZones(content.recreationZones, b0, b1, this.streetMats, this.recreationMats);
    renderLandscapeChunk(content.landscape, b0, b1, this.landscapeMats);
    if (includeLod0) renderDistrictFlavor(content, b0);
    renderBiomePropsChunk(content.biomeProps, b0, b1, this.biomeMats);
    // Quai pilote de Port-Aigue (tronçon Est) : décor visuel branché par chunk.
    renderEastQuay(b0, b1, content.centerZ - CHUNK_SIZE / 2, content.centerZ + CHUNK_SIZE / 2);

    const biomeMeshes: T.Mesh[] = [];
    if (Math.abs(content.centerX) > CITY_HALF || Math.abs(content.centerZ) > CITY_HALF) {
      const terrainGeo = buildBiomeTerrainChunkGeometry(
        content.centerX,
        content.centerZ,
        CHUNK_SIZE,
        this.mobile ? 24 : 38
      );
      const terrainMesh = new T.Mesh(terrainGeo, this.biomeTerrainMat);
      terrainMesh.position.set(content.centerX, 0, content.centerZ);
      terrainMesh.receiveShadow = true;
      this.root.add(terrainMesh);
      biomeMeshes.push(terrainMesh);

      const waterGeo = buildChunkWaterGeometry(
        content.centerX,
        content.centerZ,
        CHUNK_SIZE,
        this.mobile ? 18 : 26
      );
      if (waterGeo) {
        const waterMesh = new T.Mesh(waterGeo, this.biomeWaterMat);
        waterMesh.position.set(content.centerX, 0, content.centerZ);
        waterMesh.renderOrder = 2;
        this.root.add(waterMesh);
        biomeMeshes.push(waterMesh);
      }
    }

    if (includeLod0) {
      b0.finish(lod0);
    } else {
      this.discardBatch(b0);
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
      this.root.add(barkInst, leafInst);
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
      this.root.add(grassMesh);
    }

    // Lampadaires instanciés
    const lamps: T.InstancedMesh[] = [];
    if (content.lamps.length > 0) {
      const poles = new T.InstancedMesh(this.lampPoleGeo, this.lampPoleMat, content.lamps.length);
      const heads = new T.InstancedMesh(this.lampHeadGeo, this.lampGlowMat, content.lamps.length);
      // Halo lumineux au sol (index 2 de `lamps`, éteint avec la tête si le lampadaire est brisé)
      const halos = new T.InstancedMesh(this.lampHaloGeo, this.lampHaloMat, content.lamps.length);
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
        heads.setMatrixAt(i, this.brokenLampKeys.has(lKey) ? zeroHead : mat4);
        halos.setMatrixAt(i, this.brokenLampKeys.has(lKey) ? zeroHead : mat4);
      }
      poles.instanceMatrix.needsUpdate = true;
      heads.instanceMatrix.needsUpdate = true;
      poles.computeBoundingSphere();
      heads.computeBoundingSphere();
      halos.instanceMatrix.needsUpdate = true;
      halos.computeBoundingSphere();
      this.root.add(poles, heads, halos);
      lamps.push(poles, heads, halos);
    }

    this.root.add(lod0, lod1);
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
    this.chunks.set(content.key, streamed);
    const textures = collectTextures([
      ...(includeLod0 ? [lod0] : []),
      lod1,
      ...trees,
      ...lamps,
      ...biomeMeshes,
      ...(grassMesh ? [grassMesh] : []),
    ]);
    for (const texture of textures) if (this.warmedTextures.has(texture)) textures.delete(texture);
    if (textures.size) this.pendingTextureWarmup.set(content.key, textures);
    // Rendu logiciel : les nouveaux meshes du chunk passent en Lambert.
    if (this.software) {
      if (includeLod0) simplifyMaterials(lod0);
      simplifyMaterials(lod1);
      for (const t of trees) simplifyMaterials(t);
      for (const l of lamps) simplifyMaterials(l);
      if (grassMesh) simplifyMaterials(grassMesh);
      for (const bm of biomeMeshes) simplifyMaterials(bm);
    }
    return streamed;
  }

  private applyRebuildNow(chunk: StreamedChunk): void {
    const { tier, shadowOn, detailWaitUntil, shaderWarmup, hasLod0 } = chunk;
    this.disposeChunk(chunk);
    const fresh = this.buildChunk(chunk.content, hasLod0 || tier === 'detail');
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
  rebuildChunkAt(x: number, z: number): void {
    const key = chunkCoords(x, z).key;
    if (!this.chunks.has(key)) return;
    this.pendingRebuildKeys.add(key);
  }

  /** Prépare au plus une texture par image, puis lance une compilation à la fois. */
  warmChunkAssets(renderer: T.WebGLRenderer, camera: T.Camera, target: T.WebGLRenderTarget): void {
    if (!this.shaderCompileRunning) {
      for (const chunk of this.pendingShaderWarmup) {
        if (this.pendingTextureWarmup.has(chunk.key)) continue;
        this.pendingShaderWarmup.delete(chunk);
        if (!renderer.extensions.has('KHR_parallel_shader_compile')) {
          chunk.shaderWarmup = 'done';
          break;
        }
        chunk.shaderWarmup = 'running';
        this.shaderCompileRunning = true;
        const finish = () => {
          chunk.shaderWarmup = 'done';
          this.shaderCompileRunning = false;
        };
        const previousTarget = renderer.getRenderTarget();
        const previousFace = renderer.getActiveCubeFace();
        const previousLevel = renderer.getActiveMipmapLevel();
        try {
          // Compile les variantes du rendu monde (éclairage et cible HDR), pas celles de l’écran.
          renderer.setRenderTarget(target);
          void renderer.compileAsync(chunk.lod0, camera, this.scene).then(finish, finish);
        } catch {
          finish();
        } finally {
          renderer.setRenderTarget(previousTarget, previousFace, previousLevel);
        }
        return;
      }
    }
    for (const [key, pending] of this.pendingTextureWarmup) {
      for (const texture of pending) {
        pending.delete(texture);
        if (this.warmedTextures.has(texture)) continue;
        if (!pending.size) this.pendingTextureWarmup.delete(key);
        try {
          renderer.initTexture(texture);
          this.warmedTextures.add(texture);
        } catch {
          // Le préchauffage est facultatif : le rendu conserve son chemin normal.
        }
        return;
      }
      this.pendingTextureWarmup.delete(key);
    }
  }

  private disposeChunk(chunk: StreamedChunk): void {
    if (chunk.disposed) return;
    chunk.disposed = true;
    this.pendingRebuildKeys.delete(chunk.key);
    this.signAtlas.releaseChunkSigns(chunk.signKeys);
    this.finishLodFade(chunk);
    this.pendingTextureWarmup.delete(chunk.key);
    this.pendingShaderWarmup.delete(chunk);
    const sharedGeos = new Set(geometries.values());
    const cleanGroup = (g: T.Group) => {
      this.root.remove(g);
      g.traverse((o) => {
        if (o instanceof T.Mesh && !sharedGeos.has(o.geometry)) {
          o.geometry.dispose();
        }
      });
    };
    cleanGroup(chunk.lod0);
    cleanGroup(chunk.lod1);
    for (const m of chunk.trees) {
      this.root.remove(m);
      m.dispose();
    }
    for (const m of chunk.lamps) {
      this.root.remove(m);
      m.dispose();
    }
    for (const m of chunk.biomeMeshes) {
      this.root.remove(m);
      m.geometry.dispose();
    }
    if (chunk.grassMesh) {
      this.root.remove(chunk.grassMesh);
      chunk.grassMesh.dispose();
    }
    this.chunks.delete(chunk.key);
  }

  private finishLodFade(chunk: StreamedChunk): void {
    chunk.lodFade?.effect.dispose();
    chunk.lodFade = undefined;
  }

  private showChunkLod(chunk: StreamedChunk, detail: boolean, shell: boolean, allowFade: boolean): void {
    const target = detail ? 1 : 0;
    if (!allowFade || (!detail && !shell) || !chunk.lod0.children.length || !chunk.lod1.children.length) {
      this.finishLodFade(chunk);
    } else {
      if (!chunk.lodFade && chunk.lod0.visible !== chunk.lod1.visible && chunk.lod0.visible !== detail) {
        const effect = createLodDither(chunk.lod0, chunk.lod1);
        effect.mix.value = chunk.lod0.visible ? 1 : 0;
        chunk.lodFade = { effect, time: this.time };
      }
      const fade = chunk.lodFade;
      if (fade) {
        const step = Math.max(0, this.time - fade.time) / 0.18;
        fade.time = this.time;
        const value = fade.effect.mix.value;
        fade.effect.mix.value = target === 1 ? Math.min(1, value + step) : Math.max(0, value - step);
        if (fade.effect.mix.value !== target) {
          chunk.lod0.visible = true;
          chunk.lod1.visible = true;
          return;
        }
        this.finishLodFade(chunk);
      }
    }
    chunk.lod0.visible = detail;
    chunk.lod1.visible = shell;
  }

  private lodConfig() {
    return (this.mobile ? LOD_SETTINGS_MOBILE : LOD_SETTINGS)[this.quality];
  }

  streamAround(playerPos: Vec3, maxBuildsPerFrame = 2, cameraDir?: { x: number; z: number }, lead?: { x: number; z: number }): void {
    const cfg = this.lodConfig();
    const { cx: pcx, cz: pcz } = chunkCoords(playerPos.x, playerPos.z);
    const leadDistance = lead ? Math.hypot(lead.x, lead.z) : 0;
    const radiusChunks = Math.ceil((cfg.lod1 + 55 + leadDistance) / 100) + 1;
    let built = 0;

    const missing: { content: ChunkContent; dist: number; score: number }[] = [];
    for (let dz = -radiusChunks; dz <= radiusChunks; dz++) {
      for (let dx = -radiusChunks; dx <= radiusChunks; dx++) {
        const key = `${pcx + dx},${pcz + dz}`;
        const content = this.city.chunks.get(key);
        if (!content || this.chunks.has(key)) continue;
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
    const buildBudgetMs = this.quality === 'performance' ? 3 : 4.5;
    const budgetExhausted = () =>
      budgeted && typeof performance !== 'undefined' && performance.now() - budgetStart > buildBudgetMs;

    if (this.pendingRebuildKeys.size > 0) {
      for (const rKey of [...this.pendingRebuildKeys]) {
        if (budgetExhausted()) break;
        this.pendingRebuildKeys.delete(rKey);
        const existing = this.chunks.get(rKey);
        if (existing) {
          this.applyRebuildNow(existing);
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
      this.buildChunk(item.content, includeLod0);
      built++;
    }

    const evictDist = cfg.lod1 + 125;
    for (const chunk of this.chunks.values()) {
      const dist = chunkEdgeDistance(playerPos.x, playerPos.z, chunk.content.centerX, chunk.content.centerZ);
      if (dist > evictDist) {
        this.disposeChunk(chunk);
        continue;
      }
      const previousTier = chunk.tier;
      const tier = chunkTier(dist, previousTier, cfg.lod0, cfg.lod1);
      chunk.tier = tier;
      if (tier === 'detail' && !chunk.hasLod0 && !budgetExhausted()) {
        this.populateChunkLod0(chunk);
      }
      if (chunk.hasLod0 && tier === 'detail') {
        this.signAtlas.touchChunkSigns(chunk.signKeys);
      }
      const canDefer = chunk.hasLod0 && tier === 'detail' && dist > 12 && chunk.lod1.children.length > 0 &&
        !chunk.lodFade && (previousTier !== 'detail' || !chunk.lod0.visible);
      if (canDefer) {
        chunk.detailWaitUntil ??= this.time + 0.25;
        if (chunk.shaderWarmup === undefined && this.time < chunk.detailWaitUntil) {
          chunk.shaderWarmup = 'queued';
          this.pendingShaderWarmup.add(chunk);
        }
      } else {
        chunk.detailWaitUntil = undefined;
      }
      const deferDetail = canDefer && this.time < (chunk.detailWaitUntil ?? 0) &&
        (this.pendingTextureWarmup.has(chunk.key) || chunk.shaderWarmup === 'queued' || chunk.shaderWarmup === 'running');
      if (!deferDetail && chunk.shaderWarmup === 'queued') {
        this.pendingShaderWarmup.delete(chunk);
        chunk.shaderWarmup = tier === 'detail' ? 'done' : undefined;
      }
      const useLod0 = chunk.hasLod0 && tier === 'detail' && !deferDetail;
      const useLod1 = !chunk.hasLod0 || deferDetail || tier === 'shell' || tier === 'far';
      this.showChunkLod(chunk, useLod0, useLod1, this.quality !== 'performance' && dist > 12 && !deferDetail);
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
        this.shadowRefreshPending = true;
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
      // Une enseigne collée à la caméra masque tout l'écran : on l'efface
      // lorsqu'on est sous le porche, et elle n'existe plus au-delà du détail.
      const insideChunkBuilding = chunk.content.buildings.some(
        (b) =>
          b.enterable &&
          Math.abs(playerPos.x - b.x) < b.w / 2 &&
          Math.abs(playerPos.z - b.z) < b.d / 2 &&
          playerPos.y < buildingHeight(b) - 0.1
      );
      const nearSign = chunk.signs.some(
        (s) => Math.hypot(s.x - playerPos.x, s.z - playerPos.z) < 1.5 && Math.abs(s.y - (playerPos.y + 1.6)) < 1.25
      );
      chunk.signGroup.visible = useLod0 && !nearSign && !insideChunkBuilding;
    }

    if (Math.hypot(playerPos.x - this.lastAnchorX, playerPos.z - this.lastAnchorZ) > 3.5) {
      this.lastAnchorX = playerPos.x;
      this.lastAnchorZ = playerPos.z;
      this.placeSun();
      this.shadowRefreshPending = true;
    }
    this.signAtlas.flushUpload();
  }

  private shadowRefreshPending = false;
  private lastCelestialSig = -999;

  consumeShadowRefresh(): boolean {
    const pending = this.shadowRefreshPending;
    this.shadowRefreshPending = false;
    return pending;
  }

  /**
   * Place la lumière clé au-dessus de la dernière ancre, alignée sur la grille de
   * texels de sa shadow map : les bords d'ombre ne grésillent plus aux recalages.
   */
  private placeSun(): void {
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
  private updateCelestial(day: number): void {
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
  private *loadedLamps(): Generator<LampPlacement> {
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
      const count = this.lodConfig().particles;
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
      this.disposeChunk(chunk);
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
  }
}
