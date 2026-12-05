import assert from 'node:assert/strict';
import test from 'node:test';
import {
  ballisticVelocity,blastImpulse,createGrenadeBody,fuseGlow,GRENADE_GRAVITY,GRENADE_RADIUS,
  stepGrenade,type GrenadeBody,type GrenadeKind,
} from '../src/game/grenade-physics.ts';
import type { Box } from '../src/types.ts';

const BOUNDS={halfWidth:60,halfDepth:60};

function simulate(body:GrenadeBody,seconds:number,boxes:Box[]=[],kind:GrenadeKind='frag',dt=1/60):void {
  for(let t=0;t<seconds;t+=dt)stepGrenade(body,dt,boxes,BOUNDS,kind);
}

test('une grenade lancée retombe, roule puis se met au repos sur le sol',()=>{
  const body=createGrenadeBody({x:0,y:1.6,z:0},{x:4,y:2.5,z:0});
  simulate(body,6);
  assert.equal(body.resting,true);
  assert.ok(Math.abs(body.y-GRENADE_RADIUS)<1e-6);
  assert.ok(body.x>1&&body.x<30);
  assert.equal(Math.hypot(body.vx,body.vy,body.vz),0);
});

test('une grenade au repos ne fait avancer que sa mèche',()=>{
  const body=createGrenadeBody({x:0,y:GRENADE_RADIUS,z:0},{x:0,y:0,z:0});
  simulate(body,2);
  const x=body.x,age=body.age;
  stepGrenade(body,.5,[],BOUNDS);
  assert.equal(body.x,x);
  assert.ok(Math.abs(body.age-(age+.5))<1e-9);
});

test('une grenade se pose sur le toit d’un objet surélevé',()=>{
  const crate:Box={x:6,z:0,w:4,d:4,h:1};
  const body=createGrenadeBody({x:6,y:3,z:0},{x:0,y:0,z:0});
  simulate(body,4,[crate]);
  assert.equal(body.resting,true);
  assert.ok(Math.abs(body.y-(1+GRENADE_RADIUS))<.02);
});

test('un mur renvoie la grenade et compte un rebond',()=>{
  const wall:Box={x:5,z:0,w:.5,d:10,h:4};
  const body=createGrenadeBody({x:0,y:2,z:0},{x:12,y:0,z:0});
  simulate(body,.7,[wall]);
  assert.ok(body.vx<0);
  assert.ok(body.x<4.75);
  assert.ok(body.bounces>=1);
});

test('un projectile très rapide ne traverse pas une cloison fine',()=>{
  const wall:Box={x:5,z:0,w:.1,d:10,h:4};
  const body=createGrenadeBody({x:0,y:2,z:0},{x:70,y:0,z:0});
  for(let i=0;i<20;i++){
    stepGrenade(body,1/20,[wall],BOUNDS);
    assert.ok(body.x<5,`traversée au pas ${i}`);
  }
});

test('un objet à traversée libre (feuillage) ne bloque pas la grenade',()=>{
  const foliage:Box={x:3,z:0,w:1,d:6,h:4,passBullets:true};
  const body=createGrenadeBody({x:0,y:2,z:0},{x:10,y:0,z:0});
  simulate(body,.5,[foliage]);
  assert.ok(body.x>3.5);
});

test('la trajectoire des bots atteint la cible avec la gravité du moteur',()=>{
  const from={x:0,y:1.6,z:0},to={x:20,y:.8,z:-10},flight=1.35,v=ballisticVelocity(from,to,flight);
  assert.ok(Math.abs(from.x+v.x*flight-to.x)<1e-9);
  assert.ok(Math.abs(from.y+v.y*flight-.5*GRENADE_GRAVITY*flight*flight-to.y)<1e-9);
  assert.ok(Math.abs(from.z+v.z*flight-to.z)<1e-9);
  const body=createGrenadeBody(from,v);
  for(let i=0;i<Math.round(flight*240);i++)stepGrenade(body,1/240,[],BOUNDS);
  assert.ok(Math.hypot(body.x-to.x,body.y-to.y,body.z-to.z)<.15);
});

test('la roquette s’arrête au contact d’un mur, à son rayon près',()=>{
  const wall:Box={x:10,z:0,w:.5,d:10,h:5};
  const body=createGrenadeBody({x:0,y:1.5,z:0},{x:34,y:2.4,z:0});
  let result=stepGrenade(body,0,[wall],BOUNDS,'rocket',true);
  for(let i=0;i<120&&!result.contact;i++)result=stepGrenade(body,1/60,[wall],BOUNDS,'rocket',true);
  assert.equal(result.contact,true);
  assert.equal(result.normal?.x,-1);
  assert.ok(Math.abs(body.x-(9.75-GRENADE_RADIUS))<.02);
});

test('la roquette signale le contact avec le sol',()=>{
  const body=createGrenadeBody({x:0,y:.5,z:0},{x:0,y:-20,z:0});
  const result=stepGrenade(body,1/30,[],BOUNDS,'rocket',true);
  assert.equal(result.contact,true);
  assert.equal(result.normal?.y,1);
});

test('la grenade reste dans les limites de la carte',()=>{
  const body=createGrenadeBody({x:0,y:2,z:0},{x:100,y:0,z:0});
  for(let i=0;i<120;i++){
    stepGrenade(body,1/60,[],{halfWidth:10,halfDepth:10});
    assert.ok(Math.abs(body.x)<=9.85+1e-9);
  }
});

test('un souffle réveille et repousse une grenade au repos, sans toucher celles hors de portée',()=>{
  const near=createGrenadeBody({x:0,y:GRENADE_RADIUS,z:0},{x:0,y:0,z:0}),far=createGrenadeBody({x:30,y:GRENADE_RADIUS,z:0},{x:0,y:0,z:0});
  simulate(near,2);simulate(far,2);
  assert.equal(near.resting&&far.resting,true);
  const origin={x:2,y:.2,z:0};
  assert.equal(blastImpulse(near,origin,8,10),true);
  assert.equal(blastImpulse(far,origin,8,10),false);
  assert.equal(near.resting,false);
  assert.ok(near.vx<0);
  assert.equal(far.resting,true);
});

test('les pas très longs restent finis',()=>{
  const body=createGrenadeBody({x:0,y:3,z:0},{x:15,y:5,z:-4});
  for(let i=0;i<20;i++)stepGrenade(body,.5,[],BOUNDS);
  for(const value of [body.x,body.y,body.z,body.vx,body.vy,body.vz])assert.ok(Number.isFinite(value));
});

test('le clignotement de mèche reste borné',()=>{
  for(let age=0;age<=2.5;age+=.05){const glow=fuseGlow(age,2.5);assert.ok(glow>=1&&glow<=5.0001);}
});
