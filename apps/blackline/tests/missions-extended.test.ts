import assert from 'node:assert/strict';
import test from 'node:test';
import { getBlackowlCity } from '../src/blackworld/city-generator.ts';
import { DEFAULT_STEALTH_ALERT,MissionManager,type MissionDefinition } from '../src/blackworld/missions.ts';
import { distance } from '../src/math.ts';

const city=getBlackowlCity();
function manager(){return new MissionManager(city);}
function start(mm:MissionManager,id:string){const m=mm.selectCampaignMission(id);assert.ok(m,id);return m;}
function skipTo(mm:MissionManager,id:string){
  const done=mm.campaign.slice(0,mm.campaign.findIndex(m=>m.id===id)).map(m=>m.id);
  mm.init(done,0,'owl');assert.equal(mm.active?.def.id,id);
}

test('la campagne compte 4 chapitres de 3 opérations aux identifiants uniques et aux récompenses croissantes',()=>{
  const mm=manager();
  assert.equal(mm.campaign.length,12);
  assert.deepEqual(mm.campaign.map(m=>m.chapter),[1,1,1,2,2,2,3,3,3,4,4,4]);
  assert.deepEqual(mm.campaign.map(m=>m.operation),[1,2,3,1,2,3,1,2,3,1,2,3]);
  assert.equal(new Set(mm.campaign.map(m=>m.id)).size,12);
  assert.ok(mm.campaign[10].rewardBw>mm.campaign[9].rewardBw&&mm.campaign[11].rewardBw>mm.campaign[10].rewardBw);
});

test('chaque étape des opérations 3 des chapitres 3 et 4 a une cible valide dans la carte et des effectifs jouables',()=>{
  const mm=manager(),half=city.map.width/2,halfD=city.map.depth/2;
  for(const m of mm.campaign.slice(10)){
    assert.ok(m.steps.length>=3);assert.ok(m.timeLimitSec&&m.timeLimitSec>=240);
    for(const st of m.steps){
      const points=[...(st.targetPoints??[]),...(st.targetPos?[st.targetPos]:[])];
      for(const p of points)assert.ok(Math.abs(p.x)<half&&Math.abs(p.z)<halfD,`${m.id}/${st.id} hors carte`);
      if(st.targetPoints)assert.equal(st.targetPoints.length,st.targetCount,`${m.id}/${st.id} : un point par objectif`);
      // Règle n° 8 : une embuscade ne recrute que 3 ennemis ; une étape ne peut pas en exiger davantage.
      if(st.kind==='eliminate_hostiles'&&st.spawnAmbush)assert.ok(st.targetCount<=st.spawnAmbush,`${m.id}/${st.id} impossible à finir`);
    }
  }
});

test('chapitre 11 : les caches ne tombent que sous un souffle assez proche, puis les gardes',()=>{
  const mm=manager();skipTo(mm,'camp-11-caches');
  assert.equal(mm.currentStep()?.kind,'reach_location');
  assert.equal(mm.step(.1,mm.activeTargetPos()!)?.kind,'step_advanced');
  const st=mm.currentStep()!;assert.equal(st.kind,'destroy_cache');
  const [a,b,c]=st.targetPoints!;
  const far={x:a.x+40,z:a.z+40};
  assert.equal(mm.recordBlast(far,8).destroyed,0);
  assert.equal(mm.recordEvent('dialogue',1),null,'un autre type d’évènement ne compte pas');
  assert.equal(mm.recordBlast({x:a.x+2,z:a.z},8).destroyed,1);
  assert.equal(mm.recordBlast({x:a.x+2,z:a.z},8).destroyed,0,'une cache détruite ne compte qu’une fois');
  assert.equal(mm.active?.progress,1);
  assert.notDeepEqual(mm.activeTargetPos(),a,'la balise passe à la cache suivante');
  assert.equal(mm.recordBlast(b,3).outcome,null);
  const last=mm.recordBlast(c,8);
  assert.equal(last.outcome?.kind,'step_advanced');
  assert.equal(mm.currentStep()?.kind,'eliminate_hostiles');
  assert.equal(mm.recordEvent('eliminate_hostiles',2),null);
  const done=mm.recordEvent('eliminate_hostiles',1);
  assert.equal(done?.kind,'completed');assert.equal(done?.mission.id,'camp-11-caches');
  assert.equal(mm.active?.def.id,'camp-12-blackout','l’opération suivante du même chapitre s’enchaîne');
  assert.equal(mm.claimedChapters.has('chapter-4'),false,'le chapitre 4 reste ouvert');
});

