import assert from 'node:assert/strict';
import test from 'node:test';
import { blastEquivalentSpeed,classifyBlastReaction,classifyPropReaction,DestructiblePropSystem } from '../src/blackworld/destructible-props.ts';
import type { Prop } from '../src/types.ts';

const KINDS=['bin','sign','bollard','mailbox','terrace','bike_rack','ev_charger','bench','crate','barrier','construction','bus_stop','billboard_column','lamp','traffic_light','hydrant','tree','bush','planter','statue'];

test('un souffle ne réagit jamais au-delà du rayon et casse de plus en plus de décors en s’approchant',()=>{
  let previous=0;
  for(const proximity of [0,.15,.3,.5,.7,.9,1]){
    const count=KINDS.filter(k=>classifyBlastReaction(k,proximity)!=='none').length;
    assert.ok(count>=previous,`proximité ${proximity}`);previous=count;
  }
  for(const k of KINDS)assert.equal(classifyBlastReaction(k,0),'none');
  assert.equal(classifyBlastReaction('statue',1),'none','un décor inconnu ne casse pas');
});

test('les réactions des souffles et des chocs véhicule désignent les mêmes catégories',()=>{
  for(const k of KINDS){
    const blast=classifyBlastReaction(k,1),crash=classifyPropReaction(k,14);
    assert.equal(blast,crash,k);
  }
});

test('la vitesse équivalente est bornée et croissante',()=>{
  assert.equal(blastEquivalentSpeed(-3),4);assert.equal(blastEquivalentSpeed(9),14);
  assert.ok(blastEquivalentSpeed(.5)>blastEquivalentSpeed(.2));
});

function system(props:Prop[]){
  const city:any={map:{props},chunks:new Map()},sys=new DestructiblePropSystem(city),events:string[]=[];
  const fx={impact:()=>events.push('impact'),puff:()=>{},leafBurst:()=>events.push('leaf'),waterGeyser:()=>events.push('geyser')};
  return {sys,fx,events,props};
}
const prop=(kind:string,x:number,z=0):Prop=>({kind,x,z,w:.6,d:.6,h:1.1} as Prop);

test('un souffle brise une caisse proche, pas un lampadaire en bord de rayon, et pas un décor hors rayon',()=>{
  const crate=prop('crate',2),lamp=prop('lamp',6.5),far=prop('crate',40),{sys,fx}=system([crate,lamp,far]);
  const reacted=sys.handleBlast({x:0,y:0,z:0},8,fx as never);
  assert.equal(reacted,1);assert.equal(crate.solid,false);assert.equal(lamp.solid,undefined,'le lampadaire résiste');assert.equal(far.solid,undefined);
  assert.equal(sys.brokenCount,1);
});

test('un décor voisin ne casse pas avec le seuil de son voisin (chaque décor est jugé séparément)',()=>{
  const crate=prop('crate',1),lamp=prop('lamp',2.2),{sys,fx}=system([crate,lamp]);
  sys.handleBlast({x:0,y:0,z:0},8,fx as never);
  assert.equal(crate.solid,false);assert.equal(lamp.solid,undefined,'proximité 0,72 < 0,75 : le lampadaire tient');
});

test('un souffle puissant et proche brise aussi les lampadaires, et un second souffle ne casse pas deux fois',()=>{
  const lamp=prop('lamp',.5),{sys,fx}=system([lamp]);
  assert.equal(sys.handleBlast({x:0,y:0,z:0},8,fx as never),1);assert.equal(lamp.solid,false);
  assert.equal(sys.handleBlast({x:0,y:0,z:0},8,fx as never),0);assert.equal(sys.brokenCount,1);
});

test('une borne incendie proche déclenche son geyser, une loin ne bouge pas, un rayon nul ne fait rien',()=>{
  const near=prop('hydrant',1),far=prop('hydrant',7),a=system([near]);
  a.sys.handleBlast({x:0,y:0,z:0},8,a.fx as never);assert.ok(a.events.includes('geyser'));assert.equal(a.sys.activeGeyserCount,1);
  const b=system([far]);b.sys.handleBlast({x:0,y:0,z:0},8,b.fx as never);assert.equal(b.sys.activeGeyserCount,0);
  const c=system([prop('crate',0)]);assert.equal(c.sys.handleBlast({x:0,y:0,z:0},0,c.fx as never),0);
});

test('les débris projetés retombent et disparaissent avec le temps',()=>{
  const {sys,fx}=system([prop('crate',1)]);sys.handleBlast({x:0,y:0,z:0},8,fx as never);
  assert.ok(sys.root.children.length>0);
  for(let i=0;i<60*12;i++)sys.update(1/60,{x:0,y:0,z:0},fx as never);
  assert.equal(sys.root.children.length,0);
  sys.dispose();
});
