import {freshMatchStats} from '../match-stats.ts';
import * as T from 'three';
import { terrainSurfaceAt } from '../blackworld/terrain.ts';
import { effectColor,ownsWeapon } from '../../lib/game/shop-catalog.js';
import type { Actor } from '../ai.ts';
import { aimDirection,shotSpread } from '../aim.ts';
import { rayPassesThroughBrokenCabin, raycastVehicleParts } from '../blackworld/vehicle-destructibles.ts';
import { surfaceNormal } from '../combat-motion.ts';
import type { ImpactMaterialKind } from '../effects.ts';
import { clamp } from '../math.ts';
import { ballisticDrop, classicImpactMaterial, penetrationModifier, ricochetVector } from './classic-ballistics.ts';
import { fallDirection } from './death-fall.ts';
import { upgradedWeapon } from '../progression.ts';
import { scoreElimination } from '../rules.ts';
import type { Vec3 } from '../types.ts';
import { WEAPONS,weaponById } from '../types.ts';
import { animateWeaponParts,setMuzzleColor } from '../viewmodel.ts';
import { createWeapon,disposeModel } from '../world.ts';
import * as ordnance from './ordnance.ts';
import { spatialDistance,traceShot } from './targeting.ts';

import type { Game } from '../game.ts';
export function switchWeapon(this:Game,id:string):void{
  if((this.grenadeThrow?.phase??'idle')!=='idle')return;
  if(!WEAPONS.some(w=>w.id===id)||!ownsWeapon(this.collection,id)||this.career&&!this.career.loadout.includes(id)){this.hooks?.event('notice',{text:'Débloquez cette arme dans la boutique.'});return;}
  const old=this.player.weapon;this.inventory.set(old.id,{ammo:this.player.ammo,reserve:this.player.reserve});
  const w=upgradedWeapon(weaponById(id),this.progress?.[id]),inv=this.inventory.get(w.id)??{ammo:w.mag,reserve:w.reserve};
  this.player.weapon=w;this.player.ammo=inv.ammo;this.player.reserve=inv.reserve;this.player.reloadTime=0;this.player.fireTime=.12;this.fireBuffer=0;this.aimAmount=0;this.reloadStage=0;this.shotPulse=0;this.viewKick=0;this.inspectTime=0;this.meleeTime=0;this.burstQueue=0;this.burstHeat=0;this.tacticalReload=false;
  const up=this.progress?.[id]?.equipped??[],upKey=up.join(',');
  this.gunScene.remove(this.gun);
  if(this.gunCache){
    const skin=this.progress?.[id]?.skin??'factory',key=upKey?`${w.id}:${skin}:${upKey}`:`${w.id}:${skin}`;
    const prevUp=this.gun.userData.upgradesKey??'',previous=prevUp?`${this.gun.userData.weaponId}:${this.gun.userData.skin??'factory'}:${prevUp}`:`${this.gun.userData.weaponId}:${this.gun.userData.skin??'factory'}`;
    if(this.gun.userData.weaponId)this.gunCache.set(previous,this.gun);
    this.gun=this.gunCache.get(key)??createWeapon(w,true,skin,up);
    this.gun.userData.upgradesKey=upKey;
    this.gunCache.set(key,this.gun);
    while(this.gunCache.size>8){const oldest=[...this.gunCache.keys()].find(k=>k!==key)!;disposeModel(this.gunCache.get(oldest)!);this.gunCache.delete(oldest);}
  }else {disposeModel(this.gun);this.gun=createWeapon(w,true,this.progress?.[id]?.skin??'factory',up);}
  setMuzzleColor(this.gun,effectColor(this.collection?.shot));this.gunScene.add(this.gun);animateWeaponParts(this.gun,1,0);this.recoil=.07;
  const previousSelf=this.visuals?.get(0);if(previousSelf){previousSelf.root.remove(previousSelf.weapon);disposeModel(previousSelf.weapon);const model=createWeapon(w,false,this.progress?.[w.id]?.skin??'factory',up);model.scale.setScalar(.8);model.position.set(.10,1.16,-.23);previousSelf.weapon=model;previousSelf.root.add(model);}
}

