import { normalizeCareer } from '../../lib/game/career.js';
import type { BusConsoleAction } from '../blackworld/bus-controller.ts';
import type { TramConsoleAction } from '../blackworld/tram-controller.ts';
import type { TruckAction } from '../blackworld/truck-controller.ts';
import type { GameState,HUDData } from '../game.ts';
import { visible } from '../math.ts';
import { setRootProperty,toggleRootClass } from '../root.ts';
import { TouchControls } from '../touch-controls.ts';
import { weaponById } from '../types.ts';
import { hudMarkup } from '../ui/hud-markup.ts';
import { icon } from '../ui/icons.ts';
import * as hud_module from './hud-update.ts';
import * as drawMinimap_module from './minimap.ts';
import { disposeActiveOverlay, disposeActivePhone } from './phone-lifecycle.ts';

function preloadPhoneAppLazy(idle: boolean, batterySaver = false): void {
  void import('./bw-phone.ts')
    .then((m) => m.preloadPhoneApp(idle, batterySaver))
    .catch(() => undefined);
}

export { icon } from '../ui/icons.ts';


import type { UI } from '../ui.ts';
function visibleForRadar(a:HUDData['actors'][number],p:HUDData['player'],d:HUDData){return visible({x:p.x,y:p.y+1.6,z:p.z},{x:a.x,y:a.y+1.6,z:a.z},d.map.props);}
export function stateChanged(this:UI,state:GameState):void{this.state=state;if(state!=='playing'){this.touchControls?.reset();this.game?.blackworld?.trams.setHudDriveInput('none');this.game?.blackworld?.metro.setHudDriveInput('none');}this.app.classList.toggle('operator-dead',state==='dead');if(state==='menu'){this.screen='play';this.menu();}else if(state==='playing'){this.bindingCapture?.abort();this.bindingCapture=null;if(!this.app.querySelector('#hud'))this.buildHUD();disposeActiveOverlay();disposeActivePhone();this.app.querySelector('#pause-layer')?.remove();this.app.querySelector('#death-layer')?.remove();this.app.querySelector('#bw-overlay-layer')?.remove();this.app.querySelector('#bw-phone-layer')?.remove();}else if(state==='paused'){if(!this.game?.silentPause)this.showPause();}else if(state==='dead'){disposeActiveOverlay();disposeActivePhone();this.app.querySelector('#pause-layer')?.remove();this.app.querySelector('#bw-overlay-layer')?.remove();this.app.querySelector('#bw-phone-layer')?.remove();if(!this.app.querySelector('#hud'))this.buildHUD();this.app.querySelector('#death-layer')?.remove();const dead=document.createElement('div');dead.id='death-layer';dead.className='death-layer';dead.innerHTML=`<span class="tiny-overline">OPÉRATEUR À TERRE</span><h2>HORS COMBAT</h2><p id="death-by"></p><span id="respawn-counter">RETOUR DANS 3 S</span>`;this.app.appendChild(dead);}else if(state==='ending')this.app.querySelector('#pause-layer')?.remove();}
export function buildHUD(this:UI):void{this.touchControls?.dispose();this.touchControls=null;if(this.game?.config.mode==='blackworld'){void drawMinimap_module.preloadBlackWorldMinimap();}this.app.className='game-app';this.app.innerHTML=hudMarkup(this.settings,this.mobile,this.mobile?this.touchMarkup():'',this.game?.config.mode==='blackworld');
    const feedback=document.createElement('div');feedback.className='combat-feedback';feedback.innerHTML='<div id="damage-direction" class="damage-direction" aria-hidden="true"></div><div id="reload-progress" class="reload-progress" role="progressbar" aria-label="Rechargement" aria-valuemin="0" aria-valuemax="100"><span id="reload-stage"></span><i><b></b></i></div>';this.app.querySelector('#hud')!.appendChild(feedback);
    this.app.querySelector('#scope-overlay')!.insertAdjacentHTML('beforeend','<span id="scope-calibration" class="scope-calibration">REVENANT / OPTIQUE</span><span class="scope-ticks" aria-hidden="true"></span>');
    this.app.querySelector('#hud')!.insertAdjacentHTML('beforeend','<div id="squad-panel" class="squad-panel" aria-label="État de votre escouade"></div>');
    this.hudRefs={};for(const e of this.app.querySelectorAll<HTMLElement>('[id]'))this.hudRefs[e.id]=e;this.minimap=this.app.querySelector('#minimap');
    this.hudRefs['mini-panel']?.addEventListener('click',()=>{if(this.game?.config.mode==='blackworld')this.event('bw-toggle-map',{});});
    this.hudRefs['bw-mission-card']?.addEventListener('click',()=>{if(this.game?.config.mode==='blackworld')this.event('bw-toggle-missions',{});});
    this.hudRefs['hint-missions']?.addEventListener('click',()=>{if(this.game?.config.mode==='blackworld')this.event('bw-toggle-missions',{});});
    this.hudRefs['hint-map']?.addEventListener('click',()=>{if(this.game?.config.mode==='blackworld')this.event('bw-toggle-map',{});});
    const phoneBtn=this.app.querySelector<HTMLElement>('[data-touch="bw-phone"]');
    if(phoneBtn){const warmPhone=()=>preloadPhoneAppLazy(false,this.settings.batterySaver);phoneBtn.addEventListener('pointerenter',warmPhone,{once:true});phoneBtn.addEventListener('focus',warmPhone,{once:true});phoneBtn.addEventListener('pointerdown',warmPhone,{once:true});}
    this.hudRefs['traversal-hint']?.addEventListener('click',()=>{if(this.game?.config.mode==='blackworld'&&this.state==='playing')this.game.interactContext();});
    this.hudRefs['bw-tram-console']?.addEventListener('click',(ev)=>{
      const btn=(ev.target as HTMLElement|null)?.closest<HTMLElement>('[data-tram-action]');
      const action=btn?.dataset.tramAction as TramConsoleAction|undefined;
      if(!action||this.state!=='playing')return;
      ev.stopPropagation();
      const bw=this.game?.blackworld;
      if(bw?.metro.isPlayerInMetro)bw.metro.handleAction(action);
      else bw?.trams.handleAction(action);
    });
    const tramConsoleEl=this.hudRefs['bw-tram-console'];
    if(tramConsoleEl){
      const releaseHold=()=>{
        this.game?.blackworld?.trams.setHudDriveInput('none');
        this.game?.blackworld?.metro.setHudDriveInput('none');
      };
      tramConsoleEl.addEventListener('pointerdown',(ev)=>{
        const btn=(ev.target as HTMLElement|null)?.closest<HTMLElement>('[data-tram-hold]');
        const dir=btn?.dataset.tramHold;
        if((dir!=='forward'&&dir!=='reverse')||this.state!=='playing')return;
        ev.preventDefault();
        ev.stopPropagation();
        const bw=this.game?.blackworld;
        if(bw?.metro.isPlayerInMetro)bw.metro.setHudDriveInput(dir);
        else bw?.trams.setHudDriveInput(dir);
      });
      for(const evt of ['pointerup','pointercancel','pointerleave'] as const){
        tramConsoleEl.addEventListener(evt,releaseHold);
      }
    }
    this.hudRefs['bw-bus-console']?.addEventListener('click',(ev)=>{
      const btn=(ev.target as HTMLElement|null)?.closest<HTMLElement>('[data-bus-action]');
      const action=btn?.dataset.busAction as BusConsoleAction|undefined;
      if(!action||this.state!=='playing')return;
      ev.stopPropagation();
      this.game?.blackworld?.buses.handleAction(action);
    });
    this.hudRefs['bw-truck-console']?.addEventListener('click',(ev)=>{
      const contractBtn=(ev.target as HTMLElement|null)?.closest<HTMLElement>('[data-truck-contract-id]');
      const contractId=contractBtn?.dataset.truckContractId;
      if(contractId&&this.state==='playing'){
        ev.stopPropagation();
        this.game?.blackworld?.quickStartTruckDelivery(contractId);
        return;
      }
      const btn=(ev.target as HTMLElement|null)?.closest<HTMLElement>('[data-truck-action]');
      const action=btn?.dataset.truckAction as TruckAction|undefined;
      if(!action||this.state!=='playing')return;
      ev.stopPropagation();
      this.game?.blackworld?.trucks.handleAction(action);
    });
    setRootProperty('--crosshair',this.settings.crosshair);
    setRootProperty('--touch-scale',String(this.settings.touchScale??1));toggleRootClass('left-handed',!!this.settings.leftHanded);
    const controls=this.app.querySelector<HTMLElement>('#touch-controls');if(controls&&this.game){const game=this.game;this.touchControls=new TouchControls(controls,game.touch,{allowed:action=>this.state==='playing'||(this.state==='dead'&&(action==='pause'||action==='score')),look:(x,y)=>game.lookTouch(x,y),action:action=>game.touchAction(action)});}
  }
