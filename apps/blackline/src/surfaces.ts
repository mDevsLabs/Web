import * as T from 'three';
import { generateSurface,type Finish } from './render/surface-generator.ts';

const cache=new Map<Finish,{color:T.DataTexture;roughness:T.DataTexture;normal:T.DataTexture}>();
export function surfaceMaps(kind:Finish){
  const cached=cache.get(kind);if(cached)return cached;
  const {size,color:albedo,roughness,normal}=generateSurface(kind);
  const texture=(data:Uint8Array,color=false)=>{const t=new T.DataTexture(data,size,size);t.wrapS=t.wrapT=T.RepeatWrapping;t.magFilter=T.LinearFilter;t.minFilter=T.LinearMipmapLinearFilter;t.generateMipmaps=true;t.anisotropy=2;t.colorSpace=color?T.SRGBColorSpace:T.NoColorSpace;t.needsUpdate=true;return t;};
  const result={color:texture(albedo,true),roughness:texture(roughness),normal:texture(normal)};cache.set(kind,result);return result;
}
const finishedCache=new Map<string,T.MeshStandardMaterial>();
/**
 * BL-42 : ne mute jamais un matériau partagé issu du cache `material()`.
 * Retourne un clone fini mis en cache par `(kind, couleur, metalness, roughness, side)`
 * et libéré proprement par `disposeSurfaceCaches()`.
 */
export function finishMaterial(material:T.MeshStandardMaterial,kind:Finish){
  const key=`${kind}|${material.color.getHexString()}|${material.metalness.toFixed(3)}|${material.roughness.toFixed(3)}|${material.side}|${material.transparent?1:0}`;
  const existing=finishedCache.get(key);
  if(existing)return existing;
  const clone=material.clone();
  const maps=surfaceMaps(kind);
  clone.map=maps.color;
  clone.normalMap=maps.normal;
  clone.normalScale.setScalar(kind==='metal'?.25:.4);
  clone.roughnessMap=maps.roughness;
  finishedCache.set(key,clone);
  return clone;
}
/** Libère les textures PBR de surface au démontage du jeu (0 VRAM conservée). */
export function disposeSurfaceCaches():void{
  for(const mat of finishedCache.values())mat.dispose();
  finishedCache.clear();
  for(const entry of cache.values()){entry.color.dispose();entry.roughness.dispose();entry.normal.dispose();}
  cache.clear();
}