test('un souffle ne détruit pas de cache hors de l’étape concernée',()=>{
  const mm=manager();skipTo(mm,'camp-11-caches');
  const st=mm.currentStep()!;assert.equal(st.kind,'reach_location');
  assert.equal(mm.recordBlast(st.targetPos!,20).destroyed,0);
  mm.abandonActive();assert.equal(mm.recordBlast({x:0,z:0},50).destroyed,0);
});

test('un grand souffle ne détruit que les caches à portée de l’étape, jamais toutes d’un coup à distance',()=>{
  const mm=manager();skipTo(mm,'camp-11-caches');mm.step(.1,mm.activeTargetPos()!);
  const st=mm.currentStep()!,center=st.targetPoints!.reduce((acc,p)=>({x:acc.x+p.x/3,z:acc.z+p.z/3}),{x:0,z:0});
  const result=mm.recordBlast(center,30);
  assert.ok(result.destroyed<=1,'le rayon est borné par celui de l’étape (6 m)');
  assert.ok(distance(st.targetPoints![0],st.targetPoints![1])>12);
});

test('chapitre 12 : l’étape furtive s’arme sous le seuil et échoue si le joueur est repéré ensuite',()=>{
  const mm=manager();skipTo(mm,'camp-12-blackout');
  const st=mm.currentStep()!;assert.equal(st.kind,'stealth_reach');
  assert.equal(mm.step(.1,{x:0,z:0},null,9),null,'alerte haute au départ : pas d’échec, on attend');
  assert.equal(mm.step(.1,st.targetPos!,null,DEFAULT_STEALTH_ALERT+.5),null,'arrivée en étant repéré : rien');
  assert.equal(mm.active?.stealthArmed,false);
  assert.equal(mm.step(.1,{x:0,z:0},null,1),null);assert.equal(mm.active?.stealthArmed,true);
  const failed=mm.step(.1,{x:0,z:0},null,6);
  assert.equal(failed?.kind,'failed');assert.equal(failed?.reason,'detected');assert.equal(mm.active,null);
});

test('chapitre 12 : arriver discrètement puis désamorcer trois charges avec [E]',()=>{
  const mm=manager();skipTo(mm,'camp-12-blackout');
  const target=mm.currentStep()!.targetPos!;
  assert.equal(mm.step(.1,target,null,0)?.kind,'step_advanced');
  const st=mm.currentStep()!;assert.equal(st.kind,'disarm_charges');
  assert.equal(mm.canInteractObjective({x:target.x+80,z:target.z}),null);
  const first=mm.activeTargetPos()!;
  assert.ok(mm.canInteractObjective(first),'l’invite [E] apparaît sur la charge');
  assert.equal(mm.tryInteractObjective({x:first.x+30,z:first.z}),null);
  assert.equal(mm.active?.progress,0);
  assert.equal(mm.tryInteractObjective(first),null);
  assert.equal(mm.tryInteractObjective(first),null,'une charge déjà désamorcée ne compte pas deux fois');
  assert.equal(mm.active?.progress,1);
  assert.equal(mm.tryInteractObjective(mm.activeTargetPos()!),null);
  assert.equal(mm.tryInteractObjective(mm.activeTargetPos()!)?.kind,'step_advanced');
  assert.equal(mm.currentStep()?.kind,'eliminate_hostiles');
  assert.equal(mm.recordEvent('eliminate_hostiles',3)?.kind,'completed');
  assert.ok(mm.completedCampaignIds.has('camp-12-blackout'));assert.equal(mm.active,null,'dernier chapitre : plus de suite');
});

test('le délai écoulé et la détection se distinguent par leur cause',()=>{
  const mm=manager();skipTo(mm,'camp-11-caches');
  const limit=mm.active!.remainingSec!;
  const out=mm.step(limit+1,{x:0,z:0});
  assert.equal(out?.kind,'failed');assert.equal(out?.reason,'timeout');
});

test('la progression sauvegardée accepte les chapitres 11 et 12 et reprend au bon chapitre',()=>{
  const mm=manager(),ids=mm.campaign.map(m=>m.id);
  mm.init(ids.slice(0,10),0,'owl');assert.equal(mm.active?.def.id,'camp-11-caches');
  mm.init(ids.slice(0,11),0,'owl');assert.equal(mm.active?.def.id,'camp-12-blackout');
  mm.init(ids,0,'owl');assert.equal(mm.active,null);
  assert.ok(ids.every(id=>id.length<=48));
});
