import { moveCharacter,resolveActorSeparation } from './character-physics.ts';
import { angleDiff,circleBlocked,distance,seeded,visible } from './math.ts';
import { combineCollisionBoxes } from './spatial.ts';
import type { Supply } from './mission.ts';
import type { Navigation } from './navigation.ts';
import * as npcDecisions from './npc-decisions.ts';
import { steerCrowd } from './npc-steering.ts';
import type { SquadOrder,TacticalRole } from './squad.ts';
import { roleFor } from './squad.ts';
import { friendlyInLine,shouldThrowSmoke } from './tactics.ts';
import { verticalStep } from './traversal.ts';
import type { Box,Difficulty,MapData,Objective,Team,Vec2,Vec3,WeaponSpec } from './types.ts';
import { obscuredBySmoke,type SmokeCloud } from './game/smoke.ts';
export { obscuredBySmoke,type SmokeCloud };
export interface Actor extends Vec3 {
  id:number;name:string;team:Team;player:boolean;alive:boolean;hp:number;armor?:number;yaw:number;pitch:number;
  vx:number;vz:number;crouch:boolean;weapon:WeaponSpec;ammo:number;reserve:number;
  reloadTime:number;fireTime:number;respawnTime:number;protectedTime:number;
  shotAge:number;flinchUntil?:number;blindUntil?:number;
  /** Vitesse de recul (m/s) laissée par un souffle, amortie par `updateGrenades`. */
  knockX?:number;knockZ?:number;
  /** Direction horizontale (unitaire) de la chute à la mort, fixée par `damage`. */
  fallX?:number;fallZ?:number;
  tacticalState?:BrainState;
  kills:number;deaths:number;assists:number;damageFrom:Map<number,number>;lastDamaged:number;
}
export type BrainState='patrol'|'investigate'|'engage'|'flank'|'cover'|'peek'|'evade'|'capture'|'search'|'hold'|'rotate'|'retreat'|'resupply';
export interface Noise extends Vec2 {team:Team;time:number;y?:number;direction?:Vec3;length?:number;kind?:'shot'|'step';radius?:number;}
export interface AIContext {
  time:number;map:MapData;nav:Navigation;actors:Actor[];objectives:Objective[];mode:string;
  dynamicProps?:Box[];
  noises:Noise[];shoot:(actor:Actor,direction:Vec3)=>void;
  hazards?:{position:Vec3;remaining:number;team:Team}[];
  smokeClouds?:SmokeCloud[];
  supplies?:Supply[];orders?:Map<number,SquadOrder>;playerOrder?:'follow'|'hold'|'assault';
  intel?:[Map<number,{position:Vec2;time:number}>,Map<number,{position:Vec2;time:number}>];
  grenade?:(actor:Actor,target:Vec3)=>void;
  smoke?:(actor:Actor,target:Vec3)=>void;
}

export function createActor(id:number,name:string,team:Team,weapon:WeaponSpec,player=false):Actor {
  return {id,name,team,weapon,player,x:0,y:0,z:0,vx:0,vz:0,hp:100,armor:0,yaw:0,pitch:0,alive:true,crouch:false,ammo:weapon.mag,reserve:weapon.reserve,reloadTime:0,fireTime:0,respawnTime:0,protectedTime:2.5,shotAge:10,kills:0,deaths:0,assists:0,damageFrom:new Map(),lastDamaged:-99};
}
const coverPointsCache = new WeakMap<MapData, Vec2[]>();

function getCoverPoints(map: MapData): Vec2[] {
  const cached = coverPointsCache.get(map);
  if (cached) return cached;
  const points: Vec2[] = [];
  for (const box of map.props) {
    if (box.collisionOnly || box.y !== undefined || box.kind === 'barrel') continue;
    for (const side of [-1, 1]) {
      const candidates: Vec2[] = [
        { x: box.x + side * (box.w / 2 + 0.9), z: box.z },
        { x: box.x, z: box.z + side * (box.d / 2 + 0.9) },
        { x: box.x + side * (box.w / 2 + 0.85), z: box.z + box.d / 2 + 0.75 },
        { x: box.x + side * (box.w / 2 + 0.85), z: box.z - box.d / 2 - 0.75 },
      ];
      for (const p of candidates) {
        if (Math.abs(p.x) < map.width / 2 - 0.8 && Math.abs(p.z) < map.depth / 2 - 0.8 && !circleBlocked(p, 0.49, map.props)) {
          points.push(p);
        }
      }
    }
  }
  coverPointsCache.set(map, points);
  return points;
}

