import * as T from 'three';
import type { BlackWorldController } from '../blackworld/blackworld-controller.ts';
import { NPC_LOD, NPC_LOD_MOBILE, visualTier } from '../blackworld/visual-lod.ts';
import {freshMatchStats} from '../match-stats.ts';
import {normalizeMatchConfig,teamCounts} from '../match-config.ts';
import {circleBlocked} from '../math.ts';
import { normalizeCareer } from '../../lib/game/career.js';
import { normalizeCollection,ownsWeapon } from '../../lib/game/shop-catalog.js';
import type { Actor } from '../ai.ts';
import { BotBrain,createActor } from '../ai.ts';
import { reloadProgress } from '../combat-motion.ts';
import { SupplyVisuals,disposeEquipment } from '../equipment.ts';
import { ClassicDestructibles } from './classic-destructibles.ts';
import { landscapeBlocked } from '../landscape.ts';
import { createMap } from '../maps.ts';
import { clamp,damp,distance,visible } from '../math.ts';
import { collectSupply,createSupplies,hardpointAt,pointControl } from '../mission.ts';
import { Navigation } from '../navigation.ts';
import { advanceWalkPhase, computeGaitPose, resolveGaitStyle } from '../render/character-gait.ts';
import { applySoldierLod, type SoldierVisual } from '../render/soldiers.ts';
import { soldierProfileFor } from '../render/soldier-profiles.ts';
import { aimSoldierArms, relaxDeadArms } from '../render/soldier-pose.ts';
import { roleFor } from '../squad.ts';
import { captureObjective,outcome,tickObjectives } from '../rules.ts';
import { COYOTE_TIME } from '../traversal.ts';
import type { BlackWorldSave,MatchConfig,MatchResult,Team } from '../types.ts';
import { MODES,WEAPONS,weaponById } from '../types.ts';
import { animateWeaponParts } from '../viewmodel.ts';
import { fallPose } from './death-fall.ts';
import { publishBootMetric } from './perf-telemetry.ts';
import { World,createSoldier,disposeModel } from '../world.ts';
import { simplifyMaterials } from '../render/material-simplify.ts';

import type { Game } from '../game.ts';
const NAMES=['GHOST','NOVA','REAPER','ECHO','VIPER','ATLAS','BISHOP','ROOK','HAVOC','SPECTRE','FROST','RAVEN','HUNTER','JAEGER','ORION','COBRA','ONYX','TALON','VENOM','WOLF'];
export function setMap(this:Game,id:MatchConfig['map']):void{
  if(this.world.map.id===id)return;
  this.world.dispose();
  // BL-20 : préserve le flag `software` lors d'un changement de carte.
  this.world=new World(this.scene,createMap(id),this.mobile,this.software);
  if(this.software)simplifyMaterials(this.world.root);
  this.nav=new Navigation(this.world.map.width,this.world.map.depth,this.world.map.props);
  this.camera.far=id==='blackowl'?(this.mobile?420:620):600;
  this.camera.updateProjectionMatrix();
  this.world.setObjectivesVisible(this.state!=='menu'&&(this.config.mode==='domination'||this.config.mode==='hardpoint'));
  this.applySettings(this.settings);
}
export function menuMap(this:Game,id:MatchConfig['map']):void{if(this.state==='menu')this.setMap(id);}
const MAX_ENEMY_MARKERS=32;
const MARKER_OBJECT=new T.Object3D();
const MARKER_COLOR=new T.Color();

/**
 * Applique un fondu d'opacité propre sur un PNJ éliminé en clonant localement
 * ses matériaux (sans jamais toucher le cache global partagé de `primitives.ts`,
 * et sans jamais modifier l'échelle du corps).
 */
export function applyCorpseOpacity(v:SoldierVisual,opacity:number):void {
  const clamped=clamp(opacity,0,1);
  if(clamped>=0.995){
    if(v.fadeMaterials){
      for(const m of v.fadeMaterials){m.opacity=1;m.transparent=false;m.depthWrite=true;}
    }
    return;
  }
  if(!v.fadeMaterials){
    const clones:T.Material[]=[];
    v.root.traverse((o)=>{
      if(!(o instanceof T.Mesh)||!o.material)return;
      if(Array.isArray(o.material)){
        o.material=o.material.map((m)=>{const c=m.clone();c.userData.ownedFadeMat=true;c.transparent=true;c.depthWrite=false;clones.push(c);return c;});
      }else{
        const c=o.material.clone();
        c.userData.ownedFadeMat=true;
        c.transparent=true;
        c.depthWrite=false;
        o.material=c;
        clones.push(c);
      }
    });
    v.fadeMaterials=clones;
  }
  for(const m of v.fadeMaterials){
    m.transparent=true;
    m.depthWrite=false;
    m.opacity=clamped;
  }
}

