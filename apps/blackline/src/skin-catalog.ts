import type { Collection } from '../lib/game/shop-catalog.js';
import { ownsSkin } from '../lib/game/shop-catalog.js';

export const SKINS=[
  {id:'factory',name:'Graphite',level:1,body:'#596c65',accent:'#9b9d7a',pattern:'Métal brossé · polymère texturé',shopItemId:undefined},
  {id:'arctic',name:'Arctique',level:1,body:'#b2c5cd',accent:'#527985',pattern:'Éclats glacier · acier bleui',shopItemId:undefined},
  {id:'ember',name:'Braise',level:4,body:'#934f3e',accent:'#ddb063',pattern:'Céramique cuivrée · lignes dorées',shopItemId:undefined},
  {id:'night',name:'Circuit',level:8,body:'#334b57',accent:'#7edbc4',pattern:'Graphite bleu · circuit menthe',shopItemId:undefined},
  {id:'carbon',name:'Carbone Tactique',level:1,body:'#30383c',accent:'#77878f',pattern:'Fibre carbone · titane satiné',shopItemId:'skin-carbon'},
  {id:'sylva',name:'Canopée Sylva',level:1,body:'#3e6944',accent:'#9fd47b',pattern:'Camouflage végétal · émeraude',shopItemId:'skin-sylva'},
  {id:'port',name:'Abysse Port-Aigue',level:1,body:'#285266',accent:'#79cce0',pattern:'Acier marin · crêtes écume',shopItemId:'skin-port'},
  {id:'cryo',name:'Givre Givremur',level:1,body:'#8dc7dc',accent:'#e2f5ff',pattern:'Cristaux polaires · vernis glace',shopItemId:'skin-cryo'},
  {id:'owl_gold',name:'Or Owl',level:1,body:'#292c2e',accent:'#e5be5c',pattern:'Noir satiné · filigrane or Owl',shopItemId:'skin-owl-gold'},
  {id:'braise',name:'Magma Braise',level:1,body:'#3a2520',accent:'#ff6b35',pattern:'Basalte calciné · veines magma',shopItemId:'skin-braise'},
  {id:'cyber',name:'Néon Apex',level:1,body:'#253240',accent:'#44f2d0',pattern:'Châssis ardoise · néon cyan',shopItemId:'skin-cyber'},
  {id:'obsidian',name:'Obsidienne Royale',level:1,body:'#211c2b',accent:'#cca0ff',pattern:'Laque obsidienne · améthyste',shopItemId:'skin-obsidian'},
  {id:'brushed_steel',name:'Acier Brossé',level:1,body:'#8b98a1',accent:'#dbe4ea',pattern:'Acier inoxydable micro-brossé',shopItemId:'skin-brushed-steel'},
  {id:'desert_tan',name:'Sable Tactique',level:1,body:'#b39b74',accent:'#5c4c38',pattern:'Céramique sable mat anti-reflet',shopItemId:'skin-desert-tan'},
  {id:'classic_walnut',name:'Noyer Classique',level:1,body:'#6b472d',accent:'#c49a6c',pattern:'Bois de noyer huilé · acier bronzé',shopItemId:'skin-classic-walnut'},
  {id:'matte_graphite',name:'Graphite Mat',level:1,body:'#33393d',accent:'#7a858d',pattern:'Polymère graphite anti-rayures',shopItemId:'skin-matte-graphite'},
  {id:'satin_titanium',name:'Titane Satiné',level:1,body:'#a9b4bc',accent:'#e3ebf0',pattern:'Alliage titane satiné haute précision',shopItemId:'skin-satin-titanium'},
] as const;
export type SkinId=typeof SKINS[number]['id'];
export function isSkinUnlocked(id:string,level=1,collection?:Collection):boolean{
  const spec=SKINS.find(s=>s.id===id);
  if(!spec)return false;
  if(spec.shopItemId)return ownsSkin(collection,spec.id,level);
  return level>=spec.level;
}
export function allowedSkin(value:unknown,level=20,collection?:Collection):SkinId{
  const spec=SKINS.find(s=>s.id===value);
  if(!spec)return 'factory';
  if(spec.shopItemId){
    if(!collection)return spec.id;
    return ownsSkin(collection,spec.id,level)?spec.id:'factory';
  }
  return spec.level<=level?spec.id:'factory';
}
