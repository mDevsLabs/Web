import type { Career } from '../lib/game/career.js';
import type { Collection } from '../lib/game/shop-catalog.js';
import type { KeyBindings } from './keybindings.ts';
import type { ProgressBook } from './progression.ts';
import type { BlackWorldDifficulty } from './blackworld/difficulty.ts';
export type ClassicMode = 'tdm' | 'domination' | 'hardpoint' | 'survival';
export type Mode = 'blackworld' | ClassicMode;
export type ClassicMapId = 'harbor' | 'outpost' | 'forest' | 'foundry';
export type MapId = ClassicMapId | 'blackowl';
export type Difficulty = 'recruit' | 'regular' | 'veteran';
export type Quality = 'performance' | 'balanced' | 'ultra';
export type QualitySetting = 'auto' | Quality;
export type FireMode = 'auto' | 'burst' | 'semi';
export type Team = 0 | 1;
export type DistrictId =
  | 'owl'
  | 'sylva'
  | 'givremur'
  | 'braise'
  | 'port_aigue'
  | 'apex_chantier'
  | 'foret_est'
  | 'montagnes_ouest'
  | 'lac_nord'
  | 'zoo_sud';
export type BuildingArchetype =
  | 'shop'
  | 'armory'
  | 'fashion_shop'
  | 'tech_store'
  | 'bakery_cafe'
  | 'restaurant'
  | 'pharmacy'
  | 'clinic'
  | 'gas_station'
  | 'cinema'
  | 'arcade_club'
  | 'museum_library'
  | 'library'
  | 'town_hall'
  | 'supermarket'
  | 'auto_garage'
  | 'hotel'
  | 'residential'
  | 'office'
  | 'construction'
  | 'hq_tower'
  | 'bank_bw'
  | 'police_hq'
  | 'fire_station'
  | 'metro_station'
  | 'greenhouse'
  | 'cryo_lab'
  | 'foundry_forge'
  | 'warehouse'
  | 'skyscraper'
  | 'player_house'
  | 'ranger_station'
  | 'mountain_chalet'
  | 'lake_boathouse'
  | 'zoo_pavilion'
  | 'observation_tower';
export type ClassicBuildingStyle =
  | 'warehouse'
  | 'tower'
  | 'bunker'
  | 'hangar'
  | 'cabin'
  | 'forge'
  | 'depot';
