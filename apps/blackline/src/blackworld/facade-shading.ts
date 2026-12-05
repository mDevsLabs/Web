import type * as T from 'three';

/**
 * Patches shader légers des façades (aucune texture supplémentaire) :
 * - vieillissement (bas de mur encrassé, coulures sous les allèges, taches) ;
 * - fenêtres éclairées la nuit, réparties pseudo-aléatoirement par cellule de fenêtre.
 * Les uniforms sont partagés : une seule écriture par frame pour tout le parc de bâtiments.
 */
export interface FacadeUniforms {
  bwNight: { value: number };
  bwWeather: { value: number };
  /** Part relative des fenêtres allumées selon l'heure (1 = soirée, ~0,3 = cœur de la nuit). */
  bwOccupancy: { value: number };
}

export function createFacadeUniforms(): FacadeUniforms {
  return { bwNight: { value: 0 }, bwWeather: { value: 1 }, bwOccupancy: { value: 1 } };
}

const VERTEX_DECL = 'varying vec3 vBwWorld;\n';
const VERTEX_BODY = `#include <project_vertex>
vec4 bwWorld = vec4(transformed, 1.0);
#ifdef USE_INSTANCING
bwWorld = instanceMatrix * bwWorld;
#endif
vBwWorld = (modelMatrix * bwWorld).xyz;`;

const FRAGMENT_DECL = `varying vec3 vBwWorld;
uniform float bwNight;
uniform float bwWeather;
uniform float bwOccupancy;
float bwHash(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
float bwNoise(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(bwHash(i),bwHash(i+vec2(1.,0.)),f.x),mix(bwHash(i+vec2(0.,1.)),bwHash(i+1.),f.x),f.y);}
`;

function inject(
  material: T.Material,
  uniforms: FacadeUniforms,
  key: string,
  fragmentHook: string,
  fragmentBody: string
): void {
  const previous = material.onBeforeCompile;
  material.onBeforeCompile = (shader, renderer) => {
    previous.call(material, shader, renderer);
    shader.uniforms.bwNight = uniforms.bwNight;
    shader.uniforms.bwWeather = uniforms.bwWeather;
    shader.uniforms.bwOccupancy = uniforms.bwOccupancy;
    shader.vertexShader = VERTEX_DECL + shader.vertexShader.replace('#include <project_vertex>', VERTEX_BODY);
    shader.fragmentShader = FRAGMENT_DECL + shader.fragmentShader.replace(fragmentHook, `${fragmentHook}\n${fragmentBody}`);
  };
  const previousKey = material.customProgramCacheKey.bind(material);
  material.customProgramCacheKey = () => `${previousKey()}|${key}`;
  material.needsUpdate = true;
}

/** Salissures de pied de mur, coulures verticales sous chaque étage et taches diffuses. */
export function applyFacadeWeathering(material: T.MeshStandardMaterial, uniforms: FacadeUniforms): void {
  inject(
    material,
    uniforms,
    'bw-weathering',
    '#include <map_fragment>',
    `if(bwWeather>0.){
  vec2 colId=vec2(floor((vBwWorld.x+vBwWorld.z)*0.9),floor(vBwWorld.y/3.6));
  float floorY=fract(vBwWorld.y/3.6);
  float streak=step(0.72,bwHash(colId))*smoothstep(1.0,0.35,floorY)*smoothstep(0.0,0.2,floorY)*(0.55+0.45*bwNoise(vec2(vBwWorld.x+vBwWorld.z,vBwWorld.y*0.4)*3.0));
  float base=1.0-smoothstep(0.0,1.35,vBwWorld.y);
  float blot=bwNoise(vec2(vBwWorld.x*0.11+vBwWorld.z*0.07,vBwWorld.y*0.16+vBwWorld.z*0.11));
  float grime=clamp(base*0.32+streak*0.16+smoothstep(0.55,0.9,blot)*0.12,0.0,0.45)*bwWeather;
  float panel=bwHash(floor(vec2((vBwWorld.x+vBwWorld.z)*0.55,vBwWorld.y*0.8)));
  diffuseColor.rgb*=(0.95+0.1*panel);
  diffuseColor.rgb*=1.0-grime;
}`
  );
}

/** Fenêtres chaudes la nuit : ~45 % des cellules allumées, intensité légèrement variable. */
export function applyNightWindows(material: T.MeshStandardMaterial, uniforms: FacadeUniforms, litRatio = 0.45): void {
  inject(
    material,
    uniforms,
    `bw-night-windows-${litRatio}`,
    '#include <emissivemap_fragment>',
    `if(bwNight>0.){
  vec2 cell=vec2(floor((vBwWorld.x+vBwWorld.z*1.37)/1.7),floor(vBwWorld.y/3.6));
  float r=bwHash(cell);
  float lit=step(1.0-${litRatio.toFixed(2)}*bwOccupancy,r);
  vec3 warm=mix(vec3(1.0,0.72,0.42),vec3(0.82,0.9,1.0),step(0.9,bwHash(cell+7.3)));
  totalEmissiveRadiance+=warm*lit*(0.55+0.45*r)*1.6*bwNight;
}`
  );
}