export function clearActors(this:Game):void{
  this.blackworld?.clear();this.blackworld=null;this.classicDestructibles=null;
  if(this.enemyMarkers){
    this.scene?.remove?.(this.enemyMarkers);
    this.enemyMarkers.geometry.dispose();
    (this.enemyMarkers.material as T.Material).dispose();
    this.enemyMarkers=null;
  }
  for(const v of this.visuals.values()){this.scene.remove(v.root);disposeModel(v.root);}this.visuals.clear();this.actors=[];this.brains=[];for(const g of this.grenades){this.scene.remove(g.mesh);disposeEquipment(g.mesh);}this.grenades=[];this.smokeClouds=[];this.smokeVolume?.clear();this.cancelGrenadeThrow();this.supplyVisuals?.dispose();this.supplyVisuals=null;this.supplies=[];this.orders.clear();this.effects.clear();
}
export function start(this:Game,config:MatchConfig,bwSaved?:BlackWorldSave,BlackWorldCtor?:typeof BlackWorldController):void{
    if(landscapeBlocked(this.mobile)){this.hooks.event('notice',{text:'Tournez votre téléphone en paysage pour jouer.'});return;}
    if(config.mode==='blackworld'&&(!this.world.openWorld||!BlackWorldCtor)){
      void this.startBlackWorld({weapon:config.weapon,collection:this.collection,weaponProgress:this.progress,career:this.career,xp:0,kills:0,bestStreak:0,wins:0,matches:0,blackworld:bwSaved} as Parameters<Game['startBlackWorld']>[0],bwSaved);
      return;
    }
    try{this.audio.init();}catch{this.hooks.event('notice',{text:'Audio indisponible : la partie continue sans son.'});}this.touch.reset();this.clearActors();this.weaponXP={};this.collection=normalizeCollection(this.collection,10_000_000,10_000_000);this.career=normalizeCareer(this.career,this.collection);this.config={...normalizeMatchConfig(config),weapon:this.career.loadout.includes(config.weapon)&&ownsWeapon(this.collection,config.weapon)?config.weapon:this.career.loadout.find(id=>WEAPONS.some(w=>w.id===id))!};config=this.config;this.setMap(config.map);this.stats=freshMatchStats();this.time=0;this.matchTime=0;this.score=[0,0];this.wave=1;this.waveNext=0;this.streak=0;this.bestStreak=0;this.shots=0;this.hits=0;this.playerScore=0;this.scoreTick=0;this.respawns=0;this.noises=[];this.intel=[new Map(),new Map()];this.stamina=100;this.adaptiveScale=this.software?Math.min(this.adaptiveScale,.5):1;this.resize();
    this.player=createActor(0,this.settings.callsign||'OPÉRATEUR',0,weaponById(config.weapon),true);this.actors=[this.player];this.inventory.clear();for(const w of WEAPONS.filter(w=>this.career.loadout.includes(w.id)))this.inventory.set(w.id,{ammo:w.mag,reserve:w.reserve});this.spawn(this.player);this.switchWeapon(config.weapon);const self=createSoldier(0,this.player.weapon,this.career.appearance.self,this.progress?.[this.player.weapon.id]?.skin??'factory');this.visuals.set(0,self);this.scene.add(self.root);this.grenadeCount=this.career.loadout.includes('grenade')?2:0;this.smokeCount=this.career.loadout.includes('smoke')?2:0;this.flashCount=this.career.loadout.includes('flash')?2:0;this.armorCount=this.career.loadout.includes('armor')?2:0;this.medkitCount=this.career.loadout.includes('medkit')?1:0;this.uavUntil=0;this.overchargeUntil=0;this.flashBlind=0;this.inspectTime=0;this.meleeTime=0;this.playerOrder='assault';this.velocityY=0;this.grounded=true;this.isSwimming=false;this.swimStrokeTime=0;this.eyeHeight=1.63;this.keys.clear();this.mouseDown=false;this.aimDown=false;this.hitTime=0;this.damageFlash=0;this.waveNext=0;
    if(config.mode==='blackworld'&&BlackWorldCtor){
      this.objectives=[];this.supplies=[];this.pointIndex=-1;this.holdTime=0;this.nextSquad=0;this.orders=new Map();
      this.blackworld=new BlackWorldCtor(this);
      this.blackworld.start(bwSaved);
      const tChunks=performance.now();
      this.world.openWorld?.streamAround(this.player,9);
      publishBootMetric('initialChunksMs',performance.now()-tChunks);
      this.setState('playing');
      this.hooks.event('start',{mode:'BLACKWORLD',map:'BLACKOWL'});
      try{this.hooks.hud(this.snapshot());}catch{/* la boucle de rendu rafraîchira le HUD */}
      if(!this.mobile)this.lockMouse();
      return;
    }
    this.objectives=this.world.map.objectives.map((p,i)=>({...p,id:String.fromCharCode(65+i),owner:-1,progress:0,contested:false}));this.pointIndex=-1;this.holdTime=0;this.nextSquad=0;this.orders=new Map();this.world.setObjectivesVisible(config.mode==='domination'||config.mode==='hardpoint',config.mode==='hardpoint'?hardpointAt(0).index:undefined);
    for(const p of this.world.map.props){if(p.kind==='barrel'){p.solid=true;const m=this.world.barrelMeshes?.get(p.barrelId??'');if(m)m.visible=true;}}
    this.classicDestructibles=new ClassicDestructibles(this.world.map.props);
    this.supplies=createSupplies(this.world.map,this.nav);this.supplyVisuals=new SupplyVisuals(this.scene,this.supplies);
    const counts=teamCounts(config);for(let i=1;i<=counts.allies;i++)this.addBot(i,0);if(config.mode==='survival')this.spawnWave();else for(let i=1;i<=counts.enemies;i++)this.addBot(counts.allies+i,1);
    this.setState('playing');this.hooks.event('start',{mode:MODES[config.mode].name,map:this.world.map.name});if(!this.mobile)this.lockMouse();
  }
