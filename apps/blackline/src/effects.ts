import * as T from 'three';
import { effectColor } from '../lib/game/shop-catalog.js';
import * as effect_update from './render/effect-update.ts';
import type { Quality,Vec3 } from './types.ts';
import { createMuzzleFlash,setMuzzleColor } from './viewmodel.ts';

type Particle={life:number;max:number;x:number;y:number;z:number;vx:number;vy:number;vz:number;size:number;gravity:number;};
type Smoke=Particle&{color:T.Color};
type Shell=Particle&{rotation:number;spin:number};
type Tracer={width?:number;mesh:T.Mesh;age:number;fresh:boolean;from:Vec3;to:Vec3};
const empty=():Particle=>({life:0,max:1,x:0,y:0,z:0,vx:0,vy:0,vz:0,size:0,gravity:0});
const up=new T.Vector3(0,1,0),forward=new T.Vector3(0,0,1);

export type ImpactMaterialKind =
  | 'stone'
  | 'snow'
  | 'metal'
  | 'wood'
  | 'water'
  | 'glass'
  | 'ceramic'
  | 'terracotta'
  | 'plastic'
  | 'foliage';

type MaterialProfile = { count: number; hex: number; speed: number; heavyCount: number; puffCount: number; puffHex: number; puffSize: number };
const MATERIAL_PROFILES: Record<ImpactMaterialKind, MaterialProfile> = {
  stone: { count: 8, hex: 0xb3aa8e, speed: 2.7, heavyCount: 4, puffCount: 5, puffHex: 0x9b9b8d, puffSize: 0.42 },
  snow: { count: 10, hex: 0xdff4ff, speed: 3.1, heavyCount: 0, puffCount: 4, puffHex: 0xeaf6ff, puffSize: 0.42 },
  metal: { count: 14, hex: 0xffd694, speed: 5.2, heavyCount: 3, puffCount: 2, puffHex: 0xb1b6a6, puffSize: 0.19 },
  wood: { count: 9, hex: 0x9a754f, speed: 3.0, heavyCount: 5, puffCount: 4, puffHex: 0xa89b87, puffSize: 0.36 },
  water: { count: 12, hex: 0x8cd8f2, speed: 4.3, heavyCount: 0, puffCount: 4, puffHex: 0xcce9f5, puffSize: 0.42 },
  glass: { count: 18, hex: 0xc8f0ff, speed: 5.6, heavyCount: 7, puffCount: 2, puffHex: 0xe6f8ff, puffSize: 0.24 },
  ceramic: { count: 16, hex: 0xf4f2eb, speed: 4.9, heavyCount: 7, puffCount: 2, puffHex: 0xedeae2, puffSize: 0.26 },
  terracotta: { count: 14, hex: 0xc76942, speed: 4.4, heavyCount: 6, puffCount: 3, puffHex: 0xba7c5d, puffSize: 0.3 },
  plastic: { count: 12, hex: 0xd98026, speed: 4.6, heavyCount: 4, puffCount: 2, puffHex: 0x9e9a92, puffSize: 0.24 },
  foliage: { count: 14, hex: 0x5ca34b, speed: 3.8, heavyCount: 3, puffCount: 3, puffHex: 0x728a62, puffSize: 0.45 },
};

const MAX_VILLA_SHARDS = 64;

