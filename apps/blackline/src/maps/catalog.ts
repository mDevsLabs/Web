import type {ClassicMapId,MapId} from '../types.ts';
export const MAP_IDS:ClassicMapId[]=['harbor','outpost','forest','foundry'];
export const ARENAS={
 harbor:{name:'PORT DE NEREÏS',short:'NEREÏS',subtitle:'PORT INDUSTRIEL · CRÉPUSCULE',description:'Conteneurs, quais, épaves et longues lignes de tir.',width:184,depth:152,fog:0x7e969b,ground:0x78807a,top:0x385d7a,horizon:0xc5bdad,sun:0xffd2a1},
 outpost:{name:'BASTION KESTREL',short:'KESTREL',subtitle:'BASE DÉSERTIQUE · AUBE',description:'Bunkers, murets de sable, épaves et places ouvertes.',width:184,depth:152,fog:0xaea48d,ground:0xab987a,top:0x647b8b,horizon:0xdecdb1,sun:0xffe4b3},
 forest:{name:'RÉSERVE SYLVE',short:'SYLVE',subtitle:'STATION FORESTIÈRE · BRUME',description:'Bosquets denses, rochers, sentiers et pavillons de garde.',width:200,depth:164,fog:0x758d80,ground:0x5e704c,top:0x547c86,horizon:0xa8c4b1,sun:0xd9ead9},
 foundry:{name:'FONDERIE VULCAIN',short:'VULCAIN',subtitle:'ACIÉRIE · COUCHER DE SOLEIL',description:'Rails, forges en briques, décombres et chicanes de fret.',width:210,depth:168,fog:0x9d8170,ground:0x6f645b,top:0x564e65,horizon:0xd4a47c,sun:0xffb36e},
 blackowl:{name:'MÉTROPOLE BLACKOWL',short:'BLACKOWL',subtitle:'MONDE OUVERT · 10 SECTEURS',description:'Blackowl (6 quartiers) étendue : Forêt Est, Montagnes Ouest, Grand Lac Nord et Bio-Zoo Sud.',width:1700,depth:1700,fog:0x7c9094,ground:0x5c6466,top:0x2f5475,horizon:0xc9c2b2,sun:0xffdeb0},
} satisfies Record<MapId,{name:string;short:string;subtitle:string;description:string;width:number;depth:number;fog:number;ground:number;top:number;horizon:number;sun:number}>;
