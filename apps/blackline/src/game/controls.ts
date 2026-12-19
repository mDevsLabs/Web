import { aimSensitivity } from '../aim.ts';
import type { TouchAction } from '../input.ts';
import { lookAngles } from '../input.ts';
import { isMapShortcutKey,isMissionsShortcutKey,matches,pressed } from '../keybindings.ts';
import { landscapeBlocked } from '../landscape.ts';
import { circleBlocked,clamp } from '../math.ts';
import { root } from '../root.ts';
import { JUMP_SPEED } from '../traversal.ts';
export { interactLadder } from './ladder-controller.ts';
import { crosshairEnemy } from './camera.ts';
import { suspendFrame } from './frame-control.ts';

import type { Game } from '../game.ts';
export function listen(this:Game,target:EventTarget,event:string,callback:EventListener,opts?:AddEventListenerOptions):void{target.addEventListener(event,callback,opts);this.callbacks.push(()=>target.removeEventListener(event,callback,opts));}
export function bindInput(this:Game,canvas:HTMLCanvasElement):void{
    this.listen(document,'pointerlockchange',()=>this.pointerLockChanged(document.pointerLockElement===canvas));
    this.listen(document,'pointerlockerror',()=>this.enableFallback());
    this.listen(document,'mousemove',((ev:MouseEvent)=>{if(!this.locked||this.state!=='playing')return;this.lookMouse(ev.movementX,ev.movementY);}) as EventListener);
    this.listen(canvas,'pointerdown',((ev:PointerEvent)=>{if(!this.desktopFallback||this.locked||this.mobile||this.state!=='playing'||this.fallbackPointer!==null||ev.button>2)return;ev.preventDefault();this.fallbackPointer=ev.pointerId;this.fallbackX=ev.clientX;this.fallbackY=ev.clientY;try{canvas.setPointerCapture(ev.pointerId);}catch{}if(ev.button===0){this.mouseDown=true;this.firePlayer();}if(ev.button===2)this.aimDown=this.settings.toggleAim?!this.aimDown:true;}) as EventListener);
    this.listen(canvas,'pointermove',((ev:PointerEvent)=>{if(this.locked||this.state!=='playing'||this.fallbackPointer!==ev.pointerId)return;this.lookMouse(ev.clientX-this.fallbackX,ev.clientY-this.fallbackY);this.fallbackX=ev.clientX;this.fallbackY=ev.clientY;}) as EventListener);
    for(const type of ['pointerup','pointercancel','lostpointercapture'])this.listen(canvas,type,((ev:PointerEvent)=>{if(this.fallbackPointer!==ev.pointerId)return;this.fallbackPointer=null;this.mouseDown=false;if(ev.type==='pointercancel'||!this.settings.toggleAim)this.aimDown=false;}) as EventListener);
    this.listen(document,'mousedown',((ev:MouseEvent)=>{if(this.state!=='playing'||!this.locked)return;if(ev.button===0){this.mouseDown=true;this.firePlayer();}if(ev.button===2)this.aimDown=this.settings.toggleAim?!this.aimDown:true;}) as EventListener);
    this.listen(document,'mouseup',((ev:MouseEvent)=>{if(ev.button===0){this.mouseDown=false;}if(ev.button===2&&!this.settings.toggleAim)this.aimDown=false;}) as EventListener);
    this.listen(canvas,'contextmenu',ev=>ev.preventDefault());
    this.listen(document,'keydown',((ev:KeyboardEvent)=>{
      const isTextEntry=ev.target instanceof HTMLTextAreaElement||(ev.target instanceof HTMLInputElement&&['text','search','email','password','url','tel','number'].includes(ev.target.type));
      const binds=this.settings.bindings;
      const mapKey=isMapShortcutKey(ev.code,ev.key);
      const missionsKey=isMissionsShortcutKey(ev.code,ev.key,binds);
      const hasBwModal=typeof document!=='undefined'&&Boolean(document.querySelector('#bw-phone-layer, #bw-overlay-layer'));
      if(this.state==='paused'&&(this.silentPause||hasBwModal)){
        if(ev.code==='Escape'||(!isTextEntry&&(mapKey||missionsKey||ev.code==='KeyT'))){
          ev.preventDefault();
          this.hooks.event('bw-close-overlay',{});
        }
        return;
      }
      if(this.state==='paused'&&!this.silentPause&&!isTextEntry){
        if(ev.code==='Escape'||matches(ev.code,'pause',binds)){
          ev.preventDefault();
          if(!ev.repeat)this.resume();
          return;
        }
        if(this.config.mode==='blackworld'){
          if(mapKey){ev.preventDefault();this.hooks.event('bw-toggle-map',{});return;}
          if(missionsKey){ev.preventDefault();this.hooks.event('bw-toggle-missions',{});return;}
        }
      }
      if(isTextEntry||ev.target instanceof HTMLSelectElement)return;
      if(this.state==='playing'||this.state==='dead'){
        if(ev.code==='Escape'||mapKey||missionsKey||Object.values(binds??{}).some(c=>c.includes(ev.code))||matches(ev.code,'jump',binds)||matches(ev.code,'score',binds))ev.preventDefault();this.keys.add(ev.code);if(ev.repeat)return;
        if(ev.code==='Escape'||matches(ev.code,'pause',binds)){
          if(this.blackworld?.activeDialogue){
            this.blackworld.closeDialogue();
            this.dialogueClosedAt=performance.now();
            return;
          }
          if(ev.code==='Escape'&&performance.now()-(this.dialogueClosedAt??0)<280)return;
          this.pause();
          return;
        }
        if(this.state!=='playing')return;
        if(this.blackworld?.activeDialogue){
          if(ev.code==='Digit1'||ev.code==='Numpad1'){this.chooseDialogue(0);return;}
          if(ev.code==='Digit2'||ev.code==='Numpad2'){this.chooseDialogue(1);return;}
        }
        if(mapKey&&this.config.mode==='blackworld'){this.hooks.event('bw-toggle-map',{});return;}
        if(missionsKey&&this.config.mode==='blackworld'){this.hooks.event('bw-toggle-missions',{});return;}
        if(ev.code==='KeyT'&&this.config.mode==='blackworld'){this.audio.ui();this.hooks.event('bw-toggle-phone',{});return;}
        // Commandes dédiées du pupitre conducteur / passager du Tramway (T1/T2/T3) et du Métro (M1/M2/M3)
        if(this.blackworld?.trams.isPlayerInTram||this.blackworld?.metro.isPlayerInMetro){
          const rail=this.blackworld.metro.isPlayerInMetro?this.blackworld.metro:this.blackworld.trams;
          if(matches(ev.code,'interact',binds)){this.interactContext();return;}
          if(ev.code==='KeyC'){rail.handleAction('camera');return;}
          if(rail.isPlayerDriving){
            if(matches(ev.code,'forward',binds)||matches(ev.code,'back',binds))return;
            if(matches(ev.code,'jump',binds)){rail.handleAction('emergency');return;}
            if(ev.code==='KeyG'){rail.handleAction('bell');return;}
            if(ev.code==='KeyH'){rail.handleAction('horn');return;}
            if(ev.code==='KeyO'){rail.handleAction('doors_auto');return;}
            if(ev.code==='KeyK'){rail.handleAction('doors_left');return;}
            if(ev.code==='KeyL'){rail.handleAction('doors_right');return;}
            if(ev.code==='KeyR'){rail.handleAction('reverser');return;}
            if(ev.code==='KeyF'){rail.handleAction('headlights');return;}
            if(ev.code==='KeyN'){rail.handleAction('announce');return;}
            if(ev.code==='KeyB'){rail.handleAction('wipers');return;}
            if(ev.code==='KeyX'||ev.code==='KeyQ'){rail.handleAction('toggle_switch');return;}
          }
          return;
        }
        // Commandes dédiées du pupitre conducteur / passager du Bus urbain B1/B2
        if(this.blackworld?.buses.isPlayerInBus){
          if(matches(ev.code,'interact',binds)){this.interactContext();return;}
          this.blackworld.buses.handleKeyDown(ev.code);
          return;
        }
        // Commandes dédiées du camion de livraison BlackFreight
        if(this.blackworld?.trucks.isPlayerInTruck){
          if(matches(ev.code,'interact',binds)){this.interactContext();return;}
          this.blackworld.trucks.handleKeyDown(ev.code);
          return;
        }
        if(ev.code==='KeyG'&&this.blackworld?.tryDropHeldParcel()){return;}
        if(ev.code==='KeyO'&&this.blackworld){
          const tp=this.blackworld.trucks.promptFor(this.player);
          if(tp?.kind==='truck_tailgate'){this.blackworld.trucks.interact(this.player);return;}
        }
        if(matches(ev.code,'sprint',binds)){
          this.shiftDownAt=performance.now();
          const cols=this.collisionBoxes?this.collisionBoxes(this.player,6):this.world.map.props;
          if(this.crouchToggled&&this.crouchHoldStart===null&&!circleBlocked(this.player,.34,cols,this.player.y+.95,.72)){
            this.crouchToggled=false;this.touch.crouch=false;
          }
        }
        if(matches(ev.code,'forward',binds)){const nowMs=performance.now();if(nowMs-(this.lastForwardTapAt??-999)<280)this.sprintToggle=true;this.lastForwardTapAt=nowMs;}
        if(ev.code==='KeyX'){this.cycleFireMode();return;}
        if(ev.code==='KeyI'){this.inspectWeapon();return;}
        if(ev.code==='KeyU'){if((this.armorCount??0)>0&&(this.player.armor??0)<100)this.useArmor();else if((this.smokeCount??0)>0)this.throwGrenade('smoke');else if((this.flashCount??0)>0)this.throwGrenade('flash');return;}
        if(ev.code==='F1'){ev.preventDefault();this.setSquadOrder('follow');return;}
        if(ev.code==='F2'){ev.preventDefault();this.setSquadOrder('hold');return;}
        if(ev.code==='F3'){ev.preventDefault();this.setSquadOrder('assault');return;}
        if(matches(ev.code,'interact',binds))this.interactContext();if(matches(ev.code,'reload',binds))this.reloadPlayer();if(matches(ev.code,'grenade',binds))this.throwGrenade();if(matches(ev.code,'melee',binds))this.melee();
        if(matches(ev.code,'jump',binds))this.jumpPlayer();
        if(matches(ev.code,'crouch',binds)){
          this.crouchHoldStart=performance.now();
          if((pressed(this.keys,'sprint',binds)||this.isSprinting)&&this.slidePlayer()){
            this.crouchToggled=true;
          }else if(this.crouchToggled){
            const cols=this.collisionBoxes?this.collisionBoxes(this.player,6):this.world.map.props;
            const blocked=circleBlocked(this.player,.34,cols,this.player.y+.95,.72);
            if(!blocked){this.crouchToggled=false;this.touch.crouch=false;}
            else if(this.time-(this.crouchBlockedNoticeAt??-10)>2.2){
              this.crouchBlockedNoticeAt=this.time;
              this.hooks.event('notice',{text:'Obstacle au-dessus : impossible de vous relever ici.'});
            }
          }else{
            this.crouchToggled=true;this.sprintToggle=false;
          }
        }
        for(let i=0;i<6;i++)if(matches(ev.code,('weapon'+(i+1)) as 'weapon1',binds))this.selectSlot(i);
        if(matches(ev.code,'heal',binds))this.useMedkit();
        if(matches(ev.code,'fullscreen',binds))this.fullscreen();
      }
    }) as EventListener);
    this.listen(document,'keyup',((ev:KeyboardEvent)=>{
      this.keys.delete(ev.code);
      const binds=this.settings.bindings;
      if(this.state==='playing'&&matches(ev.code,'sprint',binds)){
        if(performance.now()-(this.shiftDownAt??0)<260){
          this.sprintToggle=!this.sprintToggle;
        }
      }
      if(matches(ev.code,'forward',binds)&&!pressed(this.keys,'forward',binds)){
        this.sprintToggle=false;
      }
      if(this.state==='playing'&&matches(ev.code,'crouch',binds)&&!pressed(this.keys,'crouch',binds)&&this.crouchHoldStart!==null){
        // Appui maintenu >= 240 ms : retour debout au relâchement ; appui bref : bascule persistante.
        if(performance.now()-this.crouchHoldStart>=240){this.crouchToggled=false;this.touch.crouch=false;}
        this.crouchHoldStart=null;
      }
    }) as EventListener);
    this.listen(window,'blur',()=>{if(this.state==='playing'||this.state==='dead')this.pause();});
    this.listen(document,'visibilitychange',()=>{if(document.hidden){if(this.state==='playing'||this.state==='dead')this.pause();this.audio.suspend?.();suspendFrame.call(this);}else {this.lastFrame=performance.now();this.fpsTime=0;this.frames=0;this.invalidate();}});
    // BL-41 : coalesce les événements resize dans la frame suivante (évite les réallocations répétées).
    let resizeRaf:number|undefined;
    const scheduleResize=()=>{
      if(resizeRaf!==undefined||this.disposed)return;
      if(typeof requestAnimationFrame==='function'){
        resizeRaf=requestAnimationFrame(()=>{resizeRaf=undefined;if(!this.disposed)this.resize();});
      }else{
        this.resize();
      }
    };
    this.listen(window,'resize',scheduleResize);
    if(window.visualViewport)this.listen(window.visualViewport,'resize',scheduleResize);
    this.listen(window,'orientationchange',()=>{this.touch.reset();scheduleResize();if(this.state==='playing'||this.state==='dead')this.pause();});
    // BL-22 : observe le conteneur directement pour suivre les redimensionnements de layout hôte.
    const observedContainer=this.container??canvas.parentElement;
    if(observedContainer&&typeof ResizeObserver!=='undefined'){
      const ro=new ResizeObserver(scheduleResize);
      ro.observe(observedContainer);
      this.callbacks.push(()=>{ro.disconnect();if(resizeRaf!==undefined&&typeof cancelAnimationFrame==='function'){cancelAnimationFrame(resizeRaf);resizeRaf=undefined;}});
    }else{
      this.callbacks.push(()=>{if(resizeRaf!==undefined&&typeof cancelAnimationFrame==='function'){cancelAnimationFrame(resizeRaf);resizeRaf=undefined;}});
    }
    // BL-25 : bloque la reprise tant que le contexte WebGL est perdu ; gère `webglcontextrestored`.
    this.listen(canvas,'webglcontextlost',ev=>{
      ev.preventDefault();
      this.contextLost=true;
      const inMatch=this.state==='playing'||this.state==='dead';
      if(inMatch)this.pause();
      if(inMatch){
        this.hooks.event('notice',{text:'Le contexte graphique a été perdu. Restauration en cours ou rechargez la page.'});
      }
    });
    this.listen(canvas,'webglcontextrestored',()=>{
      this.contextLost=false;
      try{
        this.resize();
        this.applySettings(this.settings);
        this.renderer.shadowMap.needsUpdate=true;
        this.invalidate();
        this.hooks.event('notice',{text:'Contexte graphique restauré.'});
      }catch{
        this.hooks.event('notice',{text:'Restauration graphique incomplète. Quittez puis relancez le jeu.'});
      }
    });
  }
