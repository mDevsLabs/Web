/**
 * Chute à la mort : direction de la chute et pose du corps (module pur, sans Three.js).
 *
 * Les racines des soldats utilisent l'ordre d'Euler `YXZ` : le lacet (yaw) est appliqué en dernier,
 * l'inclinaison reste donc dans le repère du personnage. `fallPose` calcule les angles `x` et `z`
 * qui couchent le corps exactement vers la direction voulue, quel que soit son lacet.
 */

export const FALL_TILT=1.48;
/** Vitesse de recul (m/s) à partir de laquelle l'explosion impose la direction de chute. */
export const KNOCK_DECIDES=1.2;
/** Distance sous laquelle la direction de la source est jugée trop incertaine. */
const MIN_SOURCE_DISTANCE=.3;

export interface Dir {x:number;z:number;}
export interface FallPose {x:number;z:number;}

function normalize(d:Dir):Dir|null {
  const length=Math.hypot(d.x,d.z);
  return length<1e-6?null:{x:d.x/length,z:d.z/length};
}

/** Direction arrière du personnage : celle de la chute quand rien d'autre ne la décide. */
export function backward(yaw:number):Dir {return {x:Math.sin(yaw),z:Math.cos(yaw)};}

/**
 * Direction horizontale (unitaire) dans laquelle le corps tombe :
 * le recul d'un souffle s'il est net, sinon à l'opposé de la source, sinon en arrière.
 */
export function fallDirection(target:{x:number;z:number;yaw:number},source:{x:number;z:number}|null,knock:Dir={x:0,z:0}):Dir {
  if(Math.hypot(knock.x,knock.z)>=KNOCK_DECIDES){const d=normalize(knock);if(d)return d;}
  if(source){
    const dx=target.x-source.x,dz=target.z-source.z;
    if(Math.hypot(dx,dz)>=MIN_SOURCE_DISTANCE){const d=normalize({x:dx,z:dz});if(d)return d;}
  }
  return backward(target.yaw);
}

/** Angles d'Euler (ordre YXZ) `x` et `z` couchant le corps vers `direction` (monde), pour un lacet donné. */
export function fallPose(direction:Dir|null,yaw:number,tilt=FALL_TILT):FallPose {
  const d=(direction&&normalize(direction))??backward(yaw);
  const sinYaw=Math.sin(yaw),cosYaw=Math.cos(yaw);
  // Composantes locales : +X à droite, +Z vers l'arrière (le visage regarde -Z).
  const lx=d.x*cosYaw-d.z*sinYaw,lz=d.x*sinYaw+d.z*cosYaw;
  const sinTilt=Math.sin(tilt),cosTilt=Math.cos(tilt);
  return {x:Math.atan2(sinTilt*lz,cosTilt),z:-Math.asin(sinTilt*lx)};
}
