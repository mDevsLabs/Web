import { wallet } from '../../lib/game/shop-catalog.js';
import { activeBoostBonus } from '../blackworld/blackworld-boosts.ts';
import type { InteractionKind } from '../blackworld/buildings-data.ts';
import type { HUDData, PerformanceStats } from '../game/contracts.ts';
import { formatPerfSummary } from '../game/perf-telemetry.ts';
import { keyLabel } from '../keybindings.ts';
import { applyBlackWorldDifficulty,bindDifficultyPicker,difficultyPickerMarkup } from './difficulty-picker.ts';
import { bindQualityPicker,qualityPickerMarkup } from './quality-picker.ts';
import { visible } from '../math.ts';
import { evaluateAchievements } from '../quests/achievements.ts';
import { enregistrerProgresQuete, type MesureQueteBW } from '../quests/quest-types.ts';
import { normalizeBlackWorldSave, queueProfileSave, recordMatch, saveProfile } from '../storage.ts';
import type { CatalogQuetesBW } from '../quests/quest-types.ts';
import type { DistrictId, MatchResult, Vec3 } from '../types.ts';
import { weaponById } from '../types.ts';
import { icon } from '../ui/icons.ts';
import { escape } from './format.ts';
import { installModalFocusTrap } from './modal-focus.ts';
import { resultMarkup } from './result-screen.ts';

export { icon } from '../ui/icons.ts';

import type { UI } from '../ui.ts';
function visibleForRadar(a:HUDData['actors'][number],p:HUDData['player'],d:HUDData){return visible({x:p.x,y:p.y+1.6,z:p.z},{x:a.x,y:a.y+1.6,z:a.z},d.map.props);}

let cachedQuestCatalog: CatalogQuetesBW | null = null;
let questCatalogPromise: Promise<CatalogQuetesBW | null> | null = null;
let questCatalogErrorNotified = false;

function applyQuestBump(ui: UI, catalog: CatalogQuetesBW, mesure: MesureQueteBW, delta: number): void {
  const done = enregistrerProgresQuete(catalog, ui.profile, mesure, delta);
  for (const q of done) {
    ui.notice(`Quête terminée : ${q.titre} (+${q.recompenseBw} BW à réclamer dans Quêtes !)`);
  }
  const newlyUnlocked = evaluateAchievements(ui.profile);
  for (const ach of newlyUnlocked) {
    ui.banner(`SUCCÈS DÉBLOQUÉ · ${ach.titre.toUpperCase()} (+${ach.recompenseBw} BW)`, 3600);
  }
  if (ui.game) ui.game.bwBalance = wallet(ui.profile);
  queueProfileSave(ui.profile);
}

/** BL-13 : applique la progression de façon synchrone dès que le catalogue est en cache. */
function bumpQuestsAndAchievements(ui: UI, mesure: MesureQueteBW, delta = 1): void {
  if (cachedQuestCatalog) {
    applyQuestBump(ui, cachedQuestCatalog, mesure, delta);
    return;
  }
  if (!questCatalogPromise) {
    questCatalogPromise = import('../quests/quest-catalog.ts')
      .then(({ loadQuestCatalog }) => loadQuestCatalog())
      .then((catalog) => {
        cachedQuestCatalog = catalog;
        return catalog;
      })
      .catch((error) => {
        questCatalogPromise = null;
        console.warn('[BLACKLINE] Échec de chargement du catalogue de quêtes', error);
        if (!questCatalogErrorNotified) {
          questCatalogErrorNotified = true;
          ui.notice('Catalogue de quêtes indisponible : les récompenses associées seront réessayées.');
        }
        return null;
      });
  }
  void questCatalogPromise.then((catalog) => {
    if (catalog) applyQuestBump(ui, catalog, mesure, delta);
  });
}

