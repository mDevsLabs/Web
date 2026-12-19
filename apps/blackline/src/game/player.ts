import { terrainSurfaceAt, worldGroundHeightAt } from '../blackworld/terrain.ts';
import { probePlayerWater, stepSwimmingPlayer } from '../blackworld/water-physics.ts';
import { moveCharacter,resolveActorSeparation } from '../character-physics.ts';
import { inspectPose,meleeSlashPose,reloadProgress } from '../combat-motion.ts';
import { movementVector } from '../input.ts';
import { pressed } from '../keybindings.ts';
import { circleBlocked,clamp,damp,pointInBoxXZ,rayBox } from '../math.ts';
import { opticY } from '../optics.ts';
import { nearBoxes } from '../spatial.ts';
import { COYOTE_TIME,clampCameraBelowCeiling,supportHeight,verticalStep } from '../traversal.ts';
import { animateWeaponParts } from '../viewmodel.ts';
import { stepThrow,throwPose } from './grenade-throw.ts';
import { updateLadder } from './ladder-controller.ts';
import { releaseGrenade } from './ordnance.ts';
import { crosshairEnemy } from './camera.ts';

import type { Game } from '../game.ts';
export function updatePlayer(this:Game,dt:number):void{
    const a=this.player;a.shotAge+=dt;if(this.mobile)this.aimDown=this.touch.aim;a.protectedTime=Math.max(0,a.protectedTime-dt);
    // La séquence de lancer avance avant toute autre décision de tir.
    if((this.grenadeThrow?.phase??'idle')!=='idle'){
      if(!a.alive||this.isSwimming||this.activeLadder||this.climbExit||this.blackworld?.vehicles.active||(this.blackworld as {isRidingActivity?:()=>boolean}|null)?.isRidingActivity?.())this.cancelGrenadeThrow();
      else {
        const stepped=stepThrow(this.grenadeThrow,dt);
        this.grenadeThrow=stepped.state;
        if(stepped.release&&stepped.state.kind)releaseGrenade.call(this,stepped.state.kind);
      }
    }
    const activeFireMode=this.fireModes?.get(a.weapon.id)??(a.weapon.fireModes?.[0]??(a.weapon.automatic?'auto':'semi'));
    const isAutoMode=activeFireMode==='auto'&&!a.weapon.melee;
    a.fireTime=(this.mouseDown&&isAutoMode)||this.touch.firing||(this.fireBuffer??0)>0?Math.max(-dt,a.fireTime-dt):Math.max(0,a.fireTime-dt);
    this.fireBuffer=Math.max(0,(this.fireBuffer??0)-dt);this.jumpBuffer=Math.max(0,(this.jumpBuffer??0)-dt);this.coyoteTime=this.grounded?COYOTE_TIME:Math.max(0,(this.coyoteTime??0)-dt);this.slideTime=Math.max(0,this.slideTime-dt);this.slideCooldown=Math.max(0,this.slideCooldown-dt);
    this.burstHeat=Math.max(0,(this.burstHeat??0)-dt*1.9);
    if((this.inspectTime??0)>0)this.inspectTime=Math.max(0,this.inspectTime!-dt);
    if((this.meleeTime??0)>0)this.meleeTime=Math.max(0,this.meleeTime!-dt);
    if((this.flashBlind??0)>0)this.flashBlind=Math.max(0,this.flashBlind!-dt*.55);
    if(!a.alive){a.respawnTime-=dt;if(a.respawnTime<=0){if(this.config.mode==='survival')this.finish(false);else {this.spawn(a);this.setState('playing');this.respawns++;this.hooks.event('respawn',{});}}return;}
    if(this.blackworld?.trams.isPlayerInTram){this.blackworld.trams.updatePlayerInTram(dt);return;}
    if(this.blackworld?.metro.isPlayerInMetro){this.blackworld.metro.updatePlayerInMetro(dt);return;}
    if(this.blackworld?.buses.isPlayerInBus){this.blackworld.buses.updatePlayerInBus(dt);return;}
    if(this.blackworld?.trucks.isPlayerInTruck){this.blackworld.trucks.updatePlayerInTruck(dt);return;}
    if(this.blackworld?.vehicles.active){this.blackworld.vehicles.updateDriver(dt);return;}
    if(this.blackworld?.seated){this.blackworld.updateSeatedPlayer(dt);return;}
    if(this.blackworld?.isRidingActivity?.()){this.gun.visible=false;this.velocityY=0;this.moveVx=0;this.moveVz=0;return;}
    if((this.burstQueue??0)>0){
      this.burstTimer=(this.burstTimer??0)-dt;
      if(this.burstTimer<=0&&a.reloadTime<=0&&!this.activeLadder&&!this.climbExit){
        this.burstQueue!--;
        this.burstTimer=.075;
        this.firePlayer(false);
      }
    }
    const reloadDur=this.reloadDuration||a.weapon.reload;
    if(a.reloadTime>0){a.reloadTime=Math.max(0,a.reloadTime-dt);const progress=reloadProgress(a.reloadTime,reloadDur),stage=progress>.88?3:progress>.66?2:progress>.23?1:0;if(stage>this.reloadStage){this.reloadStage=stage;this.audio.reloadStep(stage);}if(a.reloadTime===0){const cap=this.tacticalReload&&['ar','carbine','burst','smg','pdw','pistol'].includes(a.weapon.id)?a.weapon.mag+1:a.weapon.mag;const n=Math.min(cap-a.ammo,a.reserve);a.ammo+=n;a.reserve-=n;this.tacticalReload=false;}}
    const binds=this.settings.bindings,forward=clamp((pressed(this.keys,'forward',binds)?1:0)-(pressed(this.keys,'back',binds)?1:0)+this.touch.forward,-1,1),side=clamp((pressed(this.keys,'right',binds)?1:0)-(pressed(this.keys,'left',binds)?1:0)+this.touch.side,-1,1);
    const groundHeight=this.world.map.groundHeight;
    const nearCols=this.collisionBoxes?this.collisionBoxes(a,9):this.world.map.props;
    const waterProbe=groundHeight?probePlayerWater(a,nearCols,groundHeight):{waterLevel:null,groundY:0,waterDepth:0,onWalkableStructure:false,swimming:false,wading:false};
    const ceilingBlocked=!this.activeLadder&&!this.climbExit&&!waterProbe.swimming&&circleBlocked(a,.34,nearCols,a.y+.95,.72);
    const holdCrouch=pressed(this.keys,'crouch',binds);
    a.crouch=!this.activeLadder&&!waterProbe.swimming&&(holdCrouch||!!this.crouchToggled||this.touch.crouch||this.slideTime>0||ceilingBlocked);
    const isSniper=a.weapon.id==='dmr'||a.weapon.id==='marksman';
    const wantBreath=isSniper&&this.aimDown&&pressed(this.keys,'sprint',binds)&&this.stamina>8&&a.reloadTime<=0&&!waterProbe.swimming;
    this.holdingBreath=wantBreath;
    if(wantBreath)this.stamina=clamp(this.stamina-18*dt,0,100);
    if(this.stamina<=0.5)this.sprintExhausted=true;
    // Règle des 50 % : après épuisement, le sprint se réactive dès 50 % d'endurance
    // afin de toujours disposer d'au moins 50 % de sa capacité à la reprise.
    else if(this.sprintExhausted&&this.stamina>=50)this.sprintExhausted=false;
    if(forward<=0||a.crouch||this.aimDown||this.activeLadder||this.climbExit)this.sprintToggle=false;
    const wantSprint=pressed(this.keys,'sprint',binds)||!!this.sprintToggle||this.touch.sprint||(this.mobile&&this.settings.autoSprint&&this.touch.forward>.85);
    const sprint=wantSprint&&forward>0&&!this.activeLadder&&!this.climbExit&&!a.crouch&&!this.aimDown&&!this.sprintExhausted&&this.stamina>0.5;
    this.isSprinting=sprint;
    this.sprintBlend=damp(this.sprintBlend??0,sprint?1:0,11,dt);
    const wadeFactor=waterProbe.wading?.82:1;
    const activeSwim=waterProbe.swimming&&!(this.velocityY>0.8&&a.y>(waterProbe.waterLevel??0)-0.85);
    const speed=(activeSwim?(sprint?5.6:3.5):(a.crouch?2.6:sprint?10.2:this.aimDown?3.1:5.0)*a.weapon.mobility)*wadeFactor;
    if(!wantBreath){
      const movingNow=Math.abs(forward)>0.05||Math.abs(side)>0.05;
      const staminaBonus=this.blackworld?.staminaBoostFactor?.()??1;
      const drainRate=activeSwim?(sprint?5.2:0):7.5/Math.max(1,staminaBonus);
      const regenRate=(movingNow?26:38)*staminaBonus;
      this.stamina=clamp(this.stamina+(sprint?-drainRate:regenRate)*dt,0,100);
    }
    const movement=movementVector(a.yaw,forward,side);
    const targetVx=movement.x*speed,targetVz=movement.z*speed;
    // Accélération physique réactive au sol + conservation d'élan et contrôle aérien modéré en saut
    const accel=this.slideTime>0?6:(activeSwim?5.5:this.grounded?26:7.5);
    let dx:number,dz:number;
    if(this.slideTime>0){
      dx=this.slideDir.x*(5+this.slideTime*7);dz=this.slideDir.z*(5+this.slideTime*7);
      this.moveVx=dx;this.moveVz=dz;
    }else{
      this.moveVx=damp(this.moveVx??0,targetVx,accel,dt);
      this.moveVz=damp(this.moveVz??0,targetVz,accel,dt);
      dx=this.moveVx;dz=this.moveVz;
    }
    // Entraînement physique fluide sur les escalators animés du métro souterrain
    const escVel=this.blackworld?.metro.escalatorVelocityAt(a)??null;
    if(escVel&&this.grounded&&!this.activeLadder&&!this.climbExit){
      dx+=escVel.x;
      dz+=escVel.z;
    }
    const ox=a.x,oz=a.z,wasGrounded=this.grounded,preLandVy=this.velocityY;
    const playerH=a.crouch?1.02:1.63;
    if(activeSwim&&waterProbe.waterLevel!==null&&!this.activeLadder&&!this.climbExit){
      if(!this.isSwimming){this.isSwimming=true;this.grounded=false;this.slideTime=0;this.audio.footstep(true,'water');}
      const moved=moveCharacter(a,dx*dt,dz*dt,.36,nearCols,this.world.map.width,this.world.map.depth,playerH,false,this.actors,a,.38);
      const swim=stepSwimmingPlayer({x:moved.x,y:a.y,z:moved.z},0,0,waterProbe.waterLevel,this.jumpBuffer>0,dt);
      a.x=moved.x;a.z=moved.z;a.y=swim.y;this.velocityY=swim.velocityY;
      if(swim.splashed){this.jumpBuffer=0;this.audio.footstep(true,'water');}
      this.swimStrokeTime=(this.swimStrokeTime??0)+dt*(sprint?1.45:1);
      if(Math.hypot(dx,dz)>.8&&this.swimStrokeTime>.58){this.swimStrokeTime=0;this.audio.footstep(false,'water');}
    }else if(!updateLadder.call(this,forward,dt)){
      this.isSwimming=false;
      // Empêche tout saut ou franchissement accidentel par-dessus les garde-corps et vitres intactes (`noVault`).
      const moveCols=!this.grounded&&nearCols.some((b)=>b.solid!==false&&b.noVault&&a.y<=(b.y??0)+b.h+.45)?nearCols.map((b)=>(b.solid!==false&&b.noVault&&a.y<=(b.y??0)+b.h+.45?{...b,h:Math.max(b.h,1.85)}:b)):nearCols;
      const moved=moveCharacter(a,dx*dt,dz*dt,.36,moveCols,this.world.map.width,this.world.map.depth,playerH,this.grounded,this.actors,a,.38,groundHeight);
      const blockedByNoVault=nearCols.some((b)=>b.solid!==false&&(b.noVault||(b as {kind?:string}).kind==='window_glass')&&(b.y??0)<a.y+1.85&&(b.y??0)+b.h>a.y+.2&&pointInBoxXZ({x:a.x+dx*dt*1.35,z:a.z+dz*dt*1.35},.38,b));
      // Franchissement fluide d'obstacle bas (murets / barrières / capots / baies vitrées brisées) sans pénétration ni saut téléporté
      if(!blockedByNoVault&&forward>.3&&(sprint||!this.grounded||this.jumpBuffer>0)&&Math.hypot(moved.x-a.x,moved.z-a.z)<Math.hypot(dx*dt,dz*dt)*.45){
        const raised={x:a.x,y:a.y+1.16,z:a.z};
        const stepCheck=moveCharacter(raised,dx*dt,dz*dt,.36,moveCols,this.world.map.width,this.world.map.depth,1.55,false,this.actors,a,.38);
        const topFloor=supportHeight(stepCheck,raised.y,nearCols,groundHeight);
        if(Math.hypot(stepCheck.x-a.x,stepCheck.z-a.z)>.015&&topFloor>a.y+.25&&topFloor<=a.y+1.16&&!circleBlocked({x:stepCheck.x,z:stepCheck.z},.35,moveCols,topFloor,1.6)){
          a.x=stepCheck.x;a.z=stepCheck.z;a.y=Math.max(a.y+.52,Math.min(topFloor,a.y+1.16));this.velocityY=Math.max(this.velocityY,2.1);this.grounded=false;this.jumpBuffer=0;
        }else{a.x=moved.x;a.y=moved.y;a.z=moved.z;}
      }else{a.x=moved.x;a.y=moved.y;a.z=moved.z;}
      const sep=resolveActorSeparation(a,this.actors,a,nearCols,this.world.map.width,this.world.map.depth,.36,.38,playerH);
      a.x=sep.x;a.z=sep.z;
      const vertical=verticalStep(a,this.velocityY,this.grounded,dt,nearCols,playerH,groundHeight);a.y=vertical.y;this.velocityY=vertical.velocity;this.grounded=vertical.grounded;
      // Filet anti-chute limité au voisinage du métro : hors réseau, l'ancien code
      // téléportait le joueur vers un quai lointain (« remontée magique » dans le métro).
      if(a.y<-17.5&&this.blackworld){
        if(this.blackworld.metro.isNearMetro(a)){
          const safe=this.blackworld.metro.nearestSafePlatformPoint(a);
          a.x=safe.x;a.y=safe.y;a.z=safe.z;this.velocityY=0;this.grounded=true;
        }else{
          const surface=worldGroundHeightAt(a.x,a.z,a.y+2)??terrainSurfaceAt(a.x,a.z);
          a.y=surface+0.02;this.velocityY=0;this.grounded=true;
        }
      }
      if(!wasGrounded&&this.grounded){
        const impactVy=-preLandVy;
        this.viewKick=Math.min(1,(this.viewKick??0)+clamp(impactVy*.04,.18,.65));
        this.landingDip=clamp(impactVy*.013,0,.14);
        if(impactVy>4.2)this.audio.footstep(impactVy>7.2,'stone');
        if(impactVy>11.5&&a.protectedTime<=0){
          const fallDmg=Math.round((impactVy-11.5)*4.5);
          a.hp=Math.max(1,a.hp-fallDmg);this.damageFlash=Math.max(this.damageFlash,.38);
          this.audio.burst(.14,520,.2);
        }
      }
      if(this.grounded&&this.jumpBuffer>0)this.jumpPlayer();
    }else{
      this.isSwimming=false;
    }
    this.landingDip=damp(this.landingDip??0,0,14,dt);
    a.vx=(a.x-ox)/dt;a.vz=(a.z-oz)/dt;
    if(Math.hypot(dx,dz)>.2&&Math.hypot(a.vx,a.vz)<Math.hypot(dx,dz)*.15){this.moveVx*=.4;this.moveVz*=.4;}
    // Détection acoustique intérieure (plafond au-dessus du joueur via grille spatiale O(1))
    let overhead=false;
    for(const prop of nearBoxes(this.world.map.props,a,2)){if((prop.y??0)>a.y+1.8&&rayBox({x:a.x,y:a.y+1.6,z:a.z},{x:0,y:1,z:0},prop,10)!==null){overhead=true;break;}}
    this.indoor=overhead;
    const bwDist=this.blackworld?.currentDistrict;
    const surfKind=groundHeight?terrainSurfaceAt(a.x,a.z):'city';
    const onWoodBridge=waterProbe.onWalkableStructure||nearCols.some((b)=>b.solid!==false&&b.topWalkable&&(b.kind==='wood'||b.kind==='bridge'||b.kind==='pier')&&pointInBoxXZ(a,.35,b));
    const surf:'stone'|'snow'|'metal'|'wood'|'water'=waterProbe.wading||waterProbe.swimming?'water':onWoodBridge||(this.blackworld?.activeBuilding&&(bwDist==='sylva'||bwDist==='foret_est'||bwDist==='montagnes_ouest'||bwDist==='lac_nord'||this.blackworld.activeBuilding.archetype==='restaurant'||this.blackworld.activeBuilding.archetype==='cinema'))?'wood':surfKind==='snow'||surfKind==='sled_track'||surfKind==='ice_pond'||bwDist==='givremur'?'snow':bwDist==='apex_chantier'||this.world.map.id==='harbor'?'metal':bwDist==='port_aigue'&&Math.hypot(a.x,a.z)>220?'water':'stone';
    this.eyeHeight=damp(this.eyeHeight,a.crouch?1.02:1.63,14,dt);const moving=Math.hypot(a.vx,a.vz)>1;this.walkTime+=dt*(sprint?13.8:8);this.stepTime+=dt;
    if(moving&&this.grounded&&!this.isSwimming&&this.stepTime>(sprint?.26:.48)){this.audio.footstep(sprint,surf);this.stepTime=0;if(!a.crouch){this.noises.push({x:a.x,y:a.y+.2,z:a.z,team:a.team,time:this.time,kind:'step',radius:sprint?17:10});if(this.noises.length>80)this.noises.shift();}}
    if(a.hp<25&&this.audio.heartbeat){this.heartbeatTime=(this.heartbeatTime??0)-dt;if(this.heartbeatTime<=0){this.heartbeatTime=.95;this.audio.heartbeat();}}
    const aiming=this.aimDown&&a.reloadTime<=0&&!this.activeLadder&&!this.climbExit&&!a.weapon.melee;this.aimAmount=damp(this.aimAmount,aiming?1:0,15,dt);const sb=this.sprintBlend??0;this.camera.fov=damp(this.camera.fov,aiming?this.aimFov():this.settings.fov+sb*10,12,dt);this.camera.updateProjectionMatrix();
    this.shotPulse=Math.max(0,this.shotPulse-dt*14);this.viewKick=damp(this.viewKick,0,17,dt);
    const breathAmp=aiming?(this.holdingBreath?.0012:.005):moving?0:.004;
    const breathY=Math.sin(this.time*1.9)*breathAmp,breathX=Math.cos(this.time*.95)*breathAmp*.65;
    const bob=(this.settings.cameraShake&&!this.settings.reduceMotion)&&moving&&this.grounded&&!aiming?Math.sin(this.walkTime)*(sprint?.042:.018):0,kick=(this.settings.cameraShake&&!this.settings.reduceMotion)?this.viewKick*.009:0;
    const rawCamY=a.y+this.eyeHeight-(this.landingDip??0)+bob+breathY;
    const camY=clampCameraBelowCeiling(a,rawCamY,nearCols);
    let camX=a.x,camZ=a.z;
    for(const b of nearBoxes(nearCols,a,.75)){
      if(b.solid===false||(b as {kind?:string}).kind==='window_glass')continue;
      const by=b.y??0;if(camY<by-.05||camY>by+b.h+.05)continue;
      const pad=.16,cos=b.obb&&b.rotY?Math.cos(b.rotY):1,sin=b.obb&&b.rotY?Math.sin(b.rotY):0;
      const rx=camX-b.x,rz=camZ-b.z,lx=b.obb&&b.rotY?rx*cos-rz*sin:rx,lz=b.obb&&b.rotY?rx*sin+rz*cos:rz;
      const hx=b.w/2+pad,hz=b.d/2+pad;
      if(Math.abs(lx)<hx&&Math.abs(lz)<hz){
        const penX=hx-Math.abs(lx),penZ=hz-Math.abs(lz);
        let nlx=lx,nlz=lz;
        if(penX<penZ)nlx=(lx>=0?1:-1)*hx;else nlz=(lz>=0?1:-1)*hz;
        const nx=b.obb&&b.rotY?b.x+nlx*cos+nlz*sin:b.x+nlx,nz=b.obb&&b.rotY?b.z-nlx*sin+nlz*cos:b.z+nlz;
        camX=clamp(nx,a.x-.18,a.x+.18);camZ=clamp(nz,a.z-.18,a.z+.18);
      }
    }
    this.camera.position.set(camX,camY,camZ);this.camera.rotation.order='YXZ';this.camera.rotation.set(a.pitch+kick*(aiming?.15:1)+breathY*.4,a.yaw+breathX*.3,(this.settings.cameraShake&&!this.settings.reduceMotion)?(this.slideTime>0?.025:Math.sin(this.walkTime*.5)*bob*.12):0);
    this.blastShake=damp(this.blastShake??0,0,6,dt);const blast=this.settings.cameraShake&&!this.settings.reduceMotion?this.blastShake:0;
    if(blast>0){this.camera.rotation.x+=Math.sin(this.time*71)*.018*blast;this.camera.rotation.y+=Math.cos(this.time*57)*.015*blast;}
    const progress=reloadProgress(a.reloadTime,reloadDur),pose=animateWeaponParts(this.gun,progress,this.shotPulse,!!this.tacticalReload);this.recoil=damp(this.recoil,0,16,dt);
    const insp=this.inspectTime>0?inspectPose(1-this.inspectTime/2.2):null;
    const slash=this.meleeTime>0?meleeSlashPose(1-this.meleeTime/.42):null;
    const sprintTilt=sb*(1-this.aimAmount)*.26;
    const sprintPitch=-sb*(1-this.aimAmount)*.13;
    const sprintDrop=sb*(1-this.aimAmount)*.045;
    const baseAimZ=a.weapon.id==='dmr'||a.weapon.id==='marksman'?-.40:a.weapon.id==='pistol'||a.weapon.id==='revolver'?-.43:-.40;
    const hipFactor=1-this.aimAmount;
    const sprintSwayX=(this.settings.cameraShake&&!this.settings.reduceMotion)&&moving&&!aiming?Math.cos(this.walkTime*.5)*sb*.022:0;
    const vmX=damp(this.gun.position.x,(a.weapon.melee?.18:.255)*hipFactor-sb*.045*hipFactor+sprintSwayX+pose.roll*.12+breathX*hipFactor+(insp?.x??0)+(slash?.x??0),15,dt);
    const vmY=(a.weapon.melee?-.21:-.24)*hipFactor-opticY(a.weapon)*this.aimAmount-sprintDrop+this.recoil*.18+(this.settings.cameraShake&&!this.settings.reduceMotion&&moving&&!aiming?Math.sin(this.walkTime)*(sprint?.015:.008):0)-pose.drop+breathY*.6*hipFactor+(insp?.y??0)+(slash?.y??0);
    const vmZ=baseAimZ*this.aimAmount-.54*(1-this.aimAmount)+this.recoil*.25+(insp?.z??0)+(slash?.z??0);
    this.gun.position.set(vmX,vmY,vmZ);
    this.gun.rotation.set(-this.recoil*(aiming?.2:.8)+pose.pitch+sprintPitch+(insp?.pitch??0)+(slash?.pitch??0),(insp?.yaw??0)+(slash?.yaw??0)+sb*.18*hipFactor,-.04*(1-this.aimAmount)+pose.roll+sprintTilt+(insp?.roll??0)+(slash?.roll??0)+damp(0,this.mouseX*.0005*(1-this.aimAmount),10,dt));
    const throwing=(this.grenadeThrow?.phase??'idle')!=='idle';
    this.gun.visible=!throwing&&!this.isSwimming&&!(this.blackworld as {isRidingActivity?:()=>boolean}|null)?.isRidingActivity?.()&&!(this.blackworld?.shouldHideWeapon?.()??false);
    if(throwing&&this.grenadeHand){
      const pose=throwPose(this.grenadeThrow);this.grenadeHand.visible=pose.handVisible;
      this.grenadeHand.position.set(pose.x,pose.y,pose.z);this.grenadeHand.rotation.set(pose.rx,pose.ry,pose.rz);
      const held=this.grenadeHand.userData.grenade as {visible:boolean}|undefined;if(held)held.visible=pose.grenadeVisible;
      const pin=(this.grenadeHand.userData.pin as {visible:boolean}|undefined)??(this.grenadeHand.userData.pin=this.grenadeHand.getObjectByName('grenade-pin')??undefined);
      if(pin)pin.visible=pose.pin<.86;
    }else if(this.grenadeHand)this.grenadeHand.visible=false;
    const targetGunFov=64-this.aimAmount*10;
    if(Math.abs(this.gunCamera.fov-targetGunFov)>0.01){this.gunCamera.fov=targetGunFov;this.gunCamera.updateProjectionMatrix();}
    this.mouseX*=.8;this.mouseY*=.8;
    const auto=this.mobile&&this.settings.mobileAutoFire!==false&&!this.activeLadder&&!this.climbExit&&!!crosshairEnemy.call(this);
    if((this.mouseDown&&isAutoMode)||this.touch.firing||this.fireBuffer>0||auto)this.firePlayer(false);
    if(a.hp<100&&this.time-a.lastDamaged>5.2)a.hp=Math.min(100,a.hp+dt*16);
  }
