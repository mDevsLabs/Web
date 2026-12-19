import type { Object3D } from 'three';
import { FUSE_BY_KIND } from './grenade-physics.ts';
import type { AIContext } from '../ai.ts';
import { advanceCrosshairFrame } from './camera.ts';
import type { Game } from '../game.ts';
import { angleDiff,clamp,damp,visible } from '../math.ts';
import { squadOrders } from '../squad.ts';
import { scheduleFrame,suspendFrame } from './frame-control.ts';
import { FramePacer } from './frame-pacer.ts';
import { updatePostFx } from './post-fx.ts';
import { publishBootMetric } from './perf-telemetry.ts';
import { adaptiveEnabled,adaptiveFloor,effectiveQuality,idleRender,stepAdaptiveResolution,targetFPS } from './performance-policy.ts';
import type { ClassicBlastHooks } from './classic-destructibles.ts';
import { FixedStepClock,MAX_FRAME_TIME } from './timing.ts';
import type { Box } from '../types.ts';

const EMPTY_BOXES: Box[] = [];
interface RuntimePools {
  hazards: NonNullable<AIContext['hazards']>;
  ctx: AIContext;
  blastHooks: ClassicBlastHooks;
}
const runtimePoolsMap = new WeakMap<Game, RuntimePools>();
function getRuntimePools(game: Game): RuntimePools {
  let pools = runtimePoolsMap.get(game);
  if (!pools) {
    const hazards: NonNullable<AIContext['hazards']> = [];
    const ctx: AIContext = {
      time: game.time,
      map: game.world.map,
      nav: game.nav,
      actors: game.actors,
      objectives: game.objectives,
      mode: game.config.mode,
      dynamicProps: EMPTY_BOXES,
      noises: game.noises,
      intel: game.intel,
      supplies: game.supplies,
      orders: game.orders,
      playerOrder: game.playerOrder,
      smokeClouds: game.smokeClouds,
      hazards,
      grenade: (a, target) => game.throwBotGrenade(a, target, 'frag'),
      smoke: (a, target) => game.throwBotGrenade(a, target, 'smoke'),
      shoot: (a, d) => game.shoot(a, d),
    };
    const blastHooks: ClassicBlastHooks = {
      actors: game.actors,
      props: game.world.map.props,
      player: game.player,
      barrelMeshes: game.world.barrelMeshes,
      onDamage: (t, amt, src) => game.damage(t, amt, src, false, 'grenade'),
      onShake: (amt) => { game.blastShake = Math.max(game.blastShake ?? 0, amt * (game.settings?.cameraShake ? 1 : 0)); },
      onExplosionVisual: (pos) => { game.effects.explosion(pos); game.effects.debrisBurst?.(pos, 20, 0x4a3d34, 9.5); },
      onIgniteSmoke: (pos) => { game.effects.emit(pos, 6, 0xff8e36, 3.2, 2, 0.04, 0.35); game.effects.puff(pos, 2, 0.55, 0.85, 0x363432); },
      onExplosionAudio: (dist) => game.audio.explosion(dist, game.indoor),
      onNoise: (pos, r, team) => { game.noises.push({ x: pos.x, y: pos.y, z: pos.z, team, time: game.time, radius: r }); },
    };
    pools = { hazards, ctx, blastHooks };
    runtimePoolsMap.set(game, pools);
  }
  return pools;
}

