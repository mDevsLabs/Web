import * as T from 'three';
import { terrainNormalAt } from '../blackworld/terrain.ts';
import type { Actor } from '../ai.ts';
import { moveCharacter } from '../character-physics.ts';
import { createGrenade,disposeEquipment } from '../equipment.ts';
import { clamp,distance,rayBox,visible } from '../math.ts';
import { combineCollisionBoxes } from '../spatial.ts';
import type { Box,Vec3 } from '../types.ts';
import { setGrenadeHandKind } from '../viewmodel.ts';
import { World } from '../world.ts';
import { addKnockback,blastExposure,blastFalloff,blastFlash,blastKnockback,blastShake,coverFactor,decayKnockback } from './blast.ts';
import {
  ballisticVelocity,blastImpulse,createGrenadeBody,FUSE_BY_KIND,fuseGlow,grenadeReach,grenadeSpeed,stepGrenade,throwVelocity,
} from './grenade-physics.ts';
import { startThrow } from './grenade-throw.ts';
import { SMOKE_LIFETIME,SMOKE_RADIUS,smokeDensity } from './smoke.ts';
import { spatialDistance } from './targeting.ts';

import type { Game } from '../game.ts';

/** Vitesse d'impact (m/s) au-dessus de laquelle un rebond s'entend. */
const BOUNCE_SOUND_SPEED=2.5;
/** Tampon de boîtes réutilisé par les grenades pour zéro allocation par pas. */
const GRENADE_BOX_BUF:Box[]=[];

function triggerExplosiveBlast(this:Game,p:Vec3,owner:Actor,radius:number,maxDmg:number,kind:'grenade'|'shot'){
  this.effects.explosion({x:p.x,y:p.y+.3,z:p.z});
  this.effects.debrisBurst?.({x:p.x,y:p.y+.25,z:p.z},18,0x49443c,9);
  this.effects.emit({x:p.x,y:p.y+.25,z:p.z},22,0x3b3f39,24,14,.028,.9);
  if(!this.blackworld&&this.classicDestructibles){
    this.classicDestructibles.applyBlastAt(p,radius,owner,{
      actors:this.actors,props:this.world.map.props,player:this.player,barrelMeshes:this.world.barrelMeshes,
      onDamage:(t,amt,src)=>this.damage(t,amt,src,false,'grenade'),
      onShake:(amt)=>{this.blastShake=Math.max(this.blastShake??0,amt*(this.settings?.cameraShake?1:0));},
      onExplosionVisual:(pos)=>{this.effects.explosion(pos);this.effects.debrisBurst?.(pos,20,0x4a3d34,9.5);},
      onIgniteSmoke:(pos)=>{this.effects.emit(pos,6,0xff8e36,3.2,2,.04,.35);this.effects.puff(pos,2,.55,.85,0x363432);},
      onExplosionAudio:(dist)=>this.audio.explosion(dist,this.indoor),
      onNoise:(pos,r,team)=>{this.noises.push({x:pos.x,y:pos.y,z:pos.z,team,time:this.time,radius:r});},
    });
  }
  this.world.openWorld?.impulsePropsAt(p,radius+4,12);
  this.blackworld?.vehicles.blast(p,radius+2,owner.player);
  this.blackworld?.onExplosion(p,radius,owner.player);
  this.world.openWorld?.destructibles.handleBlast(p,radius+1,this.effects,this.audio,(x,z)=>this.world.openWorld?.rebuildChunkAt(x,z));
  this.world.openWorld?.glassPanels.handleBlast(p,radius+2,this.effects,this.audio,this.player);
  const blastDistance=distance(p,this.player);
  this.blastShake=Math.max(this.blastShake??0,blastShake(blastDistance,radius)*(this.settings?.cameraShake?1:0));
  this.damageFlash=Math.max(this.damageFlash??0,blastFlash(blastDistance,radius)*.32);
  this.audio.explosion(blastDistance,this.indoor);
  // Le souffle réveille et repousse les grenades voisines (réaction en chaîne).
  for(const other of this.grenades){if(other.kind==='rocket')continue;blastImpulse(other.body,p,radius+2,9);}
  if(owner.player&&this.world.openWorld?.aerialTraffic){
    const airHits=this.world.openWorld.aerialTraffic.blastDamage(p,radius+6,maxDmg);
    for(const h of airHits){
      this.hitTime=.24;this.headshot=h.destroyed;
      if(h.destroyed&&h.reward){this.blackworld?.onAircraftDowned(h.reward);}
      else{this.blackworld?.noteAircraftHit(h.label,h.hp,h.maxHp,h.retaliating);}
    }
  }
  const dyn=this.world.dynamicCollisionBoxes?.()??[],origin={x:p.x,y:p.y+.45,z:p.z};
  const clear=(from:Vec3,to:Vec3)=>visible(from,to,this.world.map.props,dyn);
  for(const a of this.actors){
    const bwCanDamage=this.config?.mode==='blackworld'&&owner.player&&this.blackworld?.canDamageNpc(a.id);
    if(!a.alive||(a.team===owner.team&&a!==owner&&!bwCanDamage))continue;
    const d=spatialDistance({x:a.x,y:a.y+.8,z:a.z},p);
    if(d>=radius)continue;
    const feet={x:a.x,y:a.y,z:a.z},exposure=blastExposure(origin,feet,a.crouch,clear);
    if(a.protectedTime<=0){
      const push=addKnockback({x:a.knockX??0,z:a.knockZ??0},blastKnockback(feet,origin,radius,exposure));
      a.knockX=push.x;a.knockZ=push.z;
    }
    this.damage(a,blastFalloff(d,radius)*maxDmg*coverFactor(exposure)*(a===owner?.6:1),owner,false,kind);
  }
}

