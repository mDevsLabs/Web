import { normalizeCareer,recordWeeklyMatch } from '../lib/game/career.js';
import { integer,mergeRemoteShopItems,normalizeCollection,ownedVehicles,ownsVehicle,ownsWeapon } from '../lib/game/shop-catalog.js';
import { normalizeBlackWorldDifficulty } from './blackworld/difficulty.ts';
import { HOUSE_ROOM_IDS } from './blackworld/house-room-ids.ts';
import { DEFAULT_PERSONAL_VEHICLE, normalizeGarageSlots } from './blackworld/garage-slots.ts';
import { ACHIEVEMENT_IDS } from './quests/achievements.ts';
import type { BankTransactionEntry } from './types.ts';
import { normalizeProgress } from './progression.ts';
import { clearVault,invalidateVaultCache,readVault,writeVault } from './save-vault.ts';
import { normalizeSettings } from './settings-normalize.ts';
import type { AchievementEntry,BlackWorldSave,DistrictId,MatchResult,Profile,QuestBook,Settings } from './types.ts';
import { DEFAULT_PROFILE,WEAPONS } from './types.ts';
export { normalizeSettings } from './settings-normalize.ts';

const PROFILE_KEY = 'blackline-profile-v1';
const SETTINGS_KEY = 'blackline-settings-v1';
const REMOTE_SHOP_KEY = 'blackline-remote-shop-v1';
const PRE_IMPORT_BACKUP_KEY = 'blackline-profile-v1:pre-import';
const DISTRICTS:DistrictId[]=['owl','sylva','givremur','braise','port_aigue','apex_chantier','foret_est','montagnes_ouest','lac_nord','zoo_sud'];
const RECENT_DISTRICTS = new Set<DistrictId>(['foret_est','montagnes_ouest','lac_nord','zoo_sud']);
const MAX_MISSION_GRADES = 64;
const SAVE_DEBOUNCE_MS = 1500;
const SAVE_MAX_WAIT_MS = 5000;

let storageErrorActive = false;
let suppressHostSettingsEmit = false;

function read(key:string){try{return readVault(localStorage,key);}catch{return null;}}
function save(key:string,data:unknown){
  try{
    const ok=writeVault(localStorage,key,data);
    if(typeof window!=='undefined'){
      if(!ok&&!storageErrorActive){
        storageErrorActive=true;
        window.dispatchEvent(new CustomEvent('blackline:storage-error',{detail:{active:true}}));
      }else if(ok&&storageErrorActive){
        storageErrorActive=false;
        window.dispatchEvent(new CustomEvent('blackline:storage-recovered',{detail:{active:false}}));
      }
    }
    return ok;
  }catch{
    if(typeof window!=='undefined'&&!storageErrorActive){
      storageErrorActive=true;
      window.dispatchEvent(new CustomEvent('blackline:storage-error',{detail:{active:true}}));
    }
    return false;
  }
}

export function isStorageErrorActive():boolean{return storageErrorActive;}

/** BL-01 : persiste les articles boutique reçus de l'hôte pour les recharger avant `normalizeProfile`. */
export function saveRemoteShopCache(items:unknown):void{
  if(!Array.isArray(items)||items.length===0)return;
  try{localStorage.setItem(REMOTE_SHOP_KEY,JSON.stringify(items.slice(0,256)));}catch{}
}

export function restoreRemoteShopCache():void{
  try{
    const raw=localStorage.getItem(REMOTE_SHOP_KEY);
    if(!raw)return;
    const parsed=JSON.parse(raw);
    if(Array.isArray(parsed))mergeRemoteShopItems(parsed);
  }catch{}
}

/** Exécute une sauvegarde de réglages sans émettre `blackline:settings-updated` (ex. fusion hôte ou reload multi-onglets). */
export function withSuppressedHostSettingsEmit<T>(fn:()=>T):T{
  const prev=suppressHostSettingsEmit;
  suppressHostSettingsEmit=true;
  try{return fn();}finally{suppressHostSettingsEmit=prev;}
}