type Point={x:number;y:number;z:number};
type TrafficOb={x:number;y:number;z:number;radius?:number};
type TransportPose={px:number;py:number;pz:number;pyaw:number;ppitch:number;cx:number;cy:number;cz:number;cyaw:number;cpitch:number;seen:number;applied:boolean};
type Interpolation={clock:FixedStepClock;prevCam:Point;currCam:Point;hasCam:boolean;renderedCam:boolean;stepYaw:number;stepPitch:number;prev:Map<number,Point>;actorIds:Set<number>;trafficObstacles:TrafficOb[];transports:Map<Object3D,TransportPose>;transportTick:number;shadowPx:number;shadowPy:number;shadowPz:number;shadowDynSig:number};
/** Au-delà, on considère un téléport (respawn) : pas d'interpolation. */
const TELEPORT=3;
const states=new WeakMap<Game,Interpolation>();
function interpolation(game:Game):Interpolation{let s=states.get(game);if(!s){s={clock:new FixedStepClock(),prevCam:{x:0,y:0,z:0},currCam:{x:0,y:0,z:0},hasCam:false,renderedCam:false,stepYaw:0,stepPitch:0,prev:new Map(),actorIds:new Set(),trafficObstacles:[],transports:new Map(),transportTick:0,shadowPx:Number.NaN,shadowPy:Number.NaN,shadowPz:Number.NaN,shadowDynSig:Number.NaN};states.set(game,s);}return s;}
/** Détecte sans aucune allocation un mouvement réel d'un caster d'ombre dans le frustum proche (68 m). */
function hasShadowCasterMotion(game:Game,it:Interpolation):boolean{
  const p=game.player;
  if(!p)return true;
  if(Math.abs(p.x-it.shadowPx)>0.015||Math.abs(p.y-it.shadowPy)>0.015||Math.abs(p.z-it.shadowPz)>0.015||Math.abs(p.vx)+Math.abs(p.vz)>0.04){
    it.shadowPx=p.x;it.shadowPy=p.y;it.shadowPz=p.z;
    return true;
  }
  if(game.grenades.length>0)return true;
  const actors=game.actors;
  let sig=0;
  for(let i=0;i<actors.length;i++){
    const a=actors[i];
    if(a===p)continue;
    if(Math.abs(a.x-p.x)>66||Math.abs(a.z-p.z)>66)continue;
    if(!a.alive){if(a.respawnTime>1.2)return true;continue;}
    if(Math.abs(a.vx)+Math.abs(a.vz)>0.04)return true;
    sig+=Math.round(a.x*20)+Math.round(a.z*20)*131;
  }
  const dyn=game.dynamicCollisionBoxes?.();
  if(dyn){
    for(let i=0;i<dyn.length;i++){
      const b=dyn[i];
      if(Math.abs(b.x-p.x)>75||Math.abs(b.z-p.z)>75)continue;
      sig+=Math.round(b.x*16)*17+Math.round(b.z*16)*53;
    }
  }
  if(sig!==it.shadowDynSig){it.shadowDynSig=sig;return true;}
  return false;
}
const copy=(to:Point,from:Point)=>{to.x=from.x;to.y=from.y;to.z=from.z;};
const far=(a:Point,b:Point)=>Math.abs(a.x-b.x)+Math.abs(a.y-b.y)+Math.abs(a.z-b.z)>TELEPORT;
function capturePrevious(game:Game,it:Interpolation){
  copy(it.prevCam,it.hasCam?it.currCam:game.camera.position);
  const prune=it.prev.size>game.actors.length;
  if(prune)it.actorIds.clear();
  for(const a of game.actors){
    if(prune)it.actorIds.add(a.id);
    const p=it.prev.get(a.id);
    if(p)copy(p,a);else it.prev.set(a.id,{x:a.x,y:a.y,z:a.z});
  }
  if(prune){for(const id of it.prev.keys())if(!it.actorIds.has(id))it.prev.delete(id);}
  if(game.config.mode==='blackworld'&&game.blackworld?.visitTransportVisuals){
    const tick=++it.transportTick;
    game.blackworld.visitTransportVisuals((obj)=>{
      const p=it.transports.get(obj);
      const px=obj.position.x,py=obj.position.y,pz=obj.position.z,pyaw=obj.rotation.y,ppitch=obj.rotation.x;
      if(p){p.px=px;p.py=py;p.pz=pz;p.pyaw=pyaw;p.ppitch=ppitch;p.seen=tick;p.applied=false;}
      else it.transports.set(obj,{px,py,pz,pyaw,ppitch,cx:px,cy:py,cz:pz,cyaw:pyaw,cpitch:ppitch,seen:tick,applied:false});
    });
    if(it.transports.size>0&&tick%120===0){
      for(const [k,v] of it.transports)if(v.seen!==tick)it.transports.delete(k);
    }
  }
}
export function pruneInterpolationActor(game:Game,actorId:number):void{states.get(game)?.prev.delete(actorId);}
function captureCurrent(game:Game,it:Interpolation){
  copy(it.currCam,game.camera.position);it.hasCam=true;it.stepYaw=game.player?.yaw??0;it.stepPitch=game.player?.pitch??0;
  if(game.config.mode==='blackworld'&&game.blackworld?.visitTransportVisuals){
    const tick=it.transportTick;
    game.blackworld.visitTransportVisuals((obj)=>{
      const p=it.transports.get(obj);
      if(!p||p.seen!==tick)return;
      p.cx=obj.position.x;p.cy=obj.position.y;p.cz=obj.position.z;p.cyaw=obj.rotation.y;p.cpitch=obj.rotation.x;
    });
  }
}
/** Rendu entre les deux derniers pas fixes (alpha) + rotation souris appliquée sans attendre le prochain pas. */
function applyInterpolation(game:Game,it:Interpolation){
  if(!it.hasCam)return;const back=1-it.clock.alpha;
  if(!far(it.prevCam,it.currCam)){const c=game.camera.position;c.set(it.currCam.x-(it.currCam.x-it.prevCam.x)*back,it.currCam.y-(it.currCam.y-it.prevCam.y)*back,it.currCam.z-(it.currCam.z-it.prevCam.z)*back);it.renderedCam=true;}
  if(game.state==='playing'&&game.player){game.camera.rotation.y+=game.player.yaw-it.stepYaw;game.camera.rotation.x+=game.player.pitch-it.stepPitch;it.stepYaw=game.player.yaw;it.stepPitch=game.player.pitch;}
  for(const a of game.actors){const p=it.prev.get(a.id),v=game.visuals.get(a.id);if(!p||!v||!v.root.visible||far(p,a))continue;v.root.position.x-=(a.x-p.x)*back;v.root.position.y-=(a.y-p.y)*back;v.root.position.z-=(a.z-p.z)*back;}
  if(it.transports.size>0&&back>1e-5){
    const tick=it.transportTick;
    for(const [obj,p] of it.transports){
      if(p.seen!==tick||!obj.visible)continue;
      const dx=p.cx-p.px,dy=p.cy-p.py,dz=p.cz-p.pz;
      if(Math.abs(dx)+Math.abs(dy)+Math.abs(dz)>8)continue;
      obj.position.set(p.cx-dx*back,p.cy-dy*back,p.cz-dz*back);
      obj.rotation.y=p.cyaw-angleDiff(p.cyaw,p.pyaw)*back;
      obj.rotation.x=p.cpitch-(p.cpitch-p.ppitch)*back;
      p.applied=true;
    }
  }
}
/** La simulation (visée, tirs) doit relire la position exacte du dernier pas, pas la position interpolée. */
function restoreSimulated(game:Game){
  const it=states.get(game);if(!it)return;
  if(it.renderedCam){game.camera.position.set(it.currCam.x,it.currCam.y,it.currCam.z);it.renderedCam=false;}
  for(const [obj,p] of it.transports){
    if(!p.applied)continue;
    obj.position.set(p.cx,p.cy,p.cz);
    obj.rotation.y=p.cyaw;
    obj.rotation.x=p.cpitch;
    p.applied=false;
  }
}
/** À appeler quand la simulation reprend (pause, respawn, changement de carte) pour repartir d'un état propre. */
export function resetInterpolation(game:Game){const it=states.get(game);if(!it)return;it.clock.reset();it.hasCam=false;it.renderedCam=false;it.prev.clear();it.transports.clear();}
export function renderFrame(this:Game,now:number):void{
    this.frameRequest=undefined;if(this.disposed||this.preparing)return;if(document.hidden){suspendFrame.call(this);return;}const idle=idleRender(this.state,this.settings);if(idle&&this.renderDirty===false)return;this.pacer??=new FramePacer();const limit=targetFPS(this.state,this.settings,false,this.displayHz);if(!this.pacer.due(now,limit)){scheduleFrame.call(this,this.pacer.delay(performance.now()));return;}const frameWorkStart=performance.now();this.pacer.rendered(now);advanceCrosshairFrame();const info=this.renderer.info;if(info){info.autoReset=false;info.reset();}const rawDt=(now-this.lastFrame)/1000,dt=Math.min(.1,Math.max(.001,rawDt));this.lastFrame=now;this.frames++;this.fpsTime+=rawDt;
    if(this.fpsTime>=1){this.fps=Math.round(this.frames/this.fpsTime);this.frames=0;this.fpsTime=0;this.hooks.performance(this.fps,this.resolution,this.perfStats);
      if(adaptiveEnabled(this.settings)&&(this.state==='playing'||this.state==='dead')){
        const floor=this.software?.35:adaptiveFloor(this.mobile,this.settings.quality==='performance'?'performance':'auto');
        const next=stepAdaptiveResolution(this.adaptiveScale,this.slowTime,this.fps,limit,floor);
        this.slowTime=next.streak;
        if(next.scale!==this.adaptiveScale){this.adaptiveScale=next.scale;this.resize();}
        // Auto : résolution au minimum et toujours lent → palier inférieur ; longue fluidité à pleine résolution → palier supérieur.
        if(this.settings.quality==='auto'&&!this.settings.batterySaver){const tier=this.autoQuality.sample(this.fps,limit,this.adaptiveScale<=adaptiveFloor(this.mobile,'auto')+.01,this.adaptiveScale>=1);if(tier){this.applySettings(this.settings,true);this.hooks.event('notice',{text:`Qualité automatique : ${tier==='ultra'?'Ultra':tier==='balanced'?'Équilibrée':'Performance'}.`});}}}
      // Repli d'urgence : détection matérielle ratée + FPS bloqué sous 12 en Performance
      // alors que la résolution est déjà au plancher → on bascule en mode compatible.
      if(!this.software&&this.settings.quality!=='ultra'&&(this.state==='playing'||this.state==='dead')&&this.fps<12){
        const fl=adaptiveFloor(this.mobile,this.settings.quality==='performance'?'performance':'auto');
        if(this.adaptiveScale<=fl+.01){if(++this.slowFallbackCount>=3)this.enableSoftwareFallback();}
        else this.slowFallbackCount=0;
      }else if(this.fps>=12)this.slowFallbackCount=0;
    }
    if(this.state==='menu'){
      this.menuTime+=this.settings.reduceMotion||this.settings.batterySaver?0:dt;
      if(this.world.map.id==='blackowl'){
        this.camera.position.set(Math.sin(this.menuTime*.06)*54,26+Math.sin(this.menuTime*.09)*2.5,58+Math.cos(this.menuTime*.06)*38);
        this.camera.lookAt(0,9,-22);
      }else{
        this.camera.position.set(-31+Math.sin(this.menuTime*.055)*4,13+Math.sin(this.menuTime*.08)*.45,38+Math.cos(this.menuTime*.055)*3);
        this.camera.lookAt(4,2,-7);
      }
      if(!this.settings.batterySaver){this.world.update(dt);this.effects.update(dt);}
    }
    else if(this.state==='playing'||this.state==='dead'){
      const it = interpolation(this);
      const runtimePools = getRuntimePools(this);
      const steps=it.clock.advance(rawDt,this.software?2:8),frameDt=Number.isFinite(rawDt)?Math.min(MAX_FRAME_TIME,Math.max(0,rawDt)):0;
      for(let step=0;step<steps;step++){const dt=it.clock.step;if(this.state!=='playing'&&this.state!=='dead')break;
      capturePrevious(this,it);
      this.time+=dt;this.matchTime+=dt;this.updatePlayer(dt);
      if(this.state==='playing'||this.state==='dead'){
        if(this.config.mode==='blackworld'&&this.blackworld){
          this.blackworld.step(dt);
        }else{
          // BL-32 : AIContext, hazards et hooks persistants mutés sur place (zéro closure/tableau neuf par pas).
          const hazards=runtimePools.hazards;
          hazards.length=0;
          if(this.grenades.length>0){
            for(let gi=0;gi<this.grenades.length;gi++){
              const g=this.grenades[gi];
              hazards.push({position:{x:g.mesh.position.x,y:g.mesh.position.y,z:g.mesh.position.z},remaining:FUSE_BY_KIND[g.kind??'frag']-g.body.age,team:g.owner.team});
            }
          }
          const ctx=runtimePools.ctx;
          ctx.time=this.time;
          ctx.map=this.world.map;
          ctx.nav=this.nav;
          ctx.actors=this.actors;
          ctx.objectives=this.objectives;
          ctx.mode=this.config.mode;
          ctx.dynamicProps=this.world.dynamicCollisionBoxes?.()??EMPTY_BOXES;
          ctx.noises=this.noises;
          ctx.intel=this.intel;
          ctx.supplies=this.supplies;
          ctx.orders=this.orders;
          ctx.playerOrder=this.playerOrder;
          ctx.smokeClouds=this.smokeClouds;
          ctx.hazards=hazards;
          if(this.time>=this.nextSquad){for(const reports of this.intel)for(const [id,r]of reports)if(this.time-r.time>6)reports.delete(id);this.orders=squadOrders(ctx);ctx.orders=this.orders;this.nextSquad=this.time+.65;}
          for(const b of this.brains){if(!b.actor.alive&&(this.config.mode!=='survival'||b.actor.team===0)){b.actor.respawnTime-=dt;if(b.actor.respawnTime<=0){this.spawn(b.actor);b.reset();}}else if(!b.actor.alive)b.actor.respawnTime-=dt;b.step(dt,ctx);}
          const blastHooks=runtimePools.blastHooks;
          blastHooks.actors=this.actors;
          blastHooks.props=this.world.map.props;
          blastHooks.player=this.player;
          blastHooks.barrelMeshes=this.world.barrelMeshes;
          this.classicDestructibles?.update(dt,blastHooks);
          this.updateSupplies();this.updateModes(dt);
        }
        // BL-32 : compaction en place des bruits expirés (sans filter() allouant).
        let writeIdx=0;
        for(let ni=0;ni<this.noises.length;ni++){
          const n=this.noises[ni];
          if(this.time-n.time<3)this.noises[writeIdx++]=n;
        }
        this.noises.length=writeIdx;
        this.updateGrenades(dt);this.hitTime=Math.max(0,this.hitTime-dt);this.damageFlash=damp(this.damageFlash,0,4,dt);
      }
      this.hudTime+=dt;captureCurrent(this,it);}
      const trafficObstacles=it.trafficObstacles;
      if(this.config.mode==='blackworld'&&this.blackworld){
        trafficObstacles.length=0;
        for(const o of this.blackworld.vehicles.trafficObstacles())trafficObstacles.push(o);
        for(const o of this.blackworld.buses.trafficObstacles())trafficObstacles.push(o);
        for(const o of this.blackworld.trams.trafficObstacles())trafficObstacles.push(o);
        for(const o of this.blackworld.trucks.trafficObstacles())trafficObstacles.push(o);
      }
      this.updateVisuals(frameDt);applyInterpolation(this,it);this.smokeVolume?.update(this.smokeClouds??[],this.time);this.world.update(frameDt,this.player,this.config.mode==='blackworld'?{
        onExplosion:(pos)=>{this.effects.aircraftExplosion(pos);this.world.openWorld?.impulsePropsAt(pos,16,13);this.audio.explosion(Math.hypot(pos.x-this.player.x,pos.z-this.player.z));},
        onCrashTrail:(pos,burning)=>{this.effects.aircraftTrail(pos,burning);},
        onRetaliateShot:(from,to)=>{
          const spreadX=(Math.random()-.5)*4.2,spreadZ=(Math.random()-.5)*4.2;
          const aimTo={x:to.x+spreadX,y:to.y+(Math.random()-.5)*1.5,z:to.z+spreadZ};
          this.effects.shot(from,aimTo,false,'lmg','standard');
          this.audio.shot('lmg',Math.hypot(from.x-this.player.x,from.z-this.player.z),0,false);
          if(this.player.alive&&Math.hypot(spreadX,spreadZ)<2.1&&visible(from,this.eye(this.player),this.world.map.props,this.world.dynamicCollisionBoxes())){
            this.damageFlash=Math.max(this.damageFlash,.42);
            this.player.hp=Math.max(5,this.player.hp-9);
            this.player.lastDamaged=this.time;
            this.audio.burst(.14,520,.18);
          }
        },
      }:undefined,this.config.mode==='blackworld'?{
        player:this.player,
        actors:this.actors,
        staticProps:this.world.map.props,
        obstacles:trafficObstacles,
        tramCrossings:this.blackworld?.trams.activeCrossings(),
        onHorn:(dist,heavy)=>this.audio.horn?.(dist,heavy),
        onAccident:(kind,pos,dirX,dirZ,speed)=>{
          const dPlayer=Math.hypot(pos.x-this.player.x,pos.z-this.player.z);
          this.audio.vehicleImpact?.(clamp(dPlayer,0,65));
          if(dPlayer<95){
            this.effects.impact(pos,false,{x:-dirX,y:.3,z:-dirZ},true,'metal');
            this.effects.puff(pos,3,.65,1.1,0x7d7a72);
          }
          if(kind==='decor'){
            this.world.openWorld?.destructibles.handleVehicleImpact(pos,dirX,dirZ,speed,this.effects,this.audio,(x,z)=>this.world.openWorld?.rebuildChunkAt(x,z));
          }
          this.blackworld?.noteTrafficAccident(kind,pos);
        },
        onAccidentSmoke:(pos)=>{
          if(Math.hypot(pos.x-this.player.x,pos.z-this.player.z)<85){
            this.effects.puff(pos,1,.45,1.2,0x5a5a56);
          }
        },
        onImpact:(actorRef,dmg,pushX,pushZ,dist)=>{
          this.audio.vehicleImpact?.(dist);
          const actor=actorRef.player?this.player:this.actors.find(x=>x.id===actorRef.id);
          if(!actor)return;
          if(actor.player&&this.blackworld?.vehicles.active){this.blackworld.vehicles.trafficHit(dmg,pushX,pushZ);return;}
          if(actor.player){
            this.moveVx=(this.moveVx??0)+pushX;
            this.moveVz=(this.moveVz??0)+pushZ;
            this.viewKick=Math.min(1,(this.viewKick??0)+.55);
            this.damageFlash=Math.max(this.damageFlash,.55);
            if(dmg>0){
              if(actor.hp<=dmg){
                this.damage(actor,dmg,{...actor,id:-99,name:'CIRCULATION',team:1,player:false},false,'shot');
              }else{
                actor.hp=Math.max(1,actor.hp-dmg);
                actor.lastDamaged=this.time;
              }
            }
          }else if(dmg>0){
            if(actor.hp<=dmg){
              this.damage(actor,dmg,{...actor,id:-99,name:'TRAFIC',team:actor.team===0?1:0,player:false},false,'shot');
            }else{
              actor.hp=Math.max(1,actor.hp-dmg);
              actor.flinchUntil=this.time+.32;
              actor.lastDamaged=this.time;
            }
          }
        },
      }:undefined,{x:-Math.sin(this.camera.rotation.y),z:-Math.cos(this.camera.rotation.y)});if(this.config.mode==='blackworld'&&this.world.openWorld){const amb=this.world.openWorld.sampleAmbience(this.player);this.audio.updateBlackworldAmbience({...amb,indoor:this.indoor,dt:frameDt});}this.effects.update(frameDt);if(this.hudTime>1/(this.settings.batterySaver?15:30)||this.hitTime>.14){this.hudTime=0;this.hooks.hud(this.snapshot());}
    }
    this.film.uniforms.time.value=now*.001;if(!this.software)updatePostFx(this);
    // Actualisation des ombres pilotée par l'activité des casters proches (+ repli lent céleste 1,2 s).
    const shadowMap = this.renderer.shadowMap;
    if (shadowMap?.enabled) {
      const anchorMoved = this.world.openWorld?.consumeShadowRefresh() ?? false;
      const it = interpolation(this);
      const casterActive = hasShadowCasterMotion(this, it);
      const qualityTier=this.software?'performance':effectiveQuality(this.settings,this.autoQuality?.tier);
      // BL-35 : plafond 18 Hz en Équilibré (20 Hz en batterie éco, 30 Hz en Ultra).
      const maxShadowHz=this.settings.batterySaver?15:qualityTier==='ultra'?30:18;
      const minInterval = 1000 / maxShadowHz;
      const elapsed = now - (this.lastShadowFrame ?? 0);
      if (anchorMoved || (casterActive && elapsed >= minInterval) || elapsed >= 1200) {
        shadowMap.needsUpdate = true;
        this.lastShadowFrame = now;
      }
    }
    if (this.state === 'playing' && !this.software) {
      this.world.openWorld?.warmChunkAssets(this.renderer, this.camera, this.composer.readBuffer);
    }
    // Rendu logiciel : on court-circuite le composeur (post-traitement plein écran) et on
    // rend la scène directement. Le rendu de l'arme en surimpression reste inchangé.
    if(this.lowSpec){this.renderer.autoClear=true;this.renderer.render(this.scene,this.camera);}else{this.composer.render();}if(this.state==='playing'||this.state==='paused'){this.renderer.autoClear=false;this.renderer.clearDepth();if(this.gun.visible)this.renderer.render(this.gunScene,this.gunCamera);this.renderer.autoClear=true;}
    // BL-91 : lit les compteurs cumulés de TOUTES les passes après le rendu complet de la frame.
    if(this.telemetry)this.perfStats=this.telemetry.sample(this.renderer);
    restoreSimulated(this);this.telemetry?.record(rawDt*1000,performance.now()-frameWorkStart);if(this.state==='playing'&&!this.firstPlayableRecorded){this.firstPlayableRecorded=true;const store=(typeof window!=='undefined'?(window as Window&{__BLACKLINE_BOOT_METRICS__?:{startedAt:number}}).__BLACKLINE_BOOT_METRICS__:undefined);if(store)publishBootMetric('firstPlayableFrameMs',performance.now()-store.startedAt);}this.renderDirty=false;if(!idle)scheduleFrame.call(this,this.pacer.delay(performance.now()));
  }
