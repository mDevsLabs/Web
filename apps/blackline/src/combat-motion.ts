import { clamp,lerp } from './math.ts';
import type { Box,Vec3 } from './types.ts';

const smooth=(a:number,b:number,t:number)=>{const u=clamp((t-a)/(b-a),0,1);return u*u*(3-2*u);};
export function reloadPose(progress:number,tactical=false){
  const t=clamp(progress,0,1),tilt=smooth(0,.18,t)*(1-smooth(.88,1,t));
  const pull=smooth(.2,.42,t)*(1-smooth(.59,.8,t)),reach=smooth(.08,.2,t)*(1-smooth(.8,1,t));
  const bolt=tactical?0:smooth(.82,.88,t)*(1-smooth(.9,.97,t));
  return {
    pitch:.32*tilt,roll:-.32*tilt,drop:.065*tilt,
    magazineY:-.6*pull,magazineZ:.16*pull,magazineAngle:.24*pull,
    magazineVisible:t<.43||t>.57,handX:.03*reach,handY:-.08*reach-.48*pull,handZ:.12*reach+.12*pull,
    boltZ:.065*bolt,phase:t<.2?'PRISE DU CHARGEUR':t<.43?'EXTRACTION':t<.8?'INSERTION':t<.97?(tactical?'ENGAGEMENT':'VERROUILLAGE'):'PRÊT',
  };
}
/** Animation d’inspection fluide de l’arme en vue 1re personne. */
export function inspectPose(progress:number){
  const t=clamp(progress,0,1),w=Math.sin(t*Math.PI),sway=Math.sin(t*Math.PI*2);
  return {yaw:.62*w+.14*sway,roll:.42*w,pitch:-.18*w,x:-.09*w,y:.055*w,z:.1*w};
}
/** Animation d’attaque de mêlée au couteau / crosse en vue 1re personne. */
export function meleeSlashPose(progress:number){
  const t=clamp(progress,0,1),fwd=smooth(0,.28,t)*(1-smooth(.35,.95,t)),swing=smooth(.12,.45,t)*(1-smooth(.55,1,t));
  return {pitch:-.45*swing+.22*fwd,yaw:.65*fwd-1.35*swing,roll:-.68*swing,x:-.28*swing+.05*fwd,y:-.04*swing,z:-.26*fwd+.08*swing};
}
export const reloadProgress=(remaining:number,duration:number)=>remaining>0?clamp(1-remaining/Math.max(.01,duration),0,1):1;
export function surfaceNormal(point:Vec3,box:Box):Vec3 {
  let px=point.x-box.x,pz=point.z-box.z;
  if(box.obb&&box.rotY){const c=Math.cos(box.rotY),s=Math.sin(box.rotY);const lx=px*c-pz*s,lz=px*s+pz*c;px=lx;pz=lz;}
  const faces:[number,Vec3][]=[
    [Math.abs(px+box.w/2),{x:-1,y:0,z:0}],[Math.abs(px-box.w/2),{x:1,y:0,z:0}],
    [Math.abs(pz+box.d/2),{x:0,y:0,z:-1}],[Math.abs(pz-box.d/2),{x:0,y:0,z:1}],
    [Math.abs(point.y-(box.y??0)),{x:0,y:-1,z:0}],[Math.abs(point.y-((box.y??0)+box.h)),{x:0,y:1,z:0}],
  ];
  const n=faces.sort((a,b)=>a[0]-b[0])[0][1];
  if(box.obb&&box.rotY&&n.y===0){const c=Math.cos(box.rotY),s=Math.sin(box.rotY);return {x:n.x*c+n.z*s,y:0,z:-n.x*s+n.z*c};}
  return n;
}
export function tracerSegment(from:Vec3,to:Vec3,age:number,duration=.075){
  const dx=to.x-from.x,dy=to.y-from.y,dz=to.z-from.z,length=Math.hypot(dx,dy,dz);
  const head=clamp(age/duration,0,1),tail=Math.max(0,head-Math.min(7,length)/Math.max(.001,length));
  return {start:{x:lerp(from.x,to.x,tail),y:lerp(from.y,to.y,tail),z:lerp(from.z,to.z,tail)},end:{x:lerp(from.x,to.x,head),y:lerp(from.y,to.y,head),z:lerp(from.z,to.z,head)}};
}
