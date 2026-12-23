import * as T from 'three';
import type { AerialCallbacks } from './blackworld/aerial-traffic.ts';
import type { BlackowlWorldRenderer, TrafficCallbacks } from './blackworld/chunk-streamer.ts';
import { arenaDressing } from './render/arena-dressing.ts';
import { buildClassicVegetation } from './render/classic-vegetation.ts';
import { ARENAS } from './maps/catalog.ts';
import { seeded } from './math.ts';
import { environmentMaps } from './render/environment-surfaces.ts';
import { skyMaterial, SUN_POSITION } from './render/lighting.ts';
import { environmentDetails } from './render/environment-detail.ts';
import { Batch, geometries, material, sharedBox } from './render/primitives.ts';
import { SignAtlas } from './render/sign-atlas.ts';
import { noiseTexture } from './render/textures.ts';
import { buildScenery } from './scenery.ts';
import type { Box, MapData, Quality, Vec3 } from './types.ts';
import * as ambience from './world/ambience.ts';
import * as objectives from './world/objectives.ts';
import * as props from './world/props.ts';
export { Batch, disposeModel } from './render/primitives.ts';
export { createSoldier } from './render/soldiers.ts';
export type { SoldierVisual } from './render/soldiers.ts';
export { createWeapon } from './render/weapons.ts';

export class World {
  root = new T.Group();
  collision: T.Object3D[] = [];
  objectives: { root: T.Group; ring: T.Mesh; flag: T.Mesh; beam: T.Mesh }[] = [];
  details = new T.Group();
  facadeTexture: T.Texture | null = null;
  relief: T.Texture | null = null;
  textures: T.Texture[] = [];
  water: T.ShaderMaterial | null = null;
  dust: T.Points | null = null;
  time = 0;
  sky: T.ShaderMaterial | null = null;
  sceneryFlags: T.Mesh[] = [];
  signAtlas: SignAtlas | null = null;
  owned: T.Material[] = [];
  private ownedGeometries: T.BufferGeometry[] = [];
  barrelMeshes = new Map<string, T.Group>();
  wallMats = new Map<number, T.MeshStandardMaterial>();
  containerMats = new Map<number, T.MeshStandardMaterial>();
  openWorld: BlackowlWorldRenderer | null = null;
  private openWorldPromise: Promise<BlackowlWorldRenderer> | null = null;
  private disposed = false;
  private sharedGeometrySet = new Set<T.BufferGeometry>();
  private prevFog: T.Fog | T.FogExp2 | null = null;
  private prevBackground: T.Color | T.Texture | T.CubeTexture | null = null;

  constructor(readonly scene: T.Scene, readonly map: MapData, readonly mobile = false, readonly software = false) {
    this.prevFog = scene.fog;
    this.prevBackground = scene.background;
    if (map.id === 'blackowl') {
      this.buildMenuBackdrop();
      scene.add(this.root);
      return;
    }
    this.build();
    scene.add(this.root);
  }

  /** Décor léger de menu pour Blackowl (zéro génération ville, chunks ou textures 512² au démarrage). */
  private buildMenuBackdrop() {
    this.scene.fog = new T.FogExp2(0x7c9094, 0.0028);
    this.scene.background = new T.Color(0x7c9094);
    const skyMat = skyMaterial(true);
    skyMat.uniforms.top.value.setHex(0x2f5475);
    skyMat.uniforms.bottom.value.setHex(0xc9c2b2);
    this.sky = skyMat;
    this.owned.push(skyMat);
    const skyGeo = new T.SphereGeometry(this.mobile ? 370 : 540, 20, 12);
    this.ownedGeometries.push(skyGeo);
    const sky = new T.Mesh(skyGeo, skyMat);
    sky.position.y = -12;
    this.root.add(sky);
    const hemi = new T.HemisphereLight(0xc8e0e6, 0x4b5349, 1.7);
    this.root.add(hemi);
    const sun = new T.DirectionalLight(0xffdeb0, 3.4);
    sun.position.copy(SUN_POSITION);
    this.root.add(sun);
  }