export function addBot(this:Game,id:number,team:Team):void{
  const pool=['ar','smg','dmr','carbine','burst','pdw','shotgun','revolver'];
  const w=weaponById(pool[id%pool.length]);
  const a=createActor(id,NAMES[(id-1)%NAMES.length]+(id>20?'-'+id:''),team,w);
  this.spawn(a);
  if(this.config.mode==='survival'){
    a.hp=100+Math.min(60,(this.wave-1)*6);
    if(this.wave%5===0)a.armor=50;
  }
  const profile=soldierProfileFor(id,team,roleFor(id));
  const v=createSoldier(team,w,this.career.appearance[team===0?'ally':'enemy'],'factory',profile);this.visuals.set(id,v);this.scene.add(v.root);this.actors.push(a);this.brains.push(new BotBrain(a,this.config.difficulty,this.world.map));
}
export function spawn(this:Game,a:Actor):void{
    const spots=this.world.map.spawns[a.team];
    let p=spots[0];
    if(this.config.mode!=='blackworld'){
      const others=this.actors.filter(o=>o!==a&&o.alive),enemies=others.filter(o=>o.team!==a.team),friends=others.filter(o=>o.team===a.team);let bestScore=-Infinity;
      for(const spot of spots)for(const dx of [-3,0,3])for(const dz of [-3,0,3]){const cell=this.nav.nearest({x:spot.x+dx,z:spot.z+dz});if(cell<0)continue;const candidate=this.nav.point(cell);if(circleBlocked(candidate,.36,this.world.map.props,0,1.63))continue;const enemy=enemies.length?Math.min(...enemies.map(e=>distance(e,candidate))):20,space=friends.length?Math.min(...friends.map(f=>distance(f,candidate))):10,score=enemy+Math.min(5,space)*2-(space<.85?100:0)+Math.random()*.2;if(score>bestScore){bestScore=score;p=candidate;}}
    }else if(a.player){
      const medicalRespawn=this.blackworld?.nearestRespawnPoint();
      if(medicalRespawn){
        p={x:medicalRespawn.x,z:medicalRespawn.z};
        this.hooks.event('notice',{text:`Pris en charge devant ${medicalRespawn.label} · Santé 100 HP.`});
      }else{
        p={x:0,z:24};
      }
    }
    Object.assign(a,{x:p.x,y:0,z:p.z,hp:100,armor:0,alive:true,vx:0,vz:0,yaw:a.team===0?Math.PI*.72:-Math.PI*.28,pitch:0,ammo:a.weapon.mag,reserve:a.weapon.reserve,reloadTime:0,fireTime:0,crouch:false,protectedTime:2.25,respawnTime:0,lastDamaged:-99,shotAge:10,knockX:0,knockZ:0,fallX:undefined,fallZ:undefined});a.damageFrom.clear();if(a.player){this.crouchToggled=false;this.crouchHoldStart=null;this.moveVx=0;this.moveVz=0;this.landingDip=0;this.climbExit=null;this.climbEntry=null;this.ladderPaused=false;this.activeLadder=null;this.jumpBuffer=0;this.fireBuffer=0;this.coyoteTime=COYOTE_TIME;this.aimAmount=0;this.camera.fov=this.settings.fov;this.grenadeCount=this.career.loadout.includes('grenade')?2:0;this.smokeCount=this.career.loadout.includes('smoke')?2:0;this.flashCount=this.career.loadout.includes('flash')?2:0;this.armorCount=this.career.loadout.includes('armor')?2:0;this.medkitCount=this.career.loadout.includes('medkit')?1:0;this.flashBlind=0;this.inspectTime=0;this.meleeTime=0;this.velocityY=0;this.grounded=true;this.shotPulse=0;this.viewKick=0;this.reloadStage=0;this.cancelGrenadeThrow();animateWeaponParts(this.gun,1,0);this.gun.visible=true;this.inventory.clear();for(const w of WEAPONS.filter(w=>this.career.loadout.includes(w.id)))this.inventory.set(w.id,{ammo:w.mag,reserve:w.reserve});}
  }
