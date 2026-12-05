import {normalizeCareer} from '../game/career.js';
import {normalizeWeaponProgress,WEAPON_IDS} from '../game/weapon-progress.js';
import { normalizeCollection,ownsWeapon,integer } from '../game/shop-catalog.js';
export const weaponIds=WEAPON_IDS;
const capped=(value)=>Number.isFinite(value)?Math.min(10000000,Math.max(0,Math.floor(value))):0;

// Clés de réglages autorisées (liste blanche).
const SETTINGS_KEYS=['quality','sensitivity','touchSensitivity','volume','fov','adaptive','showFPS','autoSprint','cameraShake','invertY','crosshair','adsZoom','reticleStyle','touchScale','leftHanded','bindings','mobileAutoFire','mobileAimAssist','touchOpacity','toggleAim','hitmarkerSound','screenEffects','reduceMotion','grenadePower','batterySaver','cameraMode','cameraDistance','cameraShoulder','graphicsVersion','renderResolution','renderHeight','autoClimb','autoReload','adsSensitivity','reticleScale','joystickDeadzone','motionLevel','hitFeedback','hitmarkerEnabled','vibration'];
// Borne de taille des réglages, en octets UTF-8 (alignée sur l'hôte mAI : 32 000).
const SETTINGS_MAX_BYTES=32000;
const BLOCKED_KEYS=new Set(['__proto__','constructor','prototype']);
// Clonage sûr sans héritage ; rejette les valeurs non sérialisables.
function safeClone(value,depth=0){
  if(depth>16)throw new Error('Settings too large');
  if(value===null)return null;
  const t=typeof value;
  if(t==='string')return value.slice(0,8192);
  if(t==='number')return Number.isFinite(value)?value:0;
  if(t==='boolean')return value;
  if(Array.isArray(value)){if(value.length>512)throw new Error('Settings too large');return value.slice(0,512).map(v=>safeClone(v,depth+1));}
  if(t==='object'){
    const out={};
    for(const k of Object.keys(value)){if(BLOCKED_KEYS.has(k))continue;if(typeof k!=='string'||k.length>128)continue;out[k]=safeClone(value[k],depth+1);}
    return out;
  }
  return undefined;
}
export function normalizeSave(value){
  if(!value||typeof value!=='object'||Array.isArray(value))throw new Error('Invalid save');
  const profile=value.profile??{},result={profile:{},settings:{},callsign:'OPÉRATEUR'};
  for(const key of ['xp','kills','deaths','wins','matches','bestWave','bestStreak'])result.profile[key]=capped(profile[key]);
  result.profile.collection=normalizeCollection(profile.collection,result.profile.xp);result.profile.guideStep=Math.min(5,integer(profile.guideStep));result.profile.guideComplete=profile.guideComplete===true;result.profile.weapon=weaponIds.includes(profile.weapon)&&ownsWeapon(result.profile.collection,profile.weapon)?profile.weapon:'ar';result.profile.weaponProgress={};
  result.profile.weaponProgress=normalizeWeaponProgress(profile.weaponProgress);result.profile.career=normalizeCareer(profile.career,result.profile.collection,result.profile.weapon);
  if(!result.profile.career.loadout.includes(result.profile.weapon))result.profile.weapon=result.profile.career.loadout.find(id=>weaponIds.includes(id));
  const s=value.settings??{};result.callsign=typeof s.callsign==='string'?s.callsign.trim().slice(0,18):'OPÉRATEUR';
  // Liste blanche + reconstruction sûre : clés inconnues ignorées, clés de
  // prototype (`__proto__`/`constructor`/`prototype`) rejetées, valeurs
  // clonées sans héritage, taille bornée en OCTETS. Un réglage illisible ne
  // doit jamais faire échouer les autres, et jamais polluer le prototype.
  for(const k of SETTINGS_KEYS)if(s[k]!==undefined)result.settings[k]=safeClone(s[k]);
  const bytes=new TextEncoder().encode(JSON.stringify(result.settings)).length;
  if(bytes>SETTINGS_MAX_BYTES)throw new Error('Settings too large');result.settings.callsign=result.callsign;return result;
}
