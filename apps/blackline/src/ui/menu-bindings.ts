import { buyPower,claimReward,equipLoadoutWeapon,normalizeCareer,normalizeLoadout } from '../../lib/game/career.js';
import { assignGarageSlot,equipItem,normalizeCollection,ownsWeapon,purchase,setPersonalVehicleChoice,SHOP_ITEMS,wallet } from '../../lib/game/shop-catalog.js';
import { landscapeBlocked, requestLandscape } from '../landscape.ts';
import { applyBlackWorldDifficulty,bindDifficultyPicker,shopPriceFor } from './difficulty-picker.ts';
import type { UpgradeId } from '../progression.ts';
import { toggleUpgrade,weaponLevel } from '../progression.ts';
import { evaluateAchievements } from '../quests/achievements.ts';
import { reclamerQuete } from '../quests/quest-types.ts';
import { allowedSkin,isSkinUnlocked } from '../skin-catalog.ts';
import { exportSave,importSave,resetProfileSave,saveProfile,saveSettings } from '../storage.ts';
import { DEFAULT_PROFILE, type MatchConfig } from '../types.ts';
import type { UI } from '../ui.ts';
import { icon } from '../ui/icons.ts';
import { preloadPage } from './page-loader.ts';
import { disposeArsenalViewer, mountArsenalViewer } from './weapon-viewer.ts';

