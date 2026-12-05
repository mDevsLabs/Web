import * as T from 'three';
import type { NpcPosture } from '../blackworld/npc-disposition.ts';
import type { GaitPose } from './character-gait.ts';
import type { SoldierVisual } from './soldiers.ts';
const down=new T.Vector3(0,-1,0),direction=new T.Vector3(),bend=new T.Vector3(),elbow=new T.Vector3(),lowerDirection=new T.Vector3(),target=new T.Vector3(),inverse=new T.Quaternion();
const identityMatrix=new T.Matrix4();
const forearms=new WeakMap<T.Group,T.Object3D>();
function armPose(arm:T.Group,side:number,x:number,y:number,z:number,matrix:T.Matrix4,elbowDrop=0){
  let forearm=forearms.get(arm);if(!forearm){forearm=arm.getObjectByName('forearm');if(!forearm)return;forearms.set(arm,forearm);}target.set(x,y,z).applyMatrix4(matrix);
  const upper=.32,lower=.36;direction.copy(target).sub(arm.position);const length=Math.max(.05,Math.min(upper+lower-.002,direction.length()));direction.normalize();
  bend.set(side,-.45-elbowDrop*.32,.18-elbowDrop*.08).addScaledVector(direction,-bend.dot(direction)).normalize();const along=(upper*upper-lower*lower+length*length)/(2*length),height=Math.sqrt(Math.max(0,upper*upper-along*along));
  elbow.copy(arm.position).addScaledVector(direction,along).addScaledVector(bend,height);
  arm.quaternion.setFromUnitVectors(down,direction.copy(elbow).sub(arm.position).normalize());inverse.copy(arm.quaternion).invert();lowerDirection.copy(target).sub(elbow).normalize().applyQuaternion(inverse);forearm.quaternion.setFromUnitVectors(down,lowerDirection);
}
// Pooled math temporaries avoid allocations for every actor on every rendered frame.
export function aimSoldierArms(
  v:SoldierVisual,
  hasWeapon=v.weapon.visible,
  posture:NpcPosture|'panic'='defending',
  time=0,
  seed=0,
  speed=0,
  gait?:GaitPose,
  aimBlend=1,
  carryingParcel=false
){
  v.weapon.updateMatrix();
  if(carryingParcel){
    armPose(v.leftArm,-1,-.22,1.06,-.34,identityMatrix,.35);
    armPose(v.rightArm,1,.22,1.06,-.34,identityMatrix,.35);
    return;
  }
  if(!hasWeapon){
    // Posture civile naturelle : bras synchronisés en opposition de phase avec la démarche.
    const panicked=posture==='panic'||posture==='fleeing'||posture==='sheltering';
    const celebrating=posture==='celebrating';
    const talking=posture==='following';
    const fallbackSwing=speed>.7?Math.sin(time*(speed>4?11:7)+seed)*(panicked?.65:.42):Math.sin(time*1.8+seed)*.05;
    for(const [arm,side]of [[v.leftArm,-1],[v.rightArm,1]] as const){
      const armSwing=gait?(side<0?gait.leftArmSwing:gait.rightArmSwing):side*fallbackSwing;
      const elbowFlex=gait?(side<0?gait.leftElbowFlex:gait.rightElbowFlex):-.18-Math.max(0,-armSwing)*.25;
      if(panicked){
        arm.rotation.set(-2.25+armSwing*.45,0,side*.24);
      }else if(celebrating){
        arm.rotation.set(-2.1+Math.sin(time*8+seed)*.25,0,side*.18);
      }else if(talking&&speed<=.7){
        arm.rotation.set(side>0?-.38+Math.sin(time*3.2+seed)*.12:armSwing*.4,0,side*.1);
      }else{
        arm.rotation.set(armSwing,0,side*.09);
      }
      let forearm=forearms.get(arm);
      if(!forearm){forearm=arm.getObjectByName('forearm');if(forearm)forearms.set(arm,forearm);}
      if(forearm)forearm.rotation.set(panicked?-.42:celebrating?-.25:talking&&speed<=.7&&side>0?-.65:elbowFlex,0,0);
    }
    return;
  }
  const elbowDrop=1-Math.max(0,Math.min(1,aimBlend));
  const pistol=v.weapon.userData.weaponId==='pistol'||v.weapon.userData.weaponId==='revolver';
  const knife=v.weapon.userData.weaponId==='knife';
  if(knife){
    armPose(v.leftArm,-1,-.24,-.22,.05,v.weapon.matrix,elbowDrop);
    armPose(v.rightArm,1,.02,-.12,.06,v.weapon.matrix,elbowDrop);
    return;
  }
  armPose(v.leftArm,-1,pistol?-.035:0,-.12,pistol?.02:-.20,v.weapon.matrix,elbowDrop);
  armPose(v.rightArm,1,0,-.18,.085,v.weapon.matrix,elbowDrop);
}

/** Relâche naturellement les bras et avant-bras d'un personnage abattu (zéro posture figée). */
export function relaxDeadArms(v:SoldierVisual,seed:number,collapseT:number):void {
  const t=Math.max(0,Math.min(1,collapseT));
  const alt=seed%2===0?1:-1;
  const targets:[T.Group,number,number,number,number][]=[
    [v.leftArm,-.35*t-.18*alt*t,0,(-.52-.16*(seed%3)*0.4)*t,-.42*t],
    [v.rightArm,-.28*t+.22*alt*t,0,(.48+.14*((seed+1)%3)*0.4)*t,-.35*t],
  ];
  for(const [arm,rx,ry,rz,elbowX]of targets){
    arm.rotation.set(rx,ry,rz);
    let forearm=forearms.get(arm);
    if(!forearm){forearm=arm.getObjectByName('forearm');if(forearm)forearms.set(arm,forearm);}
    if(forearm)forearm.rotation.set(elbowX,0,0);
  }
}
