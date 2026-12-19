import { combineCollisionBoxes,someNearBox,someRayBox } from './spatial.ts';
import type { Box,Vec2,Vec3 } from './types.ts';
export const clamp=(v:number,a:number,b:number)=>Math.max(a,Math.min(b,v));
export const lerp=(a:number,b:number,t:number)=>a+(b-a)*t;
export const damp=(a:number,b:number,speed:number,dt:number)=>lerp(a,b,1-Math.exp(-speed*dt));
export function dampAngle(from:number,to:number,lambda:number,dt:number):number{let d=(to-from)%(Math.PI*2);if(d>Math.PI)d-=Math.PI*2;if(d<-Math.PI)d+=Math.PI*2;return from+d*(1-Math.exp(-lambda*dt));}
export const distance=(a:Vec2,b:Vec2)=>Math.hypot(a.x-b.x,a.z-b.z);
/** BL-30 : repliement scalaire dans [-π, π] sans `atan2(sin, cos)`. */
export function angleDiff(a:number,b:number):number{let d=(a-b)%(Math.PI*2);if(d>Math.PI)d-=Math.PI*2;else if(d<-Math.PI)d+=Math.PI*2;return d;}
export function seeded(seed:number) { let s=seed>>>0;return ()=>{s=(s+0x6D2B79F5)>>>0;let t=Math.imul(s^(s>>>15),1|s);t^=t+Math.imul(t^(t>>>7),61|t);return ((t^(t>>>14))>>>0)/4294967296;}; }
export function pointInBoxXZ(p:Vec2,r:number,b:Box):boolean {
  if(b.obb&&b.rotY){
    const cos=Math.cos(b.rotY),sin=Math.sin(b.rotY),dx=p.x-b.x,dz=p.z-b.z;
    const lx=dx*cos-dz*sin,lz=dx*sin+dz*cos;
    return Math.hypot(lx-clamp(lx,-b.w/2,b.w/2),lz-clamp(lz,-b.d/2,b.d/2))<r;
  }
  return Math.hypot(p.x-clamp(p.x,b.x-b.w/2,b.x+b.w/2),p.z-clamp(p.z,b.z-b.d/2,b.z+b.d/2))<r;
}
export function circleBlocked(p:Vec2,r:number,boxes:Box[],feet=0,height=1.1):boolean {
  return someNearBox(boxes,p,r,b=>b.solid!==false&&feet<b.h+(b.y??0)-.0001&&feet+height>(b.y??0)&&pointInBoxXZ(p,r,b));
}
export function moveCircle(p:Vec2,dx:number,dz:number,r:number,boxes:Box[],width:number,depth:number,feet=0):Vec2 {
  let x=p.x,z=p.z;
  const steps=Math.max(1,Math.ceil(Math.hypot(dx,dz)/Math.max(.1,r*.65)));
  for(let i=0;i<steps;i++){
    const nx=clamp(x+dx/steps,-width/2+r,width/2-r);
    if(!circleBlocked({x:nx,z},r,boxes,feet))x=nx;
    const nz=clamp(z+dz/steps,-depth/2+r,depth/2-r);
    if(!circleBlocked({x,z:nz},r,boxes,feet))z=nz;
  }
  return {x,z};
}
/** BL-30 : slab test déroulé en variables locales scalaires (zéro allocation de tableau). */
export function rayBox(origin:Vec3,dir:Vec3,box:Box,maxDistance=Infinity):number|null {
  if(box.solid===false)return null;
  let ox=origin.x,oy=origin.y,oz=origin.z,dx=dir.x,dy=dir.y,dz=dir.z;
  let minX=box.x-box.w/2,maxX=box.x+box.w/2,minZ=box.z-box.d/2,maxZ=box.z+box.d/2;
  if(box.obb&&box.rotY){
    const cos=Math.cos(box.rotY),sin=Math.sin(box.rotY),rx=origin.x-box.x,rz=origin.z-box.z;
    ox=rx*cos-rz*sin;oz=rx*sin+rz*cos;
    dx=dir.x*cos-dir.z*sin;dz=dir.x*sin+dir.z*cos;
    minX=-box.w/2;maxX=box.w/2;minZ=-box.d/2;maxZ=box.d/2;
  }
  let lo=0,hi=maxDistance;
  // Axe X
  if(dx>-1e-8&&dx<1e-8){if(ox<minX||ox>maxX)return null;}
  else{let a=(minX-ox)/dx,b=(maxX-ox)/dx;if(a>b){const t=a;a=b;b=t;}if(a>lo)lo=a;if(b<hi)hi=b;if(lo>hi)return null;}
  // Axe Y
  const minY=box.y??0,maxY=minY+box.h;
  if(dy>-1e-8&&dy<1e-8){if(oy<minY||oy>maxY)return null;}
  else{let a=(minY-oy)/dy,b=(maxY-oy)/dy;if(a>b){const t=a;a=b;b=t;}if(a>lo)lo=a;if(b<hi)hi=b;if(lo>hi)return null;}
  // Axe Z
  if(dz>-1e-8&&dz<1e-8){if(oz<minZ||oz>maxZ)return null;}
  else{let a=(minZ-oz)/dz,b=(maxZ-oz)/dz;if(a>b){const t=a;a=b;b=t;}if(a>lo)lo=a;if(b<hi)hi=b;if(lo>hi)return null;}
  return lo;
}
export function raySphere(origin:Vec3,dir:Vec3,center:Vec3,r:number):number|null {
  const ox=origin.x-center.x,oy=origin.y-center.y,oz=origin.z-center.z;
  const b=ox*dir.x+oy*dir.y+oz*dir.z,c=ox*ox+oy*oy+oz*oz-r*r,d=b*b-c;
  if(d<0)return null;const near=-b-Math.sqrt(d);return near>=0?near:(-b+Math.sqrt(d)>=0?0:null);
}
const visibleDir:Vec3={x:0,y:0,z:0};
export function visible(a:Vec3,b:Vec3,boxes:Box[],dynamicBoxes?:Box[]):boolean {
  const len=Math.hypot(b.x-a.x,b.y-a.y,b.z-a.z);if(len<.001)return true;
  visibleDir.x=(b.x-a.x)/len;visibleDir.y=(b.y-a.y)/len;visibleDir.z=(b.z-a.z)/len;
  const maxD=len-.15;
  if(someRayBox(boxes,a,visibleDir,len,box=>!box.passBullets&&rayBox(a,visibleDir,box,maxD)!==null))return false;
  if(dynamicBoxes?.length){
    for(let i=0;i<dynamicBoxes.length;i++){
      const box=dynamicBoxes[i];
      if(box.solid===false||box.passBullets)continue;
      if(rayBox(a,visibleDir,box,maxD)!==null)return false;
    }
  }
  return true;
}
