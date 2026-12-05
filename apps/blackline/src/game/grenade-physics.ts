/**
 * Physique pure des grenades et roquettes (aucun Three.js, testable sans GPU).
 *
 * - sous-pas adaptatifs : un projectile rapide ne traverse jamais une cloison fine ;
 * - rebond selon la surface (sol, mur), avec frottement et seuil anti-tremblement ;
 * - roulement avec décélération puis état « au repos » (plus aucun calcul) ;
 * - trajectoire balistique des bots calculée avec la MÊME gravité que la simulation ;
 * - réveil d'une grenade au repos par un souffle voisin.
 */

import { surfaceNormal } from '../combat-motion.ts';
import { clamp,rayBox } from '../math.ts';
import type { Box,Vec3 } from '../types.ts';

export type GrenadeKind='frag'|'smoke'|'flash'|'rocket';

/** Rayon de collision du projectile (m). */
export const GRENADE_RADIUS=.12;
/** Gravité des grenades (m/s²). Partagée avec le tir balistique des bots. */
export const GRENADE_GRAVITY=12;
export const GRAVITY_BY_KIND:Readonly<Record<GrenadeKind,number>>={frag:GRENADE_GRAVITY,smoke:GRENADE_GRAVITY,flash:GRENADE_GRAVITY,rocket:9.8};
/** Durée de mèche (s) avant l'effet. */
export const FUSE_BY_KIND:Readonly<Record<GrenadeKind,number>>={frag:2.5,smoke:1.5,flash:1.2,rocket:3.2};

const MAX_SUBSTEP_DISTANCE=.25;
const MAX_SUBSTEPS=10;
const FLOOR_RESTITUTION=.38;
const WALL_RESTITUTION=.5;
const SOFT_RESTITUTION=.12;
/** Sous cette vitesse d'impact (m/s), le rebond est amorti pour éviter le tremblement. */
const SOFT_IMPACT_SPEED=1.6;
const FLOOR_FRICTION=.25;
const WALL_FRICTION=.12;
/** Décélération de roulement sur une surface horizontale (m/s²). */
const ROLL_DECEL=4.5;
const REST_HORIZONTAL_SPEED=.3;
const REST_VERTICAL_SPEED=.6;
const VISUAL_ROLL_RADIUS=.06;
const MAX_SPIN=30;
const BOUNDS_MARGIN=.15;

export interface GrenadeBody {
  x:number;y:number;z:number;
  vx:number;vy:number;vz:number;
  /** Secondes écoulées depuis le lancer (mèche). */
  age:number;
  /** Vitesses angulaires visuelles (rad/s) autour de X, Y et Z. */
  spinX:number;spinY:number;spinZ:number;
  resting:boolean;
  bounces:number;
}
export interface GrenadeBounds {
  halfWidth:number;
  halfDepth:number;
  groundHeight?:(x:number,z:number)=>number;
  groundNormal?:(x:number,z:number)=>Vec3;
}
export interface GrenadeStep {
  /** Au moins un contact (sol, mur ou objet) pendant ce pas. */
  contact:boolean;
  box:Box|null;
  normal:Vec3|null;
  /** Plus forte vitesse d'impact normale (m/s) : sert au son de rebond. */
  impactSpeed:number;
}

export function createGrenadeBody(position:Vec3,velocity:Vec3):GrenadeBody {
  return {x:position.x,y:position.y,z:position.z,vx:velocity.x,vy:velocity.y,vz:velocity.z,age:0,spinX:8,spinY:4,spinZ:6,resting:false,bounces:0};
}

export function grenadeSpeed(b:GrenadeBody):number {return Math.hypot(b.vx,b.vy,b.vz);}

/** Rayon de recherche des colliders à fournir à `stepGrenade` pour ce pas. */
export function grenadeReach(b:GrenadeBody,dt:number):number {return grenadeSpeed(b)*dt+3;}

/** Vitesse initiale pour atteindre `to` après `flight` secondes, sous la gravité des grenades. */
export function ballisticVelocity(from:Vec3,to:Vec3,flight:number,gravity=GRENADE_GRAVITY):Vec3 {
  const t=Math.max(.2,flight);
  return {x:(to.x-from.x)/t,y:(to.y-from.y+.5*gravity*t*t)/t,z:(to.z-from.z)/t};
}

