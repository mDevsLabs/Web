import assert from 'node:assert/strict';
import test from 'node:test';
import { createActor } from '../src/ai.ts';
import { updateGrenades } from '../src/game/ordnance.ts';
import { WEAPONS } from '../src/types.ts';
import type { Box } from '../src/types.ts';

function fixture(props:Box[]=[]){
  const actors=[createActor(1,'A',1,WEAPONS[0])];actors[0].protectedTime=0;
  const game:any={actors,grenades:[],smokeClouds:[],time:0,activeLadder:null,climbExit:null,blackworld:undefined,
    world:{map:{width:200,depth:200,props},dynamicCollisionBoxes:()=>[]}};
  return {game,actor:actors[0]};
}
const run=(game:any,seconds:number,dt=1/60)=>{for(let t=0;t<seconds;t+=dt){game.time+=dt;updateGrenades.call(game,dt);}};

test('le recul d’un souffle fait glisser un acteur puis s’arrête sans dériver',()=>{
  const {game,actor}=fixture();actor.knockX=6;actor.knockZ=0;
  run(game,.5);const mid=actor.x;assert.ok(mid>.5,`déplacé de ${mid}`);
  run(game,3);const end=actor.x;assert.ok(end>mid&&end<4,`arrêt à ${end}`);
  assert.equal(actor.knockX,0);run(game,1);assert.equal(actor.x,end,'plus aucun mouvement une fois arrêté');
});

test('le recul s’additionne à la marche d’un PNJ au lieu d’être annulé par elle',()=>{
  const {game,actor}=fixture();actor.knockX=5;
  for(let i=0;i<30;i++){actor.z+=.05;game.time+=1/60;updateGrenades.call(game,1/60);}
  assert.ok(actor.x>.3,'recul conservé');assert.ok(Math.abs(actor.z-1.5)<1e-9,'la marche du PNJ n’est pas écrasée');
});

test('un mur arrête le recul',()=>{
  const wall:Box={x:2,z:0,w:.4,d:10,h:4};const {game,actor}=fixture([wall]);actor.knockX=6;
  run(game,2);assert.ok(actor.x<1.5,`bloqué à ${actor.x}`);
});

test('un acteur mort ou au volant n’est plus déplacé et son recul est effacé',()=>{
  const dead=fixture();dead.actor.knockX=6;dead.actor.alive=false;run(dead.game,1);
  assert.equal(dead.actor.x,0);assert.equal(dead.actor.knockX,0);
  const driver=fixture();driver.actor.player=true;driver.actor.knockX=6;driver.game.blackworld={vehicles:{active:{}}};run(driver.game,1);
  assert.equal(driver.actor.x,0);assert.equal(driver.actor.knockX,0);
});

test('un acteur sans recul n’est pas touché (aucun coût ni déplacement parasite)',()=>{
  const {game,actor}=fixture();actor.x=3;actor.z=-2;run(game,1);assert.deepEqual([actor.x,actor.z],[3,-2]);
});
