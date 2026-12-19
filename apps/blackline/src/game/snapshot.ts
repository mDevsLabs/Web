import type { Game,HUDData } from '../game.ts';
import { crosshairEnemy } from '../game/camera.ts';
import { spatialDistance } from '../game/targeting.ts';
import { keyLabel,pressed } from '../keybindings.ts';
import { hardpointAt } from '../mission.ts';
import { opticCenter } from '../optics.ts';
import { weaponLevel } from '../progression.ts';
import { FUSE_BY_KIND } from './grenade-physics.ts';
import { smokeViewDensity } from './smoke.ts';
import { nearbyLadder } from '../traversal.ts';
import { MODES } from '../types.ts';
const INTERACTION_TOUCH_LABELS:Record<string,string>={
  shop:'BOUTIQUE',
  fashion_shop:'BOUTIQUE',
  tech_store:'TECH-STORE',
  armory:'ARMURERIE',
  clinic:'CLINIQUE',
  restaurant:'RESTAURANT',
  quest_terminal:'TOUR OWL',
  metro:'MÉTRO',
  civic_bonus:'POSTE',
  bounty_terminal:'PRIME',
  supply_cache:'CAISSE',
  hotel_rest:'HÔTEL',
  museum_codex:'CODEX',
  arcade_challenge:'ARCADE',
  cinema_briefing:'BRIEFING',
  safehouse:'PLANQUE',
  panorama:'VUE',
};

