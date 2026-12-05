import * as T from 'three';
import { normalizeCareer } from '../../lib/game/career.js';
import type { Game } from '../game.ts';
import { compileStage,nextPaint,nextTask } from '../preload.ts';
import { WEAPONS } from '../types.ts';
import { benchmarkQuality,median } from './auto-quality.ts';
import { targetFPS } from './performance-policy.ts';
import { createSoldier,createWeapon,disposeModel } from '../world.ts';
import { collectTextures } from '../render/texture-warmup.ts';
export async function warmup(this:Game,progress:(value:number,label:string)=>void=()=>{}){
  this.career??=normalizeCareer({});const equipped=WEAPONS.filter(w=>this.career.loadout.includes(w.id));
  const preview=new T.Scene();preview.environment=this.scene.environment;for(const object of this.gunScene.children)if(object instanceof T.Light)preview.add(object.clone());
  for(const w of equipped){await nextTask();const skin=this.progress[w.id]?.skin??'factory',up=this.progress[w.id]?.equipped??[],upKey=up.join(','),key=upKey?`${w.id}:${skin}:${upKey}`:`${w.id}:${skin}`;let gun=this.gunCache.get(key);if(!gun){gun=this.gun.userData.weaponId===w.id&&(this.gun.userData.skin??'factory')===skin&&(this.gun.userData.upgradesKey??'')===upKey?this.gun:createWeapon(w,true,skin,up);gun.userData.upgradesKey=upKey;this.gunCache.set(key,gun);}const clone=gun.clone(true);clone.getObjectByName('muzzle-flash')?.traverse(o=>o.visible=true);clone.visible=true;preview.add(clone);}
  progress(.2,'ARMES ÉQUIPÉES PRÉPARÉES');
  const samples=[createSoldier(0,equipped[0]??WEAPONS[0],this.career.appearance.self,this.progress[equipped[0]?.id]?.skin),createSoldier(1,WEAPONS[0],this.career.appearance.enemy)];
  for(const sample of samples){sample.root.position.set(10000,0,10000);this.scene.add(sample.root);}
  const pending=[...collectTextures([this.scene,preview])];for(let i=0;i<pending.length;i++){this.renderer.initTexture?.(pending[i]);if(i%3===2)await nextTask();}progress(.4,'TEXTURES ULTRA PRÊTES');await nextPaint();
  const worldReady=await compileStage(()=>this.renderer.compileAsync(this.scene,this.camera),()=>{for(const sample of samples){this.scene.remove(sample.root);disposeModel(sample.root);}},3500);
  progress(.72,worldReady?'TERRAIN ET TENUES PRÉPARÉS':'PRÉPARATION GRAPHIQUE PARTIELLE');if(!worldReady){this.hooks?.event('notice',{text:'Préparation GPU partielle. Les shaders restants seront compilés à leur première utilisation.'});progress(1,'PRÊT · PRÉPARATION PARTIELLE');this.invalidate?.();return;}
  const gunsReady=await compileStage(()=>this.renderer.compileAsync(preview,this.gunCamera),()=>{preview.clear();},1500);
  if(!gunsReady)this.hooks?.event('notice',{text:'Préparation des optiques partielle. Le jeu reste disponible.'});
  if(!this.software&&this.settings?.quality==='auto'&&!this.settings.batterySaver&&this.autoQuality&&!benchmarked.has(this)){benchmarked.add(this);progress(.9,'ANALYSE DES PERFORMANCES');await calibrateAutoQuality(this);}
  progress(1,gunsReady?'PRÊT POUR L’OPÉRATION':'PRÊT · PRÉPARATION PARTIELLE');this.invalidate?.();
}
const benchmarked=new WeakSet<Game>();
/** Rend quelques frames réelles (ombres à demi-cadence comme en jeu) et ajuste le palier Auto. Coût : ~10 frames. */
async function calibrateAutoQuality(game:Game){
  try{
    const gl=game.renderer.getContext(),pixel=new Uint8Array(4),times:number[]=[];
    for(let i=0;i<10;i++){
      if(i%3===0)await nextTask();
      const start=performance.now();game.renderer.shadowMap.needsUpdate=i%2===0;game.composer.render();
      gl.readPixels(0,0,1,1,gl.RGBA,gl.UNSIGNED_BYTE,pixel); // Attend la fin du GPU pour mesurer le vrai coût.
      if(i>=2)times.push(performance.now()-start);
    }
    const governor=game.autoQuality,next=benchmarkQuality(governor.tier,median(times),targetFPS('playing',game.settings,false,game.displayHz),game.deviceHints);
    governor.ceiling=next;if(next!==governor.tier){governor.tier=next;game.applySettings(game.settings);}
  }catch{/* Mesure impossible : on garde l'estimation matérielle. */}
}
