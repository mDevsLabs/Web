import type {Prop} from '../types.ts';
import {prop} from './props.ts';

/**
 * Arènes classiques élargies (184 × 152 m) : Port de Nereïs et Bastion Kestrel.
 * 8 bâtiments aux archétypes variés (les 4 premiers sont visitables sur 2 niveaux),
 * épaves de voitures/fourgonnettes, chariots, bidons explosifs, sacs de sable et décombres.
 */
export function classicProps(id:'harbor'|'outpost'):Prop[]{
  const harbor:Prop[]=[
    // 4 bâtiments visitables (entrepôts & hangars principaux)
    prop('building',-42,-34,15,13,10,0x5e6a6c,'ENTREPÔT 09',{style:'warehouse'}),
    prop('building',42,34,15,13,10,0x5a6568,'ENTREPÔT 04',{style:'warehouse'}),
    prop('building',-54,8,12,16,7.5,0x5d6864,'HANGAR NEREÏS',{style:'hangar'}),
    prop('building',54,-8,12,16,7.5,0x616b66,'HANGAR SÉCURITÉ',{style:'hangar'}),
    // 4 bâtiments secondaires variés (tours de contrôle & dépôts de quai)
    prop('building',-68,-52,11,11,11.5,0x657072,'TOUR OUEST',{style:'tower'}),
    prop('building',68,52,11,11,11.5,0x657072,'TOUR EST',{style:'tower'}),
    prop('building',-68,52,13,11,7,0x67726b,'DÉPÔT NORD',{style:'depot'}),
    prop('building',68,-52,13,11,7,0x67726b,'DÉPÔT SUD',{style:'depot'}),

    // Conteneurs portuaires (lignes de tir & chicanes)
    prop('container',-25,-9,12,3.6,3.4,0x2e5960,'NEREÏS / 021'),
    prop('container',25,9,12,3.6,3.4,0x8d5141,'NEREÏS / 017'),
    prop('container',-16,32,12,3.6,3.4,0x726e47,'NEREÏS / 044'),
    prop('container',16,-32,12,3.6,3.4,0x334f5a,'NEREÏS / 053'),
    prop('container',-32,22,3.6,10,3.4,0x874b3d,'06'),
    prop('container',32,-22,3.6,10,3.4,0x4d6660,'08'),
    prop('container',-72,-18,3.6,12,3.4,0x476168,'QUAI A'),
    prop('container',72,18,3.6,12,3.4,0x7a5042,'QUAI B'),
    prop('container',-12,-54,12,3.6,3.4,0x3f5b5d,'FRET 11'),
    prop('container',12,54,12,3.6,3.4,0x6c6648,'FRET 12'),

    // Voitures cassées, fourgonnettes & chariots élévateurs (nouveaux couverts tactiques)
    prop('wreck_car',-12,10,4.5,2.05,1.45,0x586266,undefined,{rotY:.22}),
    prop('wreck_car',12,-10,4.5,2.05,1.45,0x6d4a41,undefined,{rotY:Math.PI+.18}),
    prop('wreck_car',-46,42,4.5,2.05,1.45,0x4e5958,undefined,{rotY:-.35}),
    prop('wreck_car',46,-42,4.5,2.05,1.45,0x625a4c,undefined,{rotY:Math.PI-.28}),
    prop('wreck_van',-24,-42,5.6,2.25,2.25,0x5c686b,undefined,{rotY:.14}),
    prop('wreck_van',24,42,5.6,2.25,2.25,0x5b6359,undefined,{rotY:Math.PI+.12}),
    prop('forklift',-36,-10,2.8,1.5,2.35,0xb88b32,undefined,{rotY:.4}),
    prop('forklift',36,10,2.8,1.5,2.35,0xb88b32,undefined,{rotY:Math.PI+.35}),

    // Camions & groupes électrogènes
    prop('truck',-8,-40,6.8,3.1,3,0x666951),
    prop('truck',8,40,6.8,3.1,3,0x505a54),
    prop('generator',-52,-20,3.2,1.8,1.9,0x516058),
    prop('generator',52,20,3.2,1.8,1.9,0x516058),

    // Barrières, sacs de sable, décombres & caisses
    prop('barrier',-2,19,8,1.25,1.15),
    prop('barrier',2,-19,8,1.25,1.15),
    prop('barrier',-21,-21,1.25,7,1.15),
    prop('barrier',21,21,1.25,7,1.15),
    prop('sandbags',-46,-16,5.2,1.1,1.15,0x8d8267),
    prop('sandbags',46,16,5.2,1.1,1.15,0x8d8267),
    prop('rubble',-18,46,4.2,3.4,1.35,0x707470),
    prop('rubble',18,-46,4.2,3.4,1.35,0x707470),
    prop('crate',-9,9,3,3,2.2,0x736d50),
    prop('crate',9,-9,3,3,2.2,0x736d50),
    prop('crate',-42,26,2.4,2.4,1.7),
    prop('crate',42,-26,2.4,2.4,1.7),
    prop('wall',-3,-4,4.8,1,1.55),
    prop('wall',6,4,1,4.8,1.55),
    prop('crate',-38,-17,2.8,2.8,2),
    prop('crate',38,17,2.8,2.8,2),

    // Bidons explosifs stratégiques
    prop('barrel',-16,-14,.85,.85,1.18,0xb83a2d,undefined,{destructible:true,hp:45}),
    prop('barrel',16,14,.85,.85,1.18,0xb83a2d,undefined,{destructible:true,hp:45}),
    prop('barrel',-33,10,.85,.85,1.18,0xc4582a,undefined,{destructible:true,hp:45}),
    prop('barrel',33,-10,.85,.85,1.18,0xc4582a,undefined,{destructible:true,hp:45}),
    prop('barrel',-5,32,.85,.85,1.18,0xb83a2d,undefined,{destructible:true,hp:45}),
    prop('barrel',5,-32,.85,.85,1.18,0xb83a2d,undefined,{destructible:true,hp:45}),
  ];

  const outpost:Prop[]=[
    // 4 bâtiments visitables (bunkers & postes de commandement)
    prop('building',-42,-33,14,13,7.5,0x9c927d,'BASTION KESTREL',{style:'bunker'}),
    prop('building',42,33,14,13,7.5,0x918773,'BUNKER B-02',{style:'bunker'}),
    prop('building',-54,8,11,15,7,0x8f8675,'COMMS',{style:'depot'}),
    prop('building',54,-8,11,15,7,0x8f8675,'ARMURERIE',{style:'depot'}),
    // 4 bâtiments secondaires (tours radar & hangars désertiques)
    prop('building',-68,-52,10,10,11.5,0x998e78,'TOUR RADAR A',{style:'tower'}),
    prop('building',68,52,10,10,11.5,0x998e78,'TOUR RADAR B',{style:'tower'}),
    prop('building',-68,52,14,11,7.5,0x8d836f,'HANGAR NORD',{style:'hangar'}),
    prop('building',68,-52,14,11,7.5,0x8d836f,'HANGAR SUD',{style:'hangar'}),

    // Murs de fortification & conteneurs auxiliaires
    prop('wall',-22,-9,14,1.7,2.6,0x8b8170),
    prop('wall',22,9,14,1.7,2.6,0x8b8170),
    prop('container',-16,32,11,3.6,3.1,0x737652,'AUX / 01'),
    prop('container',16,-32,11,3.6,3.1,0x696b52,'AUX / 02'),
    prop('container',-72,-16,3.6,11,3.2,0x7b755b,'LOGISTIQUE'),
    prop('container',72,16,3.6,11,3.2,0x7b755b,'LOGISTIQUE'),
    prop('truck',-34,21,3.5,7.5,3,0x515848),
    prop('truck',34,-21,3.5,7.5,3,0x565e4e),

    // Épaves de voitures désertiques, camionnettes, rochers & sacs de sable
    prop('wreck_car',-13,11,4.5,2.05,1.45,0x7d6e56,undefined,{rotY:.32}),
    prop('wreck_car',13,-11,4.5,2.05,1.45,0x6c5e4b,undefined,{rotY:Math.PI+.25}),
    prop('wreck_car',-44,44,4.5,2.05,1.45,0x85745a,undefined,{rotY:-.22}),
    prop('wreck_car',44,-44,4.5,2.05,1.45,0x70614c,undefined,{rotY:Math.PI-.3}),
    prop('wreck_van',-24,-44,5.6,2.25,2.25,0x7e7861,undefined,{rotY:-.18}),
    prop('wreck_van',24,44,5.6,2.25,2.25,0x726d58,undefined,{rotY:Math.PI-.15}),
    prop('rock',-52,-18,4.2,3.6,2.4,0x8d7d63),
    prop('rock',52,18,4.2,3.6,2.4,0x8d7d63),
    prop('rock',-12,-54,4.8,3.8,2.6,0x948367),
    prop('rock',12,54,4.8,3.8,2.6,0x948367),
    prop('sandbags',-2,18,7.5,1.2,1.15,0xa89775),
    prop('sandbags',2,-18,7.5,1.2,1.15,0xa89775),
    prop('sandbags',-24,-22,1.2,6.8,1.15,0xa89775),
    prop('sandbags',24,22,1.2,6.8,1.15,0xa89775),
    prop('rubble',-36,-14,3.8,3.2,1.3,0x8e836e),
    prop('rubble',36,14,3.8,3.2,1.3,0x8e836e),
    prop('generator',-48,26,3.2,1.8,1.9,0x696856),
    prop('generator',48,-26,3.2,1.8,1.9,0x696856),

    // Caisses & murets centraux
    prop('crate',-9,6,3.2,3.2,2),
    prop('crate',9,-6,3.2,3.2,2),
    prop('crate',-40,28,2.4,2.4,1.6),
    prop('crate',40,-28,2.4,2.4,1.6),
    prop('wall',-3,-3,4.5,1.2,1.75),
    prop('wall',5,5,1.2,4.5,1.75),

    // Bidons explosifs
    prop('barrel',-18,16,.85,.85,1.18,0xb83a2d,undefined,{destructible:true,hp:45}),
    prop('barrel',18,-16,.85,.85,1.18,0xb83a2d,undefined,{destructible:true,hp:45}),
    prop('barrel',-30,-4,.85,.85,1.18,0xc4582a,undefined,{destructible:true,hp:45}),
    prop('barrel',30,4,.85,.85,1.18,0xc4582a,undefined,{destructible:true,hp:45}),
    prop('barrel',-8,-32,.85,.85,1.18,0xb83a2d,undefined,{destructible:true,hp:45}),
    prop('barrel',8,32,.85,.85,1.18,0xb83a2d,undefined,{destructible:true,hp:45}),
  ];

  return id==='harbor'?harbor:outpost;
}