export function showPause(this:UI):void{
  this.bindingCapture?.abort();this.bindingCapture=null;
  if(!this.app.querySelector('#hud'))this.buildHUD();
  this.app.querySelector('#pause-layer')?.remove();
  const isBW=this.game?.config.mode==='blackworld';
  const layer=document.createElement('div');layer.id='pause-layer';layer.className='pause-layer';
  // BL-86 : attributs ARIA dialog + focus initial sur Reprendre + piège Tab.
  layer.setAttribute('role','dialog');
  layer.setAttribute('aria-modal','true');
  layer.setAttribute('aria-label','Menu Pause');
  layer.tabIndex=-1;
  const b=this.settings.bindings;
  const moveKeys=`${keyLabel(b?.forward?.[0]??'KeyZ')}${keyLabel(b?.left?.[0]??'KeyQ')}${keyLabel(b?.back?.[0]??'KeyS')}${keyLabel(b?.right?.[0]??'KeyD')}`;
  const sprintKey=keyLabel(b?.sprint?.[0]??'ShiftLeft');
  const jumpKey=keyLabel(b?.jump?.[0]??'Space');
  const crouchKeys=(b?.crouch??['KeyC','ControlLeft']).map(keyLabel).slice(0,2).join(' / ');
  const interactKey=keyLabel(b?.interact?.[0]??'KeyE');
  const reloadKey=keyLabel(b?.reload?.[0]??'KeyR');
  const grenadeKey=keyLabel(b?.grenade?.[0]??'KeyG');
  const missionsKey=keyLabel(b?.missions?.[0]??'KeyJ');
  const helpHtml=this.mobile
    ? '<span>JOYSTICK GAUCHE · BOUGER</span><span>SAUT / BAS · SAUTER, ACCROUPIR, GLISSER</span><span>GLISSER À DROITE · REGARDER</span><span>CARTE &amp; INTERAGIR · SUR L’ÉCRAN</span>'
    : `<span><kbd>${escape(moveKeys)} / ${escape(sprintKey)}</kbd> BOUGER / SPRINT</span><span><kbd>${escape(jumpKey)} / ${escape(crouchKeys)}</kbd> SAUTER / ACCROUPIR (GLISSER)</span><span><kbd>${escape(interactKey)}</kbd> INTERAGIR</span><span>${isBW?`<kbd>${escape(missionsKey)} / M</kbd> MISSIONS, QUÊTES &amp; CARTE`:`<kbd>${escape(reloadKey)} / ${escape(grenadeKey)}</kbd> RECHARGER / GRENADE`}</span>`;
  layer.innerHTML=`<div class="pause-card"><div class="eyebrow"><span class="line"></span> ${isBW?'BLACKWORLD · BLACKOWL':'OPÉRATION SUSPENDUE'}</div><h2>PAUSE<span>.</span></h2><p>${isBW?'Votre progression dans Blackowl, vos missions et vos BW sont sauvegardés automatiquement.':'Le terrain vous attend. La reprise fonctionne aussi sans capture de souris.'}</p><button type="button" class="primary-button" id="resume">REPRENDRE ${icon('play')}</button><button type="button" class="secondary-button" id="pause-respawn">RÉAPPARAÎTRE (DÉBLOQUER)</button>${isBW?difficultyPickerMarkup(this.profile.blackworld?.difficulty,true):''}${qualityPickerMarkup(this.settings.quality,this.mobile,this.settings.renderResolution,this.settings.renderHeight??1080,this.settings.gtaoQuality??'half')}${isBW?`<button type="button" class="secondary-button" id="pause-missions">${this.mobile?'MISSIONS & CONTRATS':`MISSIONS & CONTRATS [${escape(missionsKey)}]`}</button><button type="button" class="secondary-button" id="pause-quests">QUÊTES &amp; RÉCOMPENSES</button><button type="button" class="secondary-button" id="pause-map">${this.mobile?'CARTE DE BLACKOWL':'CARTE DE BLACKOWL [M]'}</button>`:''}<button type="button" class="text-button" id="quit">${isBW?'RETOUR AU MENU BLACKWORLD':'QUITTER L’OPÉRATION'} ${icon('arrow')}</button><div class="pause-help">${helpHtml}</div></div>`;
  this.app.appendChild(layer);
  const pauseTrap = installModalFocusTrap(layer);
  layer.querySelector<HTMLButtonElement>('#resume')!.focus({preventScroll:true});
  layer.querySelector<HTMLButtonElement>('#resume')!.onclick=()=>{pauseTrap.dispose();this.game?.resume();};
  layer.querySelector<HTMLButtonElement>('#pause-respawn')?.addEventListener('click',()=>{
    layer.remove();
    this.game?.respawnPlayer();
  });
  if(isBW)bindDifficultyPicker(layer,d=>applyBlackWorldDifficulty(this,d));
  bindQualityPicker(layer,this);
  layer.querySelector<HTMLButtonElement>('#pause-missions')?.addEventListener('click',()=>{
    layer.remove();
    void import('./bw-overlay.ts').then((m)=>m.toggleMissionsOverlay(this));
  });
  layer.querySelector<HTMLButtonElement>('#pause-quests')?.addEventListener('click',()=>{
    layer.remove();
    void import('./bw-overlay.ts').then((m)=>m.toggleMissionsOverlay(this,'quests'));
  });
  layer.querySelector<HTMLButtonElement>('#pause-map')?.addEventListener('click',()=>{
    layer.remove();
    void import('./bw-overlay.ts').then((m)=>m.toggleBlackowlMap(this));
  });
  layer.querySelector<HTMLButtonElement>('#quit')!.onclick=()=>{
    this.app.querySelector('#bw-overlay-layer')?.remove();
    saveProfile(this.profile);
    this.hudRefs={};
    this.game?.menu();
  };
}