/**
 * Vitesse de lancer du joueur.
 *
 * Le projectile conserve l'inertie horizontale du joueur, la vitesse verticale
 * d'un saut et une petite composante vers le haut. Le sprint fatigue le geste,
 * l'accroupissement le stabilise ; `power` vient du réglage de confort.
 */
export function throwVelocity(
  yaw:number,
  pitch:number,
  power=1,
  playerVx=0,
  playerVz=0,
  vertical=0,
  sprint=false,
  crouch=false
):Vec3 {
  const speed=(sprint?12.2:14)*clamp(power,.65,1.2)*(crouch?1.04:1);
  const angle=pitch+.22;
  const horizontal=Math.cos(angle)*speed;
  return {
    x:-Math.sin(yaw)*horizontal+playerVx,
    y:Math.sin(angle)*speed+2.5+vertical*.6,
    z:-Math.cos(yaw)*horizontal+playerVz,
  };
}

/** Intensité de l'émissif de mèche : clignotement qui accélère jusqu'à l'explosion. */
export function fuseGlow(age:number,fuse:number):number {
  const progress=clamp(age/Math.max(.1,fuse),0,1);
  return 1+progress*progress*4*(.5+.5*Math.sin(age*(18+34*progress)));
}

/** Réveille une grenade au repos et la pousse loin d'une explosion. Renvoie true si elle a été touchée. */
export function blastImpulse(b:GrenadeBody,origin:Vec3,radius:number,strength:number):boolean {
  const dx=b.x-origin.x,dy=b.y-origin.y,dz=b.z-origin.z,d=Math.hypot(dx,dy,dz);
  if(d>=radius)return false;
  const falloff=1-d/radius,ux=d>1e-4?dx/d:1,uz=d>1e-4?dz/d:0;
  b.resting=false;
  b.vx+=ux*strength*falloff;b.vz+=uz*strength*falloff;b.vy+=strength*.45*falloff+1;
  b.spinX=8;b.spinY=4;b.spinZ=6;
  return true;
}

function rest(b:GrenadeBody):void {
  b.vx=0;b.vy=0;b.vz=0;b.spinX=0;b.spinY=0;b.spinZ=0;b.resting=true;
}

function bounce(b:GrenadeBody,normal:Vec3,vn:number,result:GrenadeStep,box:Box|null):void {
  const impact=-vn,floor=normal.y>.7;
  const restitution=impact<SOFT_IMPACT_SPEED?SOFT_RESTITUTION:floor?FLOOR_RESTITUTION:WALL_RESTITUTION;
  const keep=1-(floor?FLOOR_FRICTION:WALL_FRICTION);
  const tx=b.vx-vn*normal.x,ty=b.vy-vn*normal.y,tz=b.vz-vn*normal.z;
  b.vx=tx*keep-vn*restitution*normal.x;
  b.vy=ty*keep-vn*restitution*normal.y;
  b.vz=tz*keep-vn*restitution*normal.z;
  if(impact>SOFT_IMPACT_SPEED)b.bounces++;
  result.contact=true;
  if(impact>=result.impactSpeed){result.impactSpeed=impact;result.box=box;result.normal=normal;}
}

