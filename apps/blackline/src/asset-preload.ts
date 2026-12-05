import { nextTask } from './preload.ts';
import { environmentMaps } from './render/environment-surfaces.ts';
import { noiseTexture } from './render/textures.ts';
import { allowedSkin } from './skin-catalog.ts';
import { skinMap } from './skins.ts';
import { surfaceMaps } from './surfaces.ts';
import type { Profile } from './types.ts';
// Generate the procedural sources in separate idle slices before allocating the WebGL scene.
// `lowEnd` (palier Performance / appareil peu puissant) saute les textures et finitions
// non essentielles : le premier rendu est plus rapide et consomme moins de mémoire GPU.
export async function preloadAssets(profile:Profile,progress:(fraction:number,label:string)=>void=()=>{},lowEnd=false){
  const jobs:{label:string;run:()=>void}[]=[
    ...(['concrete','metal','sand'] as const).map((kind,i)=>({label:'TEXTURE '+kind.toUpperCase(),run:()=>{noiseTexture(kind,[13,71,24][i]).dispose();}})),
    ...(['metal','polymer','fabric','camo'] as const).map(kind=>({label:'MATÉRIAU '+kind.toUpperCase(),run:()=>{surfaceMaps(kind);}})),
    ...(['masonry','asphalt','bark','sand'] as const).map(kind=>({label:'SURFACE '+kind.toUpperCase(),run:()=>{environmentMaps(kind);}})),
  ];
  const skins=new Set((profile.career?.loadout??['ar']).map(id=>allowedSkin(profile.weaponProgress?.[id]?.skin)));
  for(const skin of skins)jobs.push({label:'FINITION '+skin.toUpperCase(),run:()=>{skinMap(skin);}});
  // Sur bas de gamme, on ne conserve que les sources indispensables au premier rendu
  // (textures de base + matériaux). Les environnements lourds et les finitions d'arme
  // sont générés à la demande, hors chemin critique.
  const effective=lowEnd?jobs.filter(j=>/^TEXTURE|^MATÉRIAU/.test(j.label)):jobs;
  for(let i=0;i<effective.length;i++){await nextTask();effective[i].run();progress((i+1)/effective.length,effective[i].label);}
}