  /** Instancie paresseusement et coopérativement le monde ouvert Blackowl uniquement à l'entrée en session. */
  async initOpenWorld(onStage?: (label: string, fraction: number) => void): Promise<BlackowlWorldRenderer> {
    if (this.openWorld) return this.openWorld;
    if (this.openWorldPromise) return this.openWorldPromise;
    this.openWorldPromise = (async () => {
      const [{ buildBlackowlCityAsync }, { BlackowlWorldRenderer }] = await Promise.all([
        import('./blackworld/city-generator.ts'),
        import('./blackworld/chunk-streamer.ts'),
      ]);
      const city = await buildBlackowlCityAsync(onStage);
      this.map.props = city.map.props;
      this.map.groundHeight = city.map.groundHeight;
      this.map.spawns = city.map.spawns;
      this.map.objectives = city.map.objectives;
      const renderer = await BlackowlWorldRenderer.createAsync(this.scene, city, this.mobile, this.software, onStage);
      if (this.disposed) {
        renderer.dispose();
        throw new Error('World disposed during Blackowl initialization');
      }
      this.disposeMenuBackdrop();
      this.openWorld = renderer;
      this.root = renderer.root;
      return renderer;
    })();
    try {
      return await this.openWorldPromise;
    } finally {
      this.openWorldPromise = null;
    }
  }

  private disposeMenuBackdrop() {
    this.scene.remove(this.root);
    for (const g of this.ownedGeometries) g.dispose();
    this.ownedGeometries.length = 0;
    for (const m of this.owned) m.dispose();
    this.owned.length = 0;
    this.sky = null;
    this.root.clear();
  }