/** Un sous-pas. Renvoie true si la simulation doit s'arrêter (roquette au contact). */
function substep(b:GrenadeBody,h:number,gravity:number,boxes:readonly Box[],bounds:GrenadeBounds,stopOnContact:boolean,result:GrenadeStep):boolean {
  b.vy-=gravity*h;
  const speed=grenadeSpeed(b),len=speed*h;
  let onFloor=false;
  if(len>1e-6){
    const dx=b.vx/speed,dy=b.vy/speed,dz=b.vz/speed,origin={x:b.x,y:b.y,z:b.z},dir={x:dx,y:dy,z:dz};
    let best=Infinity,hit:Box|null=null;
    for(const box of boxes){
      if(box.passBullets)continue;
      const t=rayBox(origin,dir,box,len+GRENADE_RADIUS);
      if(t!==null&&t<best){best=t;hit=box;}
    }
    if(hit){
      const point={x:b.x+dx*best,y:b.y+dy*best,z:b.z+dz*best},normal=surfaceNormal(point,hit);
      const travel=Math.max(0,best-GRENADE_RADIUS);
      b.x+=dx*travel;b.y+=dy*travel;b.z+=dz*travel;
      if(best<1e-4){b.x+=normal.x*.03;b.y+=normal.y*.03;b.z+=normal.z*.03;}
      const vn=b.vx*normal.x+b.vy*normal.y+b.vz*normal.z;
      if(vn<0){
        if(stopOnContact){result.contact=true;result.box=hit;result.normal=normal;result.impactSpeed=-vn;return true;}
        bounce(b,normal,vn,result,hit);
        onFloor=normal.y>.7;
      }else{
        const remaining=Math.max(0,len-travel);
        b.x+=dx*remaining;b.y+=dy*remaining;b.z+=dz*remaining;
      }
    }else{
      b.x+=dx*len;b.y+=dy*len;b.z+=dz*len;
    }
  }
  const groundY=bounds.groundHeight?bounds.groundHeight(b.x,b.z):0;
  if(b.y<=groundY+GRENADE_RADIUS){
    b.y=groundY+GRENADE_RADIUS;
    const gn=bounds.groundNormal?bounds.groundNormal(b.x,b.z):{x:0,y:1,z:0};
    const vn=b.vx*gn.x+b.vy*gn.y+b.vz*gn.z;
    if(vn<0){
      if(stopOnContact){result.contact=true;result.normal=gn;result.impactSpeed=-vn;return true;}
      bounce(b,gn,vn,result,null);
    }
    onFloor=true;
  }
  const mx=bounds.halfWidth-BOUNDS_MARGIN,mz=bounds.halfDepth-BOUNDS_MARGIN;
  if(b.x<-mx){b.x=-mx;b.vx=Math.abs(b.vx)*.5;}else if(b.x>mx){b.x=mx;b.vx=-Math.abs(b.vx)*.5;}
  if(b.z<-mz){b.z=-mz;b.vz=Math.abs(b.vz)*.5;}else if(b.z>mz){b.z=mz;b.vz=-Math.abs(b.vz)*.5;}
  if(onFloor){
    const horizontal=Math.hypot(b.vx,b.vz);
    if(horizontal>0){const slowed=Math.max(0,horizontal-ROLL_DECEL*h)/horizontal;b.vx*=slowed;b.vz*=slowed;}
    b.spinX=clamp(b.vz/VISUAL_ROLL_RADIUS,-MAX_SPIN,MAX_SPIN);
    b.spinZ=clamp(-b.vx/VISUAL_ROLL_RADIUS,-MAX_SPIN,MAX_SPIN);
    if(Math.hypot(b.vx,b.vz)<REST_HORIZONTAL_SPEED&&Math.abs(b.vy)<REST_VERTICAL_SPEED){rest(b);}
  }
  return false;
}

/**
 * Avance un projectile de `dt` secondes.
 * `boxes` : colliders proches (voir `grenadeReach`). `stopOnContact` : la roquette s'arrête au premier contact.
 * Un projectile au repos ne coûte rien : seul son âge avance.
 */
export function stepGrenade(b:GrenadeBody,dt:number,boxes:readonly Box[],bounds:GrenadeBounds,kind:GrenadeKind='frag',stopOnContact=false):GrenadeStep {
  const result:GrenadeStep={contact:false,box:null,normal:null,impactSpeed:0};
  b.age+=dt;
  if(b.resting||dt<=0)return result;
  const gravity=GRAVITY_BY_KIND[kind],substeps=clamp(Math.ceil(grenadeSpeed(b)*dt/MAX_SUBSTEP_DISTANCE),1,MAX_SUBSTEPS),h=dt/substeps;
  for(let i=0;i<substeps;i++){
    if(substep(b,h,gravity,boxes,bounds,stopOnContact,result)||b.resting)break;
  }
  return result;
}
