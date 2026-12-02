import * as T from 'three';
import type { Game } from '../game.ts';
import { setRootProperty,toggleRootClass } from '../root.ts';
import { adaptiveEnabled,adaptiveFloor,effectiveQuality } from './performance-policy.ts';
import { renderBudget } from '../input.ts';
import { syncAmbientOcclusion } from './post-fx.ts';
import { renderDimensions } from '../graphics-policy.ts';
import type { Settings } from '../types.ts';
export function applySettings(this:Game,settings:Settings,keepShadowSize=false){
  this.settings=settings;if(this.touch)this.touch.deadzone=settings.joystickDeadzone??.09;setRootProperty('--reticle-scale',String(settings.reticleScale??1));
  toggleRootClass('reduced-motion',settings.reduceMotion===true);
  toggleRootClass('no-screen-effects',settings.screenEffects===false);
  setRootProperty('--touch-opacity',String(settings.touchOpacity??.8));
  toggleRootClass('left-handed',settings.leftHanded===true);
  setRootProperty('--touch-scale',String(settings.touchScale??1));
  this.audio.setVolume(settings.volume);this.player.name=settings.callsign||'OPÉRATEUR';
  this.camera.fov=settings.fov;this.camera.updateProjectionMatrix();
  const quality=effectiveQuality(settings,this.autoQuality?.tier),budget=renderBudget(quality,this.mobile);
  this.renderer.shadowMap.enabled=budget.shadows>0;this.renderer.shadowMap.needsUpdate=true;
  this.bloom.enabled=budget.bloom;
  this.film.enabled=true;
  this.film.uniforms.strength.value=0; // Clean UHD image; grain obscures small enemies.
  this.film.uniforms.clarity.value=quality==='ultra'?.16:quality==='balanced'?.08:0;
  this.effects.setQuality(quality);this.world.setQuality(quality);syncAmbientOcclusion(this,quality);
  const current=Number.isFinite(this.adaptiveScale)?this.adaptiveScale:1;
  const minScale=adaptiveFloor(this.mobile,settings.quality==='performance'?'performance':'auto');
  this.adaptiveScale=Math.max(minScale,Math.min(1,current));this.slowTime=0;this.resize();
  if(!keepShadowSize)this.world.root.traverse(o=>{if(o instanceof T.DirectionalLight&&o.castShadow){const size=budget.shadows||1024;if(o.shadow.mapSize.x!==size){o.shadow.mapSize.set(size,size);o.shadow.map?.dispose();o.shadow.map=null;o.shadow.needsUpdate=true;}}});
}
export function resize(this:Game){
  const viewport=window.visualViewport,w=Math.max(1,Math.round(viewport?.width??innerWidth)),h=Math.max(1,Math.round(viewport?.height??innerHeight));
  const quality=effectiveQuality(this.settings,this.autoQuality?.tier);
  const budget=renderBudget(quality,this.mobile);
  const minScale=adaptiveFloor(this.mobile,this.settings.quality==='performance'?'performance':'auto');
  const current=Number.isFinite(this.adaptiveScale)?this.adaptiveScale:1;
  this.adaptiveScale=Math.max(minScale,Math.min(1,current));
  const target=renderDimensions(w,h,window.devicePixelRatio??1,budget,this.settings.renderResolution??'auto',this.renderLimits,adaptiveEnabled(this.settings)?this.adaptiveScale:1,minScale);
  this.baseRatio=target.ratio;
  this.renderer.setPixelRatio(target.ratio);this.renderer.setSize(w,h,false);
  this.composer.setPixelRatio(target.ratio);this.composer.setSize(w,h);
  this.camera.aspect=w/h;this.camera.updateProjectionMatrix();this.gunCamera.aspect=w/h;this.gunCamera.updateProjectionMatrix();
  const size=this.renderer.getDrawingBufferSize(new T.Vector2());
  this.fxaa.uniforms.resolution.value.set(1/size.x,1/size.y);this.film.uniforms.texel.value.set(1/size.x,1/size.y);
  this.effects.setResolution(size.y);this.smokeVolume?.setResolution(size.y);this.resolution=`${size.x} × ${size.y}${target.limited?' · limite GPU':''}`;
}
