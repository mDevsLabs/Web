import type {Prop} from '../types.ts';
import {prop} from './props.ts';

/**
 * Arènes d'extension élargies : Réserve Sylve (200 × 164 m) et Fonderie Vulcain (210 × 168 m).
 * 8 bâtiments aux archétypes variés (les 4 premiers sont visitables), végétation dense,
 * rochers, voitures cassées, chariots, décombres et bidons explosifs.
 */
export function expansionProps(id:'forest'|'foundry'):Prop[]{
  const forest=id==='forest';
  const props:Prop[]=forest?[
    // 4 bâtiments visitables (pavillons & postes forestiers)
    prop('building',-46,-36,14,13,7,0x64735b,'PAVILLON 01',{style:'cabin'}),
    prop('building',46,36,14,13,7,0x657462,'PAVILLON 02',{style:'cabin'}),
    prop('building',-60,8,11,16,6.8,0x637465,'STATION SYLVE',{style:'depot'}),
    prop('building',60,-8,11,16,6.8,0x607463,'RELAIS NORD',{style:'depot'}),
    // 4 bâtiments secondaires (tours de guet & annexes forestières)
    prop('building',-74,-56,10,10,11.5,0x6d7c66,'TOUR GUET A',{style:'tower'}),
    prop('building',74,56,10,10,11.5,0x6d7c66,'TOUR GUET B',{style:'tower'}),
    prop('building',-74,56,12,10,6.5,0x72816c,'ANNEXE BOIS',{style:'cabin'}),
    prop('building',74,-56,12,10,6.5,0x72816c,'SENTINELLE',{style:'cabin'}),

    // Couverts naturels & tactiques : rochers, sacs de sable, épaves de véhicules, camions
    prop('sandbags',-20,-18,9,1.2,1.2,0x675b43),
    prop('sandbags',20,18,9,1.2,1.2,0x675b43),
    prop('truck',-40,26,7,3.2,3,0x52644b),
    prop('truck',40,-26,7,3.2,3,0x52644b),
    prop('wreck_car',-14,14,4.5,2.05,1.45,0x4f5c4e,undefined,{rotY:.38}),
    prop('wreck_car',14,-14,4.5,2.05,1.45,0x665647,undefined,{rotY:Math.PI+.28}),
    prop('wreck_van',-26,-48,5.6,2.25,2.25,0x546252,undefined,{rotY:-.22}),
    prop('wreck_van',26,48,5.6,2.25,2.25,0x5a6050,undefined,{rotY:Math.PI-.2}),
    prop('rock',-28,-6,4.2,3.4,2.3,0x646b60),
    prop('rock',28,6,4.2,3.4,2.3,0x646b60),
    prop('rock',-12,-40,4.6,3.8,2.5,0x5d655b),
    prop('rock',12,40,4.6,3.8,2.5,0x5d655b),
    prop('rock',-52,-18,3.8,3.2,2.1,0x61695e),
    prop('rock',52,18,3.8,3.2,2.1,0x61695e),
    prop('crate',-9,18,3,2.8,1.5,0x786e4f),
    prop('crate',9,-18,3,2.8,1.5,0x786e4f),
    prop('wall',-30,-8,1.3,8,1.25,0x68735d),
    prop('wall',30,8,1.3,8,1.25,0x68735d),
    prop('generator',-56,28,3.2,1.8,1.9,0x506151),
    prop('generator',56,-28,3.2,1.8,1.9,0x506151),

    // Bidons explosifs
    prop('barrel',-18,6,.85,.85,1.18,0xb83a2d,undefined,{destructible:true,hp:45}),
    prop('barrel',18,-6,.85,.85,1.18,0xb83a2d,undefined,{destructible:true,hp:45}),
    prop('barrel',-38,-20,.85,.85,1.18,0xc4582a,undefined,{destructible:true,hp:45}),
    prop('barrel',38,20,.85,.85,1.18,0xc4582a,undefined,{destructible:true,hp:45}),
    prop('barrel',-6,-28,.85,.85,1.18,0xb83a2d,undefined,{destructible:true,hp:45}),
    prop('barrel',6,28,.85,.85,1.18,0xb83a2d,undefined,{destructible:true,hp:45}),
  ]:[
    // 4 bâtiments visitables (hauts-fourneaux & ateliers)
    prop('building',-48,-38,16,15,11,0x865d48,'HAUT FOURNEAU',{style:'forge'}),
    prop('building',48,38,16,15,11,0x7c5948,'ATELIER 02',{style:'forge'}),
    prop('building',-66,-8,12,18,7.5,0x80634e,'MAINTENANCE',{style:'hangar'}),
    prop('building',66,8,12,18,7.5,0x80634e,'FRET ACIÉRIE',{style:'hangar'}),
    // 4 bâtiments secondaires (tours d'énergie & dépôts industriels)
    prop('building',-78,-58,12,10,11.5,0x866753,'TOUR ÉNERGIE',{style:'tower'}),
    prop('building',78,58,12,10,11.5,0x866753,'TOUR CONTRÔLE',{style:'tower'}),
    prop('building',-78,58,13,11,8,0x7e604c,'RÉSERVE NORD',{style:'warehouse'}),
    prop('building',78,-58,13,11,8,0x7e604c,'RÉSERVE SUD',{style:'warehouse'}),

    // Chicanes ferroviaires, conteneurs & camions
    prop('wall',-16,-14,16,1.4,2.5,0x735b49),
    prop('wall',16,14,16,1.4,2.5,0x735b49),
    prop('container',-28,30,13,3.6,3.6,0x87563f,'FER / 04'),
    prop('container',28,-30,13,3.6,3.6,0x87563f,'FER / 08'),
    prop('container',-44,10,3.6,10,3.2,0x6e7473,'CARGO'),
    prop('container',44,-10,3.6,10,3.2,0x6e7473,'CARGO'),
    prop('container',-16,-58,12,3.6,3.4,0x6f5547,'SCORIES 01'),
    prop('container',16,58,12,3.6,3.4,0x6f5547,'SCORIES 02'),
    prop('truck',-18,48,7.5,3.2,3,0x6e6049),
    prop('truck',18,-48,7.5,3.2,3,0x6e6049),

    // Voitures calcinées, chariots élévateurs, décombres & générateurs
    prop('wreck_car',-12,12,4.5,2.05,1.45,0x52463f,undefined,{rotY:.25}),
    prop('wreck_car',12,-12,4.5,2.05,1.45,0x5e4a3d,undefined,{rotY:Math.PI+.2}),
    prop('wreck_car',-52,44,4.5,2.05,1.45,0x4c4541,undefined,{rotY:-.3}),
    prop('wreck_car',52,-44,4.5,2.05,1.45,0x5c4c40,undefined,{rotY:Math.PI-.26}),
    prop('wreck_van',-34,-48,5.6,2.25,2.25,0x63574c,undefined,{rotY:.15}),
    prop('wreck_van',34,48,5.6,2.25,2.25,0x63574c,undefined,{rotY:Math.PI+.15}),
    prop('forklift',-36,-14,2.8,1.5,2.35,0xb88b32,undefined,{rotY:.45}),
    prop('forklift',36,14,2.8,1.5,2.35,0xb88b32,undefined,{rotY:Math.PI+.45}),
    prop('rubble',-28,-24,4.2,3.4,1.4,0x6a5c52),
    prop('rubble',28,24,4.2,3.4,1.4,0x6a5c52),
    prop('generator',-56,-24,3.2,1.8,1.9,0x5a524b),
    prop('generator',56,24,3.2,1.8,1.9,0x5a524b),
    prop('barrier',-9,5,4.2,1.1,1.15),
    prop('barrier',9,-5,4.2,1.1,1.15),

    // Bidons explosifs
    prop('barrel',-22,12,.85,.85,1.18,0xb83a2d,undefined,{destructible:true,hp:45}),
    prop('barrel',22,-12,.85,.85,1.18,0xb83a2d,undefined,{destructible:true,hp:45}),
    prop('barrel',-38,22,.85,.85,1.18,0xc4582a,undefined,{destructible:true,hp:45}),
    prop('barrel',38,-22,.85,.85,1.18,0xc4582a,undefined,{destructible:true,hp:45}),
    prop('barrel',-8,-36,.85,.85,1.18,0xb83a2d,undefined,{destructible:true,hp:45}),
    prop('barrel',8,36,.85,.85,1.18,0xb83a2d,undefined,{destructible:true,hp:45}),
  ];

  // Végétation périphérique et bosquets intérieurs
  for(const side of [-1,1]){
    if(forest){
      for(let i=0;i<22;i++){
        const z=-70+i*6.6,x=side*(86+(i%3)*3);
        props.push(prop('tree',x,z,1.02,1.02,7.2+(i%4)*.9));
      }
      for(const [x,z] of [[14,32],[25,38],[12,50],[36,54],[24,62],[48,60],[62,38],[18,22]] as const){
        props.push(prop('tree',side*x,side*z,1.02,1.02,7.4+(x%3)*.7));
      }
      for(const [x,z] of [[34,-44],[54,-34],[66,-44],[20,-58]] as const){
        props.push(prop('tree',side*x,side*z,1.02,1.02,7.8+(z%2)*.6));
      }
    }else{
      for(const z of [-64,-32,0,32,64])props.push(prop('tree',side*94,z,.96,.96,6.4+(Math.abs(z)%3)*.5));
      for(const x of [-54,54])props.push(prop('tree',x,side*74,.96,.96,6.2));
    }
    for(const z of [-62,62])props.push(prop('crate',side*32,z,2.8,2.8,1.8));
  }
  return props;
}