export const loadSettings=(mobile=false):Settings=>normalizeSettings(read(SETTINGS_KEY),mobile);

function currentAndPreviousDayKeys(now=new Date()):Set<string>{
  const cur=now.toISOString().slice(0,10);
  const prev=new Date(now.getTime()-86_400_000).toISOString().slice(0,10);
  return new Set([cur,prev]);
}

function isoWeekKey(date:Date):string{
  const d=new Date(Date.UTC(date.getUTCFullYear(),date.getUTCMonth(),date.getUTCDate()));
  const dayNum=d.getUTCDay()||7;
  d.setUTCDate(d.getUTCDate()+4-dayNum);
  const yearStart=new Date(Date.UTC(d.getUTCFullYear(),0,1));
  const weekNo=Math.ceil((((d.getTime()-yearStart.getTime())/86400000)+1)/7);
  return `${d.getUTCFullYear()}-W${String(weekNo).padStart(2,'0')}`;
}

function currentAndPreviousWeekKeys(now=new Date()):Set<string>{
  return new Set([isoWeekKey(now),isoWeekKey(new Date(now.getTime()-7*86_400_000))]);
}

/** BL-10 : élague les entrées de quêtes et semaines anciennes (période courante + précédente uniquement). */
export function normalizeQuestBook(value:unknown,now=new Date()):QuestBook{
  const v=(value&&typeof value==='object'&&!Array.isArray(value)?value:{}) as Record<string,unknown>;
  const validDays=currentAndPreviousDayKeys(now);
  const validWeeks=currentAndPreviousWeekKeys(now);
  const entries:QuestBook['entries']={};
  if(v.entries&&typeof v.entries==='object'&&!Array.isArray(v.entries)){
    for(const [k,raw]of Object.entries(v.entries as Record<string,unknown>)){
      const m=/^(daily|weekly):(\d{4}-\d{2}-\d{2}|\d{4}-W\d{2}):bw-(?:qd|qh)-\d{3}$/.exec(k);
      if(!m||!raw||typeof raw!=='object')continue;
      const [,kind,period]=m;
      if(kind==='daily'&&!validDays.has(period))continue;
      if(kind==='weekly'&&!validWeeks.has(period))continue;
      const e=raw as Record<string,unknown>;
      entries[k]={progress:integer(e.progress),claimed:e.claimed===true};
    }
  }
  const activeDays:Record<string,string[]>={};
  if(v.activeDays&&typeof v.activeDays==='object'&&!Array.isArray(v.activeDays)){
    for(const [week,days]of Object.entries(v.activeDays as Record<string,unknown>)){
      if(!/^\d{4}-W\d{2}$/.test(week)||!validWeeks.has(week)||!Array.isArray(days))continue;
      const clean=[...new Set(days.filter((d):d is string=>typeof d==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(d)))].slice(0,7);
      if(clean.length)activeDays[week]=clean;
    }
  }
  return {entries,activeDays};
}

