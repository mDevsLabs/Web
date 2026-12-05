import type { Box,Vec2,Vec3 } from './types.ts';
function boxRadiusXZ(b:Box){return b.obb&&b.rotY?Math.hypot(b.w,b.d)*.5:Math.max(b.w,b.d)*.5;}
const CELL=8,cache=new WeakMap<Box[],{len:number;grid:Map<string,Box[]>}>();
function index(boxes:Box[]){const entry=cache.get(boxes);if(entry&&entry.len===boxes.length)return entry.grid;const grid=new Map<string,Box[]>();for(const b of boxes){const p=b as Box&{kind?:string;collisionOnly?:boolean};if(b.solid===false&&!(b.dynamic||p.collisionOnly||p.kind==='garage_door'||p.kind==='window_glass'||p.kind==='vehicle'||p.kind==='destructible'))continue;const hw=b.obb&&b.rotY?boxRadiusXZ(b):b.w/2,hd=b.obb&&b.rotY?boxRadiusXZ(b):b.d/2;for(let x=Math.floor((b.x-hw)/CELL);x<=Math.floor((b.x+hw)/CELL);x++)for(let z=Math.floor((b.z-hd)/CELL);z<=Math.floor((b.z+hd)/CELL);z++){const key=x+','+z,list=grid.get(key)??[];list.push(b);grid.set(key,list);}}cache.set(boxes,{len:boxes.length,grid});return grid;}
// Maps are immutable after creation; small transient collider lists remain uncached.
export function nearBoxes<T extends Box>(boxes:T[],p:Vec2,r=1):T[]{if(boxes.length<80)return boxes;const grid=index(boxes),found=new Set<Box>();for(let x=Math.floor((p.x-r)/CELL);x<=Math.floor((p.x+r)/CELL);x++)for(let z=Math.floor((p.z-r)/CELL);z<=Math.floor((p.z+r)/CELL);z++)for(const b of grid.get(x+','+z)??[])found.add(b);return [...found] as T[];}
/** Fusionne des boîtes statiques filtrées par le cache avec des boîtes mobiles sans invalider la WeakMap. */
export function combineCollisionBoxes(staticBoxes:Box[],dynamicBoxes:Box[],center:Vec2,radius=6):Box[]{
  const nearbyStatic=nearBoxes(staticBoxes,center,radius);
  if(!dynamicBoxes.length)return nearbyStatic;
  const out=[...nearbyStatic];
  for(const b of dynamicBoxes){
    if(b.solid===false)continue;
    const reach=radius+boxRadiusXZ(b)+1;
    if(Math.abs(b.x-center.x)<=reach&&Math.abs(b.z-center.z)<=reach)out.push(b);
  }
  return out;
}
export function rayBoxes<T extends Box>(boxes:T[],origin:Vec3,dir:Vec3,max:number):T[]{if(boxes.length<80||!Number.isFinite(max))return boxes;const grid=index(boxes),out=new Set<Box>();let x=Math.floor(origin.x/CELL),z=Math.floor(origin.z/CELL);const sx=dir.x>=0?1:-1,sz=dir.z>=0?1:-1,dx=Math.abs(dir.x)<1e-8?Infinity:CELL/Math.abs(dir.x),dz=Math.abs(dir.z)<1e-8?Infinity:CELL/Math.abs(dir.z);let tx=Math.abs(dir.x)<1e-8?Infinity:((x+(sx>0?1:0))*CELL-origin.x)/dir.x,tz=Math.abs(dir.z)<1e-8?Infinity:((z+(sz>0?1:0))*CELL-origin.z)/dir.z,t=0;
  for(let i=0;t<=max&&i<512;i++){for(const b of grid.get(x+','+z)??[])out.add(b);if(tx<tz){t=tx;tx+=dx;x+=sx;}else{t=tz;tz+=dz;z+=sz;}}return [...out] as T[];
}
