import * as T from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { seeded } from '../math.ts';
import type { DistrictId,Prop } from '../types.ts';
import { environmentMaps } from './environment-surfaces.ts';
import { Batch } from './primitives.ts';

/** Uniformes GPU globaux du vent léger, partagés par toute la végétation de Blackowl. */
export const WIND_UNIFORMS = {
  uWindTime: { value: 0 },
  uWindDir: { value: new T.Vector2(0.82, 0.57) },
  uWindStrength: { value: 0.55 },
};

/** Met à jour les uniformes GPU du vent léger (1 seul appel / frame, zéro coût CPU par arbre). */
export function updateWindUniforms(time: number, dirX: number, dirZ: number, strength: number): void {
  WIND_UNIFORMS.uWindTime.value = time;
  WIND_UNIFORMS.uWindDir.value.set(dirX, dirZ);
  WIND_UNIFORMS.uWindStrength.value = strength;
}

/**
 * Injecte un balancement de vent léger en vertex shader GPU sur un matériau végétal.
 * Les racines/bases restent ancrées (`heightOffset`), tandis que les cimes et feuillages
 * ondulent en vagues cohérentes selon la position monde de chaque instance.
 */
export function applyFoliageWind(
  mat: T.MeshStandardMaterial,
  swayAmp = 0.24,
  flutterAmp = 0.045,
  heightOffset = 1.2,
  heightSpan = 6.2
): T.MeshStandardMaterial {
  const key = `wind-${swayAmp.toFixed(3)}-${flutterAmp.toFixed(3)}-${heightOffset.toFixed(2)}`;
  mat.customProgramCacheKey = () => key;
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uWindTime = WIND_UNIFORMS.uWindTime;
    shader.uniforms.uWindDir = WIND_UNIFORMS.uWindDir;
    shader.uniforms.uWindStrength = WIND_UNIFORMS.uWindStrength;
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
uniform float uWindTime;
uniform vec2 uWindDir;
uniform float uWindStrength;`
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
float wHeight = clamp((position.y - ${heightOffset.toFixed(2)}) / ${heightSpan.toFixed(2)}, 0.0, 1.4);
float wBend = wHeight * wHeight;
vec3 wOrigin = vec3(0.0);
#ifdef USE_INSTANCING
wOrigin = vec3(instanceMatrix[3][0], instanceMatrix[3][1], instanceMatrix[3][2]);
#endif
float wPhase = uWindTime * 1.65 + (wOrigin.x + position.x) * 0.11 + (wOrigin.z + position.z) * 0.09;
float wGust = sin(wPhase) * 0.65 + sin(wPhase * 1.9 + 1.3) * 0.35;
float wSway = wBend * uWindStrength * ${swayAmp.toFixed(3)} * (0.45 + wGust * 0.55);
transformed.x += uWindDir.x * wSway;
transformed.z += uWindDir.y * wSway;
float wFlutter = sin(uWindTime * 4.4 + position.x * 3.7 + position.z * 3.1 + wOrigin.x * 0.4) * wHeight * uWindStrength * ${flutterAmp.toFixed(3)};
transformed.x += wFlutter;
transformed.y += wFlutter * 0.35;`
      );
  };
  return mat;
}

const palettes=new Map<string,{bark:T.MeshStandardMaterial;leaves:T.MeshStandardMaterial}>();
function palette(key:string,barkColor:number,leafColor:number,emissive=0,emissiveIntensity=0){
  let p=palettes.get(key);
  if(!p){
    const maps=environmentMaps('bark');
    const bark=new T.MeshStandardMaterial({color:barkColor,map:maps.color,normalMap:maps.normal,roughnessMap:maps.roughness,roughness:.94});
    const leaves=new T.MeshStandardMaterial({color:leafColor,roughness:.88,vertexColors:true,...(emissive?{emissive:new T.Color(emissive),emissiveIntensity}:{})});
    applyFoliageWind(bark,0.12,0.0,1.4,6.4);
    applyFoliageWind(leaves,0.28,0.055,1.1,6.0);
    p={bark,leaves};
    palettes.set(key,p);
  }
  return p;
}

export const DISTRICT_TREE_STYLE:Record<DistrictId,{bark:number;leaves:number;emissive?:number;emissiveIntensity?:number}>={
  owl:{bark:0x756957,leaves:0x718d54},
  sylva:{bark:0x625441,leaves:0x528c47},
  givremur:{bark:0x6b747c,leaves:0xcde2ed},
  braise:{bark:0x362d2a,leaves:0x8c3924,emissive:0xff4d1a,emissiveIntensity:.35},
  port_aigue:{bark:0x736857,leaves:0x64885f},
  apex_chantier:{bark:0x70675a,leaves:0x7b9059},
  foret_est:{bark:0x5b4633,leaves:0x3f823a},
  montagnes_ouest:{bark:0x4f4339,leaves:0xcce2ec},
  lac_nord:{bark:0x655746,leaves:0x4f8a4d},
  zoo_sud:{bark:0x6d583f,leaves:0x528d40},
};