export class Effects {
  root=new T.Group();particles:Particle[]=[];pool:T.InstancedMesh;cursor=0;tracers:Tracer[]=[];tracerCursor=0;
  smoke:Smoke[]=[];smokeCursor=0;smokeCloud:T.Points<T.BufferGeometry,T.ShaderMaterial>;
  shells:Shell[]=[];shellCursor=0;shellPool:T.InstancedMesh;
  marks:{mesh:T.Mesh;life:number}[]=[];markCursor=0;muzzles:{root:T.Group;life:number}[]=[];muzzleCursor=0;
  waves:{mesh:T.Mesh<T.RingGeometry,T.MeshBasicMaterial>;age:number;speed?:number;peak?:number}[]=[];waveCursor=0;
  scorches:{mesh:T.Mesh<T.PlaneGeometry,T.ShaderMaterial>;life:number}[]=[];scorchCursor=0;
  villaShards:{mesh:T.Mesh<T.BufferGeometry,T.MeshStandardMaterial>;active:boolean}[]=[];villaShardCursor=0;
  flash:T.PointLight;dummy=new T.Object3D();quality:Quality='balanced';color=new T.Color();direction=new T.Vector3();
  constructor(scene:T.Scene,capacity=240){
    this.pool=new T.InstancedMesh(new T.OctahedronGeometry(1,0),new T.MeshBasicMaterial({color:0xffffff}),capacity);
    this.pool.instanceMatrix.setUsage(T.DynamicDrawUsage);this.pool.frustumCulled=false;
    this.dummy.scale.setScalar(0);this.dummy.updateMatrix();
    for(let i=0;i<capacity;i++){this.particles.push(empty());this.pool.setMatrixAt(i,this.dummy.matrix);this.pool.setColorAt(i,this.color.setHex(0xffcd72));}this.root.add(this.pool);
    const geom=new T.CylinderGeometry(.011,.011,1,4),mat=new T.MeshBasicMaterial({color:0xffd9a2,transparent:true,opacity:.8,depthWrite:false,blending:T.AdditiveBlending});
    for(let i=0;i<(capacity<240?24:48);i++){const mesh=new T.Mesh(geom,mat.clone());mesh.visible=false;this.root.add(mesh);this.tracers.push({mesh,age:1,fresh:false,from:{x:0,y:0,z:0},to:{x:0,y:0,z:0}});}
    const count=capacity<240?48:96,geometry=new T.BufferGeometry();
    for(const [name,itemSize]of [['position',3],['aTint',3],['aSize',1],['aAlpha',1]] as const)geometry.setAttribute(name,new T.BufferAttribute(new Float32Array(count*itemSize),itemSize).setUsage(T.DynamicDrawUsage));
    const smokeMaterial=new T.ShaderMaterial({transparent:true,depthWrite:false,uniforms:{pointScale:{value:500},time:{value:0}},
      vertexShader:'attribute vec3 aTint;attribute float aSize;attribute float aAlpha;uniform float pointScale;varying vec3 tint;varying float alpha;void main(){tint=aTint;alpha=aAlpha;vec4 view=modelViewMatrix*vec4(position,1.);gl_PointSize=min(90.,aSize*pointScale/max(.1,-view.z));gl_Position=projectionMatrix*view;}',
      fragmentShader:'uniform float time;varying vec3 tint;varying float alpha;void main(){vec2 p=gl_PointCoord*2.-1.;float r=length(p);float wisps=.83+.17*sin(p.x*12.+time)*sin(p.y*15.-time);float a=(1.-smoothstep(.1,1.,r))*alpha*wisps;if(a<.005)discard;gl_FragColor=vec4(tint,a);\n#include <tonemapping_fragment>\n#include <colorspace_fragment>}',
    });this.smokeCloud=new T.Points(geometry,smokeMaterial);this.smokeCloud.frustumCulled=false;this.root.add(this.smokeCloud);
    for(let i=0;i<count;i++)this.smoke.push({...empty(),color:new T.Color(0x8f978e)});
    const shellCount=capacity<240?14:28;this.shellPool=new T.InstancedMesh(new T.CylinderGeometry(.012,.012,.055,6),new T.MeshStandardMaterial({color:0xb39959,metalness:.78,roughness:.34}),shellCount);this.shellPool.frustumCulled=false;this.shellPool.instanceMatrix.setUsage(T.DynamicDrawUsage);this.root.add(this.shellPool);
    for(let i=0;i<shellCount;i++){this.shells.push({...empty(),rotation:0,spin:0});this.shellPool.setMatrixAt(i,this.dummy.matrix);}
    const markMat=new T.ShaderMaterial({transparent:true,depthWrite:false,polygonOffset:true,polygonOffsetFactor:-1,polygonOffsetUnits:-2,
      vertexShader:'varying vec2 vUv;void main(){vUv=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
      fragmentShader:'varying vec2 vUv;void main(){vec2 p=vUv*2.-1.;float r=length(p);float chips=.85+.15*sin(atan(p.y,p.x)*9.);float a=1.-smoothstep(.35,.95,r/chips);gl_FragColor=vec4(mix(vec3(.035,.04,.033),vec3(.17,.15,.11),smoothstep(.1,.65,r)),a*.82);\n#include <colorspace_fragment>}',
    });const markGeometry=new T.PlaneGeometry(.2,.2);
    for(let i=0;i<(capacity<240?20:48);i++){const mesh=new T.Mesh(markGeometry,markMat);mesh.visible=false;this.root.add(mesh);this.marks.push({mesh,life:0});}
    for(let i=0;i<(capacity<240?4:8);i++){const root=createMuzzleFlash();this.root.add(root);this.muzzles.push({root,life:0});}
    const waveGeometry=new T.RingGeometry(.78,1,40);for(let i=0;i<4;i++){const mesh=new T.Mesh(waveGeometry,new T.MeshBasicMaterial({color:0xddd3b2,transparent:true,opacity:0,depthWrite:false,side:T.DoubleSide}));mesh.rotation.x=-Math.PI/2;mesh.visible=false;this.root.add(mesh);this.waves.push({mesh,age:1});}
    const scorchGeometry=new T.PlaneGeometry(1,1);
    for(let i=0;i<4;i++){
      const material=new T.ShaderMaterial({transparent:true,depthWrite:false,polygonOffset:true,polygonOffsetFactor:-2,polygonOffsetUnits:-3,uniforms:{opacity:{value:0}},
        vertexShader:'varying vec2 vUv;void main(){vUv=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
        fragmentShader:'uniform float opacity;varying vec2 vUv;void main(){vec2 p=vUv*2.-1.;float r=length(p);float grain=.82+.18*sin(atan(p.y,p.x)*13.+r*17.);float a=(1.-smoothstep(.25,.98,r/grain))*opacity;vec3 color=mix(vec3(.035,.031,.025),vec3(.15,.105,.07),smoothstep(.15,.8,r));gl_FragColor=vec4(color,a);\n#include <colorspace_fragment>}',
      });
      const mesh=new T.Mesh(scorchGeometry,material);mesh.rotation.x=-Math.PI/2;mesh.position.y=.012;mesh.visible=false;this.root.add(mesh);this.scorches.push({mesh,life:0});
    }
    // Pool persistant de tessons au sol pour la vaisselle & les vitres de la Villa (vidé sur Réparer la Villa)
    const shardGeo=new T.ConeGeometry(.045,.018,3);
    shardGeo.rotateX(Math.PI/2);
    const shardBaseMat=new T.MeshStandardMaterial({color:0xf2efe8,roughness:.22,metalness:.12});
    for(let i=0;i<MAX_VILLA_SHARDS;i++){
      const mesh=new T.Mesh(shardGeo,shardBaseMat.clone());
      mesh.visible=false;
      mesh.receiveShadow=true;
      this.root.add(mesh);
      this.villaShards.push({mesh,active:false});
    }
    // BL-43 : désactive la lumière flash tant que son intensité est nulle (évite l'évaluation par fragment).
    this.flash=new T.PointLight(0xffb753,0,9,2);this.flash.visible=false;this.root.add(this.flash);scene.add(this.root);
  }
  setQuality(quality:Quality){this.quality=quality;}
  setResolution(height:number){this.smokeCloud.material.uniforms.pointScale.value=height*.72;}
  emit(pos:Vec3,count:number,color:number,force:number,gravity=9,size=.03,life=.5){
    count=Math.ceil(count*(this.quality==='performance'?.55:1));this.color.setHex(color);
    for(let i=0;i<count;i++){const id=this.cursor++%this.particles.length,p=this.particles[id];const max=life*(.5+Math.random()*.7);Object.assign(p,{life:max,max,x:pos.x,y:pos.y,z:pos.z,vx:(Math.random()-.5)*force,vy:Math.random()*force*.65,vz:(Math.random()-.5)*force,size:size*(.5+Math.random()),gravity});this.pool.setColorAt(id,this.color);}
    if(this.pool.instanceColor)this.pool.instanceColor.needsUpdate=true;
  }
  puff(pos:Vec3,count=3,size=.32,life=.75,color=0x9da89e){
    count=this.quality==='performance'?Math.min(2,count):count;
    for(let i=0;i<count;i++){const p=this.smoke[this.smokeCursor++%this.smoke.length],max=life*(.7+Math.random()*.6);Object.assign(p,{life:max,max,x:pos.x,y:pos.y,z:pos.z,vx:(Math.random()-.5)*.65,vy:.25+Math.random()*.4,vz:(Math.random()-.5)*.65,size:size*(.6+Math.random()),gravity:-.15});p.color.setHex(color);}
  }
  impact(pos:Vec3,body=false,normal?:Vec3,metal=false,materialKind:ImpactMaterialKind='stone'){
    const resolved:ImpactMaterialKind=metal&&materialKind==='stone'?'metal':materialKind;
    const prof=MATERIAL_PROFILES[resolved];
    const count=body?5:prof.count;
    const hex=body?0x9a8875:prof.hex;
    const speed=body?1.2:prof.speed;
    this.emit(pos,count,hex,speed,9,body?.022:resolved==='water'||resolved==='glass'?.03:.025,.45);
    if(!body&&prof.heavyCount>0)this.emit(pos,prof.heavyCount,hex,speed*.82,17,.04,.65);
    if(!body){
      this.puff(pos,prof.puffCount,prof.puffSize,.8,prof.puffHex);
      if(normal&&resolved!=='glass'&&resolved!=='water'){
        const mark=this.marks[this.markCursor++%this.marks.length];
        mark.life=14;mark.mesh.position.set(pos.x+normal.x*.012,pos.y+normal.y*.012,pos.z+normal.z*.012);
        mark.mesh.quaternion.setFromUnitVectors(forward,this.direction.set(normal.x,normal.y,normal.z));
        mark.mesh.scale.setScalar(.6+Math.random()*.6);mark.mesh.visible=true;
      }
    }
  }
  /** Gerbe directionnelle de tessons ou d'éclats le long du vecteur d'impact. */
  shatterBurst(pos:Vec3,dir:Vec3,kind:'glass'|'ceramic'|'terracotta'|'wood'|'plastic'='glass'){
    const prof=MATERIAL_PROFILES[kind];
    this.color.setHex(prof.hex);
    const total=Math.ceil(16*(this.quality==='performance'?.55:1));
    for(let i=0;i<total;i++){
      const id=this.cursor++%this.particles.length,p=this.particles[id];
      const max=.65+Math.random()*.55;
      const forwardPush=1.8+Math.random()*3.4;
      Object.assign(p,{
        life:max,max,x:pos.x,y:pos.y,z:pos.z,
        vx:dir.x*forwardPush+(Math.random()-.5)*4.2,
        vy:.9+Math.random()*2.8,
        vz:dir.z*forwardPush+(Math.random()-.5)*4.2,
        size:.024+Math.random()*.032,
        gravity:15,
      });
      this.pool.setColorAt(id,this.color);
    }
    if(this.pool.instanceColor)this.pool.instanceColor.needsUpdate=true;
    this.puff(pos,prof.puffCount,prof.puffSize,.7,prof.puffHex);
  }
  /** Dépose des tessons persistants au sol de la Villa (conservés jusqu'au rangement/réparation). */
  addVillaFloorShards(pos:Vec3,kind:'glass'|'ceramic'|'terracotta'='ceramic',count=5){
    const tint=kind==='glass'?0xbce8fa:kind==='terracotta'?0xc76942:0xf3f0e8;
    for(let i=0;i<count;i++){
      const slot=this.villaShards[this.villaShardCursor++%this.villaShards.length];
      slot.active=true;
      slot.mesh.material.color.setHex(tint);
      slot.mesh.material.transparent=kind==='glass';
      slot.mesh.material.opacity=kind==='glass'?.68:1;
      slot.mesh.material.roughness=kind==='glass'?.1:.32;
      const a=Math.random()*Math.PI*2,r=.06+Math.random()*.48;
      slot.mesh.position.set(pos.x+Math.cos(a)*r,Math.max(.09,pos.y-.02)+.012,pos.z+Math.sin(a)*r);
      slot.mesh.rotation.set(0,Math.random()*Math.PI*2,0);
      slot.mesh.scale.set(.7+Math.random()*.9,1,.7+Math.random()*.9);
      slot.mesh.visible=true;
    }
  }
  clearVillaShards(){
    for(const s of this.villaShards){s.active=false;s.mesh.visible=false;}
  }
  eject(pos:Vec3,side:Vec3){const shell=this.shells[this.shellCursor++%this.shells.length];Object.assign(shell,{life:1.65,max:1.65,x:pos.x,y:pos.y,z:pos.z,vx:side.x*(1.5+Math.random()),vy:1.1+Math.random()*.7,vz:side.z*(1.5+Math.random()),size:1,gravity:9,rotation:Math.random()*5,spin:8+Math.random()*8});}
  /**
   * Explosion étagée : flash, boule de feu, poussière, éclats, fumée, onde
   * de choc et trace au sol. Les compteurs restent dans les pools existants.
   */
  explosion(pos:Vec3){
    this.emit(pos,42,0xfff3d4,18,3,.07,.2);
    this.emit(pos,78,0xffb251,15,10,.075,.8);
    this.emit(pos,34,0xff7a2b,11,9,.11,1.2);
    this.emit(pos,24,0x6a6555,8,9,.045,1.1);
    this.emit(pos,30,0x2f2c27,13,18,.045,1.35);
    this.puff(pos,18,1.6,2.2,0x666d63);
    this.puff({x:pos.x,y:pos.y+1.2,z:pos.z},10,2.2,3.2,0x3a3d38);
    this.puff({x:pos.x,y:Math.max(.1,pos.y-.35),z:pos.z},14,2.6,1.8,0xb0a58c);
    const wave=this.waves[this.waveCursor++%this.waves.length];wave.age=0;wave.speed=12;wave.peak=.34;wave.mesh.position.set(pos.x,Math.max(.065,pos.y-.25),pos.z);wave.mesh.material.color.setHex(0xe0b778);wave.mesh.scale.setScalar(.2);wave.mesh.material.opacity=.34;wave.mesh.visible=true;
    const dust=this.waves[this.waveCursor++%this.waves.length];dust.age=0;dust.speed=5.2;dust.peak=.2;dust.mesh.position.set(pos.x,Math.max(.04,pos.y-.42),pos.z);dust.mesh.material.color.setHex(0x9c9078);dust.mesh.scale.setScalar(.2);dust.mesh.material.opacity=.2;dust.mesh.visible=true;
    this.scorch(pos);
    this.flash.position.set(pos.x,pos.y+.4,pos.z);this.flash.intensity=26;this.flash.visible=true;
  }
  /** Trace de brûlure persistante sur le sol, effacée progressivement. */
  scorch(pos:Vec3){
    if(pos.y>1.8)return;
    const scorch=this.scorches[this.scorchCursor++%this.scorches.length];
    scorch.life=24;scorch.mesh.position.set(pos.x,Math.max(.008,pos.y-.06),pos.z);
    scorch.mesh.rotation.x=-Math.PI/2;scorch.mesh.rotation.z=Math.random()*Math.PI;scorch.mesh.scale.setScalar(3.4+Math.random()*1.8);
    scorch.mesh.material.uniforms.opacity.value=.55;scorch.mesh.visible=true;
  }
  /** Explosion de véhicule : boule de feu dense, fumée noire persistante et projection d'éclats. */
  vehicleExplosion(pos:Vec3){
    this.emit(pos,85,0xff8b2b,17,9,.095,1.05);
    this.emit(pos,38,0x2c2926,13,11,.085,1.45);
    this.emit(pos,22,0xffd76a,19,8,.055,.75);
    this.puff(pos,16,2.4,3.4,0x22201e);
    this.puff({x:pos.x,y:pos.y+1.2,z:pos.z},10,1.9,2.1,0xd46a24);
    const wave=this.waves[this.waveCursor++%this.waves.length];
    wave.age=0;wave.mesh.position.set(pos.x,Math.max(.08,pos.y-.2),pos.z);
    wave.mesh.material.color.setHex(0xff9c42);wave.mesh.scale.setScalar(.35);
    wave.mesh.material.opacity=.46;wave.mesh.visible=true;
    this.flash.position.set(pos.x,pos.y+1.0,pos.z);this.flash.intensity=34;this.flash.visible=true;
  }
  /** Explosion aérienne grand format (avions / hélicoptères), lisible à > 200 m d'altitude. */
  aircraftExplosion(pos:Vec3){
    this.emit(pos,95,0xff7a1f,28,7,.28,1.6);
    this.emit(pos,45,0xffda6b,22,5,.22,1.1);
    this.emit(pos,36,0x242220,24,10,.24,2.2);
    this.puff(pos,22,5.8,4.6,0x1e1d1c);
    this.puff({x:pos.x,y:pos.y+2.5,z:pos.z},14,4.2,2.8,0xe66e22);
    const wave=this.waves[this.waveCursor++%this.waves.length];
    wave.age=0;wave.mesh.position.set(pos.x,pos.y,pos.z);
    wave.mesh.material.color.setHex(0xffb55a);wave.mesh.scale.setScalar(2.2);
    wave.mesh.material.opacity=.52;wave.mesh.visible=true;
    this.flash.position.set(pos.x,pos.y,pos.z);this.flash.intensity=48;this.flash.visible=true;
  }
  /** Traînée continue de fumée noire + flammes lors du piqué d'un appareil abattu. */
  aircraftTrail(pos:Vec3,burning=true){
    this.puff(pos,burning?4:2,burning?2.8:1.9,burning?3.0:2.2,burning?0x232220:0x4b4e52);
    if(burning){
      this.emit(pos,8,0xff7a24,7,3,.14,.75);
      this.emit(pos,4,0xffd066,5,2,.09,.45);
    }
  }
  /** Débris physiques 3D projetés par une explosion ou un impact lourd (avec gravité et rebonds au sol). */
  debrisBurst(pos:Vec3,count=18,color=0x524c44,force=8.5){
    this.emit(pos,count,color,force,16,.075,1.25);
    this.emit(pos,Math.ceil(count*.5),0xff9438,force*.7,9,.045,.55);
    this.puff(pos,5,1.35,1.6,0x3a3733);
  }
  /** Traceur et gerbe d'étincelles d'un ricochet métallique à angle rasant. */
  ricochet(from:Vec3,dir:Vec3){
    const to={x:from.x+dir.x*11,y:Math.max(.05,from.y+dir.y*11),z:from.z+dir.z*11};
    const tracer=this.tracers[this.tracerCursor++%this.tracers.length];
    tracer.from={...from};tracer.to=to;tracer.age=0;tracer.fresh=true;tracer.mesh.visible=true;
    (tracer.mesh.material as T.MeshBasicMaterial).color.setHex(0xffdf8c);
    this.placeTracer(tracer,from,to);
    tracer.width=.7;tracer.mesh.scale.x=tracer.mesh.scale.z=.7;
    this.emit(from,10,0xffd77a,6.5,11,.024,.35);
  }
  /** Gerbe de feuilles tourbillonnantes projetées lorsqu'un véhicule percute la végétation. */
  leafBurst(pos:Vec3,color=0x4f8c46){
    this.emit(pos,22,color,5.6,1.8,.065,1.65);
    this.emit(pos,10,0x78ad52,4.4,1.5,.05,1.45);
    this.puff(pos,3,.65,.95,0x6e875c);
  }
  /** Geyser d'eau vertical déclenché par une borne incendie percutée. */
  waterGeyser(pos:Vec3){
    for(let i=0;i<14;i++){
      const id=this.cursor++%this.particles.length,p=this.particles[id];
      const max=.65+Math.random()*.45;
      Object.assign(p,{life:max,max,x:pos.x+(Math.random()-.5)*.22,y:pos.y+.35,z:pos.z+(Math.random()-.5)*.22,vx:(Math.random()-.5)*1.4,vy:6.8+Math.random()*3.4,vz:(Math.random()-.5)*1.4,size:.055+Math.random()*.04,gravity:10});
      this.pool.setColorAt(id,this.color.setHex(0x9ee8ff));
    }
    if(this.pool.instanceColor)this.pool.instanceColor.needsUpdate=true;
    this.puff({x:pos.x,y:pos.y+1.4,z:pos.z},3,.95,.9,0xd6f4ff);
  }
  /** Fines poussières ascendantes et voile très discret accompagnant le fondu d'opacité d'un PNJ au sol. */
  bodyFade(pos:Vec3){
    this.puff({x:pos.x,y:pos.y+.18,z:pos.z},3,.38,.95,0xaab4ad);
    this.emit({x:pos.x,y:pos.y+.16,z:pos.z},12,0xd2dad4,0.85,-0.55,.018,1.15);
  }
  elimination(pos:Vec3,style?:string){const wave=this.waves[this.waveCursor++%this.waves.length];wave.age=0;wave.mesh.position.set(pos.x,pos.y+.03,pos.z);wave.mesh.scale.setScalar(.2);const c=style==='cryo'?0x9eeeff:0x9de2d1;wave.mesh.material.color.setHex(c);wave.mesh.material.opacity=.36;wave.mesh.visible=true;this.emit(pos,16,c,style==='cryo'?3.8:2,3,.032,.5);}
  smokeCloudBurst(pos:Vec3){this.puff({x:pos.x,y:pos.y+.6,z:pos.z},24,2.8,10.5,0xc7d1cc);}
  flashBurst(pos:Vec3){this.emit(pos,30,0xffffff,9,4,.04,.35);this.flash.position.set(pos.x,pos.y+.4,pos.z);this.flash.intensity=26;this.flash.visible=true;}
  shot(from:Vec3,to:Vec3,player=false,weapon='ar',style?:string){
    const tracer=this.tracers[this.tracerCursor++%this.tracers.length];tracer.from={...from};tracer.to={...to};tracer.age=0;tracer.fresh=true;tracer.mesh.visible=true;(tracer.mesh.material as T.MeshBasicMaterial).color.setHex(effectColor(style));this.placeTracer(tracer,from,to);tracer.width=weapon==='dmr'?1.2:weapon==='pistol'?.7:weapon==='shotgun'?.65:1;tracer.mesh.scale.x=tracer.mesh.scale.z=tracer.width;
    if(!player){const flash=this.muzzles[this.muzzleCursor++%this.muzzles.length];flash.root.position.set(from.x,from.y,from.z);flash.root.quaternion.setFromUnitVectors(new T.Vector3(0,0,-1),this.direction.set(to.x-from.x,to.y-from.y,to.z-from.z).normalize());flash.root.scale.setScalar(.7+Math.random()*.5);flash.root.visible=true;setMuzzleColor(flash.root,effectColor(style));flash.life=.055;}
    this.puff(from,player?(weapon==='dmr'?4:weapon==='pistol'?1:2):1,weapon==='dmr'?.24:.16,.4);if(player){this.flash.position.set(from.x,from.y,from.z);this.flash.intensity=3;this.flash.visible=true;}
  }
  update(...args:Parameters<typeof effect_update.update>):ReturnType<typeof effect_update.update>{return effect_update.update.apply(this,args);}
  placeTracer(...args:Parameters<typeof effect_update.placeTracer>):ReturnType<typeof effect_update.placeTracer>{return effect_update.placeTracer.apply(this,args);}
  integrate(...args:Parameters<typeof effect_update.integrate>):ReturnType<typeof effect_update.integrate>{return effect_update.integrate.apply(this,args);}
  clear(){for(const p of [...this.particles,...this.smoke,...this.shells])p.life=0;for(const t of this.tracers){t.mesh.visible=false;t.age=1;}for(const m of this.marks){m.life=0;m.mesh.visible=false;}for(const m of this.muzzles){m.life=0;m.root.visible=false;}for(const w of this.waves){w.age=1;w.mesh.visible=false;}for(const s of this.scorches){s.life=0;s.mesh.visible=false;}this.clearVillaShards();this.flash.intensity=0;this.flash.visible=false;this.update(0);}
  /**
   * Libère les géométries et les matériaux du pool.
   *
   * Les particules, traçantes et impacts partagent des géométries : les
   * libérer une par une serait à la fois lent et faux. On parcourt donc la
   * racine une seule fois, et on laisse les doublons au `dispose` idempotent
   * de Three.js.
   */
  dispose(){this.root.traverse((object)=>{const mesh=object as T.Mesh;if(mesh instanceof T.InstancedMesh)mesh.dispose();mesh.geometry?.dispose?.();const material=mesh.material as T.Material|T.Material[]|undefined;if(Array.isArray(material))for(const entry of material)entry.dispose();else material?.dispose?.();});this.root.removeFromParent();this.particles=[];this.smoke=[];this.shells=[];this.tracers=[];this.marks=[];this.muzzles=[];this.waves=[];this.scorches=[];this.villaShards=[];}
}