export function spawnWave(this:Game):void{for(const a of this.actors.filter(a=>a.team===1)){const v=this.visuals.get(a.id);if(v){this.scene.remove(v.root);disposeModel(v.root);this.visuals.delete(a.id);}}this.actors=this.actors.filter(a=>a.team===0);this.brains=this.brains.filter(b=>b.actor.team===0);const counts=teamCounts(this.config);for(let i=1;i<=counts.enemies;i++)this.addBot(counts.allies+i,1);this.hooks.event('wave',{wave:this.wave,count:counts.enemies});this.audio.tone(180,.3,'triangle',.15);}
export function updateModes(this:Game,dt:number):void{
    if(this.config.mode==='hardpoint'){
      const rotation=hardpointAt(this.matchTime,this.objectives.length),o=this.objectives[rotation.index];
      if(this.pointIndex!==rotation.index){this.pointIndex=rotation.index;this.holdTime=0;this.world.setObjectivesVisible(true,rotation.index);this.hooks.event('rotation',{id:o.id,next:this.objectives[rotation.nextIndex].id});}
      for(const other of this.objectives)if(other!==o){other.owner=-1;other.progress=0;other.contested=false;}
      const control=pointControl(o,this.actors);o.owner=control.owner as Team|-1;o.contested=control.contested;o.progress=o.owner===0?1:o.owner===1?-1:0;this.world.setObjective(rotation.index,o.owner,o.contested);
      this.scoreTick+=dt;while(this.scoreTick>=1){this.scoreTick-=1;if(o.owner!==-1&&!o.contested)this.score[o.owner]++;}
      if(this.player.alive&&this.player.y<1.5&&o.owner===this.player.team&&distance(this.player,o)<3.6){this.stats??=freshMatchStats();this.stats.objectiveSeconds+=dt;this.holdTime+=dt;if(this.holdTime>=5){this.holdTime-=5;this.playerScore+=25;this.hooks.event('points',{points:25,text:'POINT STRATÉGIQUE TENU'});}}else this.holdTime=0;
    }
    if(this.config.mode==='domination'){
      for(let i=0;i<this.objectives.length;i++){const o=this.objectives[i],counts:[number,number]=[0,0];for(const a of this.actors)if(a.alive&&a.y<1.5&&distance(a,o)<3.6)counts[a.team]++;const old=o.owner;captureObjective(o,counts,dt);
        if(old!==o.owner&&o.owner!==-1){this.hooks.event('capture',{id:o.id,team:o.owner});this.audio.tone(o.owner===0?660:220,.2,'triangle',.1);if(o.owner===0&&this.player.alive&&this.player.y<1.5&&distance(this.player,o)<3.6){this.stats??=freshMatchStats();this.stats.captures++;this.playerScore+=200;this.hooks.event('points',{points:200,text:`POINT ${o.id} CAPTURÉ`});}}
        if(o.owner===0&&!o.contested&&this.player.alive&&this.player.y<1.5&&distance(this.player,o)<3.6){this.stats??=freshMatchStats();this.stats.objectiveSeconds+=dt;}this.world.setObjective(i,o.owner,o.contested);
      }
      this.scoreTick+=dt;while(this.scoreTick>=1){this.scoreTick-=1;tickObjectives(this.score,this.objectives);}
    }
    if(this.config.mode==='survival'){
      const live=this.actors.some(a=>a.team===1&&a.alive);if(!live&&this.player.alive&&this.waveNext<=0){this.waveNext=5;this.playerScore+=250;this.hooks.event('points',{points:250,text:'VAGUE TERMINÉE'});this.player.hp=100;this.player.ammo=this.player.weapon.mag;this.player.reserve=this.player.weapon.reserve;this.grenadeCount=this.career.loadout.includes('grenade')?2:0;this.medkitCount=this.career.loadout.includes('medkit')?1:0;this.stamina=100;}
      if(this.waveNext>0){this.waveNext-=dt;if(this.waveNext<=0&&this.player.alive){this.wave++;this.spawnWave();}}
      return;
    }
    const result=outcome(this.score,this.config.mode,this.matchTime,this.config.duration);if(result)this.finish(result==='win',result==='draw');
  }
