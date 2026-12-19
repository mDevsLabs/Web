import type { Quality } from '../types.ts';

/** Qualité « Automatique » : indice matériel (gratuit) → mini-benchmark au chargement → régulateur en jeu. */
const ORDER:readonly Quality[]=['performance','balanced','ultra'];
export const qualityRank=(q:Quality)=>ORDER.indexOf(q);
export const lowerQuality=(q:Quality):Quality=>ORDER[Math.max(0,qualityRank(q)-1)];
export const raiseQuality=(q:Quality,ceiling:Quality='ultra'):Quality=>ORDER[Math.min(qualityRank(ceiling),qualityRank(q)+1)];

export type DeviceHints={gpu:string;cores:number;memory:number|undefined;mobile:boolean;maxTexture:number};
const SOFTWARE=/swiftshader|llvmpipe|softpipe|software|basic render|microsoft basic/i;
const LOW_GPU=/intel\(r\) (hd|uhd)|intel (hd|uhd)|mali-[gt]?\d|adreno \(tm\) [3-6]\d\d|powervr|videocore|apple gpu/i;
const HIGH_GPU=/rtx|rx ?[5-9]\d{3}|rx ?[67]\d{2}\b|radeon pro|arc\(tm\) a[57]|arc a[57]|apple m\d (pro|max|ultra)|apple m[2-9]|gtx 1[06-9]\d0|gtx 16\d0/i;

export function readDeviceHints(gl:WebGLRenderingContext|WebGL2RenderingContext,mobile:boolean):DeviceHints{
  let gpu='';
  try{const ext=gl.getExtension('WEBGL_debug_renderer_info');gpu=String(ext?gl.getParameter(ext.UNMASKED_RENDERER_WEBGL):gl.getParameter(gl.RENDERER)??'');}catch{gpu='';}
  const nav=typeof navigator==='undefined'?undefined:navigator as Navigator&{deviceMemory?:number};
  return {gpu,cores:nav?.hardwareConcurrency??4,memory:nav?.deviceMemory,mobile,maxTexture:Number(gl.getParameter(gl.MAX_TEXTURE_SIZE))||4096};
}

/** Vrai si le rendu est logiciel (pas de GPU) : le post-traitement plein écran y est le premier coût. */
export const isSoftwareRenderer=(h:DeviceHints)=>SOFTWARE.test(h.gpu);

/** Estimation instantanée sans rien rendre. Volontairement prudente : le benchmark peut remonter d'un cran. */
export function hintQuality(h:DeviceHints):Quality{
  if(SOFTWARE.test(h.gpu)||(h.memory!==undefined&&h.memory>0&&h.memory<=4))return 'performance';
  if(h.mobile)return HIGH_GPU.test(h.gpu)||(h.memory??4)>=8&&h.cores>=8?'balanced':'performance';
  if(HIGH_GPU.test(h.gpu)&&h.cores>=6&&(h.memory??8)>=8)return 'ultra';
  if(LOW_GPU.test(h.gpu)||h.cores<=4||(h.memory??8)<=4||h.maxTexture<8192)return 'performance';
  return 'balanced';
}

/** Budget d'une frame pour la cible (ms). */
export const frameBudget=(fps:number)=>1000/Math.max(1,fps);

/** Ajuste le palier mesuré : `frameMs` = médiane du rendu au palier `current`. */
export function benchmarkQuality(current:Quality,frameMs:number,targetFps:number,hints:DeviceHints):Quality{
  if(SOFTWARE.test(hints.gpu)||!Number.isFinite(frameMs))return 'performance';
  const budget=frameBudget(targetFps);
  if(frameMs>budget*.8)return lowerQuality(current);
  // Marge large : le benchmark ne voit pas l'IA, les effets ni les combats chargés.
  if(frameMs<budget*.3&&!hints.mobile)return raiseQuality(current);
  return current;
}

export const median=(values:number[])=>{if(!values.length)return Number.NaN;const s=[...values].sort((a,b)=>a-b);const m=s.length>>1;return s.length%2?s[m]:(s[m-1]+s[m])/2;};

/**
 * Régulateur en jeu (appelé une fois par seconde avec le FPS mesuré).
 * La résolution adaptative baisse d'abord ; si elle est déjà au minimum, on descend d'un palier.
 * Remontée lente, jamais au-delà du plafond mesuré ; chaque descente allonge le délai de remontée (anti-oscillation).
 */
export class AutoQualityGovernor{
  slow=0;fast=0;drops=0;
  constructor(public tier:Quality,public ceiling:Quality){}
  /** Secondes de fluidité parfaite exigées avant de remonter : 30 s, puis 90 s, 150 s… */
  get raiseDelay(){return 30*(1+this.drops*2);}
  sample(fps:number,limit:number,resolutionAtMin:boolean,resolutionAtMax:boolean):Quality|null{
    // Descente rapide (3 s sous 75 % de la cible, résolution déjà au plancher) :
    // sur un appareil peu puissant, mieux vaut perdre un palier que traîner.
    if(fps<limit*.75&&resolutionAtMin){this.fast=0;if(++this.slow>=3&&qualityRank(this.tier)>0){this.slow=0;this.drops++;this.tier=lowerQuality(this.tier);return this.tier;}return null;}
    this.slow=0;
    // BL-34 : autorise une remontée lente au-delà du plafond calibré après longue fluidité (4× délai normal).
    if(fps>limit*.97&&resolutionAtMax&&qualityRank(this.tier)<ORDER.length-1){
      const needed=qualityRank(this.tier)<qualityRank(this.ceiling)?this.raiseDelay:this.raiseDelay*4;
      if(++this.fast>=needed){
        this.fast=0;
        this.tier=raiseQuality(this.tier,'ultra');
        if(qualityRank(this.tier)>qualityRank(this.ceiling))this.ceiling=this.tier;
        return this.tier;
      }
      return null;
    }
    this.fast=0;return null;
  }
}