export function normalizeAchievements(value:unknown):Record<string,AchievementEntry>{
  const out:Record<string,AchievementEntry>={};
  if(!value||typeof value!=='object'||Array.isArray(value))return out;
  for(const [k,raw]of Object.entries(value as Record<string,unknown>)){
    if(typeof k!=='string'||!ACHIEVEMENT_IDS.has(k)||!raw||typeof raw!=='object')continue;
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
  // BL-12 : réputation par défaut alignée sur shop-catalog.js / blackworld-pass.ts (10 pour les districts récents).
  const reputation=Object.fromEntries(DISTRICTS.map(d=>[d,Number.isFinite(repInput[d])?Math.max(-100,Math.min(100,Math.round(Number(repInput[d])))):(d==='owl'?20:RECENT_DISTRICTS.has(d)?10:0)])) as Record<DistrictId,number>;
  const pos=v.lastPosition&&typeof v.lastPosition==='object'?v.lastPosition as Record<string,unknown>:null;
  const lastPosition=pos&&Number.isFinite(pos.x)&&Number.isFinite(pos.y)&&Number.isFinite(pos.z)?{x:Math.max(-845,Math.min(845,Number(pos.x))),y:Math.max(-10,Math.min(120,Number(pos.y))),z:Math.max(-845,Math.min(845,Number(pos.z)))}:undefined;
  const lastDistrict=DISTRICTS.includes(v.lastDistrict as DistrictId)?v.lastDistrict as DistrictId:'owl';
  const completedMissions=Array.isArray(v.completedMissions)?[...new Set(v.completedMissions.filter((m):m is string=>typeof m==='string'&&m.length>0&&m.length<=48))].slice(0,32):[];
  const completedSideMissions=Array.isArray(v.completedSideMissions)?[...new Set(v.completedSideMissions.filter((m):m is string=>typeof m==='string'&&m.length>0&&m.length<=48))].slice(0,32):[];
  const gradesInput=(v.missionGrades&&typeof v.missionGrades==='object'?v.missionGrades:{}) as Record<string,unknown>;
  const missionGrades:Record<string,'bronze'|'silver'|'gold'>={};
  let gradeCount=0;
  for(const [k,val]of Object.entries(gradesInput)){
    if(gradeCount>=MAX_MISSION_GRADES)break;
    if(k.length>0&&k.length<=48&&(val==='bronze'||val==='silver'||val==='gold')){missionGrades[k]=val;gradeCount++;}
  }
  const claimedChapters=Array.isArray(v.claimedChapters)?[...new Set(v.claimedChapters.filter((c):c is string=>typeof c==='string'&&/^chapter-\d{1,2}$/.test(c)))].slice(0,8):[];
  const memoryInput=(v.npcMemory&&typeof v.npcMemory==='object'&&!Array.isArray(v.npcMemory)?v.npcMemory:{}) as Record<string,unknown>;
  const npcMemory:Record<string,number>={};
  // BL-12 : filtrer les entrées valides AVANT de tronquer à 64.
  let memCount=0;
  for(const [k,val]of Object.entries(memoryInput)){
    if(memCount>=64)break;
    const n=integer(val);
    if(k.length>0&&k.length<=48&&n>0){npcMemory[k]=Math.min(999,n);memCount++;}
  }
  const viewpoints=Array.isArray(v.viewpoints)?[...new Set(v.viewpoints.filter((b):b is string=>typeof b==='string'&&b.length>0&&b.length<=64))].slice(0,32):[];
  const codexDistricts=Array.isArray(v.codexDistricts)?[...new Set(v.codexDistricts.filter((d):d is DistrictId=>DISTRICTS.includes(d as DistrictId)))]:[];
  const ownedVeh=collection?ownedVehicles(collection):[DEFAULT_PERSONAL_VEHICLE];
  const personalVehicle=typeof v.personalVehicle==='string'&&(!collection||ownsVehicle(collection,v.personalVehicle))?v.personalVehicle:DEFAULT_PERSONAL_VEHICLE;
  const garageSlots=normalizeGarageSlots(v.garageSlots,ownedVeh,personalVehicle);
  const validRoomIds=new Set<string>(HOUSE_ROOM_IDS);
  const lightsRaw=v.houseLights&&typeof v.houseLights==='object'&&!Array.isArray(v.houseLights)?v.houseLights as Record<string,unknown>:null;
  const houseLights:Record<string,boolean>={};
  if(lightsRaw){for(const [rk,rv]of Object.entries(lightsRaw)){if(validRoomIds.has(rk)&&typeof rv==='boolean')houseLights[rk]=rv;}}
  const colorsRaw=v.vehicleColors&&typeof v.vehicleColors==='object'&&!Array.isArray(v.vehicleColors)?v.vehicleColors as Record<string,unknown>:null;
  const vehicleColors:Record<string,number>={};
  let colorCount=0;
  if(colorsRaw){for(const [vk,vv]of Object.entries(colorsRaw)){if(colorCount>=24)break;if(vk.length>0&&vk.length<=48&&typeof vv==='number'&&Number.isFinite(vv)&&vv>=0&&vv<=0xffffff){vehicleColors[vk]=Math.round(vv);colorCount++;}}}
  const mailboxClaimed=Array.isArray(v.mailboxClaimed)?[...new Set(v.mailboxClaimed.filter((m):m is string=>typeof m==='string'&&m.length>0&&m.length<=48))].slice(0,32):[];
  const bankHistory:BankTransactionEntry[]=Array.isArray(v.bankHistory)?v.bankHistory.filter((e):e is Record<string,unknown>=>!!e&&typeof e==='object').slice(0,40).map(e=>({label:String(e.label??'Opération BW').slice(0,64),delta:Math.round(Number(e.delta)||0),at:integer(e.at)})):[];
  const passMonth=typeof v.passMonth==='string'&&/^\d{4}-(0[1-9]|1[0-2])$/.test(v.passMonth)?v.passMonth:undefined;
  const passClaimedTiers=Array.isArray(v.passClaimedTiers)?[...new Set(v.passClaimedTiers.filter((t):t is number=>Number.isInteger(t)&&t>=1&&t<=50))].sort((a,b)=>a-b):undefined;
  const passSpent=integer(v.passSpent);
  const activeBoosts=Array.isArray(v.activeBoosts)?v.activeBoosts.filter((b):b is Record<string,unknown>=>!!b&&typeof b==='object'&&typeof b.kind==='string'&&Number.isFinite(b.expiresAt)).slice(0,16).map(b=>({id:String(b.id??'').slice(0,64),kind:String(b.kind).slice(0,32),label:String(b.label??'Boost').slice(0,80),value:integer(b.value),expiresAt:Number(b.expiresAt)})):undefined;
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

export const loadProfile=():Profile=>{
  restoreRemoteShopCache();
  return normalizeProfile(read(PROFILE_KEY));
};

export const saveSettings=(s:Settings,emitHostUpdate=true)=>{
  const ok=save(SETTINGS_KEY,s);
  if(emitHostUpdate&&!suppressHostSettingsEmit&&typeof window!=='undefined'){
    window.dispatchEvent(new CustomEvent('blackline:settings-updated',{detail:{settings:{...s}}}));
  }
  return ok;
};

export const saveProfile=(p:Profile)=>save(PROFILE_KEY,p);

/** BL-16 : ignore les deltas non finis au lieu de remettre une progression à zéro ; intègre `bestStreak`. */
export function recordMatch(profile:Profile,result:MatchResult){
  if(Number.isFinite(result.xp)&&result.xp>0)profile.xp+=result.xp;
  if(Number.isFinite(result.kills)&&result.kills>0)profile.kills+=result.kills;
  if(Number.isFinite(result.deaths)&&result.deaths>0)profile.deaths+=result.deaths;
  profile.matches++;
  if(result.victory)profile.wins++;
  if(Number.isFinite(result.wave))profile.bestWave=Math.max(profile.bestWave,result.wave);
  if(typeof result.bestStreak==='number'&&Number.isFinite(result.bestStreak))profile.bestStreak=Math.max(profile.bestStreak,result.bestStreak);
  for(const key of ['xp','kills','deaths','wins','matches','bestWave','bestStreak'] as const)profile[key]=integer(profile[key]);
  recordWeeklyMatch(profile);
  saveProfile(profile);
}

let pending:Profile|null=null,pendingGen=0,timer:ReturnType<typeof setTimeout>|undefined,firstQueuedAt=0;
export function queueProfileSave(profile:Profile){
  pending=profile;
  const now=Date.now();
  if(firstQueuedAt===0)firstQueuedAt=now;
  if(timer!==undefined){
    clearTimeout(timer);
    timer=undefined;
  }
  const elapsed=now-firstQueuedAt;
  const delay=Math.max(0,Math.min(SAVE_DEBOUNCE_MS,SAVE_MAX_WAIT_MS-elapsed));
  const gen=pendingGen;
  timer=setTimeout(()=>{
    if(gen!==pendingGen)return;
    flushProfileSave();
  },delay);
}
export function flushProfileSave(){
  pendingGen++;
  if(timer!==undefined)clearTimeout(timer);
  timer=undefined;
  firstQueuedAt=0;
  if(pending){
    const target=pending;
    pending=null;
    saveProfile(target);
  }
}
/** Annule toute écriture différée sans sauvegarder (utilisé en cas de changement d'instance/onglet). */
export function cancelPendingProfileSave(){
  pendingGen++;
  if(timer!==undefined)clearTimeout(timer);
  timer=undefined;
  firstQueuedAt=0;
  pending=null;
}

function backupBeforeDestructiveOp():void{
  try{
    const raw=localStorage.getItem(PROFILE_KEY);
    if(raw)localStorage.setItem(PRE_IMPORT_BACKUP_KEY,raw);
  }catch{}
}

export function resetProfileSave(profile:Profile){
  flushProfileSave();
  backupBeforeDestructiveOp();
  try{clearVault(localStorage,PROFILE_KEY);}catch{}
  return saveProfile(profile);
}

export function exportSave(profile:Profile,settings:Settings){
  return JSON.stringify({game:'BLACKLINE',version:'2.0.0',exportedAt:new Date().toISOString(),profile:normalizeProfile(profile),settings:normalizeSettings(settings)},null,2);
}

const SUPPORTED_IMPORT_MAJORS = new Set(['2']);
export function importSave(text:string,mobile=false){
  if(text.length>1_000_000)throw new Error('Fichier trop volumineux.');
  const value=JSON.parse(text);
  if(value?.game!=='BLACKLINE'||!value.profile||typeof value.profile!=='object'||Array.isArray(value.profile)||(value.settings!==undefined&&(!value.settings||typeof value.settings!=='object'||Array.isArray(value.settings))))throw new Error('Sauvegarde BLACKLINE invalide.');
  if(value.version!==undefined){
    const ver=typeof value.version==='string'?value.version:'';
    const major=ver.split('.')[0];
    if(!SUPPORTED_IMPORT_MAJORS.has(major)){
      throw new Error(`Version de sauvegarde incompatible (${ver||'inconnue'}).`);
    }
  }
  backupBeforeDestructiveOp();
  return {profile:normalizeProfile(value.profile),settings:normalizeSettings(value.settings,mobile)};
}

let storageListenersInstalled=false;
/**
 * Pose (une seule fois) les écouteurs de vidage et de synchronisation multi-onglets.
 *
 * Ces écouteurs sont **permanents volontaires** pour toute la durée de vie de la
 * page hôte (évite les doubles enregistrements tout en garantissant le vidage sur
 * `pagehide`/`visibilitychange` et la détection des écritures d'un autre onglet).
 */
export function installStorageFlushListeners(){
  if(storageListenersInstalled||typeof window==='undefined')return;
  storageListenersInstalled=true;
  window.addEventListener('pagehide',flushProfileSave);
  document.addEventListener('visibilitychange',()=>{if(document.hidden)flushProfileSave();});
  // BL-07 : réagir aux modifications d'un autre onglet sur la même origine.
  window.addEventListener('storage',(event)=>{
    if(event.key===PROFILE_KEY||event.key===SETTINGS_KEY){
      try{invalidateVaultCache(localStorage,event.key);}catch{}
      window.dispatchEvent(new CustomEvent('blackline:external-storage-change',{detail:{key:event.key}}));
    }
  });
}