export function lookMouse(this:Game,dx:number,dy:number):void{if(this.blackworld?.trams.isPlayerInTram){this.blackworld.trams.applyLook(dx,dy);return;}if(this.blackworld?.metro.isPlayerInMetro){this.blackworld.metro.applyLook(dx,dy);return;}if(this.blackworld?.buses.isPlayerInBus){this.blackworld.buses.applyLook(dx,dy);return;}if(this.blackworld?.trucks.isPlayerInTruck){this.blackworld.trucks.applyLook(dx,dy);return;}const scale=aimSensitivity(this.camera.fov,this.settings.fov)*(this.aimDown?(this.settings.adsSensitivity??1):1);this.mouseX=dx;this.mouseY=dy;this.player.yaw-=dx*.002*this.settings.sensitivity*scale;this.player.pitch=clamp(this.player.pitch-dy*.002*this.settings.sensitivity*scale*(this.settings.invertY?-1:1),-1.48,1.48);}
export function pointerLockChanged(this:Game,locked:boolean):void{
    const wasLocked=this.locked;this.locked=locked;if(this.mobile)return;
    if(locked&&this.state!=='playing'&&this.state!=='dead'){this.locked=false;if(typeof document!=='undefined')document.exitPointerLock?.();return;}
    if(locked){this.desktopFallback=false;this.fallbackPointer=null;this.lastFrame=performance.now();}
    else if(wasLocked&&(this.state==='playing'||this.state==='dead')){
      // Échap sous Pointer Lock libère la capture avant keydown : si une conversation est ouverte, on ferme la discussion sans mettre en pause.
      if(this.blackworld?.activeDialogue){
        this.blackworld.closeDialogue();
        this.dialogueClosedAt=performance.now();
        this.desktopFallback=true;
        return;
      }
      if(performance.now()-(this.dialogueClosedAt??0)<280){
        this.desktopFallback=true;
        return;
      }
      this.pause(false);
    }
  }
