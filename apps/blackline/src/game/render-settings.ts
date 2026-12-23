import * as T from 'three';
import type { Game } from '../game.ts';
import { setRootProperty,toggleRootClass } from '../root.ts';
import { adaptiveEnabled,adaptiveFloor,effectiveQuality } from './performance-policy.ts';
import { renderBudget } from '../input.ts';
import { resizeAmbientOcclusion,syncAmbientOcclusion } from './post-fx.ts';
import { renderDimensions } from '../graphics-policy.ts';
import type { Settings } from '../types.ts';
export function applySettings(this:Game,settings:Settings,keepShadowSize=false){
  this.settings=settings;if(this.touch)this.touch.deadzone=settings.joystickDeadzone??.09;setRootProperty('--reticle-scale',String(settings.reticleScale??1));
  toggleRootClass('reduced-motion',settings.reduceMotion===true);
  toggleRootClass('no-screen-effects',settings.screenEffects===false);
  setRootProperty('--touch-opacity',String(settings.touchOpacity??.8));
  toggleRootClass('left-handed',settings.leftHanded===true);
  setRootProperty('--touch-scale',String(settings.touchScale??1));
  this.audio.setVolume(settings.volume);this.audio.setEconomyMode?.(settings.batterySaver===true);this.player.name=settings.callsign||'OPÉRATEUR';
  this.camera.fov=settings.fov;this.camera.updateProjectionMatrix();
  const quality=this.software?'performance':effectiveQuality(settings,this.autoQuality?.tier),budget=renderBudget(quality,this.mobile);
  this.renderer.shadowMap.enabled=!this.software&&budget.shadows>0;
  this.renderer.shadowMap.type=quality==='ultra'?T.PCFSoftShadowMap:T.PCFShadowMap;
  this.renderer.shadowMap.needsUpdate=true;
  this.bloom.enabled=!this.software&&budget.bloom&&settings.screenEffects!==false;
  // Rendu logiciel : pas de post-traitement plein écran (film/FXAA), trop coûteux sur CPU.
  this.film.enabled=!this.lowSpec;
  this.film.uniforms.strength.value=0; // Clean UHD image; grain obscures small enemies.
  // Netteté appliquée avant le FXAA : trop forte, elle fait scintiller les arêtes fines à moyenne distance.
  this.film.uniforms.clarity.value=quality==='ultra'?.08:0;
  // Rendu logiciel : on éteint les lumières dynamiques (phares, maison, métro) — seuls
  // l'hémisphère et le soleil restent. Les pools qui réactivent une lumière restent un coût résiduel.
  if(this.software)this.scene.traverse(o=>{if((o as T.PointLight).isPointLight||(o as T.SpotLight).isSpotLight)o.visible=false;});
  this.effects.setQuality(quality);this.world.setQuality(quality);syncAmbientOcclusion(this,quality);
  // BL-36 : n'attache les DepthTexture du composeur que lorsque BlackWorld ou GTAO en ont besoin.
  const needsDepth=!this.lowSpec&&((this.config?.mode==='blackworld'&&!!this.world.openWorld)||!!this.aoPass?.enabled);
  syncComposerDepthTextures(this,needsDepth);
  const current=Number.isFinite(this.adaptiveScale)?this.adaptiveScale:1;
  const minScale=this.software?.35:adaptiveFloor(this.mobile,settings.quality==='performance'?'performance':'auto');
  this.adaptiveScale=Math.max(minScale,Math.min(1,current));this.slowTime=0;this.resize();
  // keepShadowSize évite seulement de *grossir* la carte en pleine partie : une baisse de palier
  // libère toujours la mémoire (sinon une carte 4096² reste allouée en Équilibré/Performance).
  this.world.root.traverse(o=>{if(o instanceof T.DirectionalLight&&o.castShadow){const size=budget.shadows||1024;if(o.shadow.mapSize.x!==size&&(!keepShadowSize||size<o.shadow.mapSize.x)){o.shadow.mapSize.set(size,size);o.shadow.map?.dispose();o.shadow.map=null;o.shadow.needsUpdate=true;}}});
}
const DRAWING_BUFFER_SIZE = new T.Vector2();

