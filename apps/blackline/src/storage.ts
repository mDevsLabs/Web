import { normalizeCareer,recordWeeklyMatch } from '../lib/game/career.js';
import { integer,normalizeCollection,ownedVehicles,ownsVehicle,ownsWeapon } from '../lib/game/shop-catalog.js';
import { normalizeBlackWorldDifficulty } from './blackworld/difficulty.ts';
import { HOUSE_ROOMS } from './blackworld/player-house-layout.ts';
import { DEFAULT_PERSONAL_VEHICLE, normalizeGarageSlots } from './blackworld/vehicle-catalog.ts';
import type { BankTransactionEntry } from './types.ts';
import { normalizeProgress } from './progression.ts';
import { clearVault,readVault,writeVault } from './save-vault.ts';
import { normalizeSettings } from './settings-normalize.ts';
import type { AchievementEntry,BlackWorldSave,DistrictId,MatchResult,Profile,QuestBook,Settings } from './types.ts';
import { DEFAULT_PROFILE,WEAPONS } from './types.ts';
export { normalizeSettings } from './settings-normalize.ts';
const DISTRICTS:DistrictId[]=['owl','sylva','givremur','braise','port_aigue','apex_chantier','foret_est','montagnes_ouest','lac_nord','zoo_sud'];
function read(key:string){try{return readVault(localStorage,key);}catch{return null;}}
function save(key:string,data:unknown){try{const ok=writeVault(localStorage,key,data);if(!ok&&typeof window!=='undefined')window.dispatchEvent(new CustomEvent('blackline:storage-error'));return ok;}catch{return false;}}
export const loadSettings=(mobile=false):Settings=>normalizeSettings(read('blackline-settings-v1'),mobile);
export function normalizeQuestBook(value:unknown):QuestBook{
  const v=(value&&typeof value==='object'&&!Array.isArray(value)?value:{}) as Record<string,unknown>;
  const entries:QuestBook['entries']={};
  if(v.entries&&typeof v.entries==='object'&&!Array.isArray(v.entries)){
    for(const [k,raw]of Object.entries(v.entries as Record<string,unknown>)){
      if(!/^(?:daily|weekly):[\w-]+:bw-(?:qd|qh)-\d{3}$/.test(k))continue;
      if(!raw||typeof raw!=='object')continue;
      const e=raw as Record<string,unknown>;
      entries[k]={progress:integer(e.progress),claimed:e.claimed===true};
    }
  }
  const activeDays:Record<string,string[]>={};
  if(v.activeDays&&typeof v.activeDays==='object'&&!Array.isArray(v.activeDays)){
    for(const [week,days]of Object.entries(v.activeDays as Record<string,unknown>)){
      if(!/^\d{4}-W\d{2}$/.test(week)||!Array.isArray(days))continue;
      const clean=[...new Set(days.filter((d):d is string=>typeof d==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(d)))].slice(0,7);
      if(clean.length)activeDays[week]=clean;
    }
  }
  const pinnedKey=typeof v.pinnedKey==='string'&&entries[v.pinnedKey]?v.pinnedKey:undefined;
  return pinnedKey?{entries,activeDays,pinnedKey}:{entries,activeDays};
}
export function normalizeAchievements(value:unknown):Record<string,AchievementEntry>{
  const out:Record<string,AchievementEntry>={};
  if(!value||typeof value!=='object'||Array.isArray(value))return out;
  for(const [k,raw]of Object.entries(value as Record<string,unknown>)){
    if(typeof k!=='string'||!/^[a-z0-9_-]{3,48}$/.test(k)||!raw||typeof raw!=='object')continue;
    const e=raw as Record<string,unknown>;
    const unlockedAt=Number.isFinite(e.unlockedAt)?Math.max(0,Math.floor(Number(e.unlockedAt))):0;
    if(unlockedAt>0)out[k]={unlockedAt,claimed:e.claimed===true};
  }
  return out;
}
export function normalizeBlackWorldSave(value:unknown,collection?:Profile['collection']):BlackWorldSave{
  const v=(value&&typeof value==='object'&&!Array.isArray(value)?value:{}) as Record<string,unknown>;
  const discovered=Array.isArray(v.discoveredDistricts)?[...new Set(v.discoveredDistricts.filter((d):d is DistrictId=>DISTRICTS.includes(d as DistrictId)))]:[];
  if(!discovered.includes('owl'))discovered.unshift('owl');
  const visitedBuildings=Array.isArray(v.visitedBuildings)?[...new Set(v.visitedBuildings.filter((b):b is string=>typeof b==='string'&&b.length>0&&b.length<=64))].slice(0,128):[];
  const repInput=(v.reputation&&typeof v.reputation==='object'?v.reputation:{}) as Record<string,unknown>;
  const reputation=Object.fromEntries(DISTRICTS.map(d=>[d,Number.isFinite(repInput[d])?Math.max(-100,Math.min(100,Math.round(Number(repInput[d])))):(d==='owl'?20:0)])) as Record<DistrictId,number>;
  const pos=v.lastPosition&&typeof v.lastPosition==='object'?v.lastPosition as Record<string,unknown>:null;
  const lastPosition=pos&&Number.isFinite(pos.x)&&Number.isFinite(pos.y)&&Number.isFinite(pos.z)?{x:Math.max(-845,Math.min(845,Number(pos.x))),y:Math.max(-10,Math.min(120,Number(pos.y))),z:Math.max(-845,Math.min(845,Number(pos.z)))}:undefined;
  const lastDistrict=DISTRICTS.includes(v.lastDistrict as DistrictId)?v.lastDistrict as DistrictId:'owl';
  const completedMissions=Array.isArray(v.completedMissions)?[...new Set(v.completedMissions.filter((m):m is string=>typeof m==='string'&&m.length>0&&m.length<=48))].slice(0,32):[];
  const completedSideMissions=Array.isArray(v.completedSideMissions)?[...new Set(v.completedSideMissions.filter((m):m is string=>typeof m==='string'&&m.length>0&&m.length<=48))].slice(0,32):[];
  const gradesInput=(v.missionGrades&&typeof v.missionGrades==='object'?v.missionGrades:{}) as Record<string,unknown>;
  const missionGrades:Record<string,'bronze'|'silver'|'gold'>={};
  for(const [k,val]of Object.entries(gradesInput)){if(k.length<=48&&(val==='bronze'||val==='silver'||val==='gold'))missionGrades[k]=val;}
  const claimedChapters=Array.isArray(v.claimedChapters)?[...new Set(v.claimedChapters.filter((c):c is string=>typeof c==='string'&&/^chapter-\d{1,2}$/.test(c)))].slice(0,8):[];
  const memoryInput=(v.npcMemory&&typeof v.npcMemory==='object'&&!Array.isArray(v.npcMemory)?v.npcMemory:{}) as Record<string,unknown>;
  const npcMemory:Record<string,number>={};
  for(const [k,val]of Object.entries(memoryInput).slice(0,64)){const n=integer(val);if(k.length>0&&k.length<=48&&n>0)npcMemory[k]=Math.min(999,n);}
  const viewpoints=Array.isArray(v.viewpoints)?[...new Set(v.viewpoints.filter((b):b is string=>typeof b==='string'&&b.length>0&&b.length<=64))].slice(0,32):[];
  const codexDistricts=Array.isArray(v.codexDistricts)?[...new Set(v.codexDistricts.filter((d):d is DistrictId=>DISTRICTS.includes(d as DistrictId)))]:[];
  const ownedVeh=collection?ownedVehicles(collection):[DEFAULT_PERSONAL_VEHICLE];
  const personalVehicle=typeof v.personalVehicle==='string'&&(!collection||ownsVehicle(collection,v.personalVehicle))?v.personalVehicle:DEFAULT_PERSONAL_VEHICLE;
  const garageSlots=normalizeGarageSlots(v.garageSlots,ownedVeh,personalVehicle);
  const validRoomIds=new Set<string>(HOUSE_ROOMS.map(r=>r.id));
  const lightsRaw=v.houseLights&&typeof v.houseLights==='object'&&!Array.isArray(v.houseLights)?v.houseLights as Record<string,unknown>:null;
  const houseLights:Record<string,boolean>={};
  if(lightsRaw){for(const [rk,rv]of Object.entries(lightsRaw)){if(validRoomIds.has(rk)&&typeof rv==='boolean')houseLights[rk]=rv;}}
  const colorsRaw=v.vehicleColors&&typeof v.vehicleColors==='object'&&!Array.isArray(v.vehicleColors)?v.vehicleColors as Record<string,unknown>:null;
  const vehicleColors:Record<string,number>={};
  if(colorsRaw){for(const [vk,vv]of Object.entries(colorsRaw).slice(0,24)){if(typeof vv==='number'&&Number.isFinite(vv)&&vv>=0&&vv<=0xffffff)vehicleColors[vk]=Math.round(vv);}}
  const mailboxClaimed=Array.isArray(v.mailboxClaimed)?[...new Set(v.mailboxClaimed.filter((m):m is string=>typeof m==='string'&&m.length>0&&m.length<=48))].slice(0,32):[];
  const bankHistory:BankTransactionEntry[]=Array.isArray(v.bankHistory)?v.bankHistory.filter((e):e is Record<string,unknown>=>!!e&&typeof e==='object').slice(0,40).map(e=>({label:String(e.label??'Opération BW').slice(0,64),delta:Math.round(Number(e.delta)||0),at:integer(e.at)})):[];
  const passMonth=typeof v.passMonth==='string'&&/^\d{4}-(0[1-9]|1[0-2])$/.test(v.passMonth)?v.passMonth:undefined;
  const passClaimedTiers=Array.isArray(v.passClaimedTiers)?[...new Set(v.passClaimedTiers.filter((t):t is number=>Number.isInteger(t)&&t>=1&&t<=50))].sort((a,b)=>a-b):undefined;
  const passSpent=integer(v.passSpent);
  const activeBoosts=Array.isArray(v.activeBoosts)?v.activeBoosts.filter((b):b is Record<string,unknown>=>!!b&&typeof b==='object'&&typeof b.kind==='string'&&Number.isFinite(b.expiresAt)).slice(0,16).map(b=>({id:String(b.id??''),kind:String(b.kind),label:String(b.label??'Boost').slice(0,80),value:integer(b.value),expiresAt:Number(b.expiresAt)})):undefined;
  const lastSafeClaimDay=typeof v.lastSafeClaimDay==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v.lastSafeClaimDay)?v.lastSafeClaimDay:undefined;
  return {
    ...(lastPosition?{lastPosition}:{}),
    lastDistrict,
    difficulty:normalizeBlackWorldDifficulty(v.difficulty),
    discoveredDistricts:discovered,
    visitedBuildings,
    dialoguesCompleted:integer(v.dialoguesCompleted),
    shootoutsWon:integer(v.shootoutsWon),
    eventsWon:integer(v.eventsWon),
    reputation,
    playSeconds:integer(v.playSeconds),
    completedMissions,
    completedSideMissions,
    missionGrades,
    ...(claimedChapters.length?{claimedChapters}:{}),
    contractsCompleted:integer(v.contractsCompleted),
    aircraftDowned:integer(v.aircraftDowned),
    npcMemory,
    nightSeconds:integer(v.nightSeconds),
    safehouseVisits:integer(v.safehouseVisits),
    greenhouseHarvests:integer(v.greenhouseHarvests),
    arcadeBestMs:Math.min(5000,integer(v.arcadeBestMs)),
    viewpoints,
    codexDistricts,
    ...(Object.keys(houseLights).length?{houseLights}:{}),
    ...(typeof v.garageDoorOpen==='boolean'?{garageDoorOpen:v.garageDoorOpen}:{}),
    ...(personalVehicle!==DEFAULT_PERSONAL_VEHICLE?{personalVehicle}:{}),
    ...(v.garageSlots!==undefined?{garageSlots}:{}),
    ...(Object.keys(vehicleColors).length?{vehicleColors}:{}),
    ...(mailboxClaimed.length?{mailboxClaimed}:{}),
    ...(bankHistory.length?{bankHistory}:{}),
    ...(passMonth?{passMonth}:{}),
    ...(passClaimedTiers?.length?{passClaimedTiers}:{}),
    ...(passSpent>0?{passSpent}:{}),
    ...(activeBoosts?.length?{activeBoosts}:{}),
    ...(lastSafeClaimDay?{lastSafeClaimDay}:{}),
    ...(integer(v.deliveriesCompleted)>0?{deliveriesCompleted:integer(v.deliveriesCompleted)}:{}),
    ...(integer(v.perfectDeliveries)>0?{perfectDeliveries:integer(v.perfectDeliveries)}:{}),
    ...(integer(v.logisticsEarningsBw)>0?{logisticsEarningsBw:integer(v.logisticsEarningsBw)}:{}),
  };
}
export function normalizeProfile(value:unknown):Profile {
  const v=(value&&typeof value==='object'?value:{}) as Record<string,any>,r:Profile={...DEFAULT_PROFILE};
  for(const k of ['xp','kills','deaths','wins','matches','bestWave','bestStreak'] as const)r[k]=Math.min(10_000_000,Math.max(0,Math.floor(Number.isFinite(v[k])?v[k]:0)));
  const bwBonus=integer(v.bwBonus);
  if(bwBonus>0)r.bwBonus=bwBonus;
  const passSpent=integer(v.blackworld?.passSpent);
  r.collection=normalizeCollection(v.collection,r.xp,bwBonus,passSpent);
  r.weaponProgress=normalizeProgress(v.weaponProgress,r.collection);
  r.guideStep=Math.min(5,integer(v.guideStep));
  r.guideComplete=v.guideComplete===true;
  r.weapon=WEAPONS.some(w=>w.id===v.weapon)&&ownsWeapon(r.collection,v.weapon)?v.weapon:'ar';
  r.career=normalizeCareer(v.career,r.collection,r.weapon);
  if(!r.career.loadout.includes(r.weapon))r.weapon=r.career.loadout.find(id=>WEAPONS.some(w=>w.id===id))!;
  if(v.quests!==undefined)r.quests=normalizeQuestBook(v.quests);
  if(v.achievements!==undefined)r.achievements=normalizeAchievements(v.achievements);
  if(v.blackworld!==undefined)r.blackworld=normalizeBlackWorldSave(v.blackworld,r.collection);
  return r;
}
export const loadProfile=():Profile=>normalizeProfile(read('blackline-profile-v1'));
export const saveSettings=(s:Settings)=>save('blackline-settings-v1',s);
export const saveProfile=(p:Profile)=>save('blackline-profile-v1',p);
export function recordMatch(profile:Profile,result:MatchResult){profile.xp+=result.xp;profile.kills+=result.kills;profile.deaths+=result.deaths;profile.matches++;if(result.victory)profile.wins++;profile.bestWave=Math.max(profile.bestWave,result.wave);for(const key of ['xp','kills','deaths','wins','matches','bestWave','bestStreak'] as const)profile[key]=integer(profile[key]);recordWeeklyMatch(profile);saveProfile(profile);}

