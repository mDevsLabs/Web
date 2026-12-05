import assert from 'node:assert/strict';
import test from 'node:test';
import * as T from 'three';
import { backward,fallDirection,fallPose,FALL_TILT,KNOCK_DECIDES } from '../src/game/death-fall.ts';

/** Direction monde (plan XZ) vers laquelle pointe la tête une fois le corps couché. */
function headDirection(yaw:number,pose:{x:number;z:number}){
  const root=new T.Object3D();root.rotation.order='YXZ';root.rotation.set(pose.x,yaw,pose.z);root.updateMatrixWorld();
  const head=new T.Vector3(0,1.7,0).applyMatrix4(root.matrixWorld);
  return {x:head.x,y:head.y,z:head.z};
}

test('le corps tombe exactement vers la direction voulue, quel que soit son lacet',()=>{
  for(const yaw of [0,.7,Math.PI/2,2.4,Math.PI,-1.3,5.5]){
    for(const angle of [0,.8,Math.PI/2,2.2,Math.PI,-2.5]){
      const wanted={x:Math.cos(angle),z:Math.sin(angle)},head=headDirection(yaw,fallPose(wanted,yaw));
      const flat=Math.hypot(head.x,head.z);
      assert.ok(Math.abs(head.x/flat-wanted.x)<1e-6&&Math.abs(head.z/flat-wanted.z)<1e-6,`yaw ${yaw} angle ${angle}`);
      assert.ok(Math.abs(head.y-1.7*Math.cos(FALL_TILT))<1e-6,'le corps reste couché à la même inclinaison');
    }
  }
});

test('la direction de chute suit le recul, sinon la source, sinon l’arrière',()=>{
  const target={x:0,z:0,yaw:0};
  assert.deepEqual(fallDirection(target,{x:-5,z:0},{x:0,z:0}),{x:1,z:0});
  assert.deepEqual(fallDirection(target,{x:-5,z:0},{x:0,z:KNOCK_DECIDES+1}),{x:0,z:1});
  const weak=fallDirection(target,{x:0,z:-4},{x:0,z:KNOCK_DECIDES-.5});
  assert.ok(Math.abs(weak.z-1)<1e-9);
  assert.deepEqual(fallDirection(target,null),backward(0));
  assert.deepEqual(fallDirection(target,{x:.1,z:.1}),backward(0));
  assert.deepEqual(fallDirection(target,target),backward(0));
});

test('sans direction connue, le corps tombe en arrière',()=>{
  for(const yaw of [0,1.1,Math.PI]){
    const head=headDirection(yaw,fallPose(null,yaw)),back=backward(yaw);
    assert.ok(head.x*back.x+head.z*back.z>0);
    assert.ok(Math.abs(head.x/Math.hypot(head.x,head.z)-back.x)<1e-6);
  }
  assert.deepEqual(fallPose({x:0,z:0},.4),fallPose(null,.4));
});

test('les angles restent finis et bornés',()=>{
  for(let a=-6;a<6;a+=.37){
    const pose=fallPose({x:Math.cos(a),z:Math.sin(a)},a*.7);
    assert.ok(Number.isFinite(pose.x)&&Number.isFinite(pose.z));
    assert.ok(Math.abs(pose.x)<=Math.PI/2&&Math.abs(pose.z)<=Math.PI/2);
  }
});