function colorizePart(g: T.BufferGeometry, r: number, gCol: number, b: number, liftBias = 0.14): T.BufferGeometry {
  const pos = g.attributes.position;
  const colors = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    const py = pos.getY(i);
    const k = 1 + T.MathUtils.clamp(py * 0.12, -0.15, liftBias);
    colors[i * 3] = Math.min(1.2, r * k);
    colors[i * 3 + 1] = Math.min(1.2, gCol * k);
    colors[i * 3 + 2] = Math.min(1.2, b * k);
  }
  g.setAttribute('color', new T.BufferAttribute(colors, 3));
  return g;
}

function addOrganicCrown(
  leafParts: T.BufferGeometry[],
  cx: number,
  cy: number,
  cz: number,
  radius: number,
  flattenY: number,
  seed: number,
  sunTint = 1.0
): void {
  const crown = new T.IcosahedronGeometry(radius, 2);
  const pos = crown.attributes.position;
  const colors = new Float32Array(pos.count * 3);
  for (let n = 0; n < pos.count; n++) {
    const px = pos.getX(n);
    const py = pos.getY(n);
    const pz = pos.getZ(n);
    const lobe = 1 + Math.sin(px * 6.2 + seed) * 0.08 + Math.cos(py * 5.4 + pz * 7.1 + seed) * 0.08;
    pos.setXYZ(n, px * lobe, py * lobe * flattenY, pz * lobe);
    const canopyLift = T.MathUtils.clamp((py / Math.max(0.1, radius) + 1) * 0.5, 0, 1);
    const dapple = (Math.sin(px * 17 + pz * 19 + seed) * 0.5 + 0.5) * 0.18;
    const light = (0.56 + canopyLift * 0.34 + dapple) * sunTint;
    colors[n * 3] = Math.min(1.15, light * 0.9);
    colors[n * 3 + 1] = Math.min(1.15, light * 1.03);
    colors[n * 3 + 2] = Math.min(1.15, light * 0.76);
  }
  crown.setAttribute('color', new T.BufferAttribute(colors, 3));
  crown.computeVertexNormals();
  crown.translate(cx, cy, cz);
  leafParts.push(crown);
}

export function tree(p:Prop,b:Batch,detail:Batch,harbor:boolean,district?:DistrictId){
  const {x,z,h}=p;
  const style=district?DISTRICT_TREE_STYLE[district]:{bark:0x756957,leaves:harbor?0x758a55:0x9c965c};
  const {bark,leaves}=palette(district??String(harbor),style.bark,style.leaves,style.emissive,style.emissiveIntensity);
  const rand=seeded(Math.round((x+100)*739+(z+100)*139));
  b.cylinder(.27,h*.88,x,h*.44,z,bark);
  for(let i=0;i<7;i++){
    const angle=i*2.399,reach=.75+rand()*.9,y=h*.62+rand()*h*.30;
    const branch=new T.CylinderGeometry(.045,.11,reach*1.4,8);branch.rotateZ(-.8);branch.rotateY(-angle);branch.translate(x+Math.cos(angle)*reach*.45,y-.24,z+Math.sin(angle)*reach*.45);b.add(branch,bark);
    const parts:T.BufferGeometry[]=[];
    addOrganicCrown(parts,x+Math.cos(angle)*reach,y,z+Math.sin(angle)*reach,1.35+rand()*.4,.82,i*1.7);
    b.add(parts[0],leaves);
  }
  // Racines évasées sans modifier l'emprise de collision du tronc.
  for(let i=0;i<5;i++){const angle=i*Math.PI*2/5;detail.box(.1,.16,.62,x+Math.sin(angle)*.24,.09,z+Math.cos(angle)*.24,bark,angle);}
}

export interface TreePrototype {
  barkGeometry:T.BufferGeometry;
  leavesGeometry:T.BufferGeometry;
  barkMaterial:T.MeshStandardMaterial;
  leavesMaterial:T.MeshStandardMaterial;
}

const prototypeCache=new Map<string,TreePrototype>();

function mergeParts(parts: T.BufferGeometry[]): T.BufferGeometry {
  const normalized = parts.map((g) => {
    const out = g.index ? g.toNonIndexed() : g;
    if (out !== g) g.dispose();
    return out;
  });
  const merged = mergeGeometries(normalized, false)!;
  for (const g of normalized) g.dispose();
  return merged;
}

/**
 * Construit un prototype d'arbre feuillu haute fidélité (tronc évasé en 2 segments
 * légèrement courbé, 6 racines organiques, 9 branches primaires & secondaires fourchues,
 * 11 grappes de feuillage stratifiées) pour rendu massif via `InstancedMesh` animé au vent GPU.
 */