function syncComposerDepthTextures(game:Game,needed:boolean):void{
  const rt1=game.composer?.renderTarget1;
  const rt2=game.composer?.renderTarget2;
  if(!rt1||!rt2)return;
  if(needed){
    const w=Math.max(1,rt1.width||1),h=Math.max(1,rt1.height||1);
    const makeDepth=()=>{
      const dt=new T.DepthTexture(w,h);
      dt.format=T.DepthFormat;
      dt.type=game.renderer?.capabilities?.isWebGL2?T.UnsignedIntType:T.UnsignedShortType;
      return dt;
    };
    try{
      if(!rt1.depthTexture)rt1.depthTexture=makeDepth();
      if(!rt2.depthTexture)rt2.depthTexture=makeDepth();
    }catch{
      if(rt1.depthTexture){rt1.depthTexture.dispose();rt1.depthTexture=null;}
      if(rt2.depthTexture){rt2.depthTexture.dispose();rt2.depthTexture=null;}
    }
  }else{
    if(rt1.depthTexture){rt1.depthTexture.dispose();rt1.depthTexture=null;}
    if(rt2.depthTexture){rt2.depthTexture.dispose();rt2.depthTexture=null;}
  }
}

export function resize(this:Game){
  // BL-22 : mesure le conteneur du jeu (repli fenêtre en autonome plein écran).
  const host=this.container??this.renderer?.domElement?.parentElement;
  const hostW=host&&typeof host.clientWidth==='number'?host.clientWidth:0;
  const hostH=host&&typeof host.clientHeight==='number'?host.clientHeight:0;
  // Ignore les tailles nulles transitoires (onglet masqué, rotation ou clavier mobile).
  if(host&&(hostW<=0||hostH<=0))return;
  const viewport=typeof window!=='undefined'?window.visualViewport:undefined;
  const w=Math.max(1,Math.round(hostW>0?hostW:(viewport?.width??innerWidth)));
  const h=Math.max(1,Math.round(hostH>0?hostH:(viewport?.height??innerHeight)));
  const quality=this.software?'performance':effectiveQuality(this.settings,this.autoQuality?.tier);
  const constrained=this.mobile||this.software||(this.deviceHints?.memory!==undefined&&this.deviceHints.memory>0&&this.deviceHints.memory<=4);
  const baseBudget=renderBudget(quality,this.mobile);
  const budget=constrained&&!this.mobile?{...baseBudget,explicitMaxPixels:Math.min(baseBudget.explicitMaxPixels??1920*1080,1920*1080),pixels:Math.min(baseBudget.pixels,1280*720),ratio:Math.min(baseBudget.ratio,1.5)}:baseBudget;
  const minScale=this.software?.35:adaptiveFloor(this.mobile,this.settings.quality==='performance'?'performance':'auto');
  const current=Number.isFinite(this.adaptiveScale)?this.adaptiveScale:1;
  this.adaptiveScale=Math.max(minScale,Math.min(1,current));
  const target=renderDimensions(w,h,window.devicePixelRatio??1,budget,this.settings.renderResolution??'auto',this.renderLimits,adaptiveEnabled(this.settings)?this.adaptiveScale:1,minScale,this.settings.renderHeight??0);
  this.baseRatio=target.ratio;
  const rt=this.composer.renderTarget1;
  const comp=this.composer as unknown as { _width?:number;_height?:number;_pixelRatio:number };
  const ratioChanged=Math.abs((comp._pixelRatio??0)-target.ratio)>.005;
  const sizeChanged=!rt||rt.width!==target.width||rt.height!==target.height||comp._width!==w||comp._height!==h||ratioChanged;
  if(sizeChanged){
    this.renderer.setPixelRatio(target.ratio);this.renderer.setSize(w,h,false);
    if(!this.lowSpec){
      const safeTargetW=Math.max(1,w);
      const safeTargetH=Math.max(1,h);
      comp._pixelRatio=target.ratio;
      this.composer.setSize(safeTargetW,safeTargetH);
      resizeAmbientOcclusion(this);
    }
  }
  this.camera.aspect=w/h;this.camera.updateProjectionMatrix();this.gunCamera.aspect=w/h;this.gunCamera.updateProjectionMatrix();
  const size=this.renderer.getDrawingBufferSize(DRAWING_BUFFER_SIZE);
  const safeW=Math.max(1,size.x),safeH=Math.max(1,size.y);
  this.fxaa.uniforms.resolution.value.set(1/safeW,1/safeH);this.film.uniforms.texel.value.set(1/safeW,1/safeH);
  this.effects.setResolution(safeH);this.smokeVolume?.setResolution(safeH);this.resolution=`${safeW} × ${safeH}${target.limited?' · limite GPU':''}`;
}