export function reloadPlayer(this:Game):void{
  if((this.grenadeThrow?.phase??'idle')!=='idle')return;
  const a=this.player;
  const chamberedCap=['ar','carbine','burst','smg','pdw','pistol'].includes(a.weapon.id)&&a.ammo>0?a.weapon.mag+1:a.weapon.mag;
  if(!a.alive||a.weapon.melee||a.reloadTime>0||a.ammo>=chamberedCap||a.reserve<=0)return;
  this.tacticalReload=a.ammo>0;
  const overcharge=this.time<(this.overchargeUntil??0)?.75:1;
  const dur=a.weapon.reload*(this.tacticalReload?.82:1)*overcharge;
  this.reloadDuration=dur;a.reloadTime=dur;this.reloadStage=0;this.inspectTime=0;this.burstQueue=0;
  this.audio.reload();this.hooks.event('reload',{tactical:this.tacticalReload});
}
export function firePlayer(this:Game,bufferPress=true):void{
  const a=this.player;if((this.grenadeThrow?.phase??'idle')!=='idle'||this.state!=='playing'||!a.alive||a.reloadTime>0||this.isSwimming||this.activeLadder||this.climbExit||this.blackworld?.vehicles.active||this.blackworld?.trams.isPlayerInTram||this.blackworld?.metro.isPlayerInMetro||this.blackworld?.buses.isPlayerInBus||this.blackworld?.trucks.isPlayerInTruck||(this.blackworld as {isRidingActivity?:()=>boolean}|null)?.isRidingActivity?.())return;
  if(bufferPress&&this.blackworld?.tryMinigameAction?.()){this.mouseDown=false;return;}
  if(this.blackworld?.shouldHideWeapon?.())return;
  if(bufferPress&&this.blackworld?.tryThrowHeldProp()){this.mouseDown=false;return;}
  if(a.weapon.melee){ordnance.melee.call(this);return;}
  if(a.fireTime>1e-6){if(bufferPress&&!a.weapon.automatic&&a.fireTime<=.12)this.fireBuffer=.12;return;}
  if(a.ammo<1){if(this.settings.autoReload!==false)this.reloadPlayer();return;}
  this.inspectTime=0;
  const mode=this.fireModes?.get(a.weapon.id)??(a.weapon.fireModes?.[0]??(a.weapon.automatic?'auto':'semi'));
  const sniper=a.weapon.id==='dmr'||a.weapon.id==='marksman';
  const spread=shotSpread(a.weapon.spread,this.aimAmount,Math.hypot(a.vx,a.vz),this.grounded,sniper,a.crouch,this.holdingBreath,this.burstHeat??0)*(this.time<(this.overchargeUntil??0)?.65:1);
  const yaw=a.yaw+(Math.random()-.5)*spread,pitch=a.pitch+(Math.random()-.5)*spread;
  const direction=aimDirection(yaw,pitch);
  this.shoot(a,direction);
  const interval=mode==='burst'?Math.max(.07,a.weapon.fireInterval*(a.weapon.id==='burst'?.24:1)):a.weapon.fireInterval;
  if(mode==='burst'&&bufferPress&&(this.burstQueue??0)===0&&a.ammo>0){
    const extra=Math.min((a.weapon.burstCount??3)-1,a.ammo);
    if(extra>0){this.burstQueue=extra;this.burstTimer=.075;}
  }
  a.fireTime=Math.max(-.04,a.fireTime)+(mode==='burst'&&this.burstQueue>0?.075:interval);
  this.fireBuffer=0;this.recoil=Math.min(.14,this.recoil+.04);this.burstHeat=Math.min(1.2,(this.burstHeat??0)+.18);this.shotPulse=1;this.viewKick=Math.min(1,this.viewKick+.4);this.shots++;this.blackworld?.notePlayerShot();
}
export function eye(this:Game,a:Actor):Vec3{return {x:a.x,y:a.y+(a.player?this.eyeHeight:a.crouch?1.08:1.6),z:a.z};}
export function shoot(this:Game,a:Actor,dir:Vec3):void{
    if(!a.alive||a.ammo<=0)return;
  a.ammo--;a.protectedTime=0;a.shotAge=0;const origin=this.eye(a);
  if(a.weapon.explosive){
    ordnance.launchRocket.call(this,a,dir);
    const d=a.player?0:spatialDistance(a,this.player),pan=Math.sin(Math.atan2(a.x-this.player.x,a.z-this.player.z)+this.player.yaw);
    this.audio.shot(a.weapon.id,d,pan,this.indoor);
    this.noises.push({x:a.x,y:origin.y,z:a.z,team:a.team,time:this.time,direction:{...dir},length:30});if(this.noises.length>70)this.noises.shift();
    return;
  }
  const pellets=a.weapon.pellets??1;let registered=false;
  const distName=this.blackworld?.currentDistrict;
  const surfKind=this.world.map.groundHeight?terrainSurfaceAt(a.x,a.z):'city';
  const matKind:ImpactMaterialKind=surfKind==='snow'||surfKind==='sled_track'||surfKind==='ice_pond'||distName==='givremur'?'snow':surfKind==='lakebed'||distName==='port_aigue'?'water':surfKind==='forest_floor'||surfKind==='grass'?'foliage':distName==='apex_chantier'?'metal':distName==='sylva'?'wood':'stone';
  for(let pellet=0;pellet<pellets;pellet++){
    const shotDir=pellets===1?dir:new T.Vector3(dir.x+(Math.random()-.5)*.065,dir.y+(Math.random()-.5)*.065,dir.z+(Math.random()-.5)*.065).normalize();
    const maxRange=pellets>1?a.weapon.range*2:Math.max(120,a.weapon.range*1.2);
    const dynProps=this.world.dynamicCollisionBoxes?.()??[];
    const ow=this.world.openWorld;

    let segOrigin={...origin};
    let remainingRange=maxRange;
    let totalDist=0;
    let finalEndpoint={x:origin.x+shotDir.x*maxRange,y:origin.y+shotDir.y*maxRange,z:origin.z+shotDir.z*maxRange};
    let penetrationScale=1;
    let segHitActor:Actor|null=null;
    let segHitBox:ReturnType<typeof traceShot>['box']=null;
    let segHead=false;
    let segGround=false;
    let segNearest=maxRange;
    let airHit:ReturnType<NonNullable<NonNullable<typeof ow>['aerialTraffic']>['raycastHit']>=null;

    for(let hop=0;hop<3;hop++){
      const traced=traceShot(segOrigin,shotDir,a,this.actors,this.world.map.props,remainingRange,0,dynProps,this.world.map.groundHeight);
      segNearest=traced.nearest;segHitActor=traced.target;segHitBox=traced.box;segHead=traced.head;segGround=traced.ground;

      // Mode classique : chute balistique longue portée + pénétration légère des caisses/sacs/épaves
      if(!this.blackworld&&!ow&&hop===0&&!segHitActor&&!segHitBox&&!segGround&&segNearest>35){
        const drop=ballisticDrop(segNearest,a.weapon.id);
        finalEndpoint={x:segOrigin.x+shotDir.x*segNearest,y:Math.max(.05,segOrigin.y+shotDir.y*segNearest-drop),z:segOrigin.z+shotDir.z*segNearest};
        totalDist+=segNearest;
        break;
      }

      // Test objets physiques de la Villa (vaisselle, bouteilles, tasses, pots) & micro-accessoires urbains
      const houseHit=this.blackworld?.housePhysics.raycastShot(segOrigin,shotDir,Math.min(segNearest,remainingRange))??null;
      const microHit=ow?.ambientDynamics?.raycastAndHit(segOrigin,shotDir,Math.min(houseHit?houseHit.dist:segNearest,remainingRange),this.effects,this.audio,this.player)??null;

      if(microHit&&microHit.dist<=(houseHit?houseHit.dist:segNearest)){
        totalDist+=microHit.dist;
        finalEndpoint=microHit.point;
        segHitActor=null;segHitBox=null;segGround=false;
        break;
      }

      if(houseHit&&houseHit.dist<=segNearest){
        const shotRes=this.blackworld!.housePhysics.applyShotHit(houseHit,shotDir);
        totalDist+=houseHit.dist;
        finalEndpoint=houseHit.point;
        if(!shotRes.brokenMat)this.effects.impact(houseHit.point,false,{x:-shotDir.x,y:-shotDir.y,z:-shotDir.z},false,'wood');
        segHitActor=null;segHitBox=null;segGround=false;
        break;
      }

      airHit=hop===0&&a.player&&ow?.aerialTraffic?ow.aerialTraffic.raycastHit(segOrigin,shotDir,segHitBox||segGround?segNearest:280,a.weapon.damage,a.weapon.id,false):null;
      const hitDist=airHit?airHit.dist:segNearest;
      totalDist+=hitDist;
      finalEndpoint={x:segOrigin.x+shotDir.x*hitDist,y:segOrigin.y+shotDir.y*hitDist,z:segOrigin.z+shotDir.z*hitDist};

      // Traversal balistique à travers l'habitacle d'un véhicule aux vitres déjà brisées
      if(!airHit&&!segHitActor&&segHitBox&&this.blackworld){
        const managed=this.blackworld.vehicles.findManagedByBox(segHitBox);
        const traffic=managed?null:ow?.roadTraffic?.findCarByBox(segHitBox)??null;
        const parked=managed||traffic?null:ow?.findParkedCarByBox(segHitBox)??null;
        const pose=managed
          ?{x:managed.x,y:managed.y,z:managed.z,yaw:managed.yaw,variant:managed.variant}
          :traffic
            ?{x:traffic.x,y:traffic.y,z:traffic.z,yaw:traffic.yaw,variant:traffic.variant}
            :parked
              ?{x:parked.placement.x,y:0,z:parked.placement.z,yaw:parked.placement.rotY,variant:parked.placement.variant}
              :null;
        const mask=managed?managed.damageMask:traffic?traffic.damageMask:parked?parked.mask:null;

        if(pose&&mask){
          const sub=raycastVehicleParts(segOrigin,shotDir,pose,mask,hitDist+3.5);
          if(sub){
            totalDist=totalDist-hitDist+sub.dist;
            finalEndpoint=sub.point;
            if(managed)managed.applyPart(sub.part);
            else if(traffic)traffic.applyPart(sub.part);
            else if(parked)ow?.damageParkedCarPart(parked.placement,sub.part);

            const dOpt=Math.hypot(sub.point.x-this.player.x,sub.point.z-this.player.z);
            this.effects.shatterBurst?.(sub.point,shotDir,'glass');
            if(sub.kind==='optic'||sub.kind==='beacon'){
              this.effects.impact(sub.point,false,{x:-shotDir.x,y:-shotDir.y,z:-shotDir.z},true,'glass');
              this.audio.glassSpark?.(dOpt);
            }else{
              this.audio.shatterGlass?.(dOpt);
            }
            if(managed)managed.damageVehicle(a.weapon.damage*0.45,a.player);
            break;
          }

          const exitOrigin=rayPassesThroughBrokenCabin(finalEndpoint,shotDir,pose,mask);
          if(exitOrigin&&hop<2){
            const skipDist=Math.hypot(exitOrigin.x-segOrigin.x,exitOrigin.y-segOrigin.y,exitOrigin.z-segOrigin.z);
            remainingRange=Math.max(0,remainingRange-skipDist);
            if(remainingRange>0.2){segOrigin=exitOrigin;continue;}
          }
        }
      }

      // Mode classique : pénétration légère des caisses en bois, sacs de sable et tôles d'épaves
      if(!this.blackworld&&!airHit&&!segHitActor&&segHitBox&&hop===0){
        const penMod=penetrationModifier(segHitBox,a.weapon);
        if(penMod>0){
          const hitMat=classicImpactMaterial(segHitBox.kind);
          this.effects.impact(finalEndpoint,false,surfaceNormal(finalEndpoint,segHitBox),hitMat==='metal',hitMat);
          const skip=Math.min(Math.max(segHitBox.w,segHitBox.d)+.25,2.8);
          remainingRange=Math.max(0,remainingRange-hitDist-skip);
          if(remainingRange>1){
            penetrationScale=penMod;
            segOrigin={x:finalEndpoint.x+shotDir.x*skip,y:finalEndpoint.y+shotDir.y*skip,z:finalEndpoint.z+shotDir.z*skip};
            continue;
          }
        }
      }
      break;
    }

    const direction=dir;dir=shotDir;
    const endpoint=finalEndpoint;
    const hitActor=segHitActor,hitBox=segHitBox,head=segHead,ground=segGround,nearest=segNearest;
    let muzzle:T.Vector3;if(a.player){this.gun.updateMatrixWorld(true);const local=(this.gun.userData.muzzle as T.Vector3).clone().applyMatrix4(this.gun.matrixWorld),depth=Math.min(.95,Math.max(.08,totalDist*.7)),scale=depth/Math.max(.05,-local.z)*Math.tan(T.MathUtils.degToRad(this.camera.fov/2))/Math.tan(T.MathUtils.degToRad(this.gunCamera.fov/2));local.set(local.x*scale,local.y*scale,-depth);this.camera.updateMatrixWorld(true);muzzle=this.camera.localToWorld(local);}else muzzle=new T.Vector3(origin.x+dir.x*.5,origin.y-.25,origin.z+dir.z*.5);this.effects.shot({x:muzzle.x,y:muzzle.y,z:muzzle.z},endpoint,a.player,a.weapon.model??a.weapon.id,a.player?this.collection?.shot:'standard');
    if(airHit){
      this.effects.impact(airHit.result.point,false,undefined,true,'metal');
      this.hitTime=.22;this.headshot=airHit.result.destroyed;
      if(this.settings?.hitmarkerSound!==false)this.audio.hit(airHit.result.destroyed);
      if(!registered){this.hits++;this.awardXP(a.weapon.id,22);registered=true;}
      if(airHit.result.destroyed&&airHit.result.reward){
        this.effects.aircraftExplosion(airHit.result.point);
        this.audio.explosion(totalDist);
        this.blackworld?.onAircraftDowned(airHit.result.reward);
      }else{
        this.blackworld?.noteAircraftHit(airHit.result.label,airHit.result.hp,airHit.result.maxHp,airHit.result.retaliating);
      }
    }
    if(!airHit&&!hitActor&&hitBox){
      let handledSpecial=false;
      if(hitBox.kind==='window_glass'&&ow?.glassPanels){
        handledSpecial=ow.glassPanels.hitBox(hitBox,endpoint,dir,a.weapon.damage,this.effects,this.audio,this.player);
      }else if(hitBox.kind==='zoo_glass'){
        // Verre blindé des enclos polaires & aquatiques : étincelle sonore sans jamais briser ni blesser les animaux.
        this.effects.impact(endpoint,false,surfaceNormal(endpoint,hitBox),true,'glass');
        this.audio.glassSpark?.(Math.hypot(endpoint.x-this.player.x,endpoint.z-this.player.z));
        handledSpecial=true;
      }else if(hitBox.kind==='door'&&ow?.doors){
        handledSpecial=ow.doors.shatterDoorByBox(hitBox,endpoint,dir,this.effects,this.audio,this.player);
      }else{
        this.blackworld?.vehicles.bulletHit(hitBox,a.weapon.damage,a.player);
        if(ow?.destructibles.handleBulletHit(hitBox,endpoint,dir,a.weapon.damage,this.effects,this.audio,(x,z)=>ow.rebuildChunkAt(x,z),(x,z)=>ow.extinguishLampAt(x,z),this.player)){
          handledSpecial=true;
        }
      }
      if(!handledSpecial&&!this.blackworld&&hitBox.kind==='barrel'&&this.classicDestructibles){
        handledSpecial=this.classicDestructibles.hitBarrel(hitBox,a.weapon.damage,a,{
          actors:this.actors,props:this.world.map.props,player:this.player,barrelMeshes:this.world.barrelMeshes,
          onDamage:(t,amt,src)=>this.damage(t,amt,src,false,'grenade'),
          onShake:(amt)=>{this.blastShake=Math.max(this.blastShake??0,amt*(this.settings?.cameraShake?1:0));},
          onExplosionVisual:(pos)=>{this.effects.explosion(pos);this.effects.debrisBurst?.(pos,20,0x4a3d34,9.5);},
          onIgniteSmoke:(pos)=>{this.effects.emit(pos,6,0xff8e36,3.2,2,.04,.35);this.effects.puff(pos,2,.55,.85,0x363432);},
          onExplosionAudio:(dist)=>this.audio.explosion(dist,this.indoor),
          onNoise:(pos,radius,team)=>{this.noises.push({x:pos.x,y:pos.y,z:pos.z,team,time:this.time,radius});},
        });
        this.effects.impact(endpoint,false,surfaceNormal(endpoint,hitBox),true,'metal');
        if(a.player&&handledSpecial){this.hitTime=.14;if(this.settings?.hitmarkerSound!==false)this.audio.hit(false);}
      }
      if(!handledSpecial){
        const hitNormal=surfaceNormal(endpoint,hitBox);
        const boxMat:ImpactMaterialKind=!this.blackworld
          ?classicImpactMaterial(hitBox.kind)
          :(hitBox.kind==='wood'||hitBox.kind==='crate'?'wood':hitBox.kind==='tree'||hitBox.kind==='bush'?'foliage':(hitBox.kind==='container'||hitBox.kind==='truck'||hitBox.kind==='car'||hitBox.kind==='bus'||hitBox.kind==='motorcycle'||matKind==='metal')?'metal':'stone');
        const hitMetal=boxMat==='metal';
        this.effects.impact(endpoint,false,hitNormal,hitMetal,boxMat);
        if(!this.blackworld){
          const ric=ricochetVector(dir,hitNormal,boxMat);
          if(ric)this.effects.ricochet?.(endpoint,ric);
          if(hitBox.kind==='wreck_car'||hitBox.kind==='wreck_van')this.effects.puff(endpoint,2,.45,.9,0x323432);
        }
      }
      if(ow)ow.impulsePropsAt(endpoint,2.2,5.5);
    }else if(!airHit&&(hitActor||ground)){
      this.effects.impact(endpoint,!!hitActor,hitActor?undefined:{x:0,y:1,z:0},matKind==='metal',matKind);
      if(!hitActor&&ow)ow.impulsePropsAt(endpoint,2.2,5.5);
    }
    const d=a.player?0:spatialDistance(a,this.player),pan=Math.sin(Math.atan2(a.x-this.player.x,a.z-this.player.z)+this.player.yaw);if(pellet===0)this.audio.shot(a.weapon.id,d,pan,this.indoor);
    if(pellet===0)this.noises.push({x:a.x,y:origin.y,z:a.z,team:a.team,time:this.time,direction:{...dir},length:totalDist});if(this.noises.length>70)this.noises.shift();
    if(!a.player&&a.team!==this.player.team&&this.player.alive&&d<36&&Math.abs((endpoint.x-this.player.x))<2.5&&Math.abs((endpoint.z-this.player.z))<2.5){this.damageFlash=Math.max(this.damageFlash,.22);}
    const bwCanDamage=!airHit&&!!hitActor&&this.config?.mode==='blackworld'&&a.player&&this.blackworld?.canDamageNpc(hitActor.id);
    if(!airHit&&hitActor&&(hitActor.team!==a.team||bwCanDamage)){const falloff=clamp(1-Math.max(0,totalDist-a.weapon.range*.45)/(a.weapon.range*1.4),.55,1),amount=a.weapon.damage*falloff*penetrationScale*(head?a.weapon.headMultiplier:1);if(hitActor.protectedTime<=0){this.damage(hitActor,amount,a,head);if(a.player&&hitActor.team!==a.team){if(!registered){this.hits++;this.awardXP(a.weapon.id,10);registered=true;}this.hitTime=.18;this.headshot=head;if(this.settings?.hitmarkerSound!==false)this.audio.hit(head);}}}
    if(pellet===0&&a.weapon.id!=='revolver'&&(a.player||d<18)){this.effects.eject({x:muzzle.x,y:origin.y-.2,z:muzzle.z},{x:Math.cos(a.yaw),y:0,z:-Math.sin(a.yaw)});if(a.player&&!a.weapon.melee)this.audio.shellClink?.();}dir=direction;
    }
  }