export function snapshot(this:Game):HUDData{
  const projected=opticCenter(this.gun,this.gunCamera,this.player.weapon),rotation=hardpointAt(this.matchTime),ladder=this.activeLadder??nearbyLadder(this.player,this.world.map.props);
  const bw=this.blackworld?.snapshot()??null;
  const interactKey=keyLabel(this.settings.bindings?.interact?.[0]??'KeyE');
  const promptHint=bw?.prompt?`${interactKey} · ${bw.prompt.label}`:'';
  const promptLabel=bw?.prompt?(bw.prompt.kind==='vehicle'?(bw.vehicle?'DESCENDRE':'CONDUIRE'):bw.prompt.kind==='sled'?'LUGE':bw.prompt.kind==='chairlift'?'TÉLÉSIÈGE':bw.prompt.kind==='watercraft'?'BARQUE':bw.prompt.kind==='fish'?'PÊCHER':bw.prompt.kind==='zoo_train'?'TRAIN ZOO':bw.prompt.kind==='aviary_gate'?'VOLIÈRE':bw.prompt.kind==='zoo_plaque'?'LIRE FICHE':bw.prompt.kind==='seat'?(bw.seated?'SE LEVER':'S’ASSEOIR'):bw.prompt.kind==='door'?(bw.prompt.doorOpen?'FERMER':'OUVRIR'):bw.prompt.kind==='dialogue'?'PARLER':(bw.prompt.interaction?.kind?INTERACTION_TOUCH_LABELS[bw.prompt.interaction.kind]:undefined)??'INTERAGIR'):undefined;
  const defaultLadderHint=this.activeLadder&&this.settings.autoClimb!==false?'ÉCHELLE · MONTÉE / DESCENTE AUTOMATIQUE · SAUT POUR QUITTER':this.activeLadder?`${keyLabel(this.settings.bindings?.forward?.[0]??'KeyZ')} / ${keyLabel(this.settings.bindings?.back?.[0]??'KeyS')} · MONTER / DESCENDRE · ${keyLabel(this.settings.bindings?.jump?.[0]??'Space')} · SAUTER`:ladder?`${interactKey} · UTILISER L’ÉCHELLE`:'';
  const w=this.player.weapon;
  const smokeEye=this.eye(this.player);
  const smokeDirection={x:-Math.sin(this.player.yaw)*Math.cos(this.player.pitch),y:Math.sin(this.player.pitch),z:-Math.cos(this.player.yaw)*Math.cos(this.player.pitch)};
  const opticSize=(w.id==='dmr'||w.id==='marksman'?25:w.id==='pistol'||w.id==='revolver'?22:40);
  const fireMode=this.fireModes?.get(w.id)??(w.fireModes?.[0]??(w.automatic?'auto':'semi'));
  const posture=this.blackworld?.seated?'seated':!this.grounded&&!this.activeLadder?'air':this.slideTime>0?'slide':this.player.crouch?'crouch':'stand';
  const jumpKey=keyLabel(this.settings.bindings?.jump?.[0]??'Space');
  const crouchKey=(this.settings.bindings?.crouch??['KeyC','ControlLeft']).map(keyLabel).slice(0,2).join(' / ');
  // BL-38 : ne parcourt les grenades que si au moins une est active.
  let grenadeFuse=0,grenadeDanger=false;
  if(this.grenades.length>0){
    let minFuse=2.5;
    for(let i=0;i<this.grenades.length;i++){
      const g=this.grenades[i];
      if(g.owner.team!==1&&g.owner!==this.player)continue;
      if(spatialDistance(g.mesh.position,smokeEye)>=9)continue;
      const rem=FUSE_BY_KIND[g.kind??'frag']-g.body.age;
      if(rem<minFuse)minFuse=rem;
      if(g.body.age>.1)grenadeDanger=true;
    }
    grenadeFuse=Math.max(0,minFuse===2.5?0:minFuse);
  }
  return {
    ladderLabel:promptLabel??(this.climbExit?'TOIT…':this.activeLadder?(this.settings.autoClimb===false?'QUITTER':this.ladderPaused?'REPRENDRE':'PAUSE'):ladder?(this.player.y>=ladder.roofY-.3?'DESCENDRE':'MONTER'):'ÉCHELLE'),
    opticX:(projected.x*.5+.5)*100,opticY:(.5-projected.y*.5)*100,opticSize,weaponLevel:weaponLevel(this.progress?.[w.id]?.xp??0),
    traversalHint:promptHint||defaultLadderHint,
    elevation:this.player.y,posture,jumpKey,crouchKey,scoped:this.scoped(),smokeVeil:smokeViewDensity(this.smokeClouds,smokeEye,smokeDirection,this.time),throwing:(this.grenadeThrow?.phase??'idle')!=='idle',state:this.state,hp:this.player.hp,armor:this.player.armor??0,ammo:this.player.ammo,reserve:this.player.reserve,weapon:w.name,weaponId:w.id,reload:this.player.reloadTime,tacticalReload:!!this.tacticalReload,grenades:this.grenadeCount,smokes:this.smokeCount??0,flashes:this.flashCount??0,armorPlates:this.armorCount??0,fireMode,inspecting:(this.inspectTime??0)>0,classicOrder:this.playerOrder,uavActive:this.time<(this.uavUntil??0),overchargeActive:this.time<(this.overchargeUntil??0),flashBlind:this.flashBlind??0,holdingBreath:!!this.holdingBreath,stamina:this.stamina,sprinting:!!this.isSprinting,sprintExhausted:!!this.sprintExhausted,score:this.score,target:MODES[this.config.mode].target,remaining:this.config.mode==='survival'||this.config.mode==='blackworld'?this.matchTime:Math.max(0,this.config.duration-this.matchTime),elapsed:this.matchTime,mode:MODES[this.config.mode].name,wave:this.wave,nextWave:this.waveNext,kills:this.player.kills,deaths:this.player.deaths,streak:this.streak,playerScore:this.playerScore,yaw:this.player.yaw,hit:this.hitTime,headshot:this.headshot,damage:this.damageFlash,fps:this.fps,resolution:this.resolution,perfStats:this.perfStats,objectives:this.objectives,actors:this.actors,player:this.player,map:this.world.map,aiming:this.aimDown&&this.player.reloadTime<=0&&!this.activeLadder&&!this.climbExit&&!w.melee,scoreboard:pressed(this.keys,'score',this.settings.bindings)||this.touch.scoreboard,autoFiring:this.mobile&&this.settings.mobileAutoFire!==false&&!!crosshairEnemy.call(this),grenadeFuse,grenadeDanger,supplies:this.supplies,pointIndex:this.config.mode==='hardpoint'?rotation.index:-1,pointNext:rotation.nextIndex,pointRemaining:rotation.remaining,
    blackworld:bw,
    bwBalance:this.bwBalance,
  };
}