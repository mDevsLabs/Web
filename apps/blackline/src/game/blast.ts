/**
 * Calculs purs d'une explosion : atténuation, exposition derrière un abri, recul.
 * Aucun Three.js : testable sans GPU.
 */

import { clamp } from '../math.ts';
import type { Vec3 } from '../types.ts';

/** Part du rayon où les dégâts sont maximaux. */
export const BLAST_CORE=.15;
/** Part des dégâts qui traverse un abri complet. */
export const MIN_COVER_FACTOR=.22;
/** Vitesse maximale de recul horizontal (m/s). */
export const MAX_KNOCKBACK=6.5;
/** Amplitude maximale de secousse caméra provoquée par une explosion. */
export const MAX_BLAST_SHAKE=1;
const KNOCKBACK_RATE=5;
const KNOCKBACK_STOP=.15;

export interface Knock {x:number;z:number;}

/** Atténuation 0..1 : plein effet au cœur, décroissance douce jusqu'au bord. */
export function blastFalloff(distance:number,radius:number):number {
  if(radius<=0||distance>=radius)return 0;
  const core=radius*BLAST_CORE;
  if(distance<=core)return 1;
  return Math.pow((radius-distance)/(radius-core),1.25);
}

/** Trois points du corps (jambes, torse, tête) servant à tester l'exposition. */
export function exposureSamples(feet:Vec3,crouch:boolean):Vec3[] {
  const heights=crouch?[.2,.6,.95]:[.3,1,1.6];
  return heights.map(dy=>({x:feet.x,y:feet.y+dy,z:feet.z}));
}

/** Fraction du corps (0, 1/3, 2/3, 1) en ligne de vue de l'explosion. */
export function blastExposure(origin:Vec3,feet:Vec3,crouch:boolean,isClear:(from:Vec3,to:Vec3)=>boolean):number {
  const samples=exposureSamples(feet,crouch);
  let clear=0;
  for(const point of samples)if(isClear(origin,point))clear++;
  return clear/samples.length;
}

/** Multiplicateur de dégâts selon l'exposition : un abri complet laisse passer `MIN_COVER_FACTOR`. */
export function coverFactor(exposure:number):number {
  return MIN_COVER_FACTOR+(1-MIN_COVER_FACTOR)*clamp(exposure,0,1);
}

/** Vitesse de recul horizontale, orientée à l'opposé de l'explosion. Nulle à la verticale exacte. */
export function blastKnockback(feet:Vec3,origin:Vec3,radius:number,exposure:number,strength=MAX_KNOCKBACK):Knock {
  const dx=feet.x-origin.x,dz=feet.z-origin.z,flat=Math.hypot(dx,dz);
  if(flat<1e-3)return {x:0,z:0};
  const power=strength*blastFalloff(Math.hypot(dx,feet.y+.9-origin.y,dz),radius)*(.25+.75*clamp(exposure,0,1));
  if(power<=0)return {x:0,z:0};
  return {x:dx/flat*power,z:dz/flat*power};
}

/** Cumule un recul en plafonnant la vitesse totale. */
export function addKnockback(current:Knock,add:Knock,max=MAX_KNOCKBACK):Knock {
  const x=current.x+add.x,z=current.z+add.z,speed=Math.hypot(x,z);
  if(speed<=max||speed<1e-9)return {x,z};
  return {x:x/speed*max,z:z/speed*max};
}

/** Amortissement exponentiel, indépendant de la fréquence d'image. Retombe à 0 sous le seuil. */
export function decayKnockback(value:number,dt:number):number {
  const next=value*Math.exp(-KNOCKBACK_RATE*dt);
  return Math.abs(next)<KNOCKBACK_STOP?0:next;
}

/**
 * Secousse caméra d'une explosion : pleine au cœur, nulle au bord du rayon.
 * Le calcul est pur pour que le ressenti soit testable sans scène Three.js.
 */
export function blastShake(distance:number,radius:number):number {
  if(radius<=0||distance>=radius)return 0;
  return clamp(blastFalloff(distance,radius)*1.15,0,MAX_BLAST_SHAKE);
}

/** Éclat visuel d'une explosion : plus fort près du cœur, nul au-delà du rayon. */
export function blastFlash(distance:number,radius:number):number {
  if(radius<=0||distance>=radius*1.7)return 0;
  return clamp(1-distance/(radius*1.7),0,1);
}