export function getTreePrototype(district:DistrictId,seedOffset=0):TreePrototype{
  const key=`${district}:${seedOffset}`;
  const existing=prototypeCache.get(key);
  if(existing)return existing;
  const style=DISTRICT_TREE_STYLE[district];
  const {bark,leaves}=palette(district,style.bark,style.leaves,style.emissive,style.emissiveIntensity);
  const rand=seeded(4109+district.length*311+seedOffset*977);
  const slender = seedOffset % 2 === 1;
  const h = slender ? 8.1 : 7.4;
  const barkParts:T.BufferGeometry[]=[];
  const leafParts:T.BufferGeometry[]=[];

  // Tronc inférieur évasé + segment supérieur légèrement cintré
  const lowerTrunk=new T.CylinderGeometry(.25,.38,h*.48,10);
  lowerTrunk.translate(0,h*.24,0);
  barkParts.push(lowerTrunk);
  const upperTrunk=new T.CylinderGeometry(.16,.26,h*.44,9);
  upperTrunk.rotateZ(slender ? 0.045 : -0.035);
  upperTrunk.translate(slender ? -0.08 : 0.06,h*.64,0.03);
  barkParts.push(upperTrunk);

  // 6 contreforts racinaires arrondis ancrés au sol
  for(let i=0;i<6;i++){
    const angle=i*Math.PI*2/6+(rand()-.5)*.22;
    const root=new T.CylinderGeometry(.065,.13,.76,6);
    root.rotateZ(1.08);
    root.rotateY(-angle);
    root.translate(Math.cos(angle)*.28,.16,Math.sin(angle)*.28);
    barkParts.push(root);
  }

  // 9 branches primaires + rameaux secondaires + couronnes feuillues organiques stratifiées
  const branchCount = 9;
  for(let i=0;i<branchCount;i++){
    const angle=i*2.399+seedOffset*.7;
    const reach=(slender ? 0.65 : 0.9)+rand()*.85;
    const y=h*.54+rand()*h*.34;
    const branch=new T.CylinderGeometry(.045,.115,reach*1.45,7);
    branch.rotateZ(-.82);
    branch.rotateY(-angle);
    branch.translate(Math.cos(angle)*reach*.46,y-.22,Math.sin(angle)*reach*.46);
    barkParts.push(branch);

    // Rameau secondaire fourchu
    const subAngle = angle + (i % 2 === 0 ? 0.45 : -0.45);
    const subBranch=new T.CylinderGeometry(.026,.052,reach*.78,6);
    subBranch.rotateZ(-.58);
    subBranch.rotateY(-subAngle);
    subBranch.translate(Math.cos(angle)*reach*.68+Math.cos(subAngle)*reach*.22,y+.18,Math.sin(angle)*reach*.68+Math.sin(subAngle)*reach*.22);
    barkParts.push(subBranch);

    const crownRadius = (slender ? 1.12 : 1.32) + rand() * 0.42;
    addOrganicCrown(
      leafParts,
      Math.cos(angle)*reach,
      y+0.12,
      Math.sin(angle)*reach,
      crownRadius,
      slender ? 0.9 : 0.78,
      i*2.13+seedOffset,
      0.92 + (y / h) * 0.16
    );
  }
  // Cime sommitale lumineuse + sous-couronne de volume
  addOrganicCrown(leafParts, 0, h * 0.96, 0, slender ? 1.48 : 1.72, 0.78, 91 + seedOffset, 1.08);
  addOrganicCrown(leafParts, 0.25, h * 0.78, -0.2, slender ? 1.15 : 1.35, 0.72, 137 + seedOffset, 0.96);

  const barkGeometry=mergeParts(barkParts);
  const leavesGeometry=mergeParts(leafParts);
  const proto={barkGeometry,leavesGeometry,barkMaterial:bark,leavesMaterial:leaves};
  prototypeCache.set(key,proto);
  return proto;
}

/**
 * Prototype de conifère / sapin détaillé (tronc texturé + 5 étages de ramures irrégulières).
 */
export function getPinePrototype(district:DistrictId):TreePrototype{
  const key=`pine:${district}`;
  const existing=prototypeCache.get(key);
  if(existing)return existing;
  const style=DISTRICT_TREE_STYLE[district];
  const {bark,leaves}=palette(district,style.bark,style.leaves,style.emissive,style.emissiveIntensity);
  const trunkParts: T.BufferGeometry[] = [];
  const trunk=new T.CylinderGeometry(.16,.34,4.2,9);
  trunk.translate(0,2.1,0);
  trunkParts.push(trunk);
  for(let i=0;i<5;i++){
    const a=i*Math.PI*2/5;
    const root=new T.CylinderGeometry(.05,.11,.55,6);
    root.rotateZ(1.1);root.rotateY(-a);root.translate(Math.cos(a)*.22,.12,Math.sin(a)*.22);
    trunkParts.push(root);
  }
  const barkGeometry=mergeParts(trunkParts);

  const cones:T.BufferGeometry[]=[];
  const tiers = [
    [2.3, 2.5, 2.55],
    [1.95, 2.4, 4.0],
    [1.58, 2.25, 5.4],
    [1.18, 2.05, 6.7],
    [0.72, 1.85, 7.95],
  ] as const;
  for(let tIdx=0;tIdx<tiers.length;tIdx++){
    const [r,h,y]=tiers[tIdx];
    const c=new T.ConeGeometry(r,h,11,2);
    const pos=c.attributes.position,colors=new Float32Array(pos.count*3);
    for(let i=0;i<pos.count;i++){
      const px=pos.getX(i),py=pos.getY(i),pz=pos.getZ(i);
      const ang=Math.atan2(pz,px);
      const bough=1+Math.sin(ang*6+tIdx*1.4)*.11;
      const droop=py<0?py-0.12*Math.abs(Math.sin(ang*5+tIdx)):py;
      pos.setXYZ(i,px*bough,droop,pz*bough);
      const light=.58+(py/h+.5)*.38+(tIdx/tiers.length)*.1;
      colors[i*3]=light*.82;colors[i*3+1]=light*.98;colors[i*3+2]=light*.85;
    }
    c.setAttribute('color',new T.BufferAttribute(colors,3));
    c.computeVertexNormals();
    c.translate(0,y,0);
    cones.push(c);
  }
  const leavesGeometry=mergeParts(cones);
  const proto={barkGeometry,leavesGeometry,barkMaterial:bark,leavesMaterial:leaves};
  prototypeCache.set(key,proto);
  return proto;
}