export function enableFallback(this:Game):void{
    if(this.mobile||this.locked||!(this.state==='playing'||this.state==='dead'))return;
    this.desktopFallback=true;
    // BL-25 : message aligné sur le comportement réel (tous boutons ≤ 2 pour tourner, clic gauche tire aussi en glissant).
    if(!this.fallbackNotified){this.fallbackNotified=true;this.hooks.event('notice',{text:'La partie continue sans capture de souris. Glissez avec un bouton souris pour regarder (le clic gauche tire aussi en glissant).'});}
  }
export function lockMouse(this:Game):void{
    if(this.mobile)return;if(this.locked)return;this.desktopFallback=true;
    try{const result=this.renderer.domElement.requestPointerLock();if(result&&typeof result.catch==='function')result.catch(()=>this.enableFallback());}
    catch{this.enableFallback();}
  }
export function pause(this:Game,unlock=true,silent=false):void{if(this.state==='menu'||this.state==='ending')return;this.silentPause=silent;this.keys.clear();this.crouchHoldStart=null;this.sprintToggle=false;this.isSprinting=false;this.mouseDown=false;this.aimDown=false;this.jumpBuffer=0;this.fireBuffer=0;this.fallbackPointer=null;this.audio.suspend?.();this.setState('paused');if(unlock&&this.locked)document.exitPointerLock();}
export function resume(this:Game):void{if(this.contextLost||this.state!=='paused'||landscapeBlocked(this.mobile))return;this.silentPause=false;this.touch.reset();this.lastFrame=performance.now();this.setState(this.player.alive?'playing':'dead');try{this.audio.init();}catch{this.hooks.event('notice',{text:'Audio indisponible : la partie continue sans son.'});}if(!this.mobile)this.lockMouse();}
export function menu(this:Game):void{this.silentPause=false;this.audio.suspend?.();this.setState('menu');if(this.locked)document.exitPointerLock();this.clearActors();this.world.setObjectivesVisible(false);this.keys.clear();this.mouseDown=false;this.aimDown=false;this.camera.fov=this.settings.fov;this.camera.updateProjectionMatrix();}
export function fullscreen(this:Game):void{if(document.fullscreenElement)void document.exitFullscreen();else if(typeof root().requestFullscreen==='function')void root().requestFullscreen().catch(()=>this.hooks.event('notice',{text:'Le plein écran est indisponible dans cet affichage.'}));else this.hooks.event('notice',{text:'Le plein écran n’est pas disponible dans ce navigateur. Le jeu reste accessible en paysage.'});}
export function lookTouch(this:Game,dx:number,dy:number):void{if(this.state!=='playing')return;if(this.blackworld?.trams.isPlayerInTram){this.blackworld.trams.applyLook(dx*1.4,dy*1.4);return;}if(this.blackworld?.metro.isPlayerInMetro){this.blackworld.metro.applyLook(dx*1.4,dy*1.4);return;}if(this.blackworld?.buses.isPlayerInBus){this.blackworld.buses.applyLook(dx*1.4,dy*1.4);return;}if(this.blackworld?.trucks.isPlayerInTruck){this.blackworld.trucks.applyLook(dx*1.4,dy*1.4);return;}const assist=this.settings.mobileAimAssist!==false&&crosshairEnemy.call(this,.15)? .6:1;const aim=aimSensitivity(this.camera.fov,this.settings.fov)*assist*(this.aimDown?(this.settings.adsSensitivity??1):1),angles=lookAngles(this.player.yaw,this.player.pitch,dx,dy,this.settings.touchSensitivity,this.settings.invertY,aim);this.player.yaw=angles.yaw;this.player.pitch=angles.pitch;this.mouseX=dx;this.mouseY=dy;}
export function touchAction(this:Game,action:TouchAction):void{
    if(action==='pause'){this.pause();return;}if(action==='bw-map'&&(this.state==='playing'||this.state==='dead')){if(this.config.mode==='blackworld'){this.touch.reset();this.hooks.event('bw-toggle-map',{});}return;}if(action==='bw-missions'&&(this.state==='playing'||this.state==='dead')){if(this.config.mode==='blackworld'){this.touch.reset();this.hooks.event('bw-toggle-missions',{});}return;}if(action==='bw-phone'&&(this.state==='playing'||this.state==='dead')){if(this.config.mode==='blackworld'){this.touch.reset();this.hooks.event('bw-toggle-phone',{});}return;}if(action==='score'&&(this.state==='playing'||this.state==='dead')){this.touch.scoreboard=!this.touch.scoreboard;return;}if(this.state!=='playing'||!this.player.alive)return;
    if(action==='drive-horn'){if(this.blackworld?.vehicles.active){const v=this.blackworld.vehicles.hud();this.audio.horn?.(2,v?.label==='CAMION'||v?.label==='BUS');}return;}
    if(action==='fire')this.firePlayer();if(action==='aim'){this.touch.aim=!this.touch.aim;this.aimDown=this.touch.aim;}
    if(action==='interact')this.interactContext();if(action==='jump')this.jumpPlayer();if(action==='crouch'){if(this.slidePlayer()){this.crouchToggled=true;}else{this.touch.crouch=!this.touch.crouch;this.crouchToggled=this.touch.crouch;}}
    if(action==='sprint'){this.touch.sprint=!this.touch.sprint;this.touch.crouch=false;this.crouchToggled=false;}
    if(action==='reload')this.reloadPlayer();if(action==='grenade')this.throwGrenade();if(action==='melee')this.melee();
    if(action==='heal')this.useMedkit();if(action.startsWith('weapon-'))this.selectSlot(Number(action.slice(-1))-1);
  }
