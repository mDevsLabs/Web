import { normalizeBindings } from './keybindings.ts';
import { clamp } from './math.ts';
import { DEFAULT_SETTINGS,type Settings } from './types.ts';
export function normalizeSettings(value:unknown,mobile=false):Settings {
  const v=(value&&typeof value==='object'?value:{}) as Record<string,any>,d=DEFAULT_SETTINGS;
  const migrated=v.graphicsVersion!==2;
  // Auto par défaut uniquement pour les nouveaux joueurs : un choix existant n'est jamais écrasé.
  const fresh=v.quality===undefined&&v.graphicsVersion===undefined;
  const motion=['full','reduced','off'].includes(v.motionLevel)?v.motionLevel:v.reduceMotion?'off':v.cameraShake===false?'reduced':'full';
  const hit=['both','visual','audio','none'].includes(v.hitFeedback)?v.hitFeedback:v.hitmarkerSound===false?'visual':'both';
  const rawAvatar=typeof v.avatarUrl==='string'?v.avatarUrl.trim():'';
  const avatar=rawAvatar.length>0&&rawAvatar.length<=2048&&/^(https?:\/\/|\/(?!\/)|data:image\/(?!svg))/i.test(rawAvatar)?rawAvatar:undefined;
  const rawRes=['auto','native','custom','1080p','1440p','4k','8k'].includes(v.renderResolution)?v.renderResolution:'auto';
  const renderResolution=mobile&&(rawRes==='4k'||rawRes==='8k')?'1080p':rawRes;
  const maxCustomHeight=mobile?1080:2160;
  return {...(avatar?{avatarUrl:avatar}:{}),autoClimb:v.autoClimb!==false,autoReload:v.autoReload!==false,adsSensitivity:clamp(Number(v.adsSensitivity)||1,.3,1.5),reticleScale:clamp(Number(v.reticleScale)||1,.65,1.6),joystickDeadzone:clamp(Number(v.joystickDeadzone)||.09,.04,.25),motionLevel:motion,hitFeedback:hit,hitmarkerEnabled:hit==='both'||hit==='visual',renderResolution,renderHeight:clamp(Number(v.renderHeight)||1080,144,maxCustomHeight),gtaoQuality:v.gtaoQuality==='full'?'full':'half',graphicsVersion:2,// Aligné sur le réglage serveur `lib/blackline/settings.ts` (batterySaver: false par défaut y compris sur mobile).
batterySaver:typeof v.batterySaver==='boolean'?v.batterySaver:false,quality:fresh||migrated?'auto':['auto','performance','balanced','ultra'].includes(v.quality)?v.quality:d.quality,adaptive:migrated?false:typeof v.adaptive==='boolean'?v.adaptive:d.adaptive,sensitivity:clamp(Number(v.sensitivity)||d.sensitivity,.2,3),volume:clamp(Number.isFinite(v.volume)?v.volume:d.volume,0,1),fov:clamp(Number(v.fov)||(mobile?78:d.fov),65,110),invertY:!!v.invertY,showFPS:v.showFPS!==false,crosshair:/^#[a-f0-9]{6}$/i.test(v.crosshair)?v.crosshair:d.crosshair,callsign:typeof v.callsign==='string'?v.callsign.slice(0,18):d.callsign,touchSensitivity:clamp(Number(v.touchSensitivity)||d.touchSensitivity,.2,3),autoSprint:v.autoSprint!==false,cameraShake:motion==='full',bindings:normalizeBindings(v.bindings),reticleStyle:['dot','cross','circle'].includes(v.reticleStyle)?v.reticleStyle:'dot',adsZoom:clamp(Number(v.adsZoom)||1,.8,1.2),touchScale:clamp(Number(v.touchScale)||1,.85,1.5),leftHanded:v.leftHanded===true,mobileAutoFire:v.mobileAutoFire!==false,mobileAimAssist:v.mobileAimAssist!==false,touchOpacity:clamp(Number.isFinite(v.touchOpacity)?v.touchOpacity:.8,.45,1),toggleAim:v.toggleAim===true,hitmarkerSound:hit==='both'||hit==='audio',screenEffects:v.screenEffects!==false,reduceMotion:motion==='off',grenadePower:clamp(Number.isFinite(v.grenadePower)?v.grenadePower:1,.65,1.2),vibration:v.vibration!==false,phoneTheme:v.phoneTheme==='dark'?'dark':'light',showHomeRoute:v.showHomeRoute!==false};
}