export function touchMarkup(this:UI):string{
    const button=(action:string,label:string,name:string,extra='')=>`<button type="button" class="touch-button touch-${action} ${extra}" data-touch="${action}" aria-label="${name}" ${['aim','crouch','sprint','score'].includes(action)?'aria-pressed="false"':''}>${icon(action==='aim'?'target':action==='fire'?'cross':action)}<span>${label}</span></button>`;
    return `<div id="touch-controls" class="touch-controls" aria-label="Commandes tactiles"><div class="touch-look-zone" data-touch="look" aria-hidden="true"></div><div class="touch-joystick" data-touch="move" role="group" aria-label="Joystick de déplacement"><i class="joystick-ring"></i><i class="joystick-knob"></i><span>BOUGER</span></div><div class="touch-toolbar">${button('bw-missions','MISS.','Ouvrir le journal des missions')}${button('bw-phone','TÉL.','Ouvrir votre smartphone')}${button('bw-map','CARTE','Ouvrir ou fermer la carte complète de Blackowl')}${button('score','SCORES','Afficher ou masquer les scores')}${button('pause','PAUSE','Mettre la partie en pause')}</div>${button('fire','TIR','Maintenir pour tirer, glisser pour viser')}${button('aim','VISÉE','Activer ou désactiver la visée')}${button('interact','INTERAGIR','Interagir avec un élément')}${button('reload','RECH.','Recharger')}${button('jump','SAUT','Sauter')}${button('crouch','BAS','S’accroupir ou glisser pendant le sprint')}${button('grenade','GRENADE','Lancer une grenade')}${button('sprint','SPRINT','Sprinter')}${button('drive-gas','GAZ','Accélérer le véhicule','touch-drive-only')}${button('drive-brake','FREIN','Freiner ou reculer le véhicule','touch-drive-only')}${button('drive-horn','KLAXON','Klaxonner','touch-drive-only')}<div class="touch-weapons" role="group" aria-label="Changer d’arme">${normalizeCareer(this.profile.career,this.profile.collection).loadout.map((id,i)=>{const label=id==='grenade'?'GRENADE':id==='medkit'?'SOINS':id==='smoke'?'FUMIG.':id==='flash'?'FLASH':id==='armor'?'ARMURE':weaponById(id).name;const short=id==='grenade'?'GRENADE':id==='medkit'?'SOINS':id==='smoke'?'FUMIG.':id==='flash'?'FLASH':id==='armor'?'ARMURE':weaponById(id).name.split(' ')[0];return `<button type="button" class="touch-weapon" data-touch="weapon-${i+1}" data-weapon-id="${id}" aria-label="${label}"><b>${i+1}</b><span>${short}</span></button>`;}).join('')}</div><span class="auto-fire-status" id="auto-fire-status"></span></div>`;
  }
export function hud(this:UI,...args:Parameters<typeof hud_module.hud>):ReturnType<typeof hud_module.hud>{return hud_module.hud.apply(this,args);}
export function drawMinimap(this:UI,...args:Parameters<typeof drawMinimap_module.drawMinimap>):ReturnType<typeof drawMinimap_module.drawMinimap>{return drawMinimap_module.drawMinimap.apply(this,args);}