export function event(this:UI,type:string,data:Record<string,unknown>):void{
  if(type==='weapon-xp'){if(this.game)this.profile.weaponProgress=this.game.progress;queueProfileSave(this.profile);if(data.leveled)this.banner(`${weaponById(String(data.id)).name} · NIVEAU ${data.level}`,2400);return;}
  if(type==='notice'){this.notice(String(data.text));return;}
  if(type==='kill'){const html=`<div class="kill-row ${data.player?'personal':''}"><b class="${data.team===0?'ally-text':'enemy-text'}">${escape(String(data.killer))}</b>${icon(data.head?'cross':'gun')}<span>${escape(String(data.victim))}</span></div>`;this.killRows.unshift({html,time:globalThis.performance.now()});this.killRows=this.killRows.slice(0,5);}
  if(type==='elimination'||type==='points'||type==='assist'){const e=this.hudRefs['combat-toast'];if(e){window.clearTimeout(this.toastTimer);e.innerHTML=`<b>+${data.points} <small>POINTS</small></b><span>${type==='elimination'?data.head?'TIR À LA TÊTE':'HOSTILE ÉLIMINÉ':type==='assist'?'ASSISTANCE':escape(String(data.text))}</span>${Number(data.streak)>=3?`<i>${data.streak} ÉLIMINATIONS EN SÉRIE</i>`:''}`;e.classList.remove('visible');void e.offsetWidth;e.classList.add('visible');this.toastTimer=window.setTimeout(()=>e.classList.remove('visible'),2200);}if(type==='elimination'&&this.game?.config.mode==='blackworld'){this.profile.kills+=1;this.profile.bestStreak=Math.max(this.profile.bestStreak,Number(data.streak)||0);}}
  if(type==='start')this.banner(`${data.mode} · ${data.map}`,4200);
  if(type==='wave')this.banner(`VAGUE ${data.wave} — ${data.count} HOSTILES`,3000);
  if(type==='capture')this.banner(`POINT ${data.id} ${data.team===0?'CAPTURÉ':'PERDU'}`,2200);
  if(type==='rotation')this.banner(`POINT ${data.id} ACTIF · PROCHAIN ${data.next}`,2800);
  if(type==='supply')this.banner(data.kind==='medical'?'SOINS RÉCUPÉRÉS · +45 HP':'RÉSERVE DE MUNITIONS RAVITAILLÉE',1700);
  if(type==='damage'){const e=this.hudRefs['damage-direction'];if(e){e.style.setProperty('--bearing',Number(data.yaw)+'rad');e.classList.remove('visible');void e.offsetWidth;e.classList.add('visible');window.clearTimeout(this.damageTimer);this.damageTimer=window.setTimeout(()=>e.classList.remove('visible'),1400);}}
  if(type==='death'){const e=this.app.querySelector('#death-by');if(e)e.textContent=`ÉLIMINÉ PAR ${data.name}`;}

  // ── Évènements spécifiques BlackWorld 2.0 ──
  if(type==='bw-district'){
    const bw=this.profile.blackworld=normalizeBlackWorldSave(this.profile.blackworld);
    const d=data.district as DistrictId;
    bw.lastDistrict=d;
    if(!bw.discoveredDistricts.includes(d))bw.discoveredDistricts.push(d);
    this.banner(`${data.discovered?'NOUVEAU QUARTIER DÉCOUVERT · ':''}${String(data.name)}`,3200);
    evaluateAchievements(this.profile);
    if(this.game)this.game.bwBalance=wallet(this.profile);
    queueProfileSave(this.profile);
    return;
  }
  if(type==='bw-building-enter'){
    const bw=this.profile.blackworld=normalizeBlackWorldSave(this.profile.blackworld);
    const id=String(data.id);
    if(!bw.visitedBuildings.includes(id))bw.visitedBuildings.push(id);
    if(data.firstVisit){
      this.notice(`Lieu découvert : ${String(data.name)} (${String(data.archetype)})`);
    }
    evaluateAchievements(this.profile);
    if(this.game)this.game.bwBalance=wallet(this.profile);
    queueProfileSave(this.profile);
    return;
  }
  if(type==='bw-reward'){
    const bwMult=1+activeBoostBonus(this.profile,'bw_mult')/100;
    const xpMult=1+activeBoostBonus(this.profile,'xp_mult')/100;
    const bwGain=Math.max(0,Math.round((Number(data.bw)||0)*bwMult));
    const xpGain=Math.max(0,Math.round((Number(data.xp)||0)*xpMult));
    this.profile.bwBonus=(this.profile.bwBonus??0)+bwGain;
    this.profile.xp+=xpGain;
    if(bwGain>0){
      const bw=this.profile.blackworld=normalizeBlackWorldSave(this.profile.blackworld,this.profile.collection);
      const label=typeof data.label==='string'&&data.label?data.label:'Prime BlackWorld';
      bw.bankHistory=[{label,delta:bwGain,at:Date.now()},...(bw.bankHistory??[])].slice(0,30);
    }
    if(this.game)this.game.bwBalance=wallet(this.profile);
    queueProfileSave(this.profile);
    return;
  }
  if(type==='bw-quest-progress'){
    bumpQuestsAndAchievements(this,data.mesure as MesureQueteBW,Number(data.delta)||1);
    return;
  }
  if(type==='bw-event-start'){
    this.banner(`⚡ FUSILLADE · ${String(data.title)} (+${data.rewardBw} BW)`,4200);
    return;
  }
  if(type==='bw-event-end'){
    if(data.victory){
      const bw=this.profile.blackworld=normalizeBlackWorldSave(this.profile.blackworld);
      bw.shootoutsWon+=1;
      bw.eventsWon+=1;
      const bwMult=1+activeBoostBonus(this.profile,'bw_mult')/100;
      const xpMult=1+activeBoostBonus(this.profile,'xp_mult')/100;
      const bwGain=Math.round((Number(data.bw)||0)*bwMult),xpGain=Math.round((Number(data.xp)||0)*xpMult);
      this.profile.bwBonus=(this.profile.bwBonus??0)+bwGain;
      this.profile.xp+=xpGain;
      this.banner(`ÉVÈNEMENT RÉUSSI · +${bwGain} BW · +${xpGain} XP`,4200);
      bumpQuestsAndAchievements(this,'fusillades_resolues',1);
      bumpQuestsAndAchievements(this,'evenements_reussis',1);
      bumpQuestsAndAchievements(this,'quartiers_securises',1);
      saveProfile(this.profile);
    }else{
      this.notice(`Évènement expiré : ${String(data.title)}`);
    }
    return;
  }
  if(type==='bw-dialogue-resolved'){
    const bw=this.profile.blackworld=normalizeBlackWorldSave(this.profile.blackworld);
    bw.dialoguesCompleted+=1;
    const scriptId=typeof data.scriptId==='string'&&data.scriptId.length>0&&data.scriptId.length<=48?data.scriptId:null;
    if(scriptId){const memory=bw.npcMemory??={};if(memory[scriptId]!==undefined||Object.keys(memory).length<64)memory[scriptId]=Math.min(999,(memory[scriptId]??0)+1);}
    const d=data.district as DistrictId;
    bw.reputation[d]=Math.max(-100,Math.min(100,(bw.reputation[d]??0)+(Number(data.reputationDelta)||0)));
    const bwGain=Number(data.bw)||0,xpGain=Number(data.xp)||0;
    this.profile.bwBonus=(this.profile.bwBonus??0)+bwGain;
    this.profile.xp+=xpGain;
    if(this.game)this.game.bwBalance=wallet(this.profile);
    this.notice(`Dialogue conclu · +${bwGain} BW · +${xpGain} XP`);
    bumpQuestsAndAchievements(this,'dialogues_citoyens',1);
    saveProfile(this.profile);
    return;
  }
  if(type==='bw-save-tick'){
    const bw=this.profile.blackworld=normalizeBlackWorldSave(this.profile.blackworld,this.profile.collection);
    if(data.position&&typeof data.position==='object'&&Number.isFinite((data.position as Vec3).x)&&Number.isFinite((data.position as Vec3).z))bw.lastPosition=data.position as Vec3;
    if(typeof data.district==='string'&&data.district)bw.lastDistrict=data.district as DistrictId;
    if(Array.isArray(data.discoveredDistricts))bw.discoveredDistricts=data.discoveredDistricts as DistrictId[];
    if(Array.isArray(data.visitedBuildings))bw.visitedBuildings=data.visitedBuildings as string[];
    if(data.reputation&&typeof data.reputation==='object')bw.reputation=data.reputation as Record<DistrictId,number>;
    if(Array.isArray(data.completedMissions))bw.completedMissions=data.completedMissions as string[];
    if(Array.isArray(data.completedSideMissions))bw.completedSideMissions=data.completedSideMissions as string[];
    if(data.missionGrades&&typeof data.missionGrades==='object')bw.missionGrades=data.missionGrades as Record<string,'bronze'|'silver'|'gold'>;
    if(Number.isFinite(data.contractsCompleted))bw.contractsCompleted=Number(data.contractsCompleted);
    if(Number.isFinite(data.aircraftDowned))bw.aircraftDowned=Number(data.aircraftDowned);
    if(data.houseLights&&typeof data.houseLights==='object')bw.houseLights=data.houseLights as Record<string,boolean>;
    if(typeof data.garageDoorOpen==='boolean')bw.garageDoorOpen=data.garageDoorOpen;
    if(typeof data.personalVehicle==='string')bw.personalVehicle=data.personalVehicle;
    if(Array.isArray(data.garageSlots))bw.garageSlots=data.garageSlots as [string|null,string|null];
    if(data.vehicleColors&&typeof data.vehicleColors==='object')bw.vehicleColors=data.vehicleColors as Record<string,number>;
    if(Array.isArray(data.mailboxClaimed))bw.mailboxClaimed=data.mailboxClaimed as string[];
    if(Array.isArray(data.bankHistory))bw.bankHistory=data.bankHistory as NonNullable<typeof bw.bankHistory>;
    if(Number.isFinite(data.deliveriesCompleted))bw.deliveriesCompleted=Number(data.deliveriesCompleted);
    if(Number.isFinite(data.perfectDeliveries))bw.perfectDeliveries=Number(data.perfectDeliveries);
    if(Number.isFinite(data.logisticsEarningsBw))bw.logisticsEarningsBw=Number(data.logisticsEarningsBw);
    bw.playSeconds+=Number(data.deltaSeconds)||0;
    if(data.night===true){bw.nightSeconds=(bw.nightSeconds??0)+(Number(data.deltaSeconds)||0);for(const ach of evaluateAchievements(this.profile))this.banner(`SUCCÈS DÉBLOQUÉ · ${ach.titre.toUpperCase()} (+${ach.recompenseBw} BW)`,3600);if(this.game)this.game.bwBalance=wallet(this.profile);}
    queueProfileSave(this.profile);
    return;
  }
  if(type==='bw-building-activity'){
    const bw=this.profile.blackworld=normalizeBlackWorldSave(this.profile.blackworld);
    const activity=String(data.activity);
    if(activity==='safehouse')bw.safehouseVisits=(bw.safehouseVisits??0)+1;
    else if(activity==='harvest')bw.greenhouseHarvests=(bw.greenhouseHarvests??0)+1;
    else if(activity==='arcade'){const ms=Math.round(Number(data.ms));if(Number.isFinite(ms)&&ms>0&&(!bw.arcadeBestMs||ms<bw.arcadeBestMs))bw.arcadeBestMs=ms;}
    else if(activity==='viewpoint'&&typeof data.id==='string'&&!(bw.viewpoints??[]).includes(data.id))bw.viewpoints=[...(bw.viewpoints??[]),data.id].slice(0,32);
    else if(activity==='codex'&&typeof data.district==='string'&&!(bw.codexDistricts??[]).includes(data.district as DistrictId))bw.codexDistricts=[...(bw.codexDistricts??[]),data.district as DistrictId];
    for(const ach of evaluateAchievements(this.profile))this.banner(`SUCCÈS DÉBLOQUÉ · ${ach.titre.toUpperCase()} (+${ach.recompenseBw} BW)`,3600);if(this.game)this.game.bwBalance=wallet(this.profile);
    queueProfileSave(this.profile);
    return;
  }
  if(type==='bw-mission-complete'){
    const bw=this.profile.blackworld=normalizeBlackWorldSave(this.profile.blackworld);
    if(Array.isArray(data.completedMissions))bw.completedMissions=data.completedMissions as string[];
    if(Array.isArray(data.completedSideMissions))bw.completedSideMissions=data.completedSideMissions as string[];
    if(data.missionGrades&&typeof data.missionGrades==='object')bw.missionGrades=data.missionGrades as Record<string,'bronze'|'silver'|'gold'>;
    if(Array.isArray(data.claimedChapters))bw.claimedChapters=data.claimedChapters.filter((c):c is string=>typeof c==='string').slice(0,8);
    if(Number.isFinite(data.contractsCompleted))bw.contractsCompleted=Number(data.contractsCompleted);
    const bwGain=Math.max(0,Math.floor(Number(data.bw)||0));
    const xpGain=Math.max(0,Math.floor(Number(data.xp)||0));
    const gradeLabel=data.grade==='gold'?' · GRADE OR':data.grade==='silver'?' · GRADE ARGENT':data.grade==='bronze'?' · GRADE BRONZE':'';
    this.profile.bwBonus=(this.profile.bwBonus??0)+bwGain;
    this.profile.xp+=xpGain;
    if(this.game)this.game.bwBalance=wallet(this.profile);
    this.banner(`MISSION RÉUSSIE · ${String(data.title)}${gradeLabel} (+${bwGain} BW · +${xpGain} XP)`,4600);
    if(typeof data.debrief==='string'&&data.debrief)this.notice(data.debrief);
    if(data.chapter&&typeof data.chapter==='object'){
      const chapter=data.chapter as Record<string,unknown>;
      const number=Math.max(1,Math.floor(Number(chapter.chapterNumber)||0));
      const chapterGrade=chapter.grade==='gold'?'OR':chapter.grade==='silver'?'ARGENT':'BRONZE';
      const chapterBw=Math.max(0,Math.floor(Number(chapter.rewardBw)||0));
      const chapterXp=Math.max(0,Math.floor(Number(chapter.rewardXp)||0));
      this.banner(`CHAPITRE ${number} TERMINÉ · ${String(chapter.title)} · GRADE ${chapterGrade} (+${chapterBw} BW · +${chapterXp} XP)`,6500);
      if(typeof chapter.debrief==='string'&&chapter.debrief)this.notice(String(chapter.debrief));
    }
    bumpQuestsAndAchievements(this,'evenements_reussis',1);
    saveProfile(this.profile);
    return;
  }
  if(type==='bw-aircraft-down'){
    const bw=this.profile.blackworld=normalizeBlackWorldSave(this.profile.blackworld);
    if(Number.isFinite(data.aircraftDowned))bw.aircraftDowned=Number(data.aircraftDowned);
    const bwGain=Math.max(0,Math.floor(Number(data.bw)||0));
    const xpGain=Math.max(0,Math.floor(Number(data.xp)||0));
    const pts=Math.max(0,Math.floor(Number(data.score)||0));
    this.profile.bwBonus=(this.profile.bwBonus??0)+bwGain;
    this.profile.xp+=xpGain;
    if(this.game)this.game.bwBalance=wallet(this.profile);
    this.banner(`APPAREIL ABATTU · ${String(data.label)} (+${bwGain} BW · +${pts} PTS)`,4200);
    bumpQuestsAndAchievements(this,'eliminations',1);
    saveProfile(this.profile);
    return;
  }
  if(type==='bw-delivery-reward'){
    const bw=this.profile.blackworld=normalizeBlackWorldSave(this.profile.blackworld);
    const bwGain=Math.max(0,Math.floor(Number(data.bw)||0));
    const xpGain=Math.max(0,Math.floor(Number(data.xp)||0));
    const district=(String(data.district||'owl')) as DistrictId;
    bw.deliveriesCompleted=(bw.deliveriesCompleted??0)+1;
    if(data.perfect===true)bw.perfectDeliveries=(bw.perfectDeliveries??0)+1;
    bw.logisticsEarningsBw=(bw.logisticsEarningsBw??0)+bwGain;
    bw.reputation[district]=Math.max(-100,Math.min(100,(bw.reputation[district]??0)+(Number(data.rep)||0)));
    this.profile.bwBonus=(this.profile.bwBonus??0)+bwGain;
    this.profile.xp+=xpGain;
    if(this.game)this.game.bwBalance=wallet(this.profile);
    this.banner(
      data.contractCompleted===true
        ? `TOURNÉE COMPLÈTE · +${bwGain} BW · +${xpGain} XP`
        : `COLIS LIVRÉ · +${bwGain} BW · +${xpGain} XP`,
      3600
    );
    saveProfile(this.profile);
    return;
  }
  if(type==='bw-open-overlay'){
    void import('./bw-overlay.ts').then((m)=>m.openBuildingOverlay(this,data.kind as InteractionKind,String(data.buildingName),typeof data.defaultFilter==='string'?data.defaultFilter:undefined));
    return;
  }
  if(type==='bw-toggle-map'){
    void import('./bw-overlay.ts').then((m)=>m.toggleBlackowlMap(this));
    return;
  }
  if(type==='bw-toggle-missions'){
    void import('./bw-overlay.ts').then((m)=>m.toggleMissionsOverlay(this));
    return;
  }
  if(type==='bw-toggle-phone'){
    void import('./bw-phone.ts').then((m)=>m.toggleSmartphone(this));
    return;
  }
  if(type==='bw-open-phone'){
    void import('./bw-phone.ts').then((m)=>m.openSmartphone(this,typeof data.app==='string'?data.app:'home',typeof data.filter==='string'?data.filter:undefined));
    return;
  }
  if(type==='bw-tp-anim'){
    const phase=String(data.phase??'start');
    const destLabel=data.dest==='garage'?'GARAGE 2 PLACES':'HALL D’ENTRÉE';
    let ov=this.app.querySelector<HTMLElement>('#bw-tp-overlay');
    if(phase==='start'){
      if(!ov){
        ov=document.createElement('div');
        ov.id='bw-tp-overlay';
        ov.className='bw-tp-overlay';
        this.app.appendChild(ov);
      }
      ov.classList.remove('leaving');
      ov.innerHTML=`<div class="bw-tp-vortex"></div><div class="bw-tp-rings"></div><div class="bw-tp-scanline"></div><div class="bw-tp-label"><strong>TRANSFERT VILLA OWL</strong><small>${destLabel}</small></div>`;
    }else if(ov){
      ov.classList.add('leaving');
      window.setTimeout(()=>ov?.remove(),220);
    }
    return;
  }
  if(type==='bw-close-overlay'){
    const phone=this.app.querySelector('#bw-phone-layer');
    if(phone){
      void import('./bw-phone.ts').then((m)=>{
        if(this.app.contains(phone))m.closeSmartphone(this,true);
      });
    }else{
      const overlay=this.app.querySelector('#bw-overlay-layer');
      void import('./bw-overlay.ts').then((m)=>{
        if(overlay?this.app.contains(overlay):!this.app.querySelector('#bw-phone-layer, #bw-overlay-layer'))m.closeBwOverlay(this,true);
      });
    }
    return;
  }
}

