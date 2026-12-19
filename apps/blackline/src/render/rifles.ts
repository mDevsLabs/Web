import * as T from 'three';
import type { UpgradeId } from '../progression.ts';
import type { SkinId } from '../skin-catalog.ts';
import { applyWeaponSkin } from '../skins.ts';
import { finishMaterial } from '../surfaces.ts';
import type { WeaponSpec } from '../types.ts';
import { createMuzzleFlash } from '../viewmodel.ts';
import { addReflexOptic,addSniperOptic } from './optic-detail.ts';
import { material,meshBeveledBox,meshBox,meshCylinder,optimizeModel } from './primitives.ts';
import { addWeaponAttachments,addWeaponDetails } from './weapon-detail.ts';
export function createRifle(w:WeaponSpec,firstPerson=false,skin:SkinId='factory',equipped:UpgradeId[]=[]):T.Group {
  const root=new T.Group(),body=w.color,steel=0x161b20,tan=0x6e6c56;
  const long=(w.model??w.id)==='dmr',smg=w.id==='smg',len=long?.76:smg?.36:.57;
  // Boîtier supérieur / inférieur biseautés + puits de chargeur évasé réaliste
  meshBeveledBox(smg?.165:.136,smg?.20:.172,len,0,0,-.18,body,root,.72,.32);
  meshBox(.116,.092,len*.78,0,.066,-.21,steel,root,.78,.28);
  meshBeveledBox(smg?.145:.125,.075,.16,0,-.095,-.14,body,root,.55,.42);
  // Garde-main tactique M-LOK ajouré + tube d'emprunt de gaz visible
  meshBeveledBox(smg?.148:.104,.132,smg?.28:.38,0,0,-len*.6-.31,smg?body:tan,root,.3,.58);
  const gasTube=meshCylinder(.011,.011,smg?.22:.36,steel,root,0,.056,-len*.6-.3,8);gasTube.rotation.x=Math.PI/2;
  meshBox(.048,.075,.055,0,.032,-len-.07,steel,root,.78,.3);
  for(let i=0;i<11;i++){meshBox(.14,.021,.017,0,.119,-.03-i*.051,steel,root,.75,.3);if(i<6){meshBox(.012,.088,.024,.062,-.005,-.41-i*.054,steel,root,.75,.32);meshBox(.012,.088,.024,-.062,-.005,-.41-i*.054,steel,root,.75,.32);}}
  // Module tactique laser/lampe latéral sur le rail (PEQ) pour AR / DMR
  if(!smg){
    meshBeveledBox(.052,.042,.135,.082,.048,-.52,steel,root,.78,.28);
    const lens=meshCylinder(.014,.014,.016,tan,root,.086,.048,-.59,10);lens.rotation.x=Math.PI/2;
  }
  const barrel=meshCylinder(.024,.026,long?.5:.29,steel,root,0,0,-len-.23,14);barrel.rotation.x=Math.PI/2;
  const suppressor=meshCylinder(smg?.05:.043,smg?.05:.043,.23,steel,root,0,0,-len-.43,16);suppressor.rotation.x=Math.PI/2;suppressor.visible=!long;
  if(!long)for(let r=0;r<3;r++){const ring=meshCylinder(smg?.052:.045,smg?.052:.045,.014,body,root,0,0,-len-.35-r*.07,16);ring.rotation.x=Math.PI/2;}
  // Tube de crosse + crosse télescopique ergonomique avec appuie-joue
  const bufferTube=meshCylinder(.038,.038,.28,steel,root,0,.01,.26,12);bufferTube.rotation.x=Math.PI/2;
  meshBeveledBox(.118,.138,.2,0,-.03,.15,body,root,.5,.45);
  meshBeveledBox(.095,.12,.24,0,-.02,.35,steel,root,.55,.42);
  meshBeveledBox(.118,.045,.21,0,.065,.34,tan,root,.18,.68);
  meshBeveledBox(.122,.255,.068,0,-.025,.48,tan,root,.2,.72);
  // Chargeur courbé nervuré avec fenêtre témoin
  const magazine=new T.Group();magazine.name='magazine';magazine.position.set(0,-.21,-.14);magazine.rotation.x=-.15;root.add(magazine);
  meshBeveledBox(.086,smg?.29:.275,.138,0,0,0,steel,magazine,.55,.42);
  meshBox(.092,.028,.148,0,-.135,.006,tan,magazine,.2,.7);
  for(let i=0;i<4;i++)meshBox(.094,.014,.132,0,.09-i*.043,0,body,magazine,.5,.45);
  for(let b=0;b<3;b++)meshBox(.091,.015,.022,0,.04-b*.032,-.02,tan,magazine,.2,.7);
  const grip=meshBeveledBox(.086,.22,.098,0,-.18,.085,tan,root,.15,.78);grip.rotation.x=-.27;
  const trigger=new T.Mesh(new T.TorusGeometry(.065,.012,6,12,Math.PI),material(steel,.78,.28));trigger.rotation.z=Math.PI;trigger.position.set(0,-.16,0);trigger.rotation.y=Math.PI/2;root.add(trigger);
  const triggerBlade=meshBox(.014,.055,.022,0,-.115,.015,steel,root,.78,.28);triggerBlade.rotation.x=.32;
  if(long){
    // SR-25 REVENANT : garde-main flottant M-LOK, canon lourd, frein de bouche,
    // chargeur 20 coups et crosse ajustable. La lunette est partagée.
    for(let i=0;i<8;i++){meshBox(.112,.018,.021,0,.112,-.48-i*.048,steel,root,.7,.35);for(const side of [-1,1])meshBox(.011,.072,.026,side*.058,-.005,-.48-i*.048,steel,root,.7,.35);}
    for(const side of [-1,1])meshBox(.012,.09,.11,side*.064,-.015,-.55,tan,root,.15,.75);
    const heavyBarrel=meshCylinder(.022,.025,.52,steel,root,0,0,-1.1,16);heavyBarrel.rotation.x=Math.PI/2;
    const brake=meshCylinder(.035,.029,.12,steel,root,0,0,-1.38,16);brake.rotation.x=Math.PI/2;
    for(const y of [-.021,.021])meshBox(.04,.011,.075,0,y,-1.385,steel,root,.75,.3);
    meshBox(.115,.036,.23,0,.074,.35,tan,root,.15,.75);
    const cheek=meshBox(.11,.032,.2,0,.105,.33,tan,root,.15,.75);cheek.rotation.x=-.04;
    meshBox(.095,.02,.17,0,.125,.3,steel,root,.7,.35);
    addSniperOptic(root,.22,-.2,steel,body,.047,.069);
    for(const side of [-1,1]){const leg=meshBox(.02,.2,.02,side*.055,-.14,-.72,steel,root,.7,.35);leg.rotation.z=side*.12;leg.rotation.x=-.22;}
  }
  else {
    // Viseur réflexe partagé : boîtier, lentille traitée, point rouge et tourelles.
    addReflexOptic(root,.23,-.08,steel,.062);
  }
  if(smg){
    // Compact machined receiver, telescoping stock, fluted shroud and angled foregrip.
    meshBox(.045,.17,.29,.094,.008,-.2,steel,root);
    meshBox(.013,.055,.095,.12,.05,-.09,tan,root);
    for(const side of [-1,1]){
      meshBox(.022,.032,.3,side*.063,.032,.29,steel,root);
      meshBox(.028,.11,.12,side*.066,-.018,.38,body,root);
      for(let i=0;i<5;i++){meshBox(.016,.054,.027,side*.079,.015,-.4-i*.034,steel,root);const pin=meshCylinder(.009,.009,.012,tan,root,side*.091,-.06,-.13-i*.02,8);pin.rotation.z=Math.PI/2;}
    }
    const foregrip=meshBox(.09,.17,.08,0,-.17,-.48,body,root);foregrip.rotation.x=.28;
    meshBox(.125,.038,.15,0,-.26,-.14,tan,magazine);
    meshBox(.14,.03,.09,0,.118,-.36,tan,root);
    const ring=meshCylinder(.057,.057,.025,steel,root,0,0,-len-.43,16);ring.rotation.x=Math.PI/2;
    for(let i=0;i<6;i++)meshBox(.125,.009,.028,0,-.04,.455-i*.018,steel,root);
  }
  meshBox(.012,.05,.12,.084,.01,-.03,steel,root);
  for(const z of [-.06,-.28])for(const side of [-1,1])meshBox(.014,.018,.018,side*.078,.014,z,steel,root);
  for(let i=0;i<7;i++)meshBox(.11,.007,.024,0,-.072,-.38-i*.035,tan,root);
  meshBox(.035,.024,.035,-.086,.03,.08,steel,root);
  const chargingHandle=new T.Group();chargingHandle.name='charging-handle';chargingHandle.position.set(.1,.025,.04);root.add(chargingHandle);
  const bolt=meshCylinder(.011,.011,.09,steel,chargingHandle,0,0,0,8);bolt.rotation.z=Math.PI/2;
  for(const side of [-1,1]){for(let i=0;i<4;i++)meshBox(.006,.006,.042,side*.075,.018,-.12-i*.055,tan,root);meshBox(.016,.017,.075,side*.081,.05,-.24,steel,root);}
  root.userData.muzzle=new T.Vector3(0,0,-len-.55);
  if(firstPerson){
    const glove=0x343b34,sleeve=0x525a4a;
    const right=meshCylinder(.075,.09,.29,sleeve,root,.15,-.23,.27);right.rotation.x=-.5;meshBox(.11,.105,.13,.078,-.16,.084,glove,root);
    const support=new T.Group();support.name='support-hand';support.position.set(-.1,-.165,-.31);root.add(support);
    const left=meshCylinder(.07,.095,.4,sleeve,support,.045,-.07,.2);left.rotation.z=-.45;left.rotation.x=.82;
    meshBox(.115,.1,.16,.055,.005,-.025,glove,support);
    // Doigts réellement enroulés sous le garde-main, paume contre le rail.
    for(let i=0;i<4;i++){meshBox(.024,.048,.075,.02+i*.026,.045,-.07,glove,support);meshBox(.019,.016,.05,.02+i*.026,.072,-.062,0x535c49,support);}
    meshBox(.09,.03,.11,.055,-.06,.01,0x68745a,support);
    meshBox(.12,.032,.115,.078,-.075,.085,0x68745a,root);meshBox(.025,.025,.025,.155,-.08,.1,steel,root);
    for(let i=0;i<3;i++)meshBox(.024,.055,.03,.045+i*.026,-.155,.055,glove,root);
    root.traverse(o=>{if(o instanceof T.Mesh){o.castShadow=false;o.receiveShadow=false;o.frustumCulled=false;}});
  }
  if(w.id==='carbine'){meshBox(.18,.045,.27,0,.16,.31,tan,root);for(const side of [-1,1])for(let i=0;i<5;i++)meshBox(.012,.032,.035,side*.083,.02,-.29-i*.045,0xaaa07a,root);}
  if(w.id==='marksman'){const boltKnob=meshCylinder(.025,.025,.13,tan,root,.12,-.01,.03,10);boltKnob.rotation.z=Math.PI/2;meshBox(.12,.065,.24,0,.07,.3,tan,root);const extension=meshCylinder(.026,.026,.21,steel,root,0,0,-1.32,12);extension.rotation.x=Math.PI/2;root.userData.muzzle.z=-1.44;}
  addWeaponDetails(root,w);addWeaponAttachments(root,w,equipped);
  // Animated pieces stay separate; static steel and polymer use a high-contrast metallic/polymer palette.
  root.traverse(o=>{if(!(o instanceof T.Mesh)||!(o.material instanceof T.MeshStandardMaterial))return;const c=o.material.color.getHex();if(c===steel||c===0x181e22)o.material=material(steel,.78,.28);else if(c===body)o.material=material(body,.58,.42);else if(c===tan||c===0x73715a)o.material=material(tan,.12,.72);});
  root.traverse(o=>{if(o instanceof T.Mesh&&o.material instanceof T.MeshStandardMaterial&&!o.material.transparent)o.material=finishMaterial(o.material,o.material.metalness>=.5?'metal':'polymer');});
  root.userData.weaponId=w.id;applyWeaponSkin(root,w.color,skin);optimizeModel(root);if(firstPerson){root.traverse(o=>{if(o instanceof T.Mesh){o.castShadow=false;o.receiveShadow=false;}});const flash=createMuzzleFlash();flash.position.copy(root.userData.muzzle);root.add(flash);}return root;
}