  build() {
    const id = this.map.id, harbor = id === 'harbor', forest = id === 'forest', foundry = id === 'foundry', theme = ARENAS[id], rand = seeded(harbor ? 450 : forest ? 619 : foundry ? 743 : 873), b = new Batch(), detail = new Batch();
    this.scene.fog = new T.FogExp2(theme.fog, forest ? .0072 : harbor ? .0058 : foundry ? .0055 : .0048);
    this.scene.background = new T.Color(theme.fog);
    const concrete = noiseTexture('concrete', 13), metal = noiseTexture('metal', 71), sand = noiseTexture('sand', 24);
    this.facadeTexture = concrete;
    const groundMaps = environmentMaps(harbor || foundry ? 'asphalt' : 'sand');
    this.textures.push(concrete, metal, sand, groundMaps.normal, groundMaps.roughness);
    const height = new Uint8Array(256 * 256 * 4), grain = seeded(319); for (let y = 0; y < 256; y++) for (let x = 0; x < 256; x++) { const i = (y * 256 + x) * 4, value = x % 64 < 2 || y % 128 < 2 ? 80 : 168 + Math.round(grain() * 35); height[i] = height[i + 1] = height[i + 2] = value; height[i + 3] = 255; } this.relief = new T.DataTexture(height, 256, 256); this.relief.wrapS = this.relief.wrapT = T.RepeatWrapping; this.relief.generateMipmaps = true; this.relief.magFilter = T.LinearFilter; this.relief.minFilter = T.LinearMipmapLinearFilter; this.relief.anisotropy = 8; this.relief.needsUpdate = true; this.textures.push(this.relief);
    const groundMat = new T.MeshStandardMaterial({ map: harbor || foundry ? concrete : sand, color: theme.ground, normalMap: groundMaps.normal, normalScale: new T.Vector2(.54, .54), roughnessMap: groundMaps.roughness, roughness: harbor ? .78 : foundry ? .86 : forest ? .96 : 1, metalness: harbor ? .14 : foundry ? .08 : 0 }); this.owned.push(groundMat);
    const groundGeo = new T.PlaneGeometry(Math.max(340, this.map.width + 150), Math.max(300, this.map.depth + 140));
    const groundUv = groundGeo.attributes.uv;
    for (let i = 0; i < groundUv.count; i++) groundUv.setXY(i, groundUv.getX(i) * 48, groundUv.getY(i) * 40);
    const ground = new T.Mesh(groundGeo, groundMat); ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true; this.root.add(ground);
    const skyMat = skyMaterial(harbor); skyMat.uniforms.top.value.setHex(theme.top); skyMat.uniforms.bottom.value.setHex(theme.horizon); this.sky = skyMat; this.owned.push(skyMat); const sky = new T.Mesh(new T.SphereGeometry(520, 28, 16), skyMat); sky.position.y = -5; this.root.add(sky);
    const hemiSky = forest ? 0xb8d9c4 : foundry ? 0xe0bca0 : harbor ? 0xc2dce2 : 0xc9d9df;
    const hemiGround = forest ? 0x3a4a33 : foundry ? 0x4f3b30 : harbor ? 0x455043 : 0x756349;
    const hemi = new T.HemisphereLight(hemiSky, hemiGround, forest ? 1.75 : foundry ? 1.58 : 1.65); this.root.add(hemi);
    const sun = new T.DirectionalLight(theme.sun, forest ? 2.9 : harbor ? 3.45 : foundry ? 3.85 : 4.3); sun.position.copy(SUN_POSITION).multiplyScalar(1.35); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); Object.assign(sun.shadow.camera, { left: -this.map.width * .52, right: this.map.width * .52, top: this.map.depth * .52, bottom: -this.map.depth * .52, near: 1, far: 280 }); sun.shadow.normalBias = .024; sun.shadow.bias = -.0002; this.root.add(sun);
    // BL-42 : clone le matériau route avant d'y poser les cartes PBR (ne mute jamais le cache `material()`).
    const road = material(harbor ? 0x303b3e : forest ? 0x4f5646 : foundry ? 0x46403c : 0x675f51, .1, .87).clone(); this.owned.push(road);
    const paint = material(0xbbad75, .05, .85), dark = material(0x29332f, .2, .9), concreteMat = material(harbor ? 0x7a827d : forest ? 0x6c7566 : foundry ? 0x786d64 : 0xa1957f, .05, .95);
    const asphalt = environmentMaps('asphalt'); road.map = asphalt.color; road.normalMap = asphalt.normal; road.normalScale.setScalar(.44); road.roughnessMap = asphalt.roughness;
    b.box(this.map.width - 2, .017, 12, 0, .014, 0, road, 0, 0, true); b.box(11, .017, this.map.depth - 2, 0, .015, 0, road, 0, 0, true);
    for (let x = -this.map.width / 2 + 4; x < this.map.width / 2; x += 7) { b.box(3, .018, .13, x, .038, -5, paint); b.box(3, .018, .13, x, .038, 5, paint); } for (let z = -this.map.depth / 2 + 5; z < this.map.depth / 2 - 1; z += 7) { b.box(.13, .019, 3, -4.5, .04, z, paint); b.box(.13, .019, 3, 4.5, .04, z, paint); }
    for (let i = 0; i < 8; i++) { b.box(4, .02, .45, -.2, .04, 36 + i * .8, paint); b.box(4, .02, .45, .2, .04, -36 - i * .8, paint); }
    for (const p of this.map.props) this.prop(p, b, metal, concreteMat, detail, paint);
    for (const side of [-1, 1]) {
      b.box(this.map.width + 2, .45, .55, 0, .225, side * (this.map.depth / 2 + .8), concreteMat); b.box(.55, .45, this.map.depth + 2, side * (this.map.width / 2 + .8), .225, 0, concreteMat);
      for (let x = -this.map.width / 2; x <= this.map.width / 2; x += 6.5) { b.cylinder(.047, 3.5, x, 1.75, side * (this.map.depth / 2 + .8), dark); for (let y = .6; y <= 3.3; y += .65) b.box(6.5, .018, .018, x + 3.25, y, side * (this.map.depth / 2 + .8), dark); }
      for (let z = -this.map.depth / 2; z <= this.map.depth / 2; z += 6.5) { b.cylinder(.045, 3.5, side * (this.map.width / 2 + .8), 1.75, z, dark); for (let y = .6; y <= 3.3; y += .65) b.box(.02, .018, 6.5, side * (this.map.width / 2 + .8), y, z + 3.25, dark); }
    }
    for (const side of [-1, 1]) for (let x = -this.map.width / 2; x < this.map.width / 2; x += 1.6) { b.box(.012, 3.4, .012, x, 1.7, side * (this.map.depth / 2 + .85), dark, 0, .2); b.box(.012, 3.4, .012, x + .7, 1.7, side * (this.map.depth / 2 + .85), dark, 0, -.2); }
    const lampMat = new T.MeshStandardMaterial({ color: 0xffdcad, emissive: 0xffc785, emissiveIntensity: 3.4 }); this.owned.push(lampMat);
    for (const [x, z] of [[-38, 6], [38, -6], [-12, -24], [12, 24], [-60, -6], [60, 6]] as const) { b.cylinder(.095, 7, x, 3.5, z, dark); b.cylinder(.16, .55, x, .275, z, concreteMat); b.box(1.3, .1, .16, x + .45, 6.85, z, dark); b.box(.7, .065, .22, x + .8, 6.78, z, lampMat); }
    for (let i = 0; i < 75; i++) { const x = (rand() - .5) * (this.map.width - 24), z = (rand() - .5) * (this.map.depth - 24); const r = rand() * .55 + .09; b.box(r, .014, r * .7, x, .033, z, material(i % 2 ? 0x726f60 : 0x414943)); }
    for (let x = -55; x < 55; x += 12) { b.box(1.8, .09, .65, x, .07, 48, concreteMat); for (let j = 0; j < 8; j++) b.box(.1, .017, .5, x - .7 + j * .2, .124, 48, dark); }
    if (harbor) {
      this.ocean(); for (const [x, z] of [[-106, -38], [106, 46], [-56, 94]] as const) this.crane(x, z, b);
      for (let i = 0; i < 7; i++) { const x = -105 + i * 34, z = -108 - rand() * 24, h = 20 + rand() * 26; b.box(16, h, 12, x, h / 2, z, material(0x626d71)); for (let j = 0; j < 5; j++) b.box(.6, h * .65, .7, x - 5 + j * 2.4, h * .53, z - 6.1, material(0x8d9996)); }
      const puddleMat = new T.MeshPhysicalMaterial({ color: 0x687d7d, metalness: 0, roughness: .08, clearcoat: 1, clearcoatRoughness: .06, ior: 1.33, transparent: true, opacity: .58 }); this.owned.push(puddleMat);
      for (let i = 0; i < 18; i++) { const g = new T.CircleGeometry(1, 20); g.rotateX(-Math.PI / 2); g.scale(rand() * 4.5 + 1.2, 1, rand() * 2.1 + .7); g.translate((rand() - .5) * (this.map.width - 30), .024, (rand() - .5) * (this.map.depth - 28)); b.add(g, puddleMat); }
      for (let i = 0; i < 12; i++) { const h = 3.4 + Math.floor(rand() * 3) * 3.4; const x = 106 + rand() * 18, z = -46 + i * 8; b.box(12, h, 4, x, h / 2, z, material([0x455c61, 0x5d6250, 0x855642][i % 3], .4, .7)); for (let q = 0; q < 14; q++) b.box(.05, h, .11, x - 5.5 + q * .8, h / 2, z + 2, material(0x314747)); }
    } else if (id === 'outpost') {
      for (let i = 0; i < 26; i++) { const a = i / 26 * Math.PI * 2, r = 128 + rand() * 34, h = 24 + rand() * 46; const geo = new T.ConeGeometry(24 + rand() * 20, h, 5); geo.rotateY(rand() * 5); geo.translate(Math.cos(a) * r, h / 2 - 3, Math.sin(a) * r); b.add(geo, material([0x817766, 0x8c816a, 0x736e60][i % 3], 0, 1)); }
      this.radar(-108, -38, b); this.radar(108, 38, b);
      const helipad = new T.Mesh(new T.RingGeometry(5.8, 6.1, 48), paint); helipad.rotation.x = -Math.PI / 2; helipad.position.set(-24, .045, -40); this.root.add(helipad); b.box(.3, .018, 4, -25, .05, -40, paint); b.box(.3, .018, 4, -23, .05, -40, paint); b.box(2, .018, .3, -24, .05, -40, paint);
    }
    for (let i = 0; i < 8; i++) { const x = -52 + i * 15, z = i % 2 ? -48 : 48; b.cylinder(.23, 1.1, x, .55, z, material(0x837944)); b.box(.4, .14, .4, x, .85, z, paint); }
    arenaDressing(this.map, b, detail);
    environmentDetails(this.map, b, detail);
    const scenery = buildScenery(this.map, b, detail, this.root); this.owned.push(...scenery.owned); this.textures.push(...scenery.textures); this.sceneryFlags = scenery.flags;
    const veg = buildClassicVegetation(this.map, this.root, this.details, this.mobile); this.owned.push(...veg.owned);
    b.finish(this.root); detail.finish(this.details); this.details.name = 'architectural-details'; this.root.add(this.details);
    for (const p of this.map.props) { if (p.solid === false) continue; const proxy = new T.Mesh(sharedBox(), new T.MeshBasicMaterial({ visible: false })); proxy.position.set(p.x, (p.y ?? 0) + p.h / 2, p.z); proxy.scale.set(p.w, p.h, p.d); this.collision.push(proxy); }
    this.atmosphere(rand, harbor);
    for (let i = 0; i < 3; i++) this.objective(this.map.objectives[i].x, this.map.objectives[i].z, String.fromCharCode(65 + i));
    this.signAtlas?.batch(this.root);
    this.root.updateMatrixWorld(true);
    // BL-44 : gèle les matrices des meshes statiques du monde classique après construction.
    const dynamicObjSet = new Set<T.Object3D>();
    for (const o of this.objectives) dynamicObjSet.add(o.root);
    for (const f of this.sceneryFlags) dynamicObjSet.add(f);
    for (const m of this.barrelMeshes.values()) dynamicObjSet.add(m);
    if (this.dust) dynamicObjSet.add(this.dust);
    this.root.traverse((o) => {
      if (dynamicObjSet.has(o) || (o.parent && dynamicObjSet.has(o.parent))) return;
      if (o instanceof T.Mesh || o instanceof T.InstancedMesh) {
        o.matrixAutoUpdate = false;
      }
    });
  }
  prop(...args: Parameters<typeof props.prop>): ReturnType<typeof props.prop> { return props.prop.apply(this, args); }
  sign(...args: Parameters<typeof props.sign>): ReturnType<typeof props.sign> { return props.sign.apply(this, args); }
  crane(...args: Parameters<typeof ambience.crane>): ReturnType<typeof ambience.crane> { return ambience.crane.apply(this, args); }
  radar(...args: Parameters<typeof ambience.radar>): ReturnType<typeof ambience.radar> { return ambience.radar.apply(this, args); }
  ocean(...args: Parameters<typeof ambience.ocean>): ReturnType<typeof ambience.ocean> { return ambience.ocean.apply(this, args); }
  atmosphere(...args: Parameters<typeof ambience.atmosphere>): ReturnType<typeof ambience.atmosphere> { return ambience.atmosphere.apply(this, args); }
  objective(...args: Parameters<typeof objectives.objective>): ReturnType<typeof objectives.objective> { return objectives.objective.apply(this, args); }
  dynamicCollisionBoxes(): Box[] { return this.openWorld?.dynamicColliders() ?? []; }
  update(dt: number, playerPos?: Vec3, aerialCallbacks?: AerialCallbacks, trafficCallbacks?: TrafficCallbacks, cameraDir?: { x: number; z: number }) { if (this.openWorld) { this.openWorld.update(dt, playerPos, aerialCallbacks, trafficCallbacks, cameraDir); return; } return objectives.update.call(this, dt); }
  setObjectivesVisible(...args: Parameters<typeof objectives.setObjectivesVisible>): ReturnType<typeof objectives.setObjectivesVisible> { if (this.openWorld) return; return objectives.setObjectivesVisible.apply(this, args); }
  setQuality(quality: Quality) { if (this.openWorld) { this.openWorld.setQuality(quality); return; } return objectives.setQuality.call(this, quality); }
  setObjective(...args: Parameters<typeof objectives.setObjective>): ReturnType<typeof objectives.setObjective> { if (this.openWorld) return; return objectives.setObjective.apply(this, args); }
  dispose() {
    this.disposed = true;
    if (this.openWorld) { this.openWorld.dispose(); this.openWorld = null; return; }
    this.disposeMenuBackdrop();
    this.scene.remove(this.root);
    const shared = this.sharedGeometrySet;
    shared.clear();
    for (const g of geometries.values()) shared.add(g);
    this.root.traverse((o) => {
      if (o instanceof T.DirectionalLight) o.shadow.dispose();
      if ((o instanceof T.Mesh || o instanceof T.Points) && !shared.has(o.geometry)) o.geometry.dispose();
    });
    this.relief?.dispose();
    this.relief = null;
    this.facadeTexture = null;
    // BL-20 : libère les textures non partagées créées pour le monde classique et l'atlas d'enseignes.
    this.signAtlas?.dispose();
    this.signAtlas = null;
    for (const tex of this.textures) {
      try {
        tex.dispose();
      } catch {
        // Ignore une texture déjà libérée.
      }
    }
    this.textures = [];
    for (const m of this.owned) m.dispose();
    this.owned = [];
    for (const g of this.ownedGeometries) g.dispose();
    this.ownedGeometries = [];
    for (const p of this.collision) (p as T.Mesh).material instanceof T.Material && ((p as T.Mesh).material as T.Material).dispose();
    this.collision = [];
    this.barrelMeshes.clear();
    // Restaure fog / background précédents.
    this.scene.fog = this.prevFog;
    this.scene.background = this.prevBackground;
  }
}
