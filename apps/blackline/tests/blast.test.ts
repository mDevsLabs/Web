import assert from 'node:assert/strict';
import test from 'node:test';
import {
  addKnockback,blastExposure,blastFalloff,blastFlash,blastKnockback,blastShake,coverFactor,decayKnockback,
  MAX_BLAST_SHAKE,MAX_KNOCKBACK,MIN_COVER_FACTOR,
} from '../src/game/blast.ts';

test('l’atténuation est maximale au cœur, décroît puis s’annule au bord',()=>{
  assert.equal(blastFalloff(0,8),1);
  assert.equal(blastFalloff(1.1,8),1);
  assert.equal(blastFalloff(8,8),0);
  assert.equal(blastFalloff(20,8),0);
  let previous=1;
  for(let d=1.2;d<8;d+=.4){const value=blastFalloff(d,8);assert.ok(value<=previous+1e-9&&value>=0);previous=value;}
});

test('à mi-rayon l’atténuation reste proche de l’ancienne courbe linéaire (équilibrage conservé)',()=>{
  const value=blastFalloff(4,8);
  assert.ok(value>.45&&value<.6,`valeur ${value}`);
});

test('l’exposition compte les parties du corps visibles, accroupi comme debout',()=>{
  const feet={x:5,y:0,z:0},origin={x:0,y:.45,z:0};
  assert.equal(blastExposure(origin,feet,false,()=>true),1);
  assert.equal(blastExposure(origin,feet,false,()=>false),0);
  assert.ok(Math.abs(blastExposure(origin,feet,false,(_,to)=>to.y>1.2)-1/3)<1e-9);
  const lowCover=blastExposure(origin,feet,true,(_,to)=>to.y>.8);
  assert.ok(Math.abs(lowCover-1/3)<1e-9);
});

test('l’abri réduit les dégâts sans jamais les annuler',()=>{
  assert.equal(coverFactor(1),1);
  assert.equal(coverFactor(0),MIN_COVER_FACTOR);
  assert.ok(coverFactor(1/3)>MIN_COVER_FACTOR&&coverFactor(1/3)<coverFactor(2/3));
  assert.equal(coverFactor(7),1);
  assert.equal(coverFactor(-1),MIN_COVER_FACTOR);
});

test('le recul éloigne de l’explosion et s’affaiblit avec la distance et l’abri',()=>{
  const origin={x:0,y:.3,z:0};
  const near=blastKnockback({x:2,y:0,z:0},origin,8,1),far=blastKnockback({x:6,y:0,z:0},origin,8,1),covered=blastKnockback({x:2,y:0,z:0},origin,8,0);
  assert.ok(near.x>far.x&&far.x>0);
  assert.equal(near.z,0);
  assert.ok(covered.x>0&&covered.x<near.x);
  assert.deepEqual(blastKnockback({x:12,y:0,z:0},origin,8,1),{x:0,z:0});
  assert.deepEqual(blastKnockback({x:0,y:0,z:0},origin,8,1),{x:0,z:0});
  const left=blastKnockback({x:-2,y:0,z:0},origin,8,1);
  assert.ok(left.x<0);
});

test('le recul cumulé est plafonné',()=>{
  const total=addKnockback({x:5,z:0},{x:5,z:5});
  assert.ok(Math.hypot(total.x,total.z)<=MAX_KNOCKBACK+1e-9);
  assert.deepEqual(addKnockback({x:1,z:0},{x:1,z:1}),{x:2,z:1});
});

test('le recul s’amortit puis s’arrête, quelle que soit la fréquence d’image',()=>{
  let a=6,b=6;
  for(let i=0;i<60;i++)a=decayKnockback(a,1/60);
  for(let i=0;i<30;i++)b=decayKnockback(b,1/30);
  assert.ok(Math.abs(a-b)<.2);
  for(let i=0;i<300;i++)a=decayKnockback(a,1/60);
  assert.equal(a,0);
});

test('la secousse caméra est maximale au cœur et nulle au bord du rayon',()=>{
  assert.equal(blastShake(0,8),MAX_BLAST_SHAKE);
  assert.equal(blastShake(8,8),0);
  assert.equal(blastShake(20,8),0);
  assert.ok(blastShake(3,8)>0&&blastShake(3,8)<1);
});

test('l’éclat visuel décroît jusqu’à zéro au-delà du rayon de flash',()=>{
  assert.equal(blastFlash(0,8),1);
  assert.ok(blastFlash(4,8)>blastFlash(8,8));
  assert.equal(blastFlash(14,8),0);
  assert.equal(blastFlash(0,0),0);
});
