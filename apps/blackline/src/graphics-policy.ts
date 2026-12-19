import type { Settings } from './types.ts';
export type RenderResolution='auto'|'native'|'custom'|'1080p'|'1440p'|'4k'|'8k';
export interface RenderLimits {maxTextureSize:number;maxRenderbufferSize:number;maxViewportWidth:number;maxViewportHeight:number;}
export const RESOLUTIONS:Record<Exclude<RenderResolution,'auto'|'native'|'custom'>,[number,number]>={'1080p':[1920,1080],'1440p':[2560,1440],'4k':[3840,2160],'8k':[7680,4320]};
// A ceiling on each dimension preserves aspect ratio, including ultrawide and portrait.
// Explicit UHD modes supersample even on a smaller display; auto keeps the mobile budget.
// Auto never exceeds the display's own pixel density: supersampling a 1080p screen
// to 4K quadrupled every render target (≈ 4× GPU memory) for a barely visible gain.
export function renderDimensions(width:number,height:number,dpr:number,budget:{pixels:number;ratio:number;explicitMaxPixels?:number;mobile?:boolean},mode:RenderResolution='auto',limits?:RenderLimits,adaptiveScale=1,minScale=0.5,customHeight=0){
  const w=Math.max(1,Math.round(width)||1),h=Math.max(1,Math.round(height)||1);
  const density=Math.max(1,Number.isFinite(dpr)?dpr:1);
  // Sur mobile, 4K et 8K sont interdits : plafonnement strict à 1080p/budget mobile pour
  // empêcher l'allocation de ~530 Mo de tampons HalfFloat sur GPU partagé.
  const effectiveMode:RenderResolution=budget.mobile&&(mode==='4k'||mode==='8k')?'1080p':mode;
  // `custom` vise une hauteur verticale précise (144p→4K) : le ratio en découle,
  // l'aspect est préservé et le plafond matériel du palier s'applique plus bas.
  const rawRatio=effectiveMode==='auto'?Math.min(budget.ratio,density,Math.sqrt(budget.pixels/(w*h))):effectiveMode==='native'?Math.max(1,Math.min(4,density)):effectiveMode==='custom'?Math.max(.1,(customHeight>0?customHeight:1080)/h):Math.min(RESOLUTIONS[effectiveMode][0]/w,RESOLUTIONS[effectiveMode][1]/h);
  let ratio=Number.isFinite(rawRatio)&&rawRatio>0?rawRatio:1;
  const requestedWidth=Math.max(1,Math.floor(w*ratio)),requestedHeight=Math.max(1,Math.floor(h*ratio));
  const maxW=Math.max(1,Math.min(7680,limits?.maxTextureSize??7680,limits?.maxRenderbufferSize??7680,limits?.maxViewportWidth??7680));
  const maxH=Math.max(1,Math.min(7680,limits?.maxTextureSize??7680,limits?.maxRenderbufferSize??7680,limits?.maxViewportHeight??7680));
  const pixelCap=Math.max(1,Math.min(7680*4320,budget.explicitMaxPixels??7680*4320));
  const hardwareScale=Math.min(1,maxW/requestedWidth,maxH/requestedHeight,Math.sqrt(pixelCap/(requestedWidth*requestedHeight)));
  const safeMinScale=Math.max(.1,Math.min(1,Number.isFinite(minScale)?minScale:.5));
  const safeAdaptive=Math.max(safeMinScale,Math.min(1,Number.isFinite(adaptiveScale)?adaptiveScale:1));
  ratio=Math.max(.1,ratio*hardwareScale*safeAdaptive);
  return {ratio,width:Math.max(1,Math.floor(w*ratio)),height:Math.max(1,Math.floor(h*ratio)),limited:hardwareScale<.9999||effectiveMode!==mode,requestedWidth,requestedHeight};
}
export function graphicsPreset(id:string):Partial<Settings>{return {quality:'ultra',renderResolution:id==='uhd'?'8k':id==='4k'?'4k':'auto',adaptive:false};}