export type Vec2 = { x: number; z: number };
export type Vec3 = Vec2 & { y: number };
export type Box = { x: number; z: number; w: number; d: number; h: number; y?: number; kind?: string; solid?:boolean; rotY?: number; obb?: boolean; passBullets?: boolean; topWalkable?: boolean; noVault?: boolean; dynamic?: boolean; glassId?: string; barrelId?: string };
export type Prop = Box & { kind: string; color?: number; label?: string; enterable?:boolean; collisionOnly?:boolean; district?: DistrictId; archetype?: BuildingArchetype; buildingId?: string; style?: ClassicBuildingStyle; destructible?: boolean; hp?: number };
export type Objective = Vec2 & { id: string; owner: Team | -1; progress: number; contested: boolean };
export interface MapData {
  id: MapId; name: string; subtitle: string; width: number; depth: number;
  props: Prop[]; spawns: [Vec2[], Vec2[]]; objectives: Vec2[];
  groundHeight?: (x: number, z: number, feetY?: number) => number;
}
export interface WeaponSpec {
  id: string; name: string; class: string; caliber?: string; description: string;
  damage: number; headMultiplier: number; fireInterval: number; mag: number; reserve: number;
  reload: number; spread: number; recoil: number; range: number; automatic: boolean;
  fireModes?: readonly FireMode[]; burstCount?: number; melee?: boolean; explosive?: boolean; splashRadius?: number;
  color: number; mobility: number; zoom: number; pellets?:number;model?:string;
}
export interface Settings {
  avatarUrl?:string;renderResolution?:import('./graphics-policy.ts').RenderResolution;renderHeight?:number;gtaoQuality?:'half'|'full';graphicsVersion?:2;batterySaver?:boolean;autoClimb?:boolean;autoReload?:boolean;adsSensitivity?:number;reticleScale?:number;joystickDeadzone?:number;motionLevel?:'full'|'reduced'|'off';hitFeedback?:'both'|'visual'|'audio'|'none';hitmarkerEnabled?:boolean;quality: QualitySetting; adaptive: boolean; sensitivity: number; volume: number;
  fov: number; invertY: boolean; showFPS: boolean; crosshair: string; callsign: string;
  touchSensitivity:number;autoSprint:boolean;cameraShake:boolean;bindings?:KeyBindings;reticleStyle?:'dot'|'cross'|'circle';adsZoom?:number;touchScale?:number;leftHanded?:boolean;mobileAutoFire?:boolean;mobileAimAssist?:boolean;touchOpacity?:number;toggleAim?:boolean;hitmarkerSound?:boolean;screenEffects?:boolean;reduceMotion?:boolean;grenadePower?:number;vibration?:boolean;
  phoneTheme?:'dark'|'light';showHomeRoute?:boolean;
}
export interface MatchConfig { mode: Mode; map: MapId; difficulty: Difficulty; bots: number; allies?:number;enemies?:number; weapon: string; duration: number; }
export interface QuestBook { entries: Record<string, { progress: number; claimed: boolean }>; activeDays: Record<string, string[]>; pinnedKey?: string }
export interface AchievementEntry { unlockedAt: number; claimed: boolean }
export interface BankTransactionEntry { label: string; delta: number; at: number }
export interface BlackWorldSave {
  lastPosition?: Vec3; lastDistrict: DistrictId; difficulty: BlackWorldDifficulty;
  discoveredDistricts: DistrictId[]; visitedBuildings: string[]; dialoguesCompleted: number; shootoutsWon: number; eventsWon: number;
  reputation: Record<DistrictId, number>; playSeconds: number; completedMissions: string[]; completedSideMissions: string[];
  missionGrades: Record<string, 'bronze' | 'silver' | 'gold'>; contractsCompleted: number; aircraftDowned: number; npcMemory: Record<string, number>;
  /** Chapitres dont la prime a déjà été versée (une seule fois par chapitre). */
  claimedChapters?: string[];
  nightSeconds: number; safehouseVisits: number; greenhouseHarvests: number; arcadeBestMs: number; viewpoints: string[]; codexDistricts: DistrictId[];
  houseLights?: Record<string, boolean>;
  garageDoorOpen?: boolean;
  personalVehicle?: string;
  garageSlots?: [string | null, string | null];
  vehicleColors?: Record<string, number>;
  mailboxClaimed?: string[];
  bankHistory?: BankTransactionEntry[];
  passMonth?: string;
  passClaimedTiers?: number[];
  passSpent?: number;
  activeBoosts?: { id: string; kind: string; label: string; value: number; expiresAt: number }[];
  lastSafeClaimDay?: string;
  deliveriesCompleted?: number;
  perfectDeliveries?: number;
  logisticsEarningsBw?: number;
}
export interface Profile {
  xp: number; kills: number; deaths: number; wins: number; matches: number;
  career?:Career;bestWave: number; bestStreak: number; weapon: string; weaponProgress?:ProgressBook;collection?:Collection;guideStep?:number;guideComplete?:boolean;
  bwBonus?: number; quests?: QuestBook; achievements?: Record<string, AchievementEntry>; blackworld?: BlackWorldSave;
}
export interface MatchResult {stats?:import('./match-stats.ts').MatchStats;shots?:number;hits?:number;bestStreak?:number;map?:MapId;teamScore?:[number,number];roster?:{id:number;name:string;team:Team;player:boolean;kills:number;deaths:number;assists:number}[]; mode: Mode; victory: boolean; draw?: boolean; kills: number; deaths: number; assists: number; accuracy: number; score: number; wave: number; duration: number; xp: number; weaponXP?:Record<string,number>; }
export const WEAPONS: WeaponSpec[] = [
  {id:'ar',name:'M4 SENTINEL',class:'FUSIL D’ASSAUT',caliber:'5.56 × 45 MM',description:'Polyvalence et précision. Votre allié dans toutes les situations.',damage:26,headMultiplier:1.85,fireInterval:.105,mag:30,reserve:180,reload:2.1,spread:.008,recoil:.016,range:65,automatic:true,fireModes:['auto','burst','semi'],burstCount:3,color:0x343d3d,mobility:1,zoom:58},
  {id:'smg',name:'VX-9 PHANTOM',class:'PISTOLET-MITRAILLEUR',caliber:'9 × 19 MM',description:'Cadence élevée. Dominez les couloirs et les combats rapprochés.',damage:20,headMultiplier:1.65,fireInterval:.072,mag:40,reserve:240,reload:1.65,spread:.013,recoil:.011,range:35,automatic:true,fireModes:['auto','semi'],color:0x262b2d,mobility:1.12,zoom:64},
  {id:'dmr',name:'SR-25 REVENANT',class:'FUSIL DE PRÉCISION',caliber:'7.62 × 51 MM',description:'Tir semi-automatique. Chaque balle compte, chaque angle aussi.',damage:56,headMultiplier:2.1,fireInterval:.37,mag:12,reserve:84,reload:2.65,spread:.003,recoil:.038,range:100,automatic:false,fireModes:['semi'],color:0x4f5441,mobility:.9,zoom:28},
  {id:'pistol',name:'P-12 WARDEN',class:'PISTOLET DE POING',caliber:'9 × 19 MM',description:'Compact, mobile et précis. Un pistolet semi-automatique pour les engagements rapides.',damage:30,headMultiplier:1.8,fireInterval:.19,mag:15,reserve:90,reload:1.35,spread:.007,recoil:.018,range:30,automatic:false,fireModes:['semi'],color:0x38414a,mobility:1.18,zoom:66},
  {id:'shotgun',name:'SG-8 BREACHER',class:'FUSIL À POMPE',caliber:'CAL. 12',description:'Six plombs par cartouche. Puissant de près, exigeant à distance.',damage:17,headMultiplier:1.4,fireInterval:.82,mag:8,reserve:48,reload:2.8,spread:.014,recoil:.044,range:22,automatic:false,fireModes:['semi'],color:0x665648,mobility:.96,zoom:67,pellets:6},
  {id:'lmg',name:'LM-60 BASTION',class:'MITRAILLEUSE LÉGÈRE',caliber:'5.56 × 45 MM',description:'Un chargeur de soutien de 60 cartouches. Contrôlez les angles au prix de votre mobilité.',damage:25,headMultiplier:1.7,fireInterval:.12,mag:60,reserve:240,reload:3.8,spread:.012,recoil:.025,range:65,automatic:true,fireModes:['auto'],color:0x465550,mobility:.79,zoom:60},
  {id:'carbine',name:'CR-9 AURORA',class:'CARABINE',caliber:'5.56 × 45 MM',description:'Carabine légère à châssis squelette. Précise en mouvement, chargeur court.',damage:29,headMultiplier:1.7,fireInterval:.145,mag:24,reserve:144,reload:1.85,spread:.006,recoil:.014,range:58,automatic:true,fireModes:['auto','burst','semi'],burstCount:3,color:0x676452,mobility:1.06,zoom:61},
  {id:'marksman',name:'S-96 HORIZON',class:'FUSIL LONGUE PORTÉE',caliber:'7.62 × 51 MM',description:'Fusil de précision à verrou. Cinq tirs puissants, une cadence exigeante.',damage:85,headMultiplier:1.8,fireInterval:1.15,mag:5,reserve:35,reload:3.1,spread:.0015,recoil:.05,range:130,automatic:false,fireModes:['semi'],color:0x626d58,mobility:.84,zoom:20},
  {id:'burst',name:'FA-X7 VORTEX',class:'FUSIL BULLPUP',caliber:'5.56 × 45 MM',description:'Architecture bullpup tirant par rafales rapides de 3 balles haute vélocité.',damage:28,headMultiplier:1.9,fireInterval:.34,mag:33,reserve:198,reload:2,spread:.0045,recoil:.012,range:72,automatic:false,fireModes:['burst','semi'],burstCount:3,color:0x3b4942,mobility:1.03,zoom:56},
  {id:'pdw',name:'PDW-57 KESTREL',class:'PM COMPACT',caliber:'5.7 × 28 MM',description:'Chargeur supérieur 50 coups et cadence très rapide en combat urbain.',damage:19,headMultiplier:1.75,fireInterval:.064,mag:50,reserve:250,reload:2.25,spread:.0105,recoil:.009,range:40,automatic:true,fireModes:['auto','burst','semi'],burstCount:3,color:0x2d353a,mobility:1.15,zoom:62},
  {id:'revolver',name:'MAG-44 CONDOR',class:'REVOLVER LOURD',caliber:'.44 MAGNUM',description:'Barillet 6 coups gros calibre à fort pouvoir d’arrêt et pénétration.',damage:64,headMultiplier:2.2,fireInterval:.44,mag:6,reserve:42,reload:2.2,spread:.004,recoil:.048,range:52,automatic:false,fireModes:['semi'],color:0x5c646b,mobility:1.12,zoom:65},
  {id:'launcher',name:'MGL-40 PYRO',class:'LANCE-GRENADES',caliber:'40 MM HE',description:'Tambour tactique 6 coups à trajectoire balistique courbe et souffle explosif.',damage:118,headMultiplier:1.1,fireInterval:.85,mag:6,reserve:18,reload:3.4,spread:.005,recoil:.052,range:70,automatic:false,fireModes:['semi'],explosive:true,splashRadius:5.2,color:0x544a3b,mobility:.88,zoom:60},
  {id:'knife',name:'LAME-09 SPECTRE',class:'ARME DE MÊLÉE',caliber:'ACIER CARBONE',description:'Couteau tactique silencieux : mobilité maximale et frappes de mêlée rapides.',damage:78,headMultiplier:1.35,fireInterval:.46,mag:1,reserve:0,reload:.1,spread:0,recoil:.01,range:2.7,automatic:false,melee:true,fireModes:['semi'],color:0x293236,mobility:1.28,zoom:72}
];
export const MODES: Record<Mode,{name:string;short:string;description:string;target:number}> = {
  blackworld:{name:'BLACKWORLD',short:'MONDE OUVERT',description:'Explorez la métropole Blackowl à travers 6 quartiers, relevez des contrats dans les bâtiments et échangez avec les citoyens.',target:0},
  tdm:{name:'MATCH À MORT',short:'ÉLIMINATION',description:'Deux escouades. Une seule issue. Première équipe à 40 éliminations.',target:40},
  domination:{name:'DOMINATION',short:'CONTRÔLE',description:'Capturez A, B et C. Tenez le terrain. Première équipe à 200 points.',target:200},
  hardpoint:{name:'POINT STRATÉGIQUE',short:'ROTATION',description:'Un point actif change toutes les 40 secondes. Contrôlez-le pour atteindre 150 points.',target:150},
  survival:{name:'SURVIE',short:'DERNIER REMPART',description:'Affrontez des vagues de plus en plus intenses. Aucun renfort.',target:0}
};
export const DEFAULT_SETTINGS:Settings={graphicsVersion:2,renderResolution:'auto',gtaoQuality:'half',batterySaver:false,autoClimb:true,autoReload:true,adsSensitivity:1,reticleScale:1,joystickDeadzone:.09,motionLevel:'full',hitFeedback:'both',hitmarkerEnabled:true,quality:'auto',adaptive:false,sensitivity:1,volume:.6,fov:84,invertY:false,showFPS:true,crosshair:'#d0e693',callsign:'MATHIAS',touchSensitivity:1,autoSprint:true,cameraShake:true,reticleStyle:'dot',adsZoom:1,touchScale:1,leftHanded:false,mobileAutoFire:true,mobileAimAssist:true,touchOpacity:.8,toggleAim:false,hitmarkerSound:true,screenEffects:true,reduceMotion:false,grenadePower:1,vibration:true,phoneTheme:'light',showHomeRoute:true};
export const DEFAULT_PROFILE:Profile={xp:0,kills:0,deaths:0,wins:0,matches:0,bestWave:0,bestStreak:0,weapon:'ar'};
export const rankFor=(xp:number)=>({level:Math.floor(xp/1200)+1,name:xp>=12000?'VÉTÉRAN':xp>=6000?'SERGENT':xp>=2400?'CAPORAL':'RECRUE',progress:(xp%1200)/1200});
export const weaponById=(id:string)=>WEAPONS.find(w=>w.id===id)??WEAPONS[0];