export function damage(this:Game,target:Actor,amount:number,source:Actor,head=false,kind:'shot'|'grenade'|'melee'='shot'):void{
    // Au volant, la carrosserie encaisse une partie des coups (jamais les accidents, déjà calculés pour le conducteur).
    // Aucun ennemi ne peut blesser le joueur ou attaquer le wagon lorsqu'il conduit le tramway.
    if(target.player&&(this.blackworld?.trams.isPlayerDriving||this.blackworld?.metro.isPlayerDriving||this.blackworld?.buses.isPlayerDriving))return;
    if(target.player&&source.id!==-98&&this.blackworld?.vehicles.active)amount=this.blackworld.vehicles.absorbPlayerDamage(amount);
    if(!target.alive||target.protectedTime>0||!Number.isFinite(amount)||amount<=0)return;this.stats??=freshMatchStats();
    let hpDamage=amount;
    if((target.armor??0)>0){
      const absorbed=Math.min(target.armor!,amount*.65);
      target.armor=Math.max(0,target.armor!-absorbed);
      hpDamage=Math.max(1,amount-absorbed*.75);
    }
    const applied=Math.min(target.hp,hpDamage);if(source.player&&target.team!==source.team)this.stats.damageDealt+=applied;if(target.player)this.stats.damageTaken+=applied;target.hp=Math.max(0,target.hp-hpDamage);target.lastDamaged=this.time;target.flinchUntil=this.time+.18;target.damageFrom.set(source.id,this.time);
    if(target.player){this.damageFlash=.6;this.hooks.event('damage',{yaw:Math.atan2(source.x-target.x,-(source.z-target.z))+target.yaw});this.audio.burst(.16,600,.22);}
    if(target.hp>0)return;target.alive=false;target.deaths++;
    {const fall=fallDirection(target,source===target?null:source,{x:target.knockX??0,z:target.knockZ??0});target.fallX=fall.x;target.fallZ=fall.z;}
    target.respawnTime=this.config.mode==='blackworld'&&!target.player?8.5:3.5;if(source!==target)source.kills++;scoreElimination(this.score,this.config.mode,source.team,target.team);
    const contributors=[...target.damageFrom].filter(([id,t])=>id!==source.id&&this.time-t<6);for(const [id]of contributors){const ally=this.actors.find(a=>a.id===id);if(ally&&ally.team===source.team){ally.assists++;if(ally.player){this.playerScore+=50;this.hooks.event('assist',{points:50});}}}
    this.hooks.event('kill',{killer:source.name,victim:target.name,team:source.team,player:source.player,head});
    this.blackworld?.onActorKilled(target,source,head);
    if(source.player&&target!==source&&target.team!==source.team){
      if(head&&kind==='shot')this.stats.headshotKills++;if(kind==='grenade')this.stats.grenadeKills++;if(kind==='melee')this.stats.meleeKills++;
      if(this.collection?.kill==='pulse'||this.collection?.kill==='cryo')this.effects.elimination?.({x:target.x,y:target.y+.15,z:target.z},this.collection.kill);
      if(kind==='shot')this.awardXP(source.weapon.id,head?160:120,true,head);this.playerScore+=head?150:100;this.streak++;this.bestStreak=Math.max(this.bestStreak,this.streak);this.audio.kill();this.hooks.event('elimination',{name:target.name,points:head?150:100,head,streak:this.streak});
      // Séries d'éliminations exclusives à BlackLine Classique
      if(this.config.mode!=='blackworld'){
        if(this.streak===3){this.uavUntil=Math.max(this.uavUntil??0,this.time+12);this.hooks.event('notice',{text:'SÉRIE 3 : DRONE RADAR ACTIF (12 S)'});}
        else if(this.streak===5){this.player.hp=Math.min(100,this.player.hp+50);this.player.armor=Math.min(100,(this.player.armor??0)+50);this.player.reserve=Math.max(this.player.reserve,Math.min(this.player.weapon.reserve*2,this.player.reserve+this.player.weapon.mag*2));this.hooks.event('notice',{text:'SÉRIE 5 : LARGAGE TACTIQUE (+50 HP, +50 ARMURE, MUNITIONS)'});}
        else if(this.streak===7){this.overchargeUntil=Math.max(this.overchargeUntil??0,this.time+14);this.hooks.event('notice',{text:'SÉRIE 7 : SURCHARGE D’ESCOUADE (PRÉCISION & RECHARGEMENT)'});}
      }
    }
    if(target.player){this.crouchToggled=false;this.crouchHoldStart=null;this.activeLadder=null;this.climbEntry=null;this.climbExit=null;this.fireBuffer=0;this.jumpBuffer=0;this.streak=0;this.deathBy=source.name;this.mouseDown=false;this.aimDown=false;this.setState('dead');this.hooks.event('death',{name:source.name});if(this.config.mode==='survival'){target.respawnTime=2.5;}}
  }
export function throwGrenade(this:Game,...args:Parameters<typeof ordnance.throwGrenade>):ReturnType<typeof ordnance.throwGrenade>{return ordnance.throwGrenade.apply(this,args);}
export function throwBotGrenade(this:Game,...args:Parameters<typeof ordnance.throwBotGrenade>):ReturnType<typeof ordnance.throwBotGrenade>{return ordnance.throwBotGrenade.apply(this,args);}
export function updateGrenades(this:Game,...args:Parameters<typeof ordnance.updateGrenades>):ReturnType<typeof ordnance.updateGrenades>{return ordnance.updateGrenades.apply(this,args);}
export function melee(this:Game,...args:Parameters<typeof ordnance.melee>):ReturnType<typeof ordnance.melee>{return ordnance.melee.apply(this,args);}