export type TreeEssence =
  | 'birch'
  | 'cypress'
  | 'willow'
  | 'oak'
  | 'beech'
  | 'snow_pine'
  | 'acacia'
  | 'palm'
  | 'fern'
  | 'reed'
  | 'maple'
  | 'giant_spruce'
  | 'berry_bush'
  | 'flowering_bush'
  | 'mossy_stump';

/**
 * Essences botaniques réalistes par biome : bouleau, cyprès, saule, chêne centenaire,
 * hêtre élancé, sapin enneigé, acacia parasol, palmier tropical, fougère et roseau.
 */
export function getEssencePrototype(district:DistrictId,essence:TreeEssence):TreePrototype{
  const key=`${essence}:${district}`;
  const existing=prototypeCache.get(key);
  if(existing)return existing;
  const style=DISTRICT_TREE_STYLE[district];
  const resolvedBark =
    essence === 'birch' ? 0xd9d4c6
    : essence === 'beech' ? 0x8f8e86
    : essence === 'snow_pine' ? 0x45382f
    : essence === 'acacia' ? 0x5c442f
    : essence === 'palm' ? 0x7b5e40
    : essence === 'maple' ? 0x5e4536
    : essence === 'giant_spruce' ? 0x3f2f24
    : essence === 'mossy_stump' ? 0x57412e
    : style.bark;
  const resolvedLeaves =
    district === 'braise' || district === 'givremur'
      ? style.leaves
      : essence === 'cypress' ? 0x2f5a3a
      : essence === 'willow' ? 0x7f9f52
      : essence === 'oak' ? 0x3b7734
      : essence === 'beech' ? 0x529446
      : essence === 'snow_pine' ? 0xdbeaf2
      : essence === 'acacia' ? 0x67833d
      : essence === 'palm' ? 0x3f8f43
      : essence === 'fern' ? 0x458e3e
      : essence === 'reed' ? 0x628c45
      : essence === 'maple' ? 0xc95a2b
      : essence === 'giant_spruce' ? 0x234d2f
      : essence === 'berry_bush' ? 0x3a6e38
      : essence === 'flowering_bush' ? 0x4a8243
      : essence === 'mossy_stump' ? 0x53873b
      : style.leaves;
  const {bark,leaves}=palette(`${essence}:${district}`,resolvedBark,resolvedLeaves,style.emissive,style.emissiveIntensity);
  const rand=seeded(7717+district.length*131+essence.length*53);
  const barkParts:T.BufferGeometry[]=[];
  const leafParts:T.BufferGeometry[]=[];
  let customLeavesMat: T.MeshStandardMaterial | undefined;
  let customBarkMat: T.MeshStandardMaterial | undefined;

  if(essence==='birch'){
    const trunk=new T.CylinderGeometry(.11,.19,7.2,8);trunk.translate(0,3.6,0);barkParts.push(trunk);
    for(let i=0;i<6;i++){
      const a=i*2.2+rand()*.4,y=3.4+i*.6,reach=.55+rand()*.5;
      const br=new T.CylinderGeometry(.02,.05,reach*1.3,5);br.rotateZ(-.95);br.rotateY(-a);br.translate(Math.cos(a)*reach*.45,y,Math.sin(a)*reach*.45);barkParts.push(br);
      addOrganicCrown(leafParts,Math.cos(a)*reach,y+.35,Math.sin(a)*reach,.72+rand()*.25,.95,i*3.7,1.02+i*.02);
    }
    addOrganicCrown(leafParts,0,7.3,0,.95,1.05,211,1.1);
  }else if(essence==='cypress'){
    const trunk=new T.CylinderGeometry(.12,.24,2.2,8);trunk.translate(0,1.1,0);barkParts.push(trunk);
    for(let i=0;i<5;i++){
      const r=.95-i*.13,y=1.9+i*1.25;
      addOrganicCrown(leafParts,(rand()-.5)*.12,y,(rand()-.5)*.12,r,1.9,17+i*5.3,.9+i*.04);
    }
  }else if(essence==='willow'){
    const trunk=new T.CylinderGeometry(.24,.42,3.6,9);trunk.rotateZ(.05);trunk.translate(0,1.8,0);barkParts.push(trunk);
    for(let i=0;i<8;i++){
      const a=i*Math.PI*2/8+rand()*.3,reach=1.5+rand()*.6;
      const br=new T.CylinderGeometry(.05,.11,reach*1.4,6);br.rotateZ(-1.0);br.rotateY(-a);br.translate(Math.cos(a)*reach*.42,3.75,Math.sin(a)*reach*.42);barkParts.push(br);
      addOrganicCrown(leafParts,Math.cos(a)*reach*1.05,3.2,Math.sin(a)*reach*1.05,1.05,1.55,61+i*2.9,.94);
    }
    addOrganicCrown(leafParts,0,4.7,0,1.9,.7,301,1.06);
  }else if(essence==='oak'){
    // Chêne majestueux : tronc massif nervuré, racines ancrées, 7 branches étalées et large houppier
    const lower=new T.CylinderGeometry(.38,.56,3.4,10);lower.translate(0,1.7,0);barkParts.push(lower);
    const upper=new T.CylinderGeometry(.24,.38,2.6,9);upper.rotateZ(.04);upper.translate(-.06,4.2,0);barkParts.push(upper);
    for(let i=0;i<6;i++){
      const a=i*Math.PI*2/6+.2;
      const root=new T.CylinderGeometry(.09,.18,1.05,6);root.rotateZ(1.12);root.rotateY(-a);root.translate(Math.cos(a)*.42,.18,Math.sin(a)*.42);barkParts.push(root);
    }
    for(let i=0;i<8;i++){
      const a=i*2.399+.3,reach=1.45+rand()*.95,by=3.9+rand()*2.1;
      const br=new T.CylinderGeometry(.07,.16,reach*1.5,7);br.rotateZ(-.88);br.rotateY(-a);br.translate(Math.cos(a)*reach*.48,by-.25,Math.sin(a)*reach*.48);barkParts.push(br);
      addOrganicCrown(leafParts,Math.cos(a)*reach,by+.4,Math.sin(a)*reach,1.55+rand()*.4,.74,80+i*4.1,.95+i*.03);
    }
    addOrganicCrown(leafParts,0,6.9,0,2.35,.68,505,1.12);
    addOrganicCrown(leafParts,-.75,7.3,.55,1.55,.72,512,1.16);
  }else if(essence==='beech'){
    // Hêtre élancé au tronc lisse argenté et couronne ovale dense
    const trunk=new T.CylinderGeometry(.17,.31,7.8,10);trunk.rotateX(.025);trunk.translate(0,3.9,0);barkParts.push(trunk);
    for(let i=0;i<4;i++){
      const a=i*Math.PI/2+.35;
      const root=new T.CylinderGeometry(.06,.12,.75,6);root.rotateZ(1.05);root.rotateY(-a);root.translate(Math.cos(a)*.26,.14,Math.sin(a)*.26);barkParts.push(root);
    }
    for(let i=0;i<7;i++){
      const a=i*2.399+1.1,reach=.9+rand()*.65,by=4.6+rand()*3.1;
      const br=new T.CylinderGeometry(.04,.09,reach*1.3,6);br.rotateZ(-.78);br.rotateY(-a);br.translate(Math.cos(a)*reach*.44,by-.2,Math.sin(a)*reach*.44);barkParts.push(br);
      addOrganicCrown(leafParts,Math.cos(a)*reach,by+.3,Math.sin(a)*reach,1.25+rand()*.3,.96,120+i*3.3,.98+i*.03);
    }
    addOrganicCrown(leafParts,0,8.5,0,1.75,1.15,610,1.14);
  }else if(essence==='snow_pine'){
    // Sapin alpin réaliste : aiguilles vert sombre sous un manteau de neige blanche
    const trunk=new T.CylinderGeometry(.14,.28,5.8,8);trunk.translate(0,2.9,0);barkParts.push(trunk);
    for(let tier=0;tier<5;tier++){
      const ty=2.1+tier*1.42,rad=2.15-tier*.34,ch=1.95-tier*.18;
      const green=new T.ConeGeometry(rad,ch,10);green.rotateY(tier*.5);green.translate(0,ty,0);
      leafParts.push(colorizePart(green,.14,.32,.21,.1));
      const snowCap=new T.ConeGeometry(rad*.86,ch*.52,10);snowCap.rotateY(tier*.5);snowCap.translate(0,ty+ch*.28,0);
      leafParts.push(colorizePart(snowCap,.95,.98,1.02,.05));
    }
    const peakSnow=new T.ConeGeometry(.55,1.2,8);peakSnow.translate(0,8.65,0);
    leafParts.push(colorizePart(peakSnow,.96,.99,1.03,.04));
  }else if(essence==='acacia'){
    // Acacia parasol de savane (tronc tortueux divisé + large ombrelle plate)
    const lower=new T.CylinderGeometry(.19,.32,2.6,8);lower.rotateZ(.08);lower.translate(-.1,1.3,0);barkParts.push(lower);
    const branches=[[-0.1,3.5,0,1.4,.42],[0.9,3.9,-.65,1.25,-.45],[-.85,3.7,.7,1.3,.38]] as const;
    for(let i=0;i<branches.length;i++){
      const [bx,by,bz,len,ang]=branches[i];
      const br=new T.CylinderGeometry(.07,.13,len*2.1,7);br.rotateZ(ang);br.rotateY(i*2.1);br.translate(bx,by-.45,bz);barkParts.push(br);
      addOrganicCrown(leafParts,bx*1.35,by+.55,bz*1.35,2.05-i*.15,.26,310+i*11,1.04);
    }
    addOrganicCrown(leafParts,0.05,4.8,0,2.75,.23,350,1.12);
  }else if(essence==='palm'){
    // Palmier courbé à tronc annelé et 8 palmes arquées retombantes
    for(let s=0;s<6;s++){
      const seg=new T.CylinderGeometry(.17-s*.015,.20-s*.015,1.05,7);
      const lean=s*.16;
      seg.rotateZ(-s*.045);seg.translate(lean,.52+s*.98,s*.04);barkParts.push(seg);
    }
    const topX=0.82,topY=6.05,topZ=0.22;
    for(let p=0;p<8;p++){
      const ang=p*Math.PI*2/8+rand()*.18;
      const frond=new T.BoxGeometry(2.35,.07,.58);
      frond.translate(1.15,0,0);frond.rotateZ(-.34);frond.rotateY(ang);frond.translate(topX,topY,topZ);
      leafParts.push(colorizePart(frond,.65,.92,.58,.15));
      const tip=new T.BoxGeometry(1.35,.055,.42);
      tip.translate(.68,0,0);tip.rotateZ(-.68);tip.translate(2.15,-.74,0);tip.rotateY(ang);tip.translate(topX,topY,topZ);
      leafParts.push(colorizePart(tip,.74,.98,.52,.12));
    }
  }else if(essence==='maple'){
    // Érable automnal : tronc élancé + houppier flamboyant rouge/ambre/cuivre
    const trunk=new T.CylinderGeometry(.20,.34,4.8,9);trunk.translate(0,2.4,0);barkParts.push(trunk);
    for(let i=0;i<6;i++){
      const a=i*2.399+.4,reach=1.15+rand()*.75,by=3.6+rand()*1.8;
      const br=new T.CylinderGeometry(.05,.11,reach*1.4,6);br.rotateZ(-.85);br.rotateY(-a);br.translate(Math.cos(a)*reach*.46,by-.2,Math.sin(a)*reach*.46);barkParts.push(br);
      const lobe=new T.IcosahedronGeometry(1.18+rand()*.32,1);
      lobe.scale(1.12,.76,1.08);lobe.translate(Math.cos(a)*reach,by+.45,Math.sin(a)*reach);
      const warmR=.92+rand()*.14,warmG=.42+(i%3)*.18,warmB=.16+rand()*.08;
      leafParts.push(colorizePart(lobe,warmR,warmG,warmB,.16));
    }
    const crown=new T.IcosahedronGeometry(1.85,1);crown.scale(1.12,.78,1.1);crown.translate(0,6.2,0);
    leafParts.push(colorizePart(crown,.96,.55,.18,.18));
  }else if(essence==='giant_spruce'){
    // Épicéa géant forestier : haut tronc conique + 6 couronnes vert profond étagées
    const trunk=new T.CylinderGeometry(.18,.42,9.4,9);trunk.translate(0,4.7,0);barkParts.push(trunk);
    for(let tier=0;tier<6;tier++){
      const ty=2.2+tier*1.55,rad=2.55-tier*.36,ch=2.15-tier*.16;
      const cone=new T.ConeGeometry(rad,ch,10);cone.rotateY(tier*.65);cone.translate(0,ty,0);
      leafParts.push(colorizePart(cone,.22+tier*.03,.58+tier*.04,.30+tier*.02,.14));
    }
    const spire=new T.ConeGeometry(.58,1.65,8);spire.translate(0,11.2,0);
    leafParts.push(colorizePart(spire,.28,.66,.34,.12));
  }else if(essence==='berry_bush'){
    // Buisson dense de sous-bois parsemé de baies rouges & myrtilles
    const stem=new T.CylinderGeometry(.06,.11,.28,6);stem.translate(0,.14,0);barkParts.push(stem);
    for(let i=0;i<5;i++){
      const a=i*1.26+rand()*.3,r=.32+rand()*.24,rad=.52+rand()*.22;
      const tuft=new T.IcosahedronGeometry(rad,1);tuft.scale(1.15,.82,1.1);
      tuft.translate(Math.cos(a)*r,.46+rand()*.22,Math.sin(a)*r);
      leafParts.push(colorizePart(tuft,.34,.72,.32,.14));
    }
    for(let b=0;b<10;b++){
      const a=b*2.399,rad=.42+rand()*.42,by=.42+rand()*.48;
      const berry=new T.SphereGeometry(.075,6,5);berry.translate(Math.cos(a)*rad,by,Math.sin(a)*rad);
      leafParts.push(colorizePart(berry,b%3===0?.24:.96,b%3===0?.34:.2,b%3===0?.85:.24,.08));
    }
    customLeavesMat = applyFoliageWind(new T.MeshStandardMaterial({color:0xffffff,roughness:.84,vertexColors:true}),0.14,0.035,0.08,1.2);
  }else if(essence==='flowering_bush'){
    // Massif fleuri forestier (feuillage tendre + fleurs blanches, or et lavande)
    const stem=new T.CylinderGeometry(.06,.1,.24,6);stem.translate(0,.12,0);barkParts.push(stem);
    for(let i=0;i<4;i++){
      const a=i*1.57+rand()*.35,r=.3+rand()*.2;
      const tuft=new T.IcosahedronGeometry(.54+rand()*.16,1);tuft.scale(1.2,.75,1.15);
      tuft.translate(Math.cos(a)*r,.42+rand()*.18,Math.sin(a)*r);
      leafParts.push(colorizePart(tuft,.42,.82,.40,.14));
    }
    const paletteF:readonly [number,number,number][]=[[0.98,0.95,0.88],[0.96,0.78,0.28],[0.76,0.62,0.96],[0.95,0.52,0.68]];
    for(let f=0;f<9;f++){
      const a=f*2.399+.5,rad=.35+rand()*.46,fy=.48+rand()*.38;
      const [fr,fg,fb]=paletteF[f%paletteF.length];
      const fl=new T.SphereGeometry(.095,6,5);fl.scale(1.2,.65,1.2);fl.translate(Math.cos(a)*rad,fy,Math.sin(a)*rad);
      leafParts.push(colorizePart(fl,fr,fg,fb,.06));
    }
    customLeavesMat = applyFoliageWind(new T.MeshStandardMaterial({color:0xffffff,roughness:.82,vertexColors:true}),0.15,0.038,0.08,1.2);
  }else if(essence==='mossy_stump'){
    // Souche d'arbre coupée avec racines, tapis de mousse et champignons des bois
    const stump=new T.CylinderGeometry(.42,.56,.78,9);stump.translate(0,.39,0);barkParts.push(stump);
    for(let i=0;i<4;i++){
      const a=i*Math.PI/2+.4;
      const rt=new T.CylinderGeometry(.08,.15,.62,6);rt.rotateZ(1.18);rt.rotateY(-a);rt.translate(Math.cos(a)*.44,.14,Math.sin(a)*.44);barkParts.push(rt);
    }
    const moss=new T.CylinderGeometry(.44,.46,.08,9);moss.translate(0,.78,0);
    leafParts.push(colorizePart(moss,.38,.74,.3,.12));
    for(let m=0;m<3;m++){
      const a=m*2.1+.6,mx=Math.cos(a)*.36,mz=Math.sin(a)*.36;
      const cap=new T.ConeGeometry(.11,.1,7);cap.translate(mx,.22+m*.04,mz);
      leafParts.push(colorizePart(cap,m===0?.92:.94,m===0?.24:.85,m===0?.2:.68,.08));
    }
    customLeavesMat = new T.MeshStandardMaterial({color:0xffffff,roughness:.88,vertexColors:true});
  }else if(essence==='fern'){
    // Fougère de sous-bois (10 frondes rayonnantes, vent doux à ras du sol)
    const stub=new T.CylinderGeometry(.05,.07,.14,5);stub.translate(0,.07,0);barkParts.push(stub);
    for(let f=0;f<9;f++){
      const ang=f*Math.PI*2/9+rand()*.22,pitch=.38+(f%3)*.18,len=.85+(f%2)*.28;
      const blade=new T.BoxGeometry(len,.032,.26);
      blade.translate(len*.52,0,0);blade.rotateZ(pitch);blade.rotateY(ang);blade.translate(0,.12,0);
      leafParts.push(colorizePart(blade,.52+(f%3)*.08,.92,.44,.18));
    }
    customBarkMat = applyFoliageWind(new T.MeshStandardMaterial({color:0x4a3a26,roughness:.95}),0.05,0,0.05,1.2);
    customLeavesMat = applyFoliageWind(new T.MeshStandardMaterial({color:resolvedLeaves,roughness:.82,vertexColors:true,side:T.DoubleSide}),0.16,0.04,0.06,1.1);
  }else{
    // Roseaux & massettes des berges
    const base=new T.CylinderGeometry(.12,.16,.12,6);base.translate(0,.06,0);barkParts.push(base);
    for(let r=0;r<10;r++){
      const a=r*Math.PI*2/10+rand()*.3,rad=.06+rand()*.18,hReed=1.1+rand()*.85;
      const stalk=new T.CylinderGeometry(.016,.028,hReed,5);
      stalk.rotateZ((rand()-.5)*.14);stalk.rotateX((rand()-.5)*.14);
      stalk.translate(Math.cos(a)*rad,hReed*.5,Math.sin(a)*rad);
      leafParts.push(colorizePart(stalk,.58,.86,.42,.15));
      if(r%3===0){
        const head=new T.CylinderGeometry(.045,.045,.28,6);
        head.translate(Math.cos(a)*rad,hReed*.82,Math.sin(a)*rad);
        leafParts.push(colorizePart(head,.45,.25,.12,.02));
      }
    }
    customBarkMat = applyFoliageWind(new T.MeshStandardMaterial({color:0x4b5c34,roughness:.92}),0.06,0,0.05,1.2);
    customLeavesMat = applyFoliageWind(new T.MeshStandardMaterial({color:0x7aa34f,roughness:.78,vertexColors:true}),0.22,0.05,0.08,1.7);
  }

  const proto={
    barkGeometry:mergeParts(barkParts),
    leavesGeometry:mergeParts(leafParts),
    barkMaterial:customBarkMat??bark,
    leavesMaterial:customLeavesMat??leaves,
  };
  prototypeCache.set(key,proto);
  return proto;
}