/** Applique le recul des explosions : glissement amorti, bloqué par les murs et les autres personnages. */
function applyKnockback(this:Game,dt:number):void{
  for(const a of this.actors){
    const kx=a.knockX??0,kz=a.knockZ??0;
    if(kx===0&&kz===0)continue;
    if(!a.alive||(a.player&&(this.blackworld?.vehicles.active||this.blackworld?.trams.isPlayerInTram||this.blackworld?.metro.isPlayerInMetro||this.blackworld?.buses.isPlayerInBus||this.blackworld?.trucks.isPlayerInTruck||this.activeLadder||this.climbExit))){a.knockX=0;a.knockZ=0;continue;}
    const boxes=combineCollisionBoxes(this.world.map.props,this.world.dynamicCollisionBoxes?.()??[],a,3);
    const moved=moveCharacter(a,kx*dt,kz*dt,.39,boxes,this.world.map.width,this.world.map.depth,a.crouch?1.1:1.63,false,this.actors,a,.38,this.world.map.groundHeight);
    a.x=moved.x;a.z=moved.z;
    a.knockX=decayKnockback(kx,dt);a.knockZ=decayKnockback(kz,dt);
  }
}

export function launchRocket(this:Game,a:Actor,dir:Vec3):void{
  const mesh=createGrenade();mesh.scale.setScalar(.75);
  const origin=this.eye(a);
  mesh.position.set(origin.x+dir.x*.55,origin.y+dir.y*.55-.08,origin.z+dir.z*.55);
  this.scene.add(mesh);
  this.grenades.push({
    mesh,
    body:createGrenadeBody(mesh.position,{x:dir.x*34,y:dir.y*34+2.4,z:dir.z*34}),
    owner:a,
    kind:'rocket',
    radius:a.weapon.splashRadius??5.2,
    damage:a.weapon.damage,
  });
}

export function throwGrenade(this:Game,requested:'frag'|'smoke'|'flash'='frag'):void{
  if(this.state!=='playing'||!this.player.alive||this.isSwimming||this.activeLadder||this.climbExit||this.blackworld?.vehicles.active||this.blackworld?.trams.isPlayerInTram||this.blackworld?.metro.isPlayerInMetro||this.blackworld?.buses.isPlayerInBus||this.blackworld?.trucks.isPlayerInTruck||this.blackworld?.shouldHideWeapon?.()||(this.blackworld as {isRidingActivity?:()=>boolean}|null)?.isRidingActivity?.()||(this.grenadeThrow?.phase??'idle')!=='idle')return;
  let kind:'frag'|'smoke'|'flash'|null=null;
  if(requested==='smoke'&&(this.smokeCount??0)>0){kind='smoke';this.smokeCount--;}
  else if(requested==='flash'&&(this.flashCount??0)>0){kind='flash';this.flashCount--;}
  else if(requested==='frag'&&this.grenadeCount>0){kind='frag';this.grenadeCount--;}
  else if(this.grenadeCount>0){kind='frag';this.grenadeCount--;}
  else if((this.smokeCount??0)>0){kind='smoke';this.smokeCount--;}
  else if((this.flashCount??0)>0){kind='flash';this.flashCount--;}
  if(!kind)return;
  this.player.protectedTime=0;
  this.grenadeThrow=startThrow(kind);
  setGrenadeHandKind(this.grenadeHand,kind);
  this.audio.grenadePin();
}