export function banner(this:UI,text:string,duration:number):void{const e=this.hudRefs['banner'];if(!e)return;e.textContent=text;e.classList.add('visible');window.clearTimeout(this.bannerTimer);this.bannerTimer=window.setTimeout(()=>e.classList.remove('visible'),duration);}
export function notice(this:UI,text:string):void{let e=this.app.querySelector<HTMLElement>('#notice');if(!e){e=document.createElement('div');e.id='notice';e.className='notice';this.app.appendChild(e);}e.textContent=text;e.classList.add('visible');window.clearTimeout(this.noticeTimer);this.noticeTimer=window.setTimeout(()=>e?.classList.remove('visible'),6500);}
export function end(this:UI,result:MatchResult):void{
  window.dispatchEvent(new CustomEvent('blackline:match',{detail:result}));
  this.touchControls?.dispose();this.touchControls=null;this.lastResult=result;
  const creditsBefore=wallet(this.profile);
  recordMatch(this.profile,result);
  if(this.game)this.profile.bestStreak=Math.max(this.profile.bestStreak,this.game.bestStreak);
  // Synchronise aussi les quêtes 200+200 après chaque opération classique !
  bumpQuestsAndAchievements(this,'operations_classiques',1);
  if(result.kills>0)bumpQuestsAndAchievements(this,'eliminations',result.kills);
  if((result.stats?.headshotKills??0)>0)bumpQuestsAndAchievements(this,'tirs_tete',result.stats!.headshotKills);
  evaluateAchievements(this.profile);
  saveProfile(this.profile);
  this.hudRefs={};this.app.className='results-app';
  this.app.innerHTML=resultMarkup(result,this.profile,wallet(this.profile)-creditsBefore);
  this.app.querySelector<HTMLButtonElement>('#again')!.onclick=()=>{this.killRows=[];if(this.game)this.game.stamina=100;this.game?.start(this.config);};
  this.app.querySelector<HTMLButtonElement>('#result-menu')!.onclick=()=>this.game?.menu();
}
export function performance(this:UI,fps:number,resolution:string,stats?:PerformanceStats):void{this.fps=fps;this.resolution=resolution;this.perfStats=stats;const e=this.app.querySelector('#perf-label');if(e)e.textContent=this.settings.showFPS?formatPerfSummary(fps,resolution,stats):'';const r=this.app.querySelector('#render-resolution');if(r)r.textContent=resolution;}
