import * as T from 'three';
import type { SkinId } from './skin-catalog.ts';
import { SKINS } from './skin-catalog.ts';
import { surfaceMaps } from './surfaces.ts';
const maps=new Map<string,T.DataTexture>(),palettes=new Map<string,T.MeshStandardMaterial>();
export function skinMap(id:SkinId){
  const cached=maps.get(id);if(cached)return cached;
  const size=256,data=new Uint8Array(size*size*4),skin=SKINS.find(s=>s.id===id)??SKINS[0];
  const body=[1,3,5].map(offset=>parseInt(skin.body.slice(offset,offset+2),16)),accentColor=[1,3,5].map(offset=>parseInt(skin.accent.slice(offset,offset+2),16));
  for(let y=0;y<size;y++)for(let x=0;x<size;x++){
    const i=(y*size+x)*4,grain=((x*73+y*151+x*y*7)%17)-8;
    const patch=Math.sin(Math.floor(x/24)*1.4+Math.cos(Math.floor(y/20)*2))*Math.cos(Math.floor(y/18)*1.1);
    const wave=Math.sin(x*.09+Math.sin(y*.06)*2.4);
    const vein=Math.abs(Math.sin(x*.06+y*.045+Math.sin(x*.025)*3.2));
    const circuit=(id==='night'||id==='cyber')&&((y%64<3&&x%96<68)||(x%96<3&&y%64<48));
    const goldBand=id==='owl_gold'&&((x+y)%64<4||((x-y+256)%128<3));
    const magma=id==='braise'&&vein<.085;
    const weave=id==='carbon'&&(((x>>3)+(y>>3))%2===0);
    const accent=circuit||goldBand||magma||(id==='ember'&&(x+y)%94<5)||(id==='sylva'&&patch>.52)||(id==='port'&&wave>.78)||(id==='cryo'&&Math.abs(patch)>.62)||(id==='obsidian'&&(x+y*2)%112<4);
    const base=accent?accentColor:body;
    const shade=id==='arctic'||id==='cryo'?(patch>.4?.72:patch<-.3?.86:1):id==='carbon'?(weave?.84:1.06):(id==='night'||id==='cyber')&&!circuit?.74:id==='obsidian'&&!accent?.82:.95;
    for(let c=0;c<3;c++)data[i+c]=Math.min(255,Math.max(0,Math.round(base[c]*shade+grain)));data[i+3]=255;
  }
  const t=new T.DataTexture(data,size,size);t.colorSpace=T.SRGBColorSpace;t.wrapS=t.wrapT=T.RepeatWrapping;t.generateMipmaps=true;t.minFilter=T.LinearMipmapLinearFilter;t.magFilter=T.LinearFilter;t.anisotropy=8;t.needsUpdate=true;maps.set(id,t);return t;
}
export function applyWeaponSkin(root:T.Group,body:number,id:SkinId){
  const skin=SKINS.find(s=>s.id===id)??SKINS[0],steel=0x181e22,tan=0x73715a;
  root.userData.skin=skin.id;
  root.traverse(o=>{
    if(!(o instanceof T.Mesh)||!(o.material instanceof T.MeshStandardMaterial)||o.material.transparent)return;
    const original=o.material,color=original.color.getHex();if(![body,steel,tan].includes(color))return;
    const role=color===body?'body':color===tan?'accent':'steel',key=`${skin.id}:${body}:${role}:${original.metalness}`;
    let m=palettes.get(key);
    if(!m){
      m=original.clone();
      m.color.set(role==='body'?'#ffffff':role==='accent'?skin.accent:skin.id==='arctic'||skin.id==='cryo'?'#374954':'#202a30');
      m.map=role==='body'?skinMap(skin.id):surfaceMaps(role==='steel'?'metal':'polymer').color;
      m.roughness=role==='body'?(skin.id==='ember'||skin.id==='owl_gold'||skin.id==='obsidian'?.32:skin.id==='cryo'?.26:.54):role==='steel'?.38:.75;
      if(role==='body'&&(skin.id==='owl_gold'||skin.id==='obsidian'))m.metalness=Math.max(m.metalness,.55);
      if(role==='accent'&&(skin.id==='cyber'||skin.id==='braise')){m.emissive=new T.Color(skin.accent);m.emissiveIntensity=.35;}
      palettes.set(key,m);
    }
    o.material=m;
  });
}
/** Libère les textures et matériaux de skins d'armes au démontage complet. */
export function disposeSkinCaches():void{
  for(const t of maps.values())t.dispose();
  maps.clear();
  for(const m of palettes.values())m.dispose();
  palettes.clear();
}
