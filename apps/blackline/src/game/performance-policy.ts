import type { Quality,Settings } from '../types.ts';
export const TARGET_DESKTOP_FPS = 140;
/**
 * Cible réelle d'une frame. Le plafond est la fréquence de l'écran : viser
 * 140 FPS sur un écran 60 Hz ne peut jamais être satisfait et poussait le
 * régulateur à réduire la résolution jusqu'à 50 % en permanence.
 */
export function targetFPS(state:string,settings:Settings,hidden=false,refresh=TARGET_DESKTOP_FPS){
  if(hidden)return 0;
  if(state==='menu'||state==='ending')return 15;
  if(state==='paused')return 8;
  if(settings.batterySaver)return 30;
  const cap=Number.isFinite(refresh)?Math.max(30,Math.min(TARGET_DESKTOP_FPS,refresh)):60;
  return cap;
}
/** Résolution adaptative minimale : on privilégie d'abord le LOD et les ombres. */
export function adaptiveFloor(mobile=false,quality:Quality|'auto'='auto'){
  // Plancher adaptatif (règle AGENTS n°7) : 75 % desktop, 70 % mobile,
  // 50 % en mode Performance explicite (définition de base déjà réduite).
  if(quality==='performance')return .5;
  return mobile?.7:.75;
}
/** Palier concret utilisé par le rendu ; `auto` → palier choisi par le gouverneur (équilibré par défaut). */
export function effectiveQuality(settings:Settings,auto:Quality='balanced'):Quality{return settings.quality==='auto'?auto:settings.quality;}
/** En Auto, la résolution adaptative est toujours active (premier levier avant de baisser le palier). */
export function adaptiveEnabled(settings:Settings){return settings.adaptive||settings.quality==='auto';}

export const ADAPTIVE_STEP=.05;
/** Une mesure neutre ou un changement de tendance interrompt la série. */
export function stepAdaptiveResolution(scale:number,streak:number,fps:number,limit:number,floor:number){
  if(fps<limit*.82&&scale>floor+.001){
    const next=Math.max(0,streak)+1;
    // Pas de 5 % : un saut de 10 % de résolution fait visiblement « respirer » l'image.
    return next>=4?{scale:Math.max(floor,scale-ADAPTIVE_STEP),streak:0}:{scale,streak:next};
  }
  if(fps>limit*.96&&scale<1){
    const next=Math.min(0,streak)-1;
    return next<=-12?{scale:Math.min(1,scale+ADAPTIVE_STEP),streak:0}:{scale,streak:next};
  }
  return {scale,streak:0};
}

export function idleRender(state:string,settings:Settings){return state==='paused'||state==='ending'||state==='menu'&&(settings.batterySaver===true||settings.reduceMotion===true);}