export class BotBrain {
  state:BrainState='patrol';path:Vec2[]=[];waypoint=0;goal:Vec2|null=null;private lastPathGoal:Vec2|null=null;target:Actor|null=null;
  lastKnown:Vec2|null=null;memoryUntil=0;nextThink=0;nextPath=0;reaction=0;strafe=1;strafeUntil=0;
  role:TacticalRole;coverPoints:Vec2[]=[];lastNoise=-1;stuckTime=0;searchUntil=0;lastStep=0;visibleThreats=0;
  cover:Vec2|null=null;coverUntil=0;suppression=0;burstLeft=3;burstPause=0;heard=new WeakSet<Noise>();
  readonly accuracy:number;readonly delay:number;readonly sight:number;readonly rand:()=>number;
  grenades=1;nextGrenade=0;smokes=1;nextSmoke=0;private vy=0;private grounded=true;private engageAt:number|null=null;
  constructor(readonly actor:Actor,readonly difficulty:Difficulty,map:MapData){
    this.role=roleFor(actor.id);this.rand=seeded(0xb1ac+actor.id*179+(difficulty==='veteran'?7:0));
    this.accuracy=difficulty==='recruit'?.095:difficulty==='veteran'?.018:.045;
    this.delay=difficulty==='recruit'?.7:difficulty==='veteran'?.24:.43;this.sight=difficulty==='recruit'?44:difficulty==='veteran'?78:60;this.nextThink=this.rand()*.2;
    // BL-37 : cache `coverPoints` par carte (calculé une seule fois quel que soit le nombre de bots/vagues).
    this.coverPoints=getCoverPoints(map);
  }
  reset(){this.state='patrol';this.path=[];this.waypoint=0;this.goal=null;this.lastPathGoal=null;this.target=null;this.lastKnown=null;this.memoryUntil=0;this.reaction=0;this.stuckTime=0;this.grenades=1;this.nextGrenade=0;this.smokes=1;this.nextSmoke=0;this.cover=null;this.coverUntil=0;this.suppression=0;this.burstLeft=3;this.burstPause=0;this.heard=new WeakSet();this.nextThink=0;this.nextPath=0;this.searchUntil=0;this.lastStep=0;this.visibleThreats=0;this.engageAt=null;}
  eye(a:Actor):Vec3{return {x:a.x,y:a.y+(a.crouch?1.1:1.6),z:a.z};}
  perceive(ctx:AIContext):void{return npcDecisions.perceive.call(this,ctx);}
  chooseGoal(ctx:AIContext):void{return npcDecisions.chooseGoal.call(this,ctx);}
  setGoal(p:Vec2){if(!this.goal||distance(this.goal,p)>2){this.goal={x:p.x,z:p.z};this.nextPath=0;}}
  clearGoal(){this.goal=null;this.lastPathGoal=null;this.path=[];this.waypoint=0;}
  step(dt:number,ctx:AIContext){
    const a=this.actor;if(!a.alive)return;a.shotAge+=dt;
    a.fireTime=Math.max(0,a.fireTime-dt);a.protectedTime=Math.max(0,a.protectedTime-dt);this.reaction=Math.max(0,this.reaction-dt);this.burstPause=Math.max(0,this.burstPause-dt);this.suppression=Math.max(0,this.suppression-dt*.25);
    if(a.reloadTime>0){a.reloadTime=Math.max(0,a.reloadTime-dt);if(a.reloadTime===0){const n=Math.min(a.weapon.mag-a.ammo,a.reserve);a.ammo+=n;a.reserve-=n;}}
    if(a.ammo<=0&&a.reloadTime<=0&&a.reserve>0)a.reloadTime=a.weapon.reload;
    if(this.target&&(!visible(this.eye(a),this.eye(this.target),ctx.map.props,ctx.dynamicProps)||obscuredBySmoke(this.eye(a),this.eye(this.target),ctx.smokeClouds,ctx.time))){this.target=null;this.reaction=this.delay;this.nextThink=Math.min(this.nextThink,ctx.time+.05);}
    if(this.target&&(!this.target.alive||this.target.team===a.team||this.target.protectedTime>0)){this.target=null;this.nextThink=0;this.reaction=this.delay;}
    if((a.blindUntil??0)>ctx.time){this.target=null;this.reaction=Math.max(this.reaction,.3);}
    if(ctx.time>=this.nextThink){this.perceive(ctx);this.chooseGoal(ctx);this.nextThink=ctx.time+.17+this.rand()*.05;
      if(a.reloadTime<=0&&a.ammo<a.weapon.mag*.28&&a.reserve>0&&(!this.target||this.state==='cover'))a.reloadTime=a.weapon.reload;
    }
    a.tacticalState=this.state;
    // BL-31 : ne relance A* que si le but a bougé (> 2 m), si le chemin est épuisé/bloqué ou après longue échéance.
    const pathExhausted=this.path.length>0&&this.waypoint>=this.path.length;
    const goalMoved=!this.lastPathGoal||!this.goal||distance(this.lastPathGoal,this.goal)>2;
    const stuckRepath=this.path.length>0&&this.stuckTime>.85&&ctx.time>=this.nextPath-3.5;
    if(this.goal&&(pathExhausted||goalMoved||stuckRepath||ctx.time>=this.nextPath)){
      this.path=ctx.nav.path(a,this.goal);
      this.waypoint=0;
      this.lastPathGoal={x:this.goal.x,z:this.goal.z};
      this.nextPath=ctx.time+(this.path.length?4.5+this.rand()*1.5:1.6+this.rand()*.6);
    }
    let mx=0,mz=0;
    if(this.path.length){let next=this.path[this.waypoint];while(next&&distance(a,next)<.6){this.waypoint++;next=this.path[this.waypoint];}if(next){const d=Math.max(.1,distance(a,next));mx=(next.x-a.x)/d;mz=(next.z-a.z)/d;}}
    if(this.target){
      if(this.engageAt===null)this.engageAt=ctx.time;
      const t=this.target,dx=t.x-a.x,dz=t.z-a.z,dy=(t.y+(t.crouch?1.05:1.48))-(a.y+(a.crouch?1.1:1.55)),d=Math.hypot(dx,dz),desired=Math.atan2(-dx,-dz);
      a.yaw+=angleDiff(desired,a.yaw)*Math.min(1,dt*(this.difficulty==='veteran'?12:7));a.pitch=Math.atan2(dy,Math.max(1,d));
      if(this.state==='engage'&&d<22){if(ctx.time>this.strafeUntil){this.strafe=this.rand()>.5?1:-1;this.strafeUntil=ctx.time+.8+this.rand();}mx=dz/Math.max(1,d)*this.strafe*.62;mz=-dx/Math.max(1,d)*this.strafe*.62;if(d<7){mx-=dx/Math.max(1,d)*.5;mz-=dz/Math.max(1,d)*.5;}}
      const canSee=visible(this.eye(a),this.eye(t),ctx.map.props,ctx.dynamicProps)&&!obscuredBySmoke(this.eye(a),this.eye(t),ctx.smokeClouds,ctx.time)&&(a.blindUntil??0)<=ctx.time;
      if(this.state!=='evade'&&this.reaction<=0&&this.burstPause<=0&&a.fireTime<=0&&a.reloadTime<=0&&a.ammo>0&&Math.abs(angleDiff(desired,a.yaw))<.18&&canSee&&!friendlyInLine(a,t,ctx.actors)){
        if(a.weapon.melee&&d>2.4){mx=dx/Math.max(1,d);mz=dz/Math.max(1,d);}else{
        const error=this.accuracy*(d>30?1.3:1)*(a.weapon.id==='dmr'||a.weapon.id==='marksman'?.8:1)*(1+this.suppression*1.2)*(Math.hypot(a.vx,a.vz)>4?1.25:1),prediction=this.difficulty==='veteran'?.08:.025;
        const tx=dx+t.vx*prediction+(this.rand()-.5)*error*d,tz=dz+t.vz*prediction+(this.rand()-.5)*error*d,ty=dy+(this.rand()-.5)*error*d*.45,l=Math.max(.01,Math.hypot(tx,ty,tz));
        ctx.shoot(a,{x:tx/l,y:ty/l,z:tz/l});a.fireTime=a.weapon.fireInterval*(this.difficulty==='recruit'?2.1:this.difficulty==='regular'?1.5:1.1);
        if(--this.burstLeft<=0){this.burstLeft=a.weapon.automatic?(a.weapon.id==='smg'||a.weapon.id==='pdw'?6:3):1;this.burstPause=this.difficulty==='recruit'?.65:this.difficulty==='veteran'?.22:.38;}
        }
      }
      if(ctx.grenade&&this.state!=='evade'&&this.grenades>0&&ctx.time>this.nextGrenade&&ctx.time-(this.engageAt??ctx.time)>8&&d>14&&d<27&&this.reaction<=0&&a.reloadTime<=0&&canSee){this.nextGrenade=ctx.time+7;if(!ctx.actors.some(ally=>ally.team===a.team&&ally.alive&&distance(ally,t)<7)&&this.rand()<(this.difficulty==='veteran'?.65:this.difficulty==='regular'?.35:.15)){ctx.grenade(a,{x:t.x,y:t.y+.3,z:t.z});this.grenades--;}}
      // Fumigène tactique : couvre un repli sous feu ou un objectif contesté (régulier/vétéran)
      if(ctx.smoke&&this.difficulty!=='recruit'&&this.smokes>0&&ctx.time>this.nextSmoke&&a.reloadTime<=0){
        const smokeTarget=shouldThrowSmoke(a,t,ctx.objectives,this.suppression);
        if(smokeTarget){this.nextSmoke=ctx.time+14;ctx.smoke(a,smokeTarget);this.smokes--;}
      }
    }else if(this.lastKnown&&this.state==='hold'&&this.role==='anchor'&&ctx.time<this.memoryUntil-3.5&&a.reloadTime<=0&&a.fireTime<=0&&a.ammo>a.weapon.mag*.45&&!a.weapon.melee){
      // Tir de suppression bref sur l'angle où l'ennemi vient de disparaître
      const dx=this.lastKnown.x-a.x,dz=this.lastKnown.z-a.z,d=Math.hypot(dx,dz);
      if(d>8&&d<46){
        const desired=Math.atan2(-dx,-dz);
        a.yaw+=angleDiff(desired,a.yaw)*Math.min(1,dt*8);
        if(Math.abs(angleDiff(desired,a.yaw))<.18&&this.burstPause<=0&&visible(this.eye(a),{x:this.lastKnown.x,y:1.35,z:this.lastKnown.z},ctx.map.props,ctx.dynamicProps)){
          const sx=dx/d+(this.rand()-.5)*.06,sy=(this.rand()-.5)*.03,sz=dz/d+(this.rand()-.5)*.06,l=Math.max(.01,Math.hypot(sx,sy,sz));
          ctx.shoot(a,{x:sx/l,y:sy/l,z:sz/l});
          a.fireTime=a.weapon.fireInterval*1.9;
          if(--this.burstLeft<=0){this.burstLeft=2;this.burstPause=.65;}
        }
      }
    }else if(Math.hypot(mx,mz)>.1){a.yaw+=angleDiff(Math.atan2(-mx,-mz),a.yaw)*Math.min(1,dt*5);a.pitch=0;}
    else if(this.state==='search'||this.state==='hold'){a.yaw+=Math.sin(ctx.time*.9+a.id)*dt*.65;a.pitch=Math.sin(ctx.time*.5+a.id)*.025;}
    a.crouch=this.state==='cover'&&(!this.goal||distance(a,this.goal)<1.7);
    for(const other of ctx.actors){if(other===a||!other.alive||Math.abs(other.y-a.y)>1.4)continue;const d=distance(a,other);if(d<1.05&&d>.02){mx+=(a.x-other.x)/d*(1.05-d);mz+=(a.z-other.z)/d*(1.05-d);}}
    const steering=steerCrowd(a,mx,mz,ctx.actors);mx=steering.x;mz=steering.z;
    const speed=(this.state==='evade'||this.state==='retreat'||this.state==='rotate'?5.5:a.crouch?1.8:this.target?3.6:4.1)*a.weapon.mobility,len=Math.max(1,Math.hypot(mx,mz));
    const h=a.crouch?1.02:1.63;
    const cols=ctx.dynamicProps?.length?combineCollisionBoxes(ctx.map.props,ctx.dynamicProps,a,8):ctx.map.props;
    const moved=moveCharacter(a,mx/len*speed*dt,mz/len*speed*dt,.39,cols,ctx.map.width,ctx.map.depth,h,this.grounded,ctx.actors,a,.38,ctx.map.groundHeight);
    const sep=resolveActorSeparation(moved,ctx.actors,a,cols,ctx.map.width,ctx.map.depth,.39,.38,h);
    const vert=verticalStep({x:sep.x,y:a.y,z:sep.z},this.vy,this.grounded,dt,cols,h,ctx.map.groundHeight);
    this.vy=vert.velocity;this.grounded=vert.grounded;
    a.vx=(sep.x-a.x)/Math.max(.0001,dt);a.vz=(sep.z-a.z)/Math.max(.0001,dt);a.x=sep.x;a.y=vert.y;a.z=sep.z;
    if(!a.crouch&&Math.hypot(a.vx,a.vz)>2&&ctx.time-this.lastStep>.55){this.lastStep=ctx.time;ctx.noises.push({x:a.x,y:a.y+.2,z:a.z,team:a.team,time:ctx.time,kind:'step',radius:this.state==='retreat'||this.state==='evade'?15:10});if(ctx.noises.length>80)ctx.noises.shift();}
    if(!this.target)this.engageAt=null;
    if(Math.hypot(a.vx,a.vz)<.3&&this.goal&&(distance(a,this.goal)>2||this.path.length===0))this.stuckTime+=dt;else this.stuckTime=0;
    if(this.stuckTime>1.7){this.nextPath=0;this.clearGoal();this.lastKnown=null;this.cover=null;this.stuckTime=0;this.nextThink=0;}
    if(a.hp<100&&ctx.time-a.lastDamaged>6)a.hp=Math.min(100,a.hp+dt*9);
  }
}
