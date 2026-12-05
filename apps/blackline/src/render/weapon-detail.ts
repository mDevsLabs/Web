import * as T from 'three';
import type { UpgradeId } from '../progression.ts';
import type { WeaponSpec } from '../types.ts';
import { meshBeveledBox, meshBox, meshCylinder } from './primitives.ts';
const decals=new Map<string,T.MeshStandardMaterial>();
export function addWeaponDetails(root:T.Group,w:WeaponSpec){
  const pistol=w.id==='pistol'||w.id==='revolver'||w.melee,wide=pistol?.072:.083,steel=0x181e22;
  if(!w.melee)for(const side of [-1,1]){
    for(const z of pistol?[-.09,.055]:[-.02,-.26]){const screw=meshCylinder(.007,.007,.006,0x73715a,root,side*wide,.023,z,8);screw.rotation.z=Math.PI/2;meshBox(.007,.002,.008,side*(wide+.004),.023,z,steel,root);}
    const selector=meshCylinder(.013,.013,.007,steel,root,side*wide,-.005,pistol?.011:.085,12);selector.rotation.z=Math.PI/2;
    // Panneaux M-LOK / picatinny latéraux et prises de main.
    if(!pistol){
      for(let i=0;i<5;i++){
        meshBox(.006,.032,.052,side*(wide+.003),-.005,-.34-i*.07,steel,root,.65,.4);
        meshBox(.008,.008,.038,side*(wide+.007),.035,-.32-i*.07,steel,root,.65,.4);
      }
      meshBox(.012,.055,.09,side*(wide+.006),.06,.12,steel,root,.65,.4);
    }
  }
  if(!w.melee){
    // Port d'éjection, déflecteur, levier d'armement et loquet de chargeur.
    meshBox(.006,.062,.135,wide+.001,.048,-.055,steel,root,.65,.4);
    meshBeveledBox(.012,.058,.09,wide+.006,.07,.045,steel,root,.65,.4);
    meshBox(.009,.014,.085,-wide-.004,.038,.02,steel,root,.65,.4);
    meshBox(.01,.022,.04,wide+.004,-.055,-.075,steel,root,.65,.4);
    // Plaque de couche et grenadières.
    if(!pistol){
      meshBeveledBox(.115,.19,.028,0,-.045,.505,steel,root,.65,.4);
      for(const side of [-1,1]){
        meshBox(.018,.045,.018,side*.072,-.12,.43,steel,root,.65,.4);
        meshBox(.055,.012,.018,side*.072,-.142,.43,steel,root,.65,.4);
      }
      // Hausse et guidon de secours, sous l'axe de l'optique.
      meshBox(.055,.028,.045,0,.165,-.55,steel,root,.65,.4);
      meshBox(.028,.04,.03,0,.17,.055,steel,root,.65,.4);
      meshBox(.006,.018,.01,0,.188,.045,steel,root,.65,.4);
    }
    // Frein de bouche usiné multi-chambres + anneau de bouche, dans l'axe du canon.
    const muzzle = root.userData.muzzle as T.Vector3 | undefined;
    if (muzzle) {
      const brake = meshCylinder(.038, .031, .072, steel, root, muzzle.x, muzzle.y, muzzle.z + .032, 14);
      brake.rotation.x = Math.PI / 2;
      if (!pistol) {
        meshBox(.056, .016, .048, muzzle.x, muzzle.y, muzzle.z + .035, steel, root, .65, .4);
      }
    }
  }
  // Shared small decals, generated once per weapon. They remain below the optical axis.
  if(typeof document==='undefined'||w.melee)return;
  let mat=decals.get(w.id);if(!mat){const canvas=document.createElement('canvas');canvas.width=512;canvas.height=128;const context=canvas.getContext('2d');if(!context)return;context.fillStyle='#141e24';context.fillRect(0,0,512,128);context.strokeStyle='#394b46';context.lineWidth=3;context.strokeRect(6,6,500,116);context.fillStyle='#c8d8ce';context.font='bold 40px monospace';context.fillText(w.name.split(' ')[0]+' / BL-II',22,50);context.font='21px monospace';context.fillStyle='#8ea39a';context.fillText('SER. 008 / 2147   SAFE • SEMI • AUTO',22,94);const texture=new T.CanvasTexture(canvas);texture.colorSpace=T.SRGBColorSpace;texture.anisotropy=4;mat=new T.MeshStandardMaterial({map:texture,roughness:.52,metalness:.42});decals.set(w.id,mat);}
  for(const side of [-1,1]){const plate=new T.Mesh(new T.PlaneGeometry(pistol?.11:.18,.037),mat);plate.position.set(side*(wide+.004),pistol?.087:.025,pistol?-.15:-.14);plate.rotation.y=side*Math.PI/2;root.add(plate);}
}

/** Ajoute les accessoires 3D physiques équipés (stabilisateur, chargeur rapide, canon de précision). */
export function addWeaponAttachments(root:T.Group,w:WeaponSpec,equipped:UpgradeId[]=[]){
  if(w.melee||!equipped.length)return;
  const steel=0x222a2e,accent=0x7c8f73,pistol=w.id==='pistol'||w.id==='revolver';
  if(equipped.includes('stabilizer')&&!pistol){
    meshBox(.055,.15,.065,0,-.135,-.42,steel,root);
    meshBeveledBox(.064,.095,.058,0,-.18,-.42,accent,root,.3,.6);
  }
  if(equipped.includes('fast-mag')){
    const mag=root.getObjectByName('magazine');
    if(mag instanceof T.Group)meshBox(.03,.042,.145,0,-.12,0,accent,mag);
  }
  if(equipped.includes('match-barrel')&&!w.explosive){
    const muzzle=root.userData.muzzle as T.Vector3|undefined;
    if(muzzle){
      const sleeve=meshCylinder(.03,.034,.14,steel,root,muzzle.x,muzzle.y,muzzle.z-.04,12);
      sleeve.rotation.x=Math.PI/2;
      meshBox(.056,.042,.08,muzzle.x,muzzle.y,muzzle.z-.05,accent,root);
      muzzle.z-=.11;
    }
  }
}