export function jumpPlayer(this:Game):void{
    if(this.state!=='playing'||!this.player.alive)return;if(this.blackworld?.vehicles.active){this.blackworld.vehicles.handbrakePulse();return;}this.jumpBuffer=.14;
    if(this.climbExit){this.player.x=this.climbExit.exit.x;this.player.z=this.climbExit.exit.z;this.climbExit=null;this.grounded=true;}if(this.activeLadder){this.player.x=this.activeLadder.x;this.player.z=this.activeLadder.z+.08;this.activeLadder=null;this.climbEntry=null;this.grounded=true;}
    if(this.grounded||(this.coyoteTime??0)>0||this.isSwimming){
      const cols=this.collisionBoxes?this.collisionBoxes(this.player,6):this.world.map.props;
      if(!circleBlocked(this.player,.34,cols,this.player.y+.95,.72)){this.crouchToggled=false;this.touch.crouch=false;}
      this.velocityY=this.isSwimming?JUMP_SPEED*0.86:JUMP_SPEED;this.grounded=false;this.coyoteTime=0;this.jumpBuffer=0;this.slideTime=0;this.audio.burst(.09,this.isSwimming?1500:900,.08);
    }
  }
export function slidePlayer(this:Game):boolean{const speed=Math.hypot(this.player.vx,this.player.vz);if(this.state!=='playing'||this.activeLadder||this.climbExit||!this.player.alive||speed<=5||this.slideCooldown>0)return false;this.slideTime=.7;this.slideCooldown=1.5;this.touch.crouch=false;this.slideDir={x:this.player.vx/speed,z:this.player.vz/speed};this.audio.burst(.35,1100,.18);return true;}