export function updateVisuals(this:Game,dt:number):void{
    let markerCount=0;
    const canMark=Boolean(this.scene&&this.player&&this.world?.map?.props);
    if(canMark&&!this.enemyMarkers){
      const geom=new T.OctahedronGeometry(.125,0);
      geom.scale(.9,1.45,.9);
      const mat=new T.MeshBasicMaterial({color:0xffffff,toneMapped:false,transparent:true,opacity:.92});
      this.enemyMarkers=new T.InstancedMesh(geom,mat,MAX_ENEMY_MARKERS);
      this.enemyMarkers.name='enemy-markers';
      this.enemyMarkers.frustumCulled=false;
      this.enemyMarkers.count=0;
      this.scene.add(this.enemyMarkers);
    }
    const staticProps=this.world?.map?.props;
    const dynProps=canMark?this.dynamicCollisionBoxes?.():undefined;
    for(const a of this.actors){
      const v=this.visuals.get(a.id);if(!v)continue;
      // Ordre YXZ : l'inclinaison reste dans le repère du personnage (voir death-fall.ts).
      if(v.root.rotation.order!=='YXZ')v.root.rotation.order='YXZ';
      const bwNpc=this.blackworld?.npcs?.get?.(a.id);
      const baseScale=v.heightScale??1;
      const dPlayer=canMark&&!a.player&&a.alive?distance(this.player,a):Infinity;
      // Marqueur tactique 3D léger au-dessus des ennemis proches visibles (jamais sur les civils)
      if(canMark&&this.enemyMarkers&&markerCount<MAX_ENEMY_MARKERS&&!a.player&&a.alive&&staticProps){
        const isEnemy=bwNpc?bwNpc.role==='enemy':a.team!==this.player.team;
        if(isEnemy&&dPlayer<52&&visible(this.eye(this.player),{x:a.x,y:a.y+1.82*baseScale,z:a.z},staticProps,dynProps)){
          const markerY=a.y+(a.crouch?1.64:2.05)*baseScale+Math.sin(this.time*3.2+a.id)*.035;
          MARKER_OBJECT.position.set(a.x,markerY,a.z);
          MARKER_OBJECT.rotation.set(0,this.time*1.6+a.id,0);
          const scale=clamp(.85+dPlayer*.016,.85,1.55);
          MARKER_OBJECT.scale.setScalar(scale);
          MARKER_OBJECT.updateMatrix();
          this.enemyMarkers.setMatrixAt(markerCount,MARKER_OBJECT.matrix);
          const activeHostile=!bwNpc||bwNpc.posture==='hostile'||bwNpc.posture==='flanking'||bwNpc.posture==='taking_cover'||bwNpc.posture==='defending';
          MARKER_COLOR.setHex(activeHostile?0xff3d30:0xf5a63d);
          this.enemyMarkers.setColorAt(markerCount,MARKER_COLOR);
          markerCount++;
        }
      }
      // LOD PNJ évalué AVANT `computeGaitPose` : les PNJ hors champ (`cull`) ou lointains (`far`) n'exécutent jamais le calcul de démarche.
      if(bwNpc&&(v.lodFactory||(v.full&&v.mid&&v.far))){
        const distanceToPlayer=Number.isFinite(dPlayer)?dPlayer:distance(this.player,a);
        const tier=visualTier(distanceToPlayer,v.lod==='cull'?undefined:v.lod,this.mobile?NPC_LOD_MOBILE:NPC_LOD);
        if(tier!==v.lod)applySoldierLod(v,tier);
        v.root.position.set(a.x,a.y,a.z);v.root.rotation.y=a.yaw;
        if(tier==='cull'){v.root.visible=false;continue;}
        v.root.visible=true;
        if(tier!=='full'){
          if(!a.alive){
            v.deathTime=(v.deathTime??0)+dt;
            const collapseT=clamp(v.deathTime/0.52,0,1);
            const fallEase=1-(1-collapseT)*(1-collapseT);
            v.root.position.y=bwNpc?a.y+.24*fallEase:a.y+.28;
            v.root.scale.setScalar(baseScale);
            const fall=fallPose(a.fallX===undefined?null:{x:a.fallX,z:a.fallZ??0},a.yaw);
            v.root.rotation.x=damp(v.root.rotation.x,fall.x,10,dt);
            v.root.rotation.z=damp(v.root.rotation.z,fall.z,10,dt);
            if(v.mid){v.mid.position.y=0;v.mid.rotation.set(0,0,0);}
            const fadeLin=clamp(a.respawnTime/1.8,0,1);
            applyCorpseOpacity(v,fadeLin*fadeLin*(3-2*fadeLin));
          }else{
            if(v.deathTime){v.deathTime=0;applyCorpseOpacity(v,1);}
            if(Math.abs(v.root.rotation.x)>.04)v.root.rotation.x=damp(v.root.rotation.x,0,14,dt);
            if(Math.abs(v.root.rotation.z)>.04)v.root.rotation.z=damp(v.root.rotation.z,0,14,dt);
            if(tier==='mid'&&v.mid){
              const speed=Math.hypot(a.vx,a.vz);
              const forwardVel=-a.vx*Math.sin(a.yaw)-a.vz*Math.cos(a.yaw);
              const strafeVel=a.vx*Math.cos(a.yaw)-a.vz*Math.sin(a.yaw);
              const gaitStyle=resolveGaitStyle(bwNpc.wardrobe??v.gaitArchetype,bwNpc.posture??'defending');
              v.walkPhase=advanceWalkPhase(v.walkPhase??(a.id*1.37),speed,dt,gaitStyle);
              const gait=computeGaitPose(v.walkPhase,speed,gaitStyle,a.crouch,a.id,this.time,a.tacticalState==='search',forwardVel,strafeVel);
              v.mid.position.y=gait.midBobY;
              v.mid.rotation.set(gait.midPitchX,gait.torsoYaw*.85,gait.midRollZ);
            }
          }
          continue;
        }
      }
      v.root.visible=!a.player&&(a.alive||a.respawnTime>(bwNpc?0.05:1));if(!v.root.visible)continue;v.root.position.set(a.x,a.y,a.z);v.root.rotation.y=a.yaw;
      const speed=Math.hypot(a.vx,a.vz);
      const forwardVel=-a.vx*Math.sin(a.yaw)-a.vz*Math.cos(a.yaw);
      const strafeVel=a.vx*Math.cos(a.yaw)-a.vz*Math.sin(a.yaw);
      const posture=bwNpc?.posture??'defending';
      const gaitStyle=resolveGaitStyle(bwNpc?.wardrobe??v.gaitArchetype,posture);
      v.walkPhase=advanceWalkPhase(v.walkPhase??(a.id*1.37),speed,dt,gaitStyle);
      const gait=computeGaitPose(v.walkPhase,speed,gaitStyle,a.crouch,a.id,this.time,a.tacticalState==='search',forwardVel,strafeVel);
      if(!a.alive){
        // Chute articulée réaliste (échelle strictement constante : zéro effet de dégonflement)
        // + arme posée à plat au sol + fondu d'opacité progressif lors des dernières 1,8 s.
        v.deathTime=(v.deathTime??0)+dt;
        const collapseT=clamp(v.deathTime/0.54,0,1);
        const fallEase=1-(1-collapseT)*(1-collapseT);
        const sideSign=a.id%2===0?1:-1;
        const settle=v.deathTime>.42&&v.deathTime<.68?Math.sin((v.deathTime-.42)/.26*Math.PI)*.045:0;
        v.root.position.y=(bwNpc?a.y+.24*fallEase:a.y+.26*fallEase)+settle;
        v.root.scale.setScalar(baseScale);
        v.leftLeg.rotation.x=damp(v.leftLeg.rotation.x,sideSign>0?.14:-.22,9,dt);
        v.rightLeg.rotation.x=damp(v.rightLeg.rotation.x,sideSign>0?-.24:.12,9,dt);
        v.leftLeg.rotation.z=damp(v.leftLeg.rotation.z,-.11,9,dt);
        v.rightLeg.rotation.z=damp(v.rightLeg.rotation.z,.13,9,dt);
        if(v.leftKnee)v.leftKnee.rotation.x=damp(v.leftKnee.rotation.x,sideSign>0?.46:.18,9,dt);
        if(v.rightKnee)v.rightKnee.rotation.x=damp(v.rightKnee.rotation.x,sideSign>0?.22:.52,9,dt);
        if(v.leftFoot)v.leftFoot.rotation.x=damp(v.leftFoot.rotation.x,.22,9,dt);
        if(v.rightFoot)v.rightFoot.rotation.x=damp(v.rightFoot.rotation.x,.18,9,dt);
        v.head.rotation.set(damp(v.head.rotation.x,.14,8,dt),damp(v.head.rotation.y,sideSign*.45,8,dt),damp(v.head.rotation.z,sideSign*.18,8,dt));
        if(v.full)v.full.rotation.set(0,0,0);
        const fall=fallPose(a.fallX===undefined?null:{x:a.fallX,z:a.fallZ??0},a.yaw);
        v.root.rotation.x=damp(v.root.rotation.x,fall.x,9.5,dt);
        v.root.rotation.z=damp(v.root.rotation.z,fall.z+sideSign*.08,8.5,dt);
        relaxDeadArms(v,a.id,fallEase);
        // Lâcher d'arme : bascule sur le côté au niveau du sol (ne reste plus plantée dans le torse)
        if(v.weapon.visible){
          v.weapon.position.set(
            damp(v.weapon.position.x,.36*sideSign,10,dt),
            damp(v.weapon.position.y,.42,10,dt),
            damp(v.weapon.position.z,-.08,10,dt)
          );
          v.weapon.rotation.set(
            damp(v.weapon.rotation.x,0,10,dt),
            damp(v.weapon.rotation.y,.35*sideSign,10,dt),
            damp(v.weapon.rotation.z,Math.PI*.48*sideSign,10,dt)
          );
        }
        const fadeWindow=bwNpc?1.8:1.5;
        if(a.respawnTime<fadeWindow+1){
          const fadeLin=clamp((a.respawnTime-(bwNpc?0:1))/fadeWindow,0,1);
          applyCorpseOpacity(v,fadeLin*fadeLin*(3-2*fadeLin));
        }
        continue;
      }
      if(v.deathTime){v.deathTime=0;applyCorpseOpacity(v,1);}
      if(Math.abs(v.root.rotation.x)>.05)v.root.rotation.x=damp(v.root.rotation.x,0,14,dt);
      const flinch=(a.flinchUntil??0)>this.time?Math.sin((a.flinchUntil!-this.time)*45)*.18:0;
      const pose=animateWeaponParts(v.weapon,reloadProgress(a.reloadTime,a.weapon.reload),Math.max(0,1-a.shotAge*20));
      if(Math.abs(v.root.rotation.z)>.3)v.root.rotation.z=0;
      v.root.scale.set(baseScale,damp(v.root.scale.y,(a.crouch?.78:1)*baseScale,10,dt),baseScale);
      const lateral=strafeVel;
      v.root.rotation.z=damp(v.root.rotation.z,clamp(-lateral*.018+gait.hipSwayZ,-.12,.12),9,dt);
      v.root.position.y+=gait.pelvisBobY;
      if(v.full){
        v.full.rotation.x=damp(v.full.rotation.x,gait.torsoPitch,10,dt);
        v.full.rotation.y=damp(v.full.rotation.y,v.weapon.visible?gait.torsoYaw*.35:gait.torsoYaw,10,dt);
      }
      v.leftLeg.rotation.x=gait.leftHipX;v.rightLeg.rotation.x=gait.rightHipX;
      v.leftLeg.rotation.z=-.018+gait.leftHipZ;v.rightLeg.rotation.z=.018+gait.rightHipZ;
      if(v.leftKnee)v.leftKnee.rotation.x=gait.leftKneeX;
      if(v.rightKnee)v.rightKnee.rotation.x=gait.rightKneeX;
      if(v.leftFoot)v.leftFoot.rotation.x=gait.leftFootX;
      if(v.rightFoot)v.rightFoot.rotation.x=gait.rightFootX;
      v.head.rotation.x=a.pitch*.6+gait.headPitch+flinch;
      v.head.rotation.y=v.weapon.visible?(a.tacticalState==='search'?gait.headYaw:0):gait.headYaw;
      const targetAim=v.weapon.visible
        ?(bwNpc
          ?(bwNpc.posture==='calm'&&a.shotAge>2.2?.05:bwNpc.posture==='wary'?.62:1)
          :(a.shotAge<2.2||a.tacticalState==='engage'||a.tacticalState==='cover'?1:.2))
        :0;
      const aimBlend=v.aimBlend=damp(v.aimBlend??targetAim,targetAim,7.5,dt);
      const lowReadyY=.99+gait.pelvisBobY*.5;
      const combatY=1.16-pose.drop;
      v.weapon.position.set(
        .035+(aimBlend*.065),
        lowReadyY+(combatY-lowReadyY)*aimBlend,
        -.25+(aimBlend*.03)
      );
      const lowPitch=-.36+gait.leftArmSwing*.14;
      const combatPitch=a.pitch+pose.pitch*.6+flinch;
      v.weapon.rotation.set(
        lowPitch+(combatPitch-lowPitch)*aimBlend,
        .52*(1-aimBlend),
        -.14*(1-aimBlend)
      );
      if(v.carriedParcel)v.carriedParcel.visible=Boolean(v.carryingParcel);
      aimSoldierArms(v,v.weapon.visible,posture,this.time,a.id,speed,gait,aimBlend,Boolean(v.carryingParcel));
    }
    if(this.enemyMarkers){
      // BL-43 : cache le mesh et évite tout upload lorsque 0 marqueur est actif.
      this.enemyMarkers.count=markerCount;
      this.enemyMarkers.visible=markerCount>0;
      if(markerCount>0){
        this.enemyMarkers.instanceMatrix.needsUpdate=true;
        if(this.enemyMarkers.instanceColor)this.enemyMarkers.instanceColor.needsUpdate=true;
      }
    }
  }
