import { circleBlocked,clamp } from './math.ts';
import { nearBoxes } from './spatial.ts';
import { supportHeight } from './traversal.ts';
import type { Box,Vec3 } from './types.ts';

export interface SolidActor {
  id?:number;x:number;y:number;z:number;alive:boolean;crouch?:boolean;
}

export function actorBlocked(
  p:Vec3,
  r:number,
  actors:readonly SolidActor[]|undefined,
  self:SolidActor|undefined,
  height=1.63,
  otherRadius=.38,
):boolean {
  if(!actors?.length)return false;
  for(const o of actors){
    if(o===self||!o.alive)continue;
    const oh=o.crouch?1.1:1.72;
    if(p.y>=o.y+oh-.12||p.y+height<=o.y+.08)continue;
    if(Math.hypot(p.x-o.x,p.z-o.z)<r+otherRadius)return true;
  }
  return false;
}

/** Repousse proprement un acteur hors de tout chevauchement cylindrique avec un autre personnage. */
export function resolveActorSeparation(
  p:Vec3,
  actors:readonly SolidActor[]|undefined,
  self:SolidActor|undefined,
  boxes:Box[],
  width:number,
  depth:number,
  r=.39,
  otherRadius=.38,
  height=1.63,
):Vec3 {
  if(!actors?.length)return p;
  let x=p.x,z=p.z;
  for(let pass=0;pass<2;pass++){
    let pushed=false;
    for(const o of actors){
      if(o===self||!o.alive)continue;
      const oh=o.crouch?1.1:1.72;
      if(p.y>=o.y+oh-.12||p.y+height<=o.y+.08)continue;
      const dx=x-o.x,dz=z-o.z,d=Math.hypot(dx,dz),minR=r+otherRadius;
      if(d>=minR)continue;
      const ux=d>1e-4?dx/d:((o.id??0)%2?1:-1),uz=d>1e-4?dz/d:0;
      const nx=clamp(o.x+ux*minR,-width/2+r,width/2-r),nz=clamp(o.z+uz*minR,-depth/2+r,depth/2-r);
      if(!circleBlocked({x:nx,z:nz},r,boxes,p.y,height)){x=nx;z=nz;pushed=true;}
      else if(!circleBlocked({x:nx,z},r,boxes,p.y,height)){x=nx;pushed=true;}
      else if(!circleBlocked({x,z:nz},r,boxes,p.y,height)){z=nz;pushed=true;}
    }
    if(!pushed)break;
  }
  return {x,y:p.y,z};
}

export function moveCharacter(
  p:Vec3,
  dx:number,
  dz:number,
  r:number,
  boxes:Box[],
  width:number,
  depth:number,
  height=1.63,
  grounded=true,
  actors?:readonly SolidActor[],
  self?:SolidActor,
  otherRadius=.38,
  groundHeight?:(x:number,z:number,feetY?:number)=>number,
){
  let {x,y,z}=p;
  // Un dx/dz non fini (NaN/Inf) annulerait silencieusement le déplacement et
  // propagerait le NaN à la position : on le neutralise à zéro.
  if(!Number.isFinite(dx))dx=0;if(!Number.isFinite(dz))dz=0;
  const dist=Math.hypot(dx,dz);const steps=Number.isFinite(dist)?Math.max(1,Math.ceil(dist/.16)):1;
  const move=(nx:number,nz:number)=>{
    let nextY=y;
    if(groundHeight&&grounded){
      const curGround=groundHeight(x,z,y);
      const nextGround=groundHeight(nx,nz,y);
      const stepDist=Math.hypot(nx-x,nz-z);
      const nextBoxFloor=supportHeight({x:nx,z:nz},y+.55,boxes,groundHeight);
      const curBoxFloor=supportHeight({x,z},y+.55,boxes,groundHeight);
      const walkingOnStructure=nextBoxFloor>nextGround+.04||curBoxFloor>curGround+.04;
      // Bloque l'escalade des falaises verticales (> ~52°) hors escaliers/escalators/pontons porteurs.
      if(!walkingOnStructure&&nextGround-curGround>stepDist*1.28+.24&&y<=curGround+.25)return;
      if(!walkingOnStructure&&y<=curGround+.25&&nextGround>y&&nextGround<=y+.52)nextY=nextGround;
    }
    const blockedWorld=circleBlocked({x:nx,z:nz},r,boxes,nextY,height);
    const blockedActor=actorBlocked({x:nx,y:nextY,z:nz},r,actors,self,height,otherRadius);
    if(!blockedWorld&&!blockedActor){x=nx;z=nz;y=nextY;return;}
    if(!grounded||!blockedWorld)return;
    const candidates=nearBoxes(boxes,{x:nx,z:nz},r)
      .filter(b=>b.solid!==false)
      .map(b=>({top:(b.y??0)+b.h,maxStep:(b as {kind?:string}).kind==='stairs'?.46:.38}))
      .filter(c=>c.top>y+.001&&c.top<=y+c.maxStep)
      .map(c=>c.top)
      .sort((a,b)=>a-b);
    for(const top of candidates){
      if(!circleBlocked({x:nx,z:nz},r,boxes,top,height)&&!actorBlocked({x:nx,y:top,z:nz},r,actors,self,height,otherRadius)){x=nx;z=nz;y=top;return;}
    }
  };
  for(let i=0;i<steps;i++){move(clamp(x+dx/steps,-width/2+r,width/2-r),z);move(x,clamp(z+dz/steps,-depth/2+r,depth/2-r));}return {x,y,z};
}

/**
 * Expulse proprement un acteur (PNJ ou joueur) qui se retrouverait coincé à
 * l'intérieur d'un objet du décor (banc, jardinière, arbre, véhicule garé…)
 * vers le point libre le plus proche.
 */
export function unstickActorFromProps(
  p:Vec3,
  r:number,
  boxes:Box[],
  width:number,
  depth:number,
  height=1.63,
  isForbidden?:(x:number,z:number)=>boolean,
):Vec3 {
  if(!circleBlocked({x:p.x,z:p.z},r,boxes,p.y,height))return p;
  for(const radius of [0.45,0.85,1.3,1.85,2.5,3.4]){
    for(let i=0;i<12;i++){
      const ang=(i/12)*Math.PI*2;
      const nx=clamp(p.x+Math.cos(ang)*radius,-width/2+r,width/2-r);
      const nz=clamp(p.z+Math.sin(ang)*radius,-depth/2+r,depth/2-r);
      if(isForbidden?.(nx,nz))continue;
      if(!circleBlocked({x:nx,z:nz},r,boxes,p.y,height)){
        return {x:nx,y:p.y,z:nz};
      }
    }
  }
  return p;
}