/** Relâchement effectif : c'est ici, et seulement ici, que le projectile naît. */
export function releaseGrenade(this:Game,kind:'frag'|'smoke'|'flash'):void{
  if(this.state!=='playing'||!this.player.alive)return;
  const p=this.eye(this.player),pitch=this.player.pitch+.22,dir=new T.Vector3(-Math.sin(this.player.yaw)*Math.cos(pitch),Math.sin(pitch),-Math.cos(this.player.yaw)*Math.cos(pitch));
  let release=.6;
  const dynRelease=this.world.dynamicCollisionBoxes?.()??[];
  for(const prop of combineCollisionBoxes(this.world.map.props,dynRelease,p,2)){if(prop.passBullets)continue;const hit=rayBox(p,{x:dir.x,y:dir.y,z:dir.z},prop,.75);if(hit!==null)release=Math.min(release,Math.max(.08,hit-.13));}
  const mesh=createGrenade(kind);
  mesh.position.set(p.x+dir.x*release,p.y+dir.y*release,p.z+dir.z*release);
  mesh.rotation.set(Math.random()*Math.PI,Math.random()*Math.PI,Math.random()*Math.PI);
  this.scene.add(mesh);
  this.grenades.push({
    mesh,
    body:createGrenadeBody(mesh.position,throwVelocity(this.player.yaw,this.player.pitch,this.settings?.grenadePower??1,this.player.vx,this.player.vz,this.grounded?0:this.velocityY,this.isSprinting,this.player.crouch)),
    owner:this.player,
    kind,
  });
  this.audio.grenadeThrow();this.recoil=.1;this.viewKick=Math.min(1,(this.viewKick??0)+.2);
}
export function throwBotGrenade(this:Game,a:Actor,target:Vec3,kind:'frag'|'smoke'='frag'):void{
  const p=this.eye(a),from={x:p.x,y:p.y+.15,z:p.z},mesh=createGrenade(kind);
  mesh.position.set(from.x,from.y,from.z);this.scene.add(mesh);
  // Même gravité que la simulation : le bot vise une trajectoire que la physique reproduit.
  this.grenades.push({mesh,body:createGrenadeBody(from,ballisticVelocity(from,target,1.35)),owner:a,kind});
  this.hooks.event('grenade',{x:p.x,z:p.z});
}
export function melee(this:Game):void{
  if(this.state!=='playing'||!this.player.alive||this.isSwimming||this.player.fireTime>.1||this.activeLadder||this.climbExit||this.blackworld?.vehicles.active||this.blackworld?.trams.isPlayerInTram||this.blackworld?.metro.isPlayerInMetro||this.blackworld?.buses.isPlayerInBus||this.blackworld?.trucks.isPlayerInTruck||this.blackworld?.shouldHideWeapon?.()||(this.blackworld as {isRidingActivity?:()=>boolean}|null)?.isRidingActivity?.()||(this.grenadeThrow?.phase??'idle')!=='idle')return;
  const isKnife=!!this.player.weapon.melee;
  this.player.fireTime=isKnife?this.player.weapon.fireInterval:.58;
  this.meleeTime=.42;this.inspectTime=0;
  this.recoil=isKnife?.09:.14;this.audio.shot('knife',0,0,this.indoor);
  const range=isKnife?this.player.weapon.range:2.3,dmg=isKnife?this.player.weapon.damage:70;
  for(const a of this.actors){
    if(!a.alive||a.team===this.player.team||spatialDistance(a,this.player)>range)continue;
    const direction=new T.Vector3(a.x-this.player.x,0,a.z-this.player.z).normalize(),forward=new T.Vector3(-Math.sin(this.player.yaw),0,-Math.cos(this.player.yaw));
    if(direction.dot(forward)>.6&&visible(this.eye(this.player),this.eye(a),this.world.map.props,this.world.dynamicCollisionBoxes?.()??[])){
      this.damage(a,dmg,this.player,false,'melee');this.hitTime=.2;this.audio.hit(false);
      if(isKnife)this.awardXP(this.player.weapon.id,130,a.hp<=0);
      break;
    }
  }
}
export function updateGrenades(this:Game,dt:number):void{
  // Le rendu du nuage lit l'état pur : durée, rayon, densité.
  if(this.smokeClouds?.length){
    for(let i=this.smokeClouds.length-1;i>=0;i--){
      if(this.time-this.smokeClouds[i].bornAt>=SMOKE_LIFETIME)this.smokeClouds.splice(i,1);
    }
  }
  const smokeHere=this.smokeClouds?.reduce((max,c)=>Math.max(max,smokeDensity(c,this.eye(this.player),this.time)),0)??0;
  this.audio?.updateSmoke?.(smokeHere);
  if(this.grenades.length){
    const groundHeight=this.world.map.groundHeight;
    const bounds={
      halfWidth:this.world.map.width/2,
      halfDepth:this.world.map.depth/2,
      groundHeight,
      groundNormal:groundHeight?terrainNormalAt:undefined,
    },dynProps=this.world.dynamicCollisionBoxes?.()??[];
    for(let i=this.grenades.length-1;i>=0;i--){
      const g=this.grenades[i],kind=g.kind??'frag',isRocket=kind==='rocket',body=g.body,p=g.mesh.position;
      const boxes=body.resting?[]:combineCollisionBoxes(this.world.map.props,dynProps,body,grenadeReach(body,dt),GRENADE_BOX_BUF);
      const step=stepGrenade(body,dt,boxes,bounds,kind,isRocket);
      p.set(body.x,body.y,body.z);
      if(isRocket){
        const speed=grenadeSpeed(body),dir=speed>1e-5?{x:body.vx/speed,y:body.vy/speed,z:body.vz/speed}:{x:0,y:-1,z:0};
        const actorHit=this.actors.some(a=>{
          if(!a.alive||a===g.owner)return false;
          const top=a.y+(a.crouch?1.15:1.78);
          return p.y>=a.y-.15&&p.y<=top&&Math.hypot(a.x-p.x,a.z-p.z)<.72;
 });
        const airRocketHit=g.owner.player&&this.world.openWorld?.aerialTraffic?this.world.openWorld.aerialTraffic.raycastHit({x:p.x,y:p.y,z:p.z},dir,speed*dt+4,0,'launcher',true):null;
        if(step.contact||actorHit||airRocketHit||body.age>FUSE_BY_KIND.rocket){
   const floorY=groundHeight?groundHeight(p.x,p.z):0;
   const at={x:p.x,y:Math.max(floorY+.15,p.y),z:p.z};
   this.scene.remove(g.mesh);disposeEquipment(g.mesh);this.grenades.splice(i,1);
          triggerExplosiveBlast.call(this,at,g.owner,g.radius??5.2,g.damage??118,'shot');
          continue;
        }
      }else if(step.impactSpeed>BOUNCE_SOUND_SPEED){
        this.audio.grenadeBounce(distance(p,this.player),step.impactSpeed);
      }
      if(!body.resting){g.mesh.rotation.x+=body.spinX*dt;g.mesh.rotation.y+=body.spinY*dt;g.mesh.rotation.z+=body.spinZ*dt;}
      const fuseLimit=FUSE_BY_KIND[kind],fuse=g.mesh.getObjectByName('fuse-light') as T.Mesh<T.BufferGeometry,T.MeshStandardMaterial>|undefined;
      if(fuse)fuse.material.emissiveIntensity=fuseGlow(body.age,fuseLimit);
      if(body.age<=fuseLimit)continue;
      const at={x:p.x,y:p.y,z:p.z};
      this.scene.remove(g.mesh);disposeEquipment(g.mesh);this.grenades.splice(i,1);
      if(kind==='smoke'){
        this.effects.smokeCloudBurst(at);this.audio.smokeHiss();
        this.smokeClouds.push({x:at.x,y:at.y+1.1,z:at.z,radius:SMOKE_RADIUS,bornAt:this.time,intensity:1});
      }else if(kind==='flash'){
        this.effects.flashBurst({x:at.x,y:at.y+.25,z:at.z});this.audio.flashbang();
        for(const a of this.actors){
   if(!a.alive)continue;
   const d=spatialDistance(this.eye(a),at);
          if(d<12&&visible({x:at.x,y:at.y+.3,z:at.z},this.eye(a),this.world.map.props,dynProps)){
     const weight=1-d/12;
            if(a.player)this.flashBlind=Math.max(this.flashBlind,Math.min(1,weight*1.35));
     else a.blindUntil=Math.max(a.blindUntil??0,this.time+2.8*weight);
   }
        }
      }else{
 triggerExplosiveBlast.call(this,at,g.owner,8,135,'grenade');
      }
    }
  }
  applyKnockback.call(this,dt);
}
