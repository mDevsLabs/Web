import * as T from 'three';
import { outdoorEnvironment } from './render/lighting.ts';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { ColorOnlyOutputPass, SceneDepthPass } from './game/post-fx.ts';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { normalizeCareer,type Career } from '../lib/game/career.js';
import type { Collection } from '../lib/game/shop-catalog.js';
import { normalizeCollection } from '../lib/game/shop-catalog.js';
import type { Actor,Noise } from './ai.ts';
import type { SmokeCloud } from './ai.ts';
import { BotBrain,createActor } from './ai.ts';
import type { BlackWorldController } from './blackworld/blackworld-controller.ts';
import { type BlackWorldDifficulty,difficultyProfile,normalizeBlackWorldDifficulty } from './blackworld/difficulty.ts';
import { GameAudio } from './audio.ts';
import { Effects } from './effects.ts';
import { SupplyVisuals,disposeEquipment } from './equipment.ts';
import { ClassicDestructibles } from './game/classic-destructibles.ts';
import * as combat from './game/combat.ts';
import type { GameHooks,GameState } from './game/contracts.ts';
import * as controls from './game/controls.ts';
import type { GrenadeBody,GrenadeKind } from './game/grenade-physics.ts';
import { idleThrow,type GrenadeThrowState } from './game/grenade-throw.ts';
import { invalidateFrame, suspendFrame } from './game/frame-control.ts';
import { FramePacer } from './game/frame-pacer.ts';
import * as match from './game/match.ts';
import * as player from './game/player.ts';
import { warmup, warmupCritical, warmupDeferred } from './game/preparation.ts';
import { PerfTelemetry, publishBootMetric, type PerformanceStats } from './game/perf-telemetry.ts';
import * as render_settings from './game/render-settings.ts';
import { renderFrame,resetInterpolation } from './game/runtime.ts';
import { AutoQualityGovernor,hintQuality,isSoftwareRenderer,readDeviceHints,type DeviceHints } from './game/auto-quality.ts';
import * as snapshot from './game/snapshot.ts';
import {freshMatchStats} from './match-stats.ts';
import { TouchInput,isTouchDevice,renderBudget } from './input.ts';
import { createMap } from './maps.ts';
import type { Supply } from './mission.ts';
import { Navigation } from './navigation.ts';
import { aimFov } from './optics.ts';
import type { ProgressBook } from './progression.ts';
import { awardWeaponXP,normalizeProgress } from './progression.ts';
import { clearEnvironmentTextureCaches } from './render/environment-surfaces.ts';
import { disposeSimplifiedMaterials, simplifyMaterials } from './render/material-simplify.ts';
import { disposePrimitiveCaches } from './render/primitives.ts';
import { SmokeVolumeSystem } from './render/smoke-volume.ts';
import { clearNoiseTextureCaches } from './render/textures.ts';
import { disposeSkinCaches } from './skins.ts';
import { disposeSurfaceCaches } from './surfaces.ts';
import { UltraBloomPass } from './render/ultra-bloom.ts';
import type { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { renderDimensions,type RenderLimits } from './graphics-policy.ts';
import { ultraOutputShader } from './render/ultra-output.ts';
import type { SquadOrder } from './squad.ts';
import type { Ladder } from './traversal.ts';
import { COYOTE_TIME } from './traversal.ts';
import type { BlackWorldSave,Box,DistrictId,FireMode,MatchConfig,Objective,Profile,Settings,Vec2 } from './types.ts';
import { combineCollisionBoxes } from './spatial.ts';
import { WEAPONS } from './types.ts';
import type { SoldierVisual } from './world.ts';
import { createGrenadeHand } from './viewmodel.ts';
import { World,createSoldier,createWeapon,disposeModel } from './world.ts';

export type { GameHooks,GameState,HUDData } from './game/contracts.ts';
type Grenade={mesh:T.Group;body:GrenadeBody;owner:Actor;kind?:GrenadeKind;radius?:number;damage?:number;};
const NAMES=['GHOST','NOVA','REAPER','ECHO','VIPER','ATLAS','BISHOP','ROOK','HAVOC','SPECTRE','FROST','RAVEN','HUNTER','JAEGER','ORION','COBRA','ONYX','TALON','VENOM','WOLF'];


export class Game {
  scene=new T.Scene();camera=new T.PerspectiveCamera(84,1,.08,1650);renderer:T.WebGLRenderer;
  composer:EffectComposer;bloom:UnrealBloomPass;fxaa:ShaderPass;film:ShaderPass;aoPass:GTAOPass|null=null;
  gunScene=new T.Scene();gunCamera=new T.PerspectiveCamera(64,1,.02,8);gun:T.Group;
  world:World;nav:Navigation;effects:Effects;audio=new GameAudio();state:GameState='menu';settings:Settings;
  blackworld:BlackWorldController|null=null;classicDestructibles:ClassicDestructibles|null=null;bwBalance=400;bwDifficulty:BlackWorldDifficulty='normal';
  config:MatchConfig={mode:'blackworld',map:'blackowl',difficulty:'regular',bots:7,weapon:'ar',duration:0};
  actors:Actor[]=[];brains:BotBrain[]=[];visuals=new Map<number,SoldierVisual>();enemyMarkers:T.InstancedMesh|null=null;player:Actor;
  objectives:Objective[]=[];noises:Noise[]=[];score:[number,number]=[0,0];grenades:Grenade[]=[];grenadeCount=2;
  smokeCount=0;flashCount=0;armorCount=0;smokeClouds:SmokeCloud[]=[];
  smokeVolume:SmokeVolumeSystem;grenadeHand:T.Group;grenadeThrow:GrenadeThrowState=idleThrow();blastShake=0;
  fireModes=new Map<string,FireMode>();burstQueue=0;burstTimer=0;burstHeat=0;
  inspectTime=0;meleeTime=0;tacticalReload=false;reloadDuration=0;
  flashBlind=0;holdingBreath=false;indoor=false;
  playerOrder:'follow'|'hold'|'assault'='assault';uavUntil=0;overchargeUntil=0;heartbeatTime=0;
  career:Career=normalizeCareer({});medkitCount=0;
  inventory=new Map<string,{ammo:number;reserve:number}>();
  keys=new Set<string>();mouseDown=false;aimDown=false;locked=false;silentPause=false;dialogueClosedAt=0;time=0;matchTime=0;menuTime=0;
  preparing=true;pacer=new FramePacer();renderDirty=true;frameRequest:number|undefined;
  suspended=false;frameTimer:ReturnType<typeof setTimeout>|undefined;
  renderLimits:RenderLimits|undefined;deviceHints!:DeviceHints;autoQuality!:AutoQualityGovernor;lastShadowFrame=0;lastFrame=0;fps=60;frames=0;fpsTime=0;hudTime=0;resolution='';telemetry=new PerfTelemetry();perfStats:PerformanceStats|undefined;firstPlayableRecorded=false;baseRatio=1;adaptiveScale=1;slowTime=0;displayHz=60;software=false;slowFallbackCount=0;private refreshRequest:number|undefined;private envTarget:T.WebGLRenderTarget|null=null;
  velocityY=0;grounded=true;isSwimming=false;swimStrokeTime=0;eyeHeight=1.63;walkTime=0;stepTime=0;recoil=0;hitTime=0;headshot=false;damageFlash=0;
  aimAmount=0;slideTime=0;slideCooldown=0;slideDir={x:0,z:0};moveVx=0;moveVz=0;landingDip=0;crouchToggled=false;crouchHoldStart:number|null=null;crouchBlockedNoticeAt=-10;wave=1;waveNext=0;streak=0;bestStreak=0;
  intel:[Map<number,{position:{x:number;z:number};time:number}>,Map<number,{position:{x:number;z:number};time:number}>]=[new Map(),new Map()];
  stats=freshMatchStats();shots=0;hits=0;playerScore=0;deathBy='';scoreTick=0;respawns=0;mouseX=0;mouseY=0;disposed=false;
  callbacks:(()=>void)[]=[];
  container:HTMLElement|null=null;
  contextLost=false;
  shotPulse=0;viewKick=0;reloadStage=0;
  supplies:Supply[]=[];supplyVisuals:SupplyVisuals|null=null;orders=new Map<number,SquadOrder>();nextSquad=0;pointIndex=-1;holdTime=0;
  collection:Collection=normalizeCollection({});
  progress:ProgressBook=normalizeProgress({});weaponXP:Record<string,number>={};gunCache=new Map<string,T.Group>();
  touch=new TouchInput();
  desktopFallback=false;fallbackPointer:number|null=null;fallbackX=0;fallbackY=0;fallbackNotified=false;
  climbExit:Ladder|null=null;climbExitProgress=0;
  ladderDirection:1|-1=1;ladderPaused=false;ladderInputArmed=true;climbEntry:{x:number;z:number;progress:number}|null=null;activeLadder:Ladder|null=null;coyoteTime=COYOTE_TIME;jumpBuffer=0;fireBuffer=0;
  constructor(canvas:HTMLCanvasElement,settings:Settings,readonly hooks:GameHooks,readonly mobile=isTouchDevice(),container:HTMLElement|null=null){
    this.container=container??canvas.parentElement;
    this.settings=settings;
    // BL-19 : toute erreur après création du renderer nettoie le contexte WebGL et les écouteurs.
    let rendererCreated=false;
    try{
      this.renderer=new T.WebGLRenderer({canvas,antialias:false,powerPreference:'high-performance',alpha:false});
      rendererCreated=true;
      this.renderer.outputColorSpace=T.SRGBColorSpace;this.renderer.toneMapping=T.ACESFilmicToneMapping;this.renderer.toneMappingExposure=1.2;
      this.renderer.shadowMap.enabled=true;this.renderer.shadowMap.type=T.PCFSoftShadowMap;this.renderer.shadowMap.autoUpdate=false;
      const gl=this.renderer.getContext(),viewport=gl.getParameter(gl.MAX_VIEWPORT_DIMS) as Int32Array;this.renderLimits={maxTextureSize:this.renderer.capabilities.maxTextureSize,maxRenderbufferSize:gl.getParameter(gl.MAX_RENDERBUFFER_SIZE),maxViewportWidth:viewport[0],maxViewportHeight:viewport[1]};
      this.deviceHints=readDeviceHints(gl,this.mobile);const hinted=hintQuality(this.deviceHints);this.autoQuality=new AutoQualityGovernor(hinted,hinted);
      // Rendu logiciel (pas de GPU) : on démarre à mi-résolution, on court-circuite le
      // post-traitement plein écran (voir render-settings/runtime), on supprime l'IBL
      // (échantillonnage PMREM par fragment) et le tone-mapping ACES — coûts par pixel
      // qui pèsent lourd sur un rasteriseur CPU.
      this.software=isSoftwareRenderer(this.deviceHints);
      if(this.software){this.adaptiveScale=.5;this.renderer.toneMapping=T.NoToneMapping;}
      const tPmrem=performance.now();
      if(!this.software){const env=outdoorEnvironment(this.renderer);this.envTarget=env;this.scene.environment=env.texture;this.scene.environmentIntensity=.85;}
      publishBootMetric('pmremMs',performance.now()-tPmrem);
      const tWorld=performance.now();
      const world=new World(this.scene,createMap('blackowl'),this.mobile,this.software);this.world=world;this.nav=new Navigation(this.world.map.width,this.world.map.depth,this.world.map.props);this.effects=new Effects(this.scene,this.mobile?140:240);this.smokeVolume=new SmokeVolumeSystem(this.scene,this.mobile);this.camera.far=this.mobile?420:620;this.camera.updateProjectionMatrix();
      if(this.software)simplifyMaterials(this.world.root);
      publishBootMetric('worldInitMs',performance.now()-tWorld);
      const tComposer=performance.now();
      const vp=typeof window!=='undefined'?window.visualViewport:undefined;
      const hostW=this.container&&typeof this.container.clientWidth==='number'?this.container.clientWidth:0;
      const hostH=this.container&&typeof this.container.clientHeight==='number'?this.container.clientHeight:0;
      const rawInitW=Math.max(1,Math.round(hostW>0?hostW:(vp?.width??(typeof innerWidth==='number'?innerWidth:1))));
      const rawInitH=Math.max(1,Math.round(hostH>0?hostH:(vp?.height??(typeof innerHeight==='number'?innerHeight:1))));
      const constrained=this.software||this.mobile||(this.deviceHints.memory!==undefined&&this.deviceHints.memory>0&&this.deviceHints.memory<=4);
      const initBudget=renderBudget(this.software?'performance':hinted,this.mobile||constrained);
      const initTarget=renderDimensions(rawInitW,rawInitH,typeof window!=='undefined'?(window.devicePixelRatio??1):1,initBudget,settings.renderResolution??'auto',this.renderLimits,this.adaptiveScale,.35,settings.renderHeight??0);
      const hasHalfFloat=this.renderer.capabilities.isWebGL2
        ?Boolean(gl.getExtension('EXT_color_buffer_half_float')||gl.getExtension('EXT_color_buffer_float'))
        :Boolean(gl.getExtension('OES_texture_half_float')&&gl.getExtension('EXT_color_buffer_half_float'));
      const rt=new T.WebGLRenderTarget(initTarget.width,initTarget.height,{type:hasHalfFloat?T.HalfFloatType:T.UnsignedByteType});
      this.composer=new EffectComposer(this.renderer,rt);
      const scenePass = new SceneDepthPass(this.scene,this.camera);
      this.composer.addPass(scenePass);
      this.bloom=new UltraBloomPass(new T.Vector2(1,1),.16,.62,1.08);this.composer.addPass(this.bloom);this.composer.addPass(new ColorOnlyOutputPass());
      this.fxaa=new ShaderPass(ultraOutputShader);this.film=this.fxaa;this.composer.addPass(this.fxaa);
      scenePass.onDepth = (depth) => {
        const available = !!depth && this.config.mode === 'blackworld' && !!this.world.openWorld;
        this.film.uniforms.tDepth.value = available ? depth : null;
        this.film.uniforms.hasDepth.value = available ? 1 : 0;
      };
      publishBootMetric('composerMs',performance.now()-tComposer);
      const tPlayer=performance.now();
      this.gun=createWeapon(WEAPONS[0],true);if(this.software)simplifyMaterials(this.gun);this.grenadeHand=createGrenadeHand();this.grenadeHand.visible=false;this.gunScene.environment=this.scene.environment;this.gunScene.add(this.gun);this.gunScene.add(this.grenadeHand);this.gunScene.add(new T.HemisphereLight(0xc4d9de,0x5e6e59,2.8));const keyLight=new T.DirectionalLight(0xffdfad,3.5);keyLight.position.set(-2,3,-2);this.gunScene.add(keyLight);const rimLight=new T.DirectionalLight(0x91c9eb,1.4);rimLight.position.set(3,1,2);this.gunScene.add(rimLight);
      this.player=createActor(0,settings.callsign,0,WEAPONS[0],true);this.bindInput(canvas);this.applySettings(settings);this.world.setObjectivesVisible(false);
      publishBootMetric('playerSetupMs',performance.now()-tPlayer);
      this.lastFrame=performance.now();this.invalidate();this.sampleDisplayRefresh();this.bindRefreshListeners();
    }catch(error){
      if(rendererCreated){
        try{this.dispose();}catch{/* best-effort */}
      }
      throw error;
    }
  }
  private bindRefreshListeners(){
    if(typeof window==='undefined'||typeof document==='undefined')return;
    const onVisibility=()=>{if(!document.hidden&&!this.disposed)this.sampleDisplayRefresh();};
    document.addEventListener('visibilitychange',onVisibility);
    this.callbacks.push(()=>document.removeEventListener('visibilitychange',onVisibility));
    let resizeTimer:ReturnType<typeof setTimeout>|undefined;
    const onResize=()=>{
      if(resizeTimer!==undefined)clearTimeout(resizeTimer);
      resizeTimer=setTimeout(()=>{resizeTimer=undefined;if(!this.disposed&&!document.hidden)this.sampleDisplayRefresh();},240);
    };
    window.addEventListener('resize',onResize,{passive:true});
    this.callbacks.push(()=>{window.removeEventListener('resize',onResize);if(resizeTimer!==undefined){clearTimeout(resizeTimer);resizeTimer=undefined;}});
    let dprQuery:MediaQueryList|null=null;
    let dprHandler:(()=>void)|null=null;
    const watchDpr=()=>{
      if(typeof window.matchMedia!=='function'||this.disposed)return;
      dprQuery=window.matchMedia(`(resolution: ${window.devicePixelRatio||1}dppx)`);
      const currentQuery=dprQuery;
      const onDprChange=()=>{
        currentQuery.removeEventListener('change',onDprChange);
        if(dprQuery===currentQuery){dprQuery=null;dprHandler=null;}
        if(!this.disposed){this.sampleDisplayRefresh();watchDpr();}
      };
      dprHandler=onDprChange;
      currentQuery.addEventListener('change',onDprChange);
    };
    watchDpr();
    // BL-26 : retrait explicite de l'écouteur change DPR sans attendre un événement.
    this.callbacks.push(()=>{if(dprQuery&&dprHandler){dprQuery.removeEventListener('change',dprHandler);}dprQuery=null;dprHandler=null;});
  }
  /**
   * Mesure la fréquence réelle de l'écran (démarrage, visibilité, changement d'écran) :
   * la cible de rendu est plafonnée à cette valeur, jamais à 140 FPS sur un écran 60 Hz.
   */
  private sampleDisplayRefresh(){
    if(typeof requestAnimationFrame!=='function'||this.refreshRequest!==undefined||this.disposed)return;
    const samples:number[]=[];let previous=0;
    const tick=(now:number)=>{
      if(this.disposed)return;
      const delta=previous>0?now-previous:0;previous=now;
      if(delta>=4&&delta<=40)samples.push(delta);
      if(samples.length<40){this.refreshRequest=requestAnimationFrame(tick);return;}
      this.refreshRequest=undefined;
      const sorted=[...samples].sort((a,b)=>a-b);
      const median=sorted[sorted.length>>1]||16.67;
      const hz=1000/median;
      const candidates=[60,75,90,100,120,144,165,240];
      let nearest=60,best=Infinity;
      for(const candidate of candidates){const gap=Math.abs(hz-candidate);if(gap<best){best=gap;nearest=candidate;}}
      this.displayHz=Math.abs(hz-nearest)/nearest<=0.14?nearest:60;
      this.pacer?.reset();
      this.invalidate();
    };
    this.refreshRequest=requestAnimationFrame(tick);
  }
  async warmup(...args:Parameters<typeof warmup>){this.preparing=true;try{return await warmup.apply(this,args);}finally{this.preparing=false;this.lastFrame=performance.now();this.invalidate();}}
  async warmupCritical(...args:Parameters<typeof warmupCritical>){this.preparing=true;try{return await warmupCritical.apply(this,args);}finally{this.preparing=false;this.lastFrame=performance.now();this.invalidate();}}
  async warmupDeferred(...args:Parameters<typeof warmupDeferred>){return await warmupDeferred.apply(this,args);}
  listen(...args:Parameters<typeof controls.listen>):ReturnType<typeof controls.listen>{return controls.listen.apply(this,args);}
  bindInput(...args:Parameters<typeof controls.bindInput>):ReturnType<typeof controls.bindInput>{return controls.bindInput.apply(this,args);}
  invalidate(){invalidateFrame.call(this);}
  setState(state:GameState){const waking=(state==='playing'||state==='dead')&&this.state!=='playing'&&this.state!=='dead';this.state=state;if(state!=='playing')this.touch.reset();this.hooks.state(state);if(waking){this.lastFrame=performance.now();this.fpsTime=0;this.frames=0;resetInterpolation(this);}this.invalidate();}
  applySettings(...args:Parameters<typeof render_settings.applySettings>):ReturnType<typeof render_settings.applySettings>{render_settings.applySettings.apply(this,args);this.invalidate();}
  resize(...args:Parameters<typeof render_settings.resize>):ReturnType<typeof render_settings.resize>{render_settings.resize.apply(this,args);this.invalidate();}
  setMap(...args:Parameters<typeof match.setMap>):ReturnType<typeof match.setMap>{return match.setMap.apply(this,args);}
  menuMap(...args:Parameters<typeof match.menuMap>):ReturnType<typeof match.menuMap>{return match.menuMap.apply(this,args);}
  clearActors(...args:Parameters<typeof match.clearActors>):ReturnType<typeof match.clearActors>{return match.clearActors.apply(this,args);}
  start(...args:Parameters<typeof match.start>):ReturnType<typeof match.start>{return match.start.apply(this,args);}
  private blackWorldLoadPromise:Promise<void>|null=null;
  preloadBlackWorld(){
    void import('./blackworld/city-generator.ts');
    void import('./blackworld/chunk-streamer.ts');
    void import('./blackworld/blackworld-controller.ts');
    void import('./ui/minimap-bw.ts');
  }
  async startBlackWorld(profile:Profile,saved?:BlackWorldSave,onProgress?:(label:string,pct:number)=>void):Promise<void>{
    if(this.blackWorldLoadPromise)return this.blackWorldLoadPromise;
    this.collection=normalizeCollection(profile.collection,profile.xp,profile.bwBonus??0,profile.blackworld?.passSpent??0);
    this.progress=normalizeProgress(profile.weaponProgress,this.collection);
    this.career=normalizeCareer(profile.career,this.collection,profile.weapon);
    this.bwDifficulty=normalizeBlackWorldDifficulty(saved?.difficulty??profile.blackworld?.difficulty);
    this.blackWorldLoadPromise=(async()=>{
      if(this.world.map.id!=='blackowl')this.setMap('blackowl');
      onProgress?.('Chargement de Blackowl…',.15);
      const [ow,{BlackWorldController:Controller}]=await Promise.all([
        this.world.initOpenWorld((label,f)=>onProgress?.(label,f)),
        import('./blackworld/blackworld-controller.ts'),
      ]);
      void ow;
      if(this.disposed)return;
      if(this.world.map.props.length>0){
        this.nav=new Navigation(this.world.map.width,this.world.map.depth,this.world.map.props);
      }
      this.start({mode:'blackworld',map:'blackowl',difficulty:difficultyProfile(this.bwDifficulty).ai,bots:0,weapon:profile.weapon,duration:0},saved,Controller);
      this.applySettings(this.settings);
    })().finally(()=>{
      this.blackWorldLoadPromise=null;
    });
    return this.blackWorldLoadPromise;
  }
  /** Change la difficulté BlackWorld à chaud (accueil ou menu pause), sans recharger la partie. */
  setBlackWorldDifficulty(value:BlackWorldDifficulty){
    this.bwDifficulty=normalizeBlackWorldDifficulty(value);
    if(this.config.mode==='blackworld')this.config.difficulty=difficultyProfile(this.bwDifficulty).ai;
    if(this.blackworld){this.blackworld.missions.difficulty=this.bwDifficulty;this.blackworld.director.difficulty=this.bwDifficulty;}
  }
  syncEquipment(profile:Profile){
    this.collection=normalizeCollection(profile.collection,profile.xp,profile.bwBonus??0,profile.blackworld?.passSpent??0);
    this.progress=normalizeProgress(profile.weaponProgress,this.collection);
    this.career=normalizeCareer(profile.career,this.collection,profile.weapon);
    const activeWeapon=this.career.loadout.includes(profile.weapon)?profile.weapon:this.career.loadout.find(id=>WEAPONS.some(w=>w.id===id))??'ar';
    if(this.state==='playing'||this.state==='paused'){
      // Libère les modèles d'armes en cache AVANT de vider la Map : le contexte
      // WebGL est vivant ici, donc les géométries/matériaux fuiraient sinon.
      for(const cached of this.gunCache.values())disposeModel(cached);
      this.gunCache.clear();
      const prevSelf=this.visuals.get(0);
      if(prevSelf){this.scene.remove(prevSelf.root);disposeModel(prevSelf.root);}
      const wSpec=WEAPONS.find(w=>w.id===activeWeapon)??WEAPONS[0];
      const self=createSoldier(0,wSpec,this.career.appearance.self,this.progress?.[activeWeapon]?.skin??'factory');
      this.visuals.set(0,self);this.scene.add(self.root);
      if(!this.inventory.has(activeWeapon))this.inventory.set(activeWeapon,{ammo:wSpec.mag,reserve:wSpec.reserve});
      this.switchWeapon(activeWeapon);
    }
  }
  fastTravel(district:DistrictId){return this.blackworld?.fastTravel(district)??false;}
  chooseDialogue(index:0|1){return this.blackworld?.chooseDialogue(index)??false;}
  closeDialogue(){this.blackworld?.closeDialogue();}
  interactContext(){if(this.blackworld?.interact())return;this.interactLadder();}
  addBot(...args:Parameters<typeof match.addBot>):ReturnType<typeof match.addBot>{return match.addBot.apply(this,args);}
  spawn(...args:Parameters<typeof match.spawn>):ReturnType<typeof match.spawn>{return match.spawn.apply(this,args);}
  /** Réapparition manuelle depuis le menu Pause (quitte proprement tout véhicule/siège/métro et replace en surface). */
  respawnPlayer():void{
    const bw=this.blackworld;
    if(bw){
      bw.trams.forceExit();
      bw.metro.forceExit();
      bw.buses.forceExit();
      bw.trucks.forceExit();
      if(bw.vehicles.active)bw.vehicles.exit(true);
      if(bw.seated)bw.standUp();
    }
    this.activeLadder=null;
    this.climbExit=null;
    this.isSwimming=false;
    this.velocityY=0;
    this.grounded=true;
    this.moveVx=0;
    this.moveVz=0;
    this.spawn(this.player);
    this.gun.visible=true;
    this.hooks.event('notice',{text:'Réapparition effectuée en surface.'});
    this.resume();
  }
  spawnWave(...args:Parameters<typeof match.spawnWave>):ReturnType<typeof match.spawnWave>{return match.spawnWave.apply(this,args);}
  lookMouse(...args:Parameters<typeof controls.lookMouse>):ReturnType<typeof controls.lookMouse>{return controls.lookMouse.apply(this,args);}
  pointerLockChanged(...args:Parameters<typeof controls.pointerLockChanged>):ReturnType<typeof controls.pointerLockChanged>{return controls.pointerLockChanged.apply(this,args);}
  enableFallback(...args:Parameters<typeof controls.enableFallback>):ReturnType<typeof controls.enableFallback>{return controls.enableFallback.apply(this,args);}
  lockMouse(...args:Parameters<typeof controls.lockMouse>):ReturnType<typeof controls.lockMouse>{return controls.lockMouse.apply(this,args);}
  pause(...args:Parameters<typeof controls.pause>):ReturnType<typeof controls.pause>{return controls.pause.apply(this,args);}
  resume(...args:Parameters<typeof controls.resume>):ReturnType<typeof controls.resume>{return controls.resume.apply(this,args);}
  menu(...args:Parameters<typeof controls.menu>):ReturnType<typeof controls.menu>{return controls.menu.apply(this,args);}
  fullscreen(...args:Parameters<typeof controls.fullscreen>):ReturnType<typeof controls.fullscreen>{return controls.fullscreen.apply(this,args);}
  lookTouch(...args:Parameters<typeof controls.lookTouch>):ReturnType<typeof controls.lookTouch>{return controls.lookTouch.apply(this,args);}
  touchAction(...args:Parameters<typeof controls.touchAction>):ReturnType<typeof controls.touchAction>{return controls.touchAction.apply(this,args);}
  interactLadder(...args:Parameters<typeof controls.interactLadder>):ReturnType<typeof controls.interactLadder>{return controls.interactLadder.apply(this,args);}
  jumpPlayer(...args:Parameters<typeof controls.jumpPlayer>):ReturnType<typeof controls.jumpPlayer>{return controls.jumpPlayer.apply(this,args);}
  slidePlayer(...args:Parameters<typeof controls.slidePlayer>):ReturnType<typeof controls.slidePlayer>{return controls.slidePlayer.apply(this,args);}
  dynamicCollisionBoxes():Box[]{
    const base=this.world?.dynamicCollisionBoxes?.()??[];
    const trams=this.blackworld?.trams?.getColliders?.();
    const buses=this.blackworld?.buses?.getColliders?.();
    const trucks=this.blackworld?.trucks?.getColliders?.();
    const metro=this.blackworld?.metro?.getColliders?.();
    const warehouse=this.blackworld?.warehouseVisual?.getColliders?.();
    const zoo=this.blackworld?.zooAnimals?.getDynamicColliders?.();
    if(!trams?.length&&!buses?.length&&!trucks?.length&&!metro?.length&&!warehouse?.length&&!zoo?.length)return base;
    // Le métro était absent : `MetroSystem.getColliders()` n'avait aucun appelant, donc
    // un joueur à pied traversait les rames (barres visibles mais transperçables).
    return base.concat(trams??[],buses??[],trucks??[],metro??[],warehouse??[],zoo??[]);
  }
  collisionBoxes(center?:Vec2,radius=8):Box[]{
    const stat:Box[]=this.world?.map?.props??[],dyn=this.dynamicCollisionBoxes();
    return center?combineCollisionBoxes(stat,dyn,center,radius):dyn.length?stat.concat(dyn):stat;
  }
  selectSlot(index:number){if((this.grenadeThrow?.phase??'idle')!=='idle')return;this.career??=normalizeCareer({});const id=this.career.loadout[index];if(id==='medkit')this.useMedkit();else if(id==='armor')this.useArmor();else if(id==='grenade')this.throwGrenade('frag');else if(id==='smoke')this.throwGrenade('smoke');else if(id==='flash')this.throwGrenade('flash');else if(id)this.switchWeapon(id);}
  cancelGrenadeThrow(){this.grenadeThrow=idleThrow();if(this.grenadeHand)this.grenadeHand.visible=false;if(this.gun)this.gun.visible=true;}
  useMedkit(){if(this.state!=='playing'||!this.player.alive||this.medkitCount<1||this.player.hp>=100||this.activeLadder)return;this.medkitCount--;const before=this.player.hp;this.player.hp=Math.min(100,this.player.hp+60);this.stats??=freshMatchStats();this.stats.healing+=this.player.hp-before;this.hooks.event('notice',{text:'Paquet de soins utilisé · +60 HP'});this.audio.tone(740,.2,'triangle',.1);}
  useArmor(){if(this.state!=='playing'||!this.player.alive||(this.armorCount??0)<1||(this.player.armor??0)>=100||this.activeLadder)return;this.armorCount--;this.player.armor=Math.min(100,(this.player.armor??0)+50);this.audio.armorPlate();this.hooks.event('notice',{text:`Plaque balistique équipée · ${Math.round(this.player.armor)} ARM`});}
  cycleFireMode(){const w=this.player.weapon;if(this.state!=='playing'||!this.player.alive||w.melee)return;const modes:readonly ('auto'|'burst'|'semi')[]=w.fireModes?.length?w.fireModes:[w.automatic?'auto':'semi'];if(modes.length<2){this.hooks.event('notice',{text:`${w.name} : mode unique (${modes[0]==='auto'?'AUTO':modes[0]==='burst'?'RAFALE ×3':'SEMI'}).`});return;}const cur=this.fireModes.get(w.id)??modes[0],next=modes[(modes.indexOf(cur)+1)%modes.length];this.fireModes.set(w.id,next);this.burstQueue=0;this.audio.ui();this.hooks.event('notice',{text:`Mode de tir : ${next==='auto'?'AUTOMATIQUE':next==='burst'?'RAFALE ×3':'SEMI-AUTO'}`});}
  inspectWeapon(){if(this.state!=='playing'||!this.player.alive||this.player.reloadTime>0||this.aimDown||this.activeLadder||this.climbExit)return;this.inspectTime=2.2;this.audio.ui();}
  setSquadOrder(order:'follow'|'hold'|'assault'){if(this.config.mode==='blackworld'||this.state!=='playing')return;this.playerOrder=order;this.audio.ui();this.hooks.event('notice',{text:`Ordre d’escouade : ${order==='follow'?'SUIVRE':order==='hold'?'TENIR LA POSITION':'ASSAUT'}`});}
  switchWeapon(...args:Parameters<typeof combat.switchWeapon>):ReturnType<typeof combat.switchWeapon>{return combat.switchWeapon.apply(this,args);}
  reloadPlayer(...args:Parameters<typeof combat.reloadPlayer>):ReturnType<typeof combat.reloadPlayer>{return combat.reloadPlayer.apply(this,args);}
  firePlayer(...args:Parameters<typeof combat.firePlayer>):ReturnType<typeof combat.firePlayer>{return combat.firePlayer.apply(this,args);}
  eye(...args:Parameters<typeof combat.eye>):ReturnType<typeof combat.eye>{return combat.eye.apply(this,args);}
  shoot(...args:Parameters<typeof combat.shoot>):ReturnType<typeof combat.shoot>{return combat.shoot.apply(this,args);}
  damage(...args:Parameters<typeof combat.damage>):ReturnType<typeof combat.damage>{return combat.damage.apply(this,args);}
  throwGrenade(...args:Parameters<typeof combat.throwGrenade>):ReturnType<typeof combat.throwGrenade>{return combat.throwGrenade.apply(this,args);}
  throwBotGrenade(...args:Parameters<typeof combat.throwBotGrenade>):ReturnType<typeof combat.throwBotGrenade>{return combat.throwBotGrenade.apply(this,args);}
  melee(...args:Parameters<typeof combat.melee>):ReturnType<typeof combat.melee>{return combat.melee.apply(this,args);}
  updatePlayer(...args:Parameters<typeof player.updatePlayer>):ReturnType<typeof player.updatePlayer>{return player.updatePlayer.apply(this,args);}
  stamina=100;
  profileRef?:import('./types.ts').Profile;
  sprintToggle=false;sprintExhausted=false;isSprinting=false;sprintBlend=0;lastForwardTapAt=-10;shiftDownAt=-10;
  updateGrenades(...args:Parameters<typeof combat.updateGrenades>):ReturnType<typeof combat.updateGrenades>{return combat.updateGrenades.apply(this,args);}
  updateModes(...args:Parameters<typeof match.updateModes>):ReturnType<typeof match.updateModes>{return match.updateModes.apply(this,args);}
  updateVisuals(...args:Parameters<typeof match.updateVisuals>):ReturnType<typeof match.updateVisuals>{return match.updateVisuals.apply(this,args);}
  updateSupplies(...args:Parameters<typeof match.updateSupplies>):ReturnType<typeof match.updateSupplies>{return match.updateSupplies.apply(this,args);}
  finish(...args:Parameters<typeof match.finish>):ReturnType<typeof match.finish>{return match.finish.apply(this,args);}
  aimFov(){return aimFov(this.player.weapon,this.settings.fov,this.settings.adsZoom??1);}
  awardXP(id:string,xp:number,kill=false,head=false){if(!this.progress)return;const result=awardWeaponXP(this.progress,id,xp,kill,head);this.weaponXP??={};this.weaponXP[id]=(this.weaponXP[id]??0)+xp;this.hooks.event('weapon-xp',{id,level:result.level,leveled:result.leveled});}
  scoped(){return !this.player.weapon.melee&&this.aimDown&&!this.activeLadder&&!this.climbExit&&this.aimAmount>.96&&this.player.reloadTime<=0&&Math.abs(this.camera.fov-this.aimFov())<3;}
  snapshot(...args:Parameters<typeof snapshot.snapshot>):ReturnType<typeof snapshot.snapshot>{return snapshot.snapshot.apply(this,args);}
  frame=(now:number)=>renderFrame.call(this,now);
  /**
   * Vrai si l'appareil ne peut pas assumer le post-traitement plein écran :
   * rendu logiciel (CPU) OU palier Performance. Dans ce cas on rend la scène
   * directement, sans composer HDR ni passe film/FXAA.
   */
  get lowSpec():boolean{return this.software || (this.settings.quality==='auto' ? (this.autoQuality?.tier??'balanced')==='performance' : this.settings.quality==='performance');}
  /**
   * Repli d'urgence : si la détection matérielle a échoué et que le FPS reste très bas
   * en Performance, on bascule à chaud en comportement « logiciel » (sans IBL, sans
   * tone-mapping, sans post-traitement, lumières dynamiques coupées, résolution basse).
   */
  enableSoftwareFallback(){
    if(this.software||this.disposed)return;
    this.software=true;this.slowFallbackCount=0;
    this.renderer.toneMapping=T.NoToneMapping;
    this.scene.environment=null;this.envTarget?.dispose?.();this.envTarget=null;
    // BL-29 : simplifie les matériaux classiques (monde, soldats, arme) en mode logiciel.
    simplifyMaterials(this.world.root);
    if(this.gun)simplifyMaterials(this.gun);
    for(const v of this.visuals.values())simplifyMaterials(v.root);
    this.adaptiveScale=Math.min(this.adaptiveScale,.5);
    this.applySettings(this.settings,true);
    this.hooks.event('notice',{text:'Performance très basse · mode compatible activé (sans post-traitement).'});
  }
  dispose(){
    if(this.disposed)return;
    this.disposed=true;
    // BL-18 : chaque étape est protégée individuellement afin que `forceContextLoss()`
    // et la libération des ressources s'exécutent même si une étape précédente lève.
    const safe=(fn:()=>void)=>{try{fn();}catch{/* continue le démontage */}};
    try{
      // 1. La boucle de rendu s'arrête (y compris l'échantillonneur de fréquence).
      safe(()=>{if(this.refreshRequest!==undefined){if(typeof cancelAnimationFrame==='function')cancelAnimationFrame(this.refreshRequest);this.refreshRequest=undefined;}});
      safe(()=>suspendFrame.call(this));
      // 2. Les écouteurs (clavier, souris, plein écran, orientation, DPR, ResizeObserver).
      for(const off of this.callbacks){safe(off);}
      this.callbacks=[];
      // 3. Les entrées tactiles et le son.
      safe(()=>this.touch?.reset?.());
      safe(()=>this.audio?.dispose?.());
      // 4. Les ressources graphiques.
      safe(()=>this.effects?.dispose?.());
      safe(()=>this.smokeVolume?.dispose?.());
      safe(()=>{if(this.grenadeHand){this.grenadeHand.removeFromParent();disposeEquipment(this.grenadeHand);}});
      safe(()=>{if(this.gun){this.gun.removeFromParent();disposeModel(this.gun);}});
      safe(()=>{for(const cached of this.gunCache.values())safe(()=>disposeModel(cached));this.gunCache.clear();});
      safe(()=>{if(this.enemyMarkers){this.scene.remove(this.enemyMarkers);this.enemyMarkers.geometry.dispose();(this.enemyMarkers.material as T.Material).dispose();this.enemyMarkers=null;}});
      safe(()=>{this.blackworld?.dispose?.();this.blackworld=null;});
      safe(()=>this.world?.dispose?.());
      safe(()=>{this.scene.environment?.dispose?.();this.envTarget?.dispose?.();this.envTarget=null;this.scene.environment=null;});
      safe(()=>{for(const pass of this.composer?.passes??[])safe(()=>pass.dispose?.());});
      safe(()=>this.composer?.renderTarget1?.depthTexture?.dispose?.());
      safe(()=>this.composer?.renderTarget2?.depthTexture?.dispose?.());
      safe(()=>this.composer?.dispose?.());
      safe(()=>{this.aoPass?.dispose();this.aoPass=null;});
      safe(()=>disposePrimitiveCaches());
      safe(()=>disposeSurfaceCaches());
      safe(()=>disposeSkinCaches());
      safe(()=>clearEnvironmentTextureCaches());
      safe(()=>clearNoiseTextureCaches());
      safe(()=>disposeSimplifiedMaterials());
      safe(()=>this.renderer?.dispose?.());
    }finally{
      // 5. Le contexte WebGL : garanti même en cas d'exception dans une étape précédente.
      safe(()=>this.renderer?.forceContextLoss?.());
      this.actors=[];this.brains=[];this.visuals.clear();
    }
  }
}