export interface GrassTuftPrototype {
  geometry: T.BufferGeometry;
  material: T.MeshStandardMaterial;
}

let cachedGrassProto: GrassTuftPrototype | null = null;

/**
 * Touffe d'herbes hautes & fleurs sauvages instanciée avec vent GPU pour tapisser
 * la Forêt Est, les clairières et le Bio-Zoo en 1 seul draw call par chunk.
 */
export function getGrassTuftPrototype(): GrassTuftPrototype {
  if (cachedGrassProto) return cachedGrassProto;
  const parts: T.BufferGeometry[] = [];
  const rand = seeded(9187);
  const blades = 7;
  for (let i = 0; i < blades; i++) {
    const a = (i / blades) * Math.PI * 2 + rand() * 0.4;
    const ox = (rand() - 0.5) * 0.42;
    const oz = (rand() - 0.5) * 0.42;
    const bh = 0.36 + rand() * 0.34;
    const g = new T.BoxGeometry(0.055, bh, 0.018);
    g.rotateZ((rand() - 0.5) * 0.28);
    g.rotateY(a);
    g.translate(ox, bh * 0.5, oz);
    // Dégradé sombre à la racine → lumineux en pointe
    const pos = g.attributes.position;
    const col = new Float32Array(pos.count * 3);
    for (let k = 0; k < pos.count; k++) {
      const t = T.MathUtils.clamp(pos.getY(k) / 0.7, 0, 1);
      const isFlower = i === 0 && t > 0.72;
      col[k * 3] = isFlower ? 1.15 : 0.38 + t * 0.48;
      col[k * 3 + 1] = isFlower ? 1.05 : 0.56 + t * 0.55;
      col[k * 3 + 2] = isFlower ? 0.55 : 0.28 + t * 0.22;
    }
    g.setAttribute('color', new T.BufferAttribute(col, 3));
    parts.push(g);
  }
  const geometry = mergeParts(parts);
  const material = applyFoliageWind(
    new T.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.86,
      metalness: 0.0,
      vertexColors: true,
      side: T.DoubleSide,
    }),
    0.2,
    0.05,
    0.04,
    0.72
  );
  cachedGrassProto = { geometry, material };
  return cachedGrassProto;
}

