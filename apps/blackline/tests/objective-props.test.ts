import assert from 'node:assert/strict';
import test from 'node:test';
import * as T from 'three';
import { getBlackowlCity } from '../src/blackworld/city-generator.ts';
import { MissionManager } from '../src/blackworld/missions.ts';
import { blinkIntensity,MAX_OBJECTIVE_PROPS,ObjectivePropSystem,visiblePropPoints } from '../src/blackworld/objective-props.ts';

const city=getBlackowlCity();
function at(id:string){const mm=new MissionManager(city),ids=mm.campaign.map(m=>m.id);mm.init(ids.slice(0,ids.indexOf(id)),0,'owl');return mm;}

test('seuls les points non traités sont affichés, dans la limite du maximum',()=>{
  const pts=[{x:0,z:0},{x:1,z:1},{x:2,z:2}];
  assert.equal(visiblePropPoints(pts,[]).length,3);
  assert.deepEqual(visiblePropPoints(pts,[1]),[pts[0],pts[2]]);
  assert.deepEqual(visiblePropPoints(pts,[0,1,2]),[]);
  assert.deepEqual(visiblePropPoints(undefined,[]),[]);
  assert.equal(visiblePropPoints(Array.from({length:20},(_,i)=>({x:i,z:0})),[]).length,MAX_OBJECTIVE_PROPS);
});

test('le voyant clignote entre deux niveaux sans jamais s’éteindre',()=>{
  const values=new Set<number>();for(let t=0;t<4;t+=.05){const v=blinkIntensity(t);assert.ok(v>0&&v<=1);values.add(Math.round(v*100));}
  assert.ok(values.size>=2);
});

test('le système affiche les caches (3 caisses + repère) et les charges, et se masque quand il n’y a rien',()=>{
  const sys=new ObjectivePropSystem();
  assert.equal(sys.root.visible,false);assert.equal(sys.visibleCount,0);
  sys.sync('cache',[{x:0,z:0},{x:10,z:0,y:1}]);
  assert.equal(sys.root.visible,true);assert.equal(sys.visibleCount,2);
  const counts=sys.root.children.map(c=>(c as T.InstancedMesh).count);
  assert.deepEqual(counts,[6,2,0,0]);
  sys.sync('charge',[{x:5,z:5}]);
  assert.deepEqual(sys.root.children.map(c=>(c as T.InstancedMesh).count),[0,0,1,1]);
  sys.update(.5);
  sys.sync(null,[{x:0,z:0}]);assert.equal(sys.root.visible,false);assert.equal(sys.visibleCount,0);
  sys.sync('cache',Array.from({length:20},(_,i)=>({x:i,z:0})));assert.equal(sys.visibleCount,MAX_OBJECTIVE_PROPS);
  sys.dispose();
});

test('les props suivent l’étape : caches du chapitre 11, puis plus rien quand toutes sont détruites',()=>{
  const mm=at('camp-11-caches');
  assert.equal(mm.activeObjectiveProps(),null,'étape de trajet : aucun prop');
  mm.step(.1,mm.activeTargetPos()!);
  const first=mm.activeObjectiveProps()!;assert.equal(first.kind,'cache');assert.equal(first.points.length,3);
  const [a,b,c]=first.points;
  mm.recordBlast(a,6);
  assert.equal(mm.activeObjectiveProps()!.points.length,2,'la cache détruite disparaît');
  mm.recordBlast(b,6);mm.recordBlast(c,6);
  assert.equal(mm.activeObjectiveProps(),null,'étape suivante : plus de cache');
});

test('les charges du chapitre 12 disparaissent une à une au désamorçage',()=>{
  const mm=at('camp-12-blackout');mm.step(.1,mm.activeTargetPos()!,null,0);
  const first=mm.activeObjectiveProps()!;assert.equal(first.kind,'charge');assert.equal(first.points.length,3);
  mm.tryInteractObjective(mm.activeTargetPos()!);
  assert.equal(mm.activeObjectiveProps()!.points.length,2);
  mm.abandonActive();assert.equal(mm.activeObjectiveProps(),null);
});
