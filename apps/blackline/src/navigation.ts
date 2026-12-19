import { circleBlocked } from './math.ts';
import type { Box,Vec2 } from './types.ts';

/** BL-31 : tas binaire sur tableaux typés parallèles (zéro allocation d'objet nœud). */
class TypedHeap {
  ids: Int32Array;
  fs: Float32Array;
  size = 0;
  constructor(capacity = 256) {
    this.ids = new Int32Array(capacity);
    this.fs = new Float32Array(capacity);
  }
  reset() { this.size = 0; }
  private grow() {
    const nextCap = this.ids.length * 2;
    const nIds = new Int32Array(nextCap);
    const nFs = new Float32Array(nextCap);
    nIds.set(this.ids);
    nFs.set(this.fs);
    this.ids = nIds;
    this.fs = nFs;
  }
  push(id: number, f: number) {
    if (this.size >= this.ids.length) this.grow();
    let i = this.size++;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (this.fs[p] <= f) break;
      this.ids[i] = this.ids[p];
      this.fs[i] = this.fs[p];
      i = p;
    }
    this.ids[i] = id;
    this.fs[i] = f;
  }
  pop(): number {
    const first = this.ids[0];
    const lastIdx = --this.size;
    if (lastIdx > 0) {
      const lastId = this.ids[lastIdx];
      const lastF = this.fs[lastIdx];
      let i = 0;
      while (true) {
        let c = i * 2 + 1;
        if (c >= lastIdx) break;
        if (c + 1 < lastIdx && this.fs[c + 1] < this.fs[c]) c++;
        if (this.fs[c] >= lastF) break;
        this.ids[i] = this.ids[c];
        this.fs[i] = this.fs[c];
        i = c;
      }
      this.ids[i] = lastId;
      this.fs[i] = lastF;
    }
    return first;
  }
}

export class Navigation {
  readonly cell=1.25; readonly cols:number; readonly rows:number;readonly blocked:Uint8Array;
  // BL-31 : tampons A* préalloués réutilisés via compteur de génération.
  private readonly g:Float32Array;
  private readonly parent:Int32Array;
  private readonly stamp:Uint32Array;
  private readonly closed:Uint32Array;
  private readonly heap:TypedHeap;
  private gen=0;
  constructor(readonly width:number,readonly depth:number,readonly boxes:Box[]){
    if(width>250||depth>250){
      this.cols=0;this.rows=0;this.blocked=new Uint8Array(0);
      this.g=new Float32Array(0);this.parent=new Int32Array(0);
      this.stamp=new Uint32Array(0);this.closed=new Uint32Array(0);
      this.heap=new TypedHeap(16);
      return;
    }
    this.cols=Math.floor(width/this.cell);this.rows=Math.floor(depth/this.cell);
    const n=this.cols*this.rows;
    this.blocked=new Uint8Array(n);
    this.g=new Float32Array(n);
    this.parent=new Int32Array(n);
    this.stamp=new Uint32Array(n);
    this.closed=new Uint32Array(n);
    this.heap=new TypedHeap(Math.min(4096,Math.max(256,n>>2)));
    for(let i=0;i<n;i++){const p=this.point(i);this.blocked[i]=circleBlocked(p,.49,boxes)?1:0;}
  }
  point(id:number):Vec2 {if(!this.cols)return {x:0,z:0};return {x:(id%this.cols+.5)*this.cell-this.width/2,z:(Math.floor(id/this.cols)+.5)*this.cell-this.depth/2};}
  index(p:Vec2){if(!this.cols)return -1;const x=Math.max(0,Math.min(this.cols-1,Math.floor((p.x+this.width/2)/this.cell))),z=Math.max(0,Math.min(this.rows-1,Math.floor((p.z+this.depth/2)/this.cell)));return z*this.cols+x;}
  nearest(p:Vec2){if(!this.cols)return -1;const id=this.index(p);if(!this.blocked[id])return id;const x=id%this.cols,z=Math.floor(id/this.cols);for(let r=1;r<12;r++)for(let dz=-r;dz<=r;dz++)for(let dx=-r;dx<=r;dx++){if(Math.abs(dx)!==r&&Math.abs(dz)!==r)continue;const nx=x+dx,nz=z+dz;if(nx<0||nz<0||nx>=this.cols||nz>=this.rows)continue;const n=nz*this.cols+nx;if(!this.blocked[n])return n;}return -1;}
  path(from:Vec2,to:Vec2):Vec2[]{
    const start=this.nearest(from),goal=this.nearest(to);if(start<0||goal<0)return [];
    if(start===goal)return [this.point(goal)];
    const cols=this.cols,rows=this.rows,cell=this.cell;
    let gen=++this.gen;
    if(gen>=0xfffffff0){this.stamp.fill(0);this.closed.fill(0);gen=this.gen=1;}
    const g=this.g,parent=this.parent,stamp=this.stamp,closed=this.closed,blocked=this.blocked,heap=this.heap;
    heap.reset();
    const gx=goal%cols,gz=(goal-gx)/cols;
    const sx=start%cols,sz=(start-sx)/cols;
    g[start]=0;parent[start]=-1;stamp[start]=gen;
    heap.push(start,Math.hypot(gx-sx,gz-sz)*cell);
    let found=false,iterations=0;
    const maxIter=blocked.length;
    while(heap.size>0&&iterations++<maxIter){
      const id=heap.pop();
      if(closed[id]===gen)continue;
      closed[id]=gen;
      if(id===goal){found=true;break;}
      const x=id%cols,z=(id-x)/cols,baseG=g[id];
      for(let dz=-1;dz<=1;dz++){
        const nz=z+dz;
        if(nz<0||nz>=rows)continue;
        const rowOff=nz*cols;
        for(let dx=-1;dx<=1;dx++){
          if(!dx&&!dz)continue;
          const nx=x+dx;
          if(nx<0||nx>=cols)continue;
          const next=rowOff+nx;
          if(blocked[next]||closed[next]===gen)continue;
          if(dx&&dz&&(blocked[z*cols+nx]||blocked[rowOff+x]))continue;
          const cost=baseG+(dx&&dz?1.4142:1)*cell;
          if(stamp[next]===gen&&cost>=g[next])continue;
          stamp[next]=gen;
          g[next]=cost;
          parent[next]=id;
          heap.push(next,cost+Math.hypot(gx-nx,gz-nz)*cell);
        }
      }
    }
    if(!found)return [];
    const path:Vec2[]=[];
    for(let id=goal;id!==start;id=parent[id]){
      path.push(this.point(id));
      if(parent[id]<0)return [];
    }
    return path.reverse();
  }
}