export function bindMenu(this:UI){
    if (this.screen === 'arsenal') {
      mountArsenalViewer(this);
    } else {
      disposeArsenalViewer(this);
    }
    const editProfile=this.app.querySelector<HTMLElement>('[data-edit-profile]');if(editProfile)editProfile.onclick=()=>{this.game?.audio.ui();if(typeof window!=='undefined')window.dispatchEvent(new CustomEvent('blackline:edit-profile',{detail:{callsign:this.settings.callsign,avatarUrl:this.settings.avatarUrl??null}}));};
    this.app.querySelectorAll<HTMLButtonElement>('[data-nav]').forEach(b=>{const preload=()=>void preloadPage(b.dataset.nav!).catch(()=>{});b.addEventListener('pointerenter',preload,{once:true});b.addEventListener('focus',preload,{once:true});});
    this.app.querySelectorAll<HTMLButtonElement>('[data-nav]').forEach(b=>b.onclick=()=>{
      this.game?.audio.ui();
      this.screen=b.dataset.nav!;
      if(this.screen==='play')this.game?.menuMap('blackowl');
      else if(this.screen==='classic')this.game?.menuMap(this.config.map==='blackowl'?'harbor':this.config.map);
      this.menu();
    });
    this.app.querySelectorAll<HTMLButtonElement>('[data-mode]').forEach(b=>b.onclick=()=>{this.config.mode=b.dataset.mode as MatchConfig['mode'];this.game?.audio.ui();this.menu();});
    this.app.querySelectorAll<HTMLButtonElement>('[data-map]').forEach(b=>b.onclick=()=>{this.config.map=b.dataset.map as MatchConfig['map'];this.game?.menuMap(this.config.map);this.game?.audio.ui();this.menu();});
    this.app.querySelectorAll<HTMLButtonElement>('[data-weapon]').forEach(b=>b.onclick=()=>{if(!ownsWeapon(this.profile.collection,b.dataset.weapon!)){this.screen='shop';this.shopFilter='weapons';this.menu();return;}equipLoadoutWeapon(this.profile,b.dataset.weapon!);this.config.weapon=this.profile.weapon;saveProfile(this.profile);this.game?.audio.ui();this.menu();});

    // Déploiement BlackWorld (monde ouvert 2.0 — Blackowl)
    bindDifficultyPicker(this.app,d=>applyBlackWorldDifficulty(this,d));
    const bwDeploy=this.app.querySelector<HTMLButtonElement>('#bw-deploy');
    if(bwDeploy){
      bwDeploy.disabled=!this.engineReady;
      const warmBw=()=>this.game?.preloadBlackWorld?.();
      bwDeploy.addEventListener('pointerenter',warmBw,{once:true});
      bwDeploy.addEventListener('focus',warmBw,{once:true});
      bwDeploy.addEventListener('pointerdown',warmBw,{once:true});
      bwDeploy.onclick=()=>{
        if(!this.engineReady)return;
        if(!this.game){this.notice('Le moteur 3D n’est pas disponible. Activez WebGL et rechargez.');return;}
        if(landscapeBlocked(this.mobile)){void requestLandscape();}
        disposeArsenalViewer(this);
        this.killRows=[];
        this.game.stamina=100;
        this.game.bwBalance=wallet(this.profile);
        bwDeploy.disabled=true;
        bwDeploy.textContent='CHARGEMENT BLACKOWL…';
        void this.game.startBlackWorld(this.profile,this.profile.blackworld,(label,pct)=>{
          if(this.app.contains(bwDeploy))bwDeploy.textContent=`${label.toUpperCase()} (${Math.round(pct*100)}%)`;
        }).catch((err)=>{
          console.error('Impossible de charger Blackowl', err);
          if(this.app.contains(bwDeploy)){bwDeploy.disabled=false;bwDeploy.textContent='JOUER À BLACKWORLD';}
          this.notice('Impossible de charger Blackowl.');
        });
      };
    }

    // Déploiement BlackLine Classique (4 modes arènes)
    const deploy=this.app.querySelector<HTMLButtonElement>('#deploy');
    if(deploy){
      deploy.disabled=!this.engineReady;
      deploy.onclick=()=>{
        if(!this.engineReady)return;
        if(!this.game){this.notice('Le moteur 3D n’est pas disponible. Activez WebGL et rechargez le Site.');return;}
        if(landscapeBlocked(this.mobile)){void requestLandscape();}
        disposeArsenalViewer(this);
        this.killRows=[];
        this.game.stamina=100;
        this.game.bwBalance=wallet(this.profile);
        this.game.collection=normalizeCollection(this.profile.collection,this.profile.xp,this.profile.bwBonus??0,this.profile.blackworld?.passSpent??0);
        this.game.career=normalizeCareer(this.profile.career,this.game.collection);
        const classicCfg:MatchConfig={
          ...this.config,
          mode:this.config.mode==='blackworld'?'tdm':this.config.mode,
          map:this.config.map==='blackowl'?'harbor':this.config.map,
          duration:this.config.duration||300,
        };
        this.game.start(classicCfg);
      };
    }

    for(const key of ['difficulty','allies','enemies','duration']){const e=this.app.querySelector<HTMLSelectElement>('#'+key);if(e)e.onchange=()=>{if(key==='difficulty')this.config.difficulty=e.value as MatchConfig['difficulty'];else if(key==='allies'||key==='enemies'){this.config[key]=Number(e.value);this.config.bots=(this.config.allies??3)+(this.config.enemies??4);}else this.config.duration=Number(e.value);};}
    const audio=this.app.querySelector<HTMLButtonElement>('#audio-toggle');if(audio)audio.onclick=()=>{this.settings.volume=this.settings.volume>0?0:.6;saveSettings(this.settings);this.game?.audio.setVolume(this.settings.volume);audio.innerHTML=icon(this.settings.volume>0?'audio':'mute');};
    const full=this.app.querySelector<HTMLButtonElement>('#fullscreen');if(full)full.onclick=()=>this.game?.fullscreen();
    this.app.querySelectorAll<HTMLButtonElement>('[data-upgrade]').forEach(b=>b.onclick=()=>{if(toggleUpgrade(this.profile.weaponProgress??={},this.config.weapon,b.dataset.upgrade as UpgradeId)){saveProfile(this.profile);this.menu(true);}});

    // Skins d'armes (maîtrise + boutique BW)
    this.app.querySelectorAll<HTMLButtonElement>('[data-skin]').forEach(b=>b.onclick=()=>{
      if(b.dataset.shopSkin){
        this.screen='shop';
        this.shopFilter='skins';
        this.menu();
        this.notice('Débloquez ce skin dans la Boutique BW.');
        return;
      }
      const state=this.profile.weaponProgress?.[this.config.weapon];
      if(state&&isSkinUnlocked(b.dataset.skin!,weaponLevel(state.xp),this.profile.collection)){
        state.skin=allowedSkin(b.dataset.skin,weaponLevel(state.xp),this.profile.collection);
        saveProfile(this.profile);
        this.game?.syncEquipment(this.profile);
        this.menu(true);
      }
    });

    this.app.querySelectorAll<HTMLButtonElement>('[data-buy]').forEach(b=>b.onclick=()=>{
      const itemId=b.dataset.buy!;
      const price=shopPriceFor(itemId,this.profile.blackworld?.difficulty);
      const result=purchase(this.profile,itemId,price);
      if(result.ok){
        this.profile.career=normalizeCareer(this.profile.career,this.profile.collection,this.profile.weapon);
        equipItem(this.profile,itemId);
        equipLoadoutWeapon(this.profile,this.profile.weapon);
        this.config.weapon=this.profile.weapon;
        const itemObj=SHOP_ITEMS.find(s=>s.id===itemId);
        if(itemObj){
          this.profile.blackworld=this.profile.blackworld??{lastDistrict:'owl',difficulty:'normal',discoveredDistricts:['owl'],visitedBuildings:[],dialoguesCompleted:0,shootoutsWon:0,eventsWon:0,reputation:{owl:20,sylva:0,givremur:0,braise:0,port_aigue:0,apex_chantier:0,foret_est:10,montagnes_ouest:10,lac_nord:10,zoo_sud:10},playSeconds:0,completedMissions:[],completedSideMissions:[],missionGrades:{},claimedChapters:[],contractsCompleted:0,aircraftDowned:0,npcMemory:{},nightSeconds:0,safehouseVisits:0,greenhouseHarvests:0,arcadeBestMs:0,viewpoints:[],codexDistricts:[]};
          const prev=this.profile.blackworld.bankHistory??[];
          this.profile.blackworld.bankHistory=[{label:`Achat · ${itemObj.name}`,delta:-(price??itemObj.price),at:Date.now()},...prev].slice(0,30);
        }
        evaluateAchievements(this.profile);
        if(this.game){
          this.game.bwBalance=wallet(this.profile);
          this.game.syncEquipment(this.profile);
        }
      }
      saveProfile(this.profile);
      this.menu(true);
      this.notice(result.message);
    });
    this.app.querySelectorAll<HTMLSelectElement>('[data-garage-slot]').forEach(sel=>sel.onchange=()=>{
      const idx=Number(sel.dataset.garageSlot) as 0|1;
      const target=sel.value||null;
      if(assignGarageSlot(this.profile,idx,target)){
        saveProfile(this.profile);
        this.menu(true);
        this.notice(target?`Place ${idx+1} du garage mise à jour.`:`Place ${idx+1} du garage libérée.`);
      }
    });
    this.app.querySelectorAll<HTMLButtonElement>('[data-set-personal]').forEach(btn=>btn.onclick=()=>{
      const target=btn.dataset.setPersonal!;
      if(setPersonalVehicleChoice(this.profile,target)){
        saveProfile(this.profile);
        this.menu(true);
        this.notice('Véhicule personnel actif mis à jour.');
      }
    });
    this.app.querySelectorAll<HTMLButtonElement>('[data-veh-paint]').forEach(btn=>btn.onclick=()=>{
      const [id,colStr]=btn.dataset.vehPaint!.split(':');
      const col=Number(colStr);
      if(id&&Number.isFinite(col)){
        this.profile.blackworld=this.profile.blackworld??{lastDistrict:'owl',difficulty:'normal',discoveredDistricts:['owl'],visitedBuildings:[],dialoguesCompleted:0,shootoutsWon:0,eventsWon:0,reputation:{owl:20,sylva:0,givremur:0,braise:0,port_aigue:0,apex_chantier:0,foret_est:10,montagnes_ouest:10,lac_nord:10,zoo_sud:10},playSeconds:0,completedMissions:[],completedSideMissions:[],missionGrades:{},claimedChapters:[],contractsCompleted:0,aircraftDowned:0,npcMemory:{},nightSeconds:0,safehouseVisits:0,greenhouseHarvests:0,arcadeBestMs:0,viewpoints:[],codexDistricts:[]};
        this.profile.blackworld.vehicleColors={...(this.profile.blackworld.vehicleColors??{}),[id]:col};
        saveProfile(this.profile);
        this.menu(true);
        this.notice('Peinture du véhicule appliquée.');
      }
    });
    this.app.querySelectorAll<HTMLButtonElement>('[data-equip-item]').forEach(b=>b.onclick=()=>{
      this.profile.career=normalizeCareer(this.profile.career,this.profile.collection,this.profile.weapon);
      if(equipItem(this.profile,b.dataset.equipItem!)){
        equipLoadoutWeapon(this.profile,this.profile.weapon);
        this.config.weapon=this.profile.weapon;
        this.game?.syncEquipment(this.profile);
        saveProfile(this.profile);
        this.menu(true);
        this.notice('Équipement mis à jour.');
      }
    });
    this.app.querySelectorAll<HTMLButtonElement>('[data-shop-filter]').forEach(b=>b.onclick=()=>{this.shopFilter=b.dataset.shopFilter!;this.menu(true);});
    this.app.querySelector('[data-reset-effects]')?.addEventListener('click',()=>{this.profile.collection=normalizeCollection(this.profile.collection,this.profile.xp,this.profile.bwBonus??0,this.profile.blackworld?.passSpent??0);this.profile.collection.shot='standard';this.profile.collection.kill='none';this.game?.syncEquipment(this.profile);saveProfile(this.profile);this.menu(true);this.notice('Effets classiques rétablis.');});

    // Réclamation de quête (200 quotidiennes / 200 hebdomadaires)
    this.app.querySelectorAll<HTMLButtonElement>('[data-claim-quest]').forEach(b=>b.onclick=async()=>{
      const { loadQuestCatalog }=await import('../quests/quest-catalog.ts');
      const catalog=await loadQuestCatalog();
      const res=reclamerQuete(catalog,this.profile,b.dataset.claimQuest!);
      if(res.ok){
        evaluateAchievements(this.profile);
        if(this.game)this.game.bwBalance=wallet(this.profile);
        saveProfile(this.profile);
        this.menu(true);
        this.notice(`Quête « ${res.titre} » réclamée : +${res.bw} BW · +${res.xp} XP !`);
      }
    });

    this.app.querySelectorAll<HTMLButtonElement>('[data-guide-tab]').forEach(b=>b.onclick=()=>{
      const next=b.dataset.guideTab==='blackline'?'blackline':'blackworld';
      if(this.guideTab===next)return;
      this.guideTab=next;
      this.game?.audio.ui();
      this.menu();
    });
    this.app.querySelectorAll<HTMLButtonElement>('[data-guide-step]').forEach(b=>b.onclick=()=>{
      const maxStep=this.guideTab==='blackline'?4:3;
      const clamped=Math.max(0,Math.min(maxStep,Number(b.dataset.guideStep)));
      this.guideSteps[this.guideTab]=clamped;
      if(this.guideTab==='blackworld'){this.profile.guideStep=clamped;saveProfile(this.profile);}
      this.game?.audio.ui();
      this.menu(true);
    });
    this.app.querySelector('[data-guide-finish]')?.addEventListener('click',()=>{this.profile.guideComplete=true;saveProfile(this.profile);this.screen='play';this.menu();this.notice('Guide terminé. Bienvenue dans BlackWorld !');});
    this.app.querySelector('[data-guide-training]')?.addEventListener('click',()=>{Object.assign(this.config,{mode:'tdm',map:'harbor',difficulty:'recruit',bots:7,duration:180,weapon:'ar'});this.screen='classic';this.menu();this.app.querySelector('#deploy')?.scrollIntoView({block:'center',behavior:this.settings.reduceMotion?'instant':'smooth'});});
    this.app.querySelectorAll<HTMLButtonElement>('[data-claim]').forEach(b=>b.onclick=()=>{if(claimReward(this.profile,b.dataset.claim!)){saveProfile(this.profile);this.menu();this.notice('Ravitaillement reçu. Vos pièces sont disponibles dans l’arsenal.');}});
    this.app.querySelectorAll<HTMLButtonElement>('[data-buy-power]').forEach(b=>b.onclick=()=>{if(buyPower(this.profile,b.dataset.buyPower!)){saveProfile(this.profile);this.menu();}});
    this.app.querySelectorAll<HTMLButtonElement>('[data-loadout]').forEach(b=>b.onclick=()=>{const c=this.profile.career=normalizeCareer(this.profile.career,this.profile.collection),id=b.dataset.loadout!,next=c.loadout.includes(id)?c.loadout.filter(i=>i!==id):[...c.loadout,id];if(next.length>5)return;if(!next.some(i=>i!=='medkit'&&i!=='grenade')){this.notice('Gardez au moins une arme équipée.');return;}c.loadout=normalizeLoadout(next,this.profile.collection);if(!c.loadout.includes(this.config.weapon)){this.profile.weapon=this.config.weapon=c.loadout.find(i=>i!=='medkit'&&i!=='grenade')!;}saveProfile(this.profile);this.menu();});
    // BL-11 : Export / Import / Reset de la sauvegarde locale.
    this.app.querySelector<HTMLButtonElement>('[data-save-export]')?.addEventListener('click',()=>{
      try{
        const json=exportSave(this.profile,this.settings);
        const blob=new Blob([json],{type:'application/json'});
        const url=URL.createObjectURL(blob);
        const a=document.createElement('a');
        a.href=url;
        a.download=`blackline-sauvegarde-${new Date().toISOString().slice(0,10)}.json`;
        a.click();
        window.setTimeout(()=>URL.revokeObjectURL(url),1000);
        this.notice('Sauvegarde JSON exportée.');
      }catch{
        this.notice('Impossible d’exporter la sauvegarde.');
      }
    });
    this.app.querySelector<HTMLInputElement>('[data-save-import]')?.addEventListener('change',async(ev)=>{
      const input=ev.currentTarget as HTMLInputElement;
      const file=input.files?.[0];
      input.value='';
      if(!file)return;
      if(typeof window.confirm==='function'&&!window.confirm('Remplacer la progression locale par ce fichier JSON ? Une copie de secours sera conservée avant l’import.'))return;
      try{
        const text=await file.text();
        const imported=importSave(text,this.mobile);
        Object.assign(this.profile,imported.profile);
        Object.assign(this.settings,imported.settings);
        saveProfile(this.profile);
        saveSettings(this.settings);
        this.game?.applySettings(this.settings);
        this.game?.syncEquipment(this.profile);
        this.menu(true);
        this.notice('Sauvegarde importée avec succès.');
      }catch(err){
        this.notice(err instanceof Error?err.message:'Fichier de sauvegarde invalide.');
      }
    });
    this.app.querySelector<HTMLButtonElement>('[data-save-reset]')?.addEventListener('click',()=>{
      if(typeof window.confirm==='function'&&!window.confirm('Réinitialiser toute votre progression locale ? Une copie pré-réinitialisation sera conservée dans le navigateur.'))return;
      const fresh=structuredClone(DEFAULT_PROFILE);
      Object.keys(this.profile).forEach((k)=>{delete (this.profile as unknown as Record<string,unknown>)[k];});
      Object.assign(this.profile,fresh);
      resetProfileSave(this.profile);
      this.game?.syncEquipment(this.profile);
      this.menu(true);
      this.notice('Progression locale réinitialisée.');
    });

    this.app.querySelectorAll<HTMLSelectElement>('[data-outfit]').forEach(e=>e.onchange=()=>{const c=this.profile.career=normalizeCareer(this.profile.career,this.profile.collection);c.appearance[e.dataset.outfit as 'self'|'ally'|'enemy']=e.value;saveProfile(this.profile);});
  }