let pending:Profile|null=null,timer:ReturnType<typeof setTimeout>|undefined;
export function queueProfileSave(profile:Profile){pending=profile;if(timer!==undefined)return;timer=setTimeout(flushProfileSave,1500);}
export function flushProfileSave(){if(timer!==undefined)clearTimeout(timer);timer=undefined;if(pending){saveProfile(pending);pending=null;}}
export function resetProfileSave(profile:Profile){flushProfileSave();try{clearVault(localStorage,'blackline-profile-v1');}catch{}return saveProfile(profile);}
export function exportSave(profile:Profile,settings:Settings){return JSON.stringify({game:'BLACKLINE',version:'2.0.0',exportedAt:new Date().toISOString(),profile:normalizeProfile(profile),settings:normalizeSettings(settings)},null,2);}
export function importSave(text:string,mobile=false){if(text.length>1_000_000)throw new Error('Fichier trop volumineux.');const value=JSON.parse(text);if(value?.game!=='BLACKLINE'||!value.profile||typeof value.profile!=='object'||Array.isArray(value.profile)||(value.settings!==undefined&&(!value.settings||typeof value.settings!=='object'||Array.isArray(value.settings))))throw new Error('Sauvegarde BLACKLINE invalide.');return {profile:normalizeProfile(value.profile),settings:normalizeSettings(value.settings,mobile)};}
let storageListenersInstalled=false;
/**
 * Pose (une seule fois) les écouteurs de vidage de la sauvegarde.
 *
 * Ils étaient posés au chargement du module et vivaient toute la durée de la
 * page hôte, déclenchant `flushProfileSave` sur des événements étrangers au
 * jeu. L'installeur est désormais appelé par le montage (`mountBlackline`) et
 * reste idempotent : un second montage ne double pas les écouteurs.
 */
export function installStorageFlushListeners(){
  if(storageListenersInstalled||typeof window==='undefined')return;
  storageListenersInstalled=true;
  window.addEventListener('pagehide',flushProfileSave);
  document.addEventListener('visibilitychange',()=>{if(document.hidden)flushProfileSave();});
}