export function updateSupplies(this:Game):void{
    for(const s of this.supplies){if(s.readyAt>this.time)continue;for(const a of this.actors){const hp=a.hp;if(!a.alive||distance(a,s)>1.45||Math.abs(a.y)>.8||!visible(this.eye(a),{x:s.x,y:.3,z:s.z},this.world.map.props)||!collectSupply(a,s,this.time))continue;
      if(a.player){this.stats??=freshMatchStats();this.stats.supplies++;this.stats.healing+=Math.max(0,a.hp-hp);this.inventory.set(a.weapon.id,{ammo:a.ammo,reserve:a.reserve});this.audio.tone(s.kind==='medical'?740:520,.13,'triangle',.1);this.hooks.event('supply',{kind:s.kind});}break;
    }}this.supplyVisuals?.update(this.supplies,this.time);
  }
export function finish(this:Game,victory:boolean,draw=false):void{if(this.state==='ending'||this.state==='menu')return;const result:MatchResult={stats:{...(this.stats??freshMatchStats())},shots:this.shots,hits:this.hits,bestStreak:this.bestStreak,map:this.config.map,teamScore:[...this.score],roster:this.actors.map(({id,name,team,player,kills,deaths,assists})=>({id,name,team,player,kills,deaths,assists})),mode:this.config.mode,victory,draw,kills:this.player.kills,deaths:this.player.deaths,assists:this.player.assists,accuracy:this.shots?Math.round(this.hits/this.shots*100):0,score:this.playerScore,wave:this.wave,duration:this.matchTime,weaponXP:{...this.weaponXP},xp:Math.round(this.player.kills*100+this.player.assists*40+this.playerScore*.15+(victory?350:draw?200:100))};this.setState('ending');if(this.locked)document.exitPointerLock();this.keys.clear();this.mouseDown=false;this.aimDown=false;this.hooks.end(result);this.audio.tone(victory?660:220,.7,'triangle',.18);}
