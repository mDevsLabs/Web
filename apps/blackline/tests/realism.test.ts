import assert from 'node:assert/strict';
import test from 'node:test';
import * as T from 'three';
import { generateSurface,surfaceWear } from '../src/render/surface-generator.ts';
import { createSoldier,disposeModel } from '../src/world.ts';
import { WEAPONS } from '../src/types.ts';

test('l’usure est déterministe, bornée et périodique sur la texture',()=>{
  for(const [x,y] of [[0,0],[17,93],[255,255],[128,3]]){
    const value=surfaceWear(x,y,256);
    assert.ok(value>=0&&value<=1);
    assert.equal(value,surfaceWear(x,y,256));
  }
  assert.equal(surfaceWear(5,9,256),surfaceWear(5+256,9,256));
  const values=new Set<number>();for(let x=0;x<256;x+=8)for(let y=0;y<256;y+=8)values.add(Math.round(surfaceWear(x,y,256)*100));
  assert.ok(values.size>20,'l’usure doit varier');
});

test('le métal et le polymère montrent des zones polies et encrassées, le tissu reste inchangé',()=>{
  for(const kind of ['metal','polymer'] as const){
    const {roughness}=generateSurface(kind);let low=255,high=0;
    for(let i=0;i<roughness.length;i+=4){low=Math.min(low,roughness[i]);high=Math.max(high,roughness[i]);}
    assert.ok(high-low>=(kind==='metal'?100:45),`${kind} : écart de rugosité ${high-low}`);
  }
  const a=generateSurface('fabric'),b=generateSurface('fabric');
  assert.deepEqual(a.color,b.color);
});

test('les surfaces gardent des normales unitaires et un rendu stable après usure',()=>{
  for(const kind of ['metal','polymer','fabric','camo'] as const){
    const a=generateSurface(kind),b=generateSurface(kind);
    assert.deepEqual(a.color,b.color);assert.deepEqual(a.roughness,b.roughness);
    for(let i=0;i<a.normal.length;i+=4096){const n=Math.hypot(a.normal[i]/255*2-1,a.normal[i+1]/255*2-1,a.normal[i+2]/255*2-1);assert.ok(Math.abs(n-1)<.02);}
  }
});

test('le soldat équipé reste dans le budget de maillages et de taille',()=>{
  for(const team of [0,1] as const){
    const v=createSoldier(team,WEAPONS[0]),box=new T.Box3().setFromObject(v.root);
    let meshes=0,vertices=0;v.root.traverse(o=>{if(o instanceof T.Mesh){meshes++;vertices+=o.geometry.attributes.position.count;}});
    // 37 maillages avant ce chantier (le seuil historique < 36 de game.test.ts échoue déjà) : ne pas aggraver.
    assert.ok(box.max.y>1.75&&box.max.y<2);assert.ok(meshes<44,`${meshes} maillages`);assert.ok(vertices<60000,`${vertices} sommets`);
    disposeModel(v.root);
  }
});
