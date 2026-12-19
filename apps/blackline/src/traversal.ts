import { circleBlocked,clamp,pointInBoxXZ } from './math.ts';
import { nearBoxes } from './spatial.ts';
import type { Box,Prop,Vec2,Vec3 } from './types.ts';

export const JUMP_SPEED=7.3;
export const GRAVITY=17.5;
export const COYOTE_TIME=.1;
export interface Ladder extends Vec2 { roofY:number; exit:Vec2; building:Prop; }
export function buildingLadder(b:Prop):Ladder {
  return {x:b.x-b.w*.34,z:b.z+b.d/2+.62,roofY:b.h+.22,exit:{x:b.x-b.w*.34,z:b.z+b.d/2-.8},building:b};
}
export function nearbyLadder(p:Vec3,props:Prop[]):Ladder|null {
  for(const b of props){if(b.kind!=='building')continue;const l=buildingLadder(b);
    const roof=p.y>=l.roofY-.3;
    if(p.y>=-.05&&p.y<=l.roofY+.5&&Math.abs(p.x-l.x)<1.05&&p.z>=(roof?l.exit.z-.25:b.z+b.d/2+.25)&&p.z<=l.z+1.25)return l;
  }return null;
}
export function ladderStep(l:Ladder,y:number,input:number,dt:number){
  const next=clamp(y+input*3.6*dt,0,l.roofY);
  return {y:next,finished:input>0&&next>=l.roofY?'roof':input<0&&next<=0?'ground':null};
}
// Support and landings use the top of the actual collider, including elevated objects and subterranean metro vaults.
export function supportHeight(p:Vec2,feet:number,boxes:Box[],groundHeight?:(x:number,z:number,feetY?:number)=>number){
  let floor=groundHeight?groundHeight(p.x,p.z,feet):(feet<-.1?-100:0);
  for(const b of nearBoxes(boxes,p,.4)){if(b.solid===false)continue;const top=(b.y??0)+b.h;
    if(top<=feet+.025&&pointInBoxXZ(p,.35,b))floor=Math.max(floor,top);
  }return floor;
}
export function verticalStep(p:Vec3,velocity:number,grounded:boolean,dt:number,boxes:Box[],height=1.63,groundHeight?:(x:number,z:number,feetY?:number)=>number){
  const terrainFloor=groundHeight?groundHeight(p.x,p.z,p.y):0;
  const floor=supportHeight(p,p.y,boxes,groundHeight);
  const hugBand=groundHeight&&Math.abs(floor-terrainFloor)<.03?.54:.42;
  if(grounded&&velocity<=0&&Math.abs(p.y-floor)<=hugBand){
    return {y:floor,velocity:0,grounded:true};
  }
  velocity-=GRAVITY*dt;let y=p.y+velocity*dt;
  if(velocity>0){
    for(const b of nearBoxes(boxes,p,.4)){if(b.solid===false)continue;const bottom=b.y??0;
      if(bottom>p.y+height-.01&&bottom<=y+height&&pointInBoxXZ(p,.3,b)){y=bottom-height;velocity=0;}
    }
  }else if(y<=floor){y=floor;velocity=0;grounded=true;return {y,velocity,grounded};}
  return {y,velocity,grounded:false};
}
export function ladderExitClear(l:Ladder,props:Prop[]){return !circleBlocked(l.exit,.36,props,l.roofY,1.63);}
/** Borne la hauteur caméra juste sous une dalle solide pour éviter le clipping plafond. */
export function clampCameraBelowCeiling(pos:Vec3,eyeY:number,boxes:Box[]):number {
  const minHead=pos.y+.45;
  let clamped=eyeY;
  for(const b of nearBoxes(boxes,pos,.45)){
    if(b.solid===false)continue;
    const bottom=b.y??0;
    if(bottom>pos.y+.55&&bottom<=clamped+.14&&pointInBoxXZ(pos,.28,b)){
      clamped=Math.min(clamped,Math.max(minHead,bottom-.12));
    }
  }
  return clamped;
}
/**
 * Valide un point de spawn ou une `lastPosition` sauvegardée : si la position
 * traverse un volume solide ou manque de hauteur sous plafond, on retombe sur
 * la position sûre de secours au niveau du sol extérieur.
 */
export function resolveSafeSpawnPosition(
  candidate:Vec3,
  fallback:Vec3,
  boxes:Box[],
  groundHeight?:(x:number,z:number,feetY?:number)=>number,
  playerHeight=1.63
):Vec3 {
  const terrainAt=(p:Vec2)=>groundHeight?groundHeight(p.x,p.z,candidate.y):0;
  const candTerrain=terrainAt(candidate);
  const candY=Math.max(candTerrain,supportHeight(candidate,Math.max(candTerrain,candidate.y),boxes,groundHeight));
  const candPos:Vec3={x:candidate.x,y:candY,z:candidate.z};
  const bodyBlocked=circleBlocked(candPos,.34,boxes,candY+.05,playerHeight-.1);
  let tightCeiling=false;
  for(const b of nearBoxes(boxes,candPos,.4)){
    if(b.solid===false)continue;
    const bottom=b.y??0;
    if(bottom>candY+.1&&bottom<candY+playerHeight+.05&&pointInBoxXZ(candPos,.28,b)){
      tightCeiling=true;
      break;
    }
  }
  if(Number.isFinite(candPos.x)&&Number.isFinite(candPos.y)&&Number.isFinite(candPos.z)&&!bodyBlocked&&!tightCeiling){
    return candPos;
  }
  const fbTerrain=groundHeight?groundHeight(fallback.x,fallback.z,fallback.y):0;
  const fbY=Math.max(fbTerrain,supportHeight(fallback,Math.max(fbTerrain,fallback.y),boxes,groundHeight));
  return {x:fallback.x,y:fbY,z:fallback.z};
}
export function roofProps(building:Prop):Prop[]{
  const b=building,roofY=b.h+.22,l=buildingLadder(b),wall=(x:number,z:number,w:number,d:number,h:number,y:number,color:number):Prop=>({kind:'wall',x,z,w,d,h,y,color});
  const props=[wall(b.x,b.z,b.w+.24,b.d+.24,.32,b.h-.1,0x505d5b)];
  // A real gap in the front parapet lets the ladder lead onto the roof.
  const left=b.x-b.w/2,right=b.x+b.w/2,gap=1.6;
  props.push(wall(b.x,b.z-b.d/2,b.w,.12,.42,roofY,0x69766d));
  for(const side of [-1,1])props.push(wall(b.x+side*b.w/2,b.z,.12,b.d,.42,roofY,0x69766d));
  props.push(wall((left+l.x-gap/2)/2,b.z+b.d/2,l.x-gap/2-left,.12,.42,roofY,0x69766d));
  props.push(wall((right+l.x+gap/2)/2,b.z+b.d/2,right-l.x-gap/2,.12,.42,roofY,0x69766d));
  props.push(wall(b.x+b.w*.2,b.z,1.75,1.5,.72,roofY,0x34403f));
  props.push(wall(b.x+b.w*.18,b.z+b.d*.28,2.5,.65,.88,roofY,0x66766b));
  return props;
}