/**
 * Prototype de buisson / arbuste dense (5 touffes feuillues organiques + rameaux boisés).
 */
export function getBushPrototype(district:DistrictId):TreePrototype{
  const key=`bush:${district}`;
  const existing=prototypeCache.get(key);
  if(existing)return existing;
  const style=DISTRICT_TREE_STYLE[district];
  const {bark,leaves}=palette(district,style.bark,style.leaves,style.emissive,style.emissiveIntensity);
  const stems: T.BufferGeometry[] = [];
  for (const [ox, oz, rz] of [[0, 0, 0], [-0.18, 0.12, 0.25], [0.16, -0.14, -0.22]] as const) {
    const stem = new T.CylinderGeometry(0.06, 0.11, 0.48, 6);
    stem.rotateZ(rz);
    stem.translate(ox, 0.24, oz);
    stems.push(stem);
  }
  const barkGeometry=mergeParts(stems);

  const puffs:T.BufferGeometry[]=[];
  const clusterSpecs = [
    [0, 0.68, 0, 0.78],
    [-0.54, 0.52, 0.34, 0.62],
    [0.52, 0.56, -0.28, 0.64],
    [0.26, 0.46, 0.48, 0.52],
    [-0.3, 0.5, -0.44, 0.54],
  ] as const;
  for (let i = 0; i < clusterSpecs.length; i++) {
    const [ox, oy, oz, r] = clusterSpecs[i];
    addOrganicCrown(puffs, ox, oy, oz, r, 0.86, 40 + i * 3.1, 0.96 + (i === 0 ? 0.08 : 0));
  }
  const leavesGeometry=mergeParts(puffs);
  const proto={barkGeometry,leavesGeometry,barkMaterial:bark,leavesMaterial:leaves};
  prototypeCache.set(key,proto);
  return proto;
}

/**
 * Libère les caches de prototypes végétaux (géométries + matériaux) et vide les
 * maps. Appelé au démontage du renderer BlackWorld : sans cela, la mémoire GPU
 * des arbres, essences, buissons et touffes d'herbe survit à la destruction de
 * la scène (fuite de VRAM résiduelle d'une session à l'autre).
 *
 * Les matériaux d'écorce/feuillage proviennent du cache `palettes` et sont
 * partagés par plusieurs prototypes : `dispose()` est idempotent dans three.js,
 * un double appel est donc sans effet.
 */
export function disposeVegetationCaches(): void {
  for (const proto of prototypeCache.values()) {
    proto.barkGeometry.dispose();
    proto.leavesGeometry.dispose();
    proto.barkMaterial.dispose();
    proto.leavesMaterial.dispose();
  }
  prototypeCache.clear();
  for (const p of palettes.values()) {
    p.bark.dispose();
    p.leaves.dispose();
  }
  palettes.clear();
  if (cachedGrassProto) {
    cachedGrassProto.geometry.dispose();
    cachedGrassProto.material.dispose();
    cachedGrassProto = null;
  }
}
