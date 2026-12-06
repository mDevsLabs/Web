import type { AIContext } from './ai.ts';
import { distance } from './math.ts';
import { hardpointAt } from './mission.ts';
import type { Vec2 } from './types.ts';

export type TacticalRole='assault'|'anchor'|'flanker';
export type SquadOrder={position:Vec2;kind:'advance'|'hold'|'flank'|'rotate';expires:number;};
export const roleFor=(id:number):TacticalRole=>id%3===0?'flanker':id%3===1?'assault':'anchor';

/** Decisions use public objectives and time-stamped observations, never hidden opponents. */
export function squadOrders(ctx:AIContext){
  const orders=new Map<number,SquadOrder>();
  const enterables=ctx.map.props.filter(p=>p.kind==='building'&&p.enterable);
  for(const team of [0,1] as const){
    const allies=ctx.actors.filter(a=>a.alive&&!a.player&&a.team===team).sort((a,b)=>a.id-b.id);
    const reports=[...(ctx.intel?.[team].values()??[])].filter(r=>ctx.time-r.time<3.5).sort((a,b)=>b.time-a.time);
    const assigned=new Map<string,number>();
    let flankSide=1;
    for(const a of allies){
      const role=roleFor(a.id);let point:Vec2|null=null,kind:SquadOrder['kind']='advance';
      const pOrder=team===0?ctx.playerOrder:undefined;
      if(pOrder==='follow'){
        const buddy=ctx.actors.find(p=>p.player&&p.team===0&&p.alive);
        if(buddy){
          const side=a.id%2?1:-1;
          point={x:buddy.x-Math.cos(buddy.yaw)*side*3.2+Math.sin(buddy.yaw)*3.2,z:buddy.z+Math.sin(buddy.yaw)*side*3.2+Math.cos(buddy.yaw)*3.2};
          kind='advance';
        }
      }else if(pOrder==='hold'){
        if(ctx.objectives.length){
          const active=ctx.mode==='hardpoint'?ctx.objectives[hardpointAt(ctx.time,ctx.objectives.length).index]:ctx.objectives[a.id%ctx.objectives.length];
          point=active;kind='hold';
        }else{
          const buddy=ctx.actors.find(p=>p.player&&p.team===0&&p.alive);
          if(buddy){point={x:buddy.x+(a.id%2?3:-3),z:buddy.z+2.5};kind='hold';}
        }
      }else if(pOrder==='assault'&&ctx.objectives.length){
        const active=ctx.mode==='hardpoint'?ctx.objectives[hardpointAt(ctx.time,ctx.objectives.length).index]:ctx.objectives.find(o=>o.owner!==0)??ctx.objectives[a.id%ctx.objectives.length];
        point=active;kind='advance';
      }
      if(!point){
      if(ctx.mode==='hardpoint'&&ctx.objectives.length){
        const rotation=hardpointAt(ctx.time,ctx.objectives.length),early=rotation.remaining<12&&role==='flanker';
        point=ctx.objectives[early?rotation.nextIndex:rotation.index];kind=early?'rotate':role==='anchor'?'hold':'advance';
      }else if(ctx.mode==='domination'&&ctx.objectives.length){
        point=[...ctx.objectives].sort((p,q)=>{
          const score=(o:typeof p)=>distance(a,o)*.5+(o.owner===team?(role==='anchor'?2:27):0)+(assigned.get(o.id)??0)*12-(o.contested?14:0);
          return score(p)-score(q);
        })[0];kind=role==='anchor'?'hold':'advance';
        const objective=point as typeof ctx.objectives[number];assigned.set(objective.id,(assigned.get(objective.id)??0)+1);
      }else if(reports.length){
        // Focus de cible partagé : privilégie le signalement le plus proche de l'escouade
        point=reports[0].position;kind=role==='flanker'?'flank':role==='anchor'?'hold':'advance';
      }
      if(!point){const buddy=ctx.actors.find(p=>p.player&&p.team===team&&p.alive);if(buddy&&ctx.mode!=='survival'&&distance(a,buddy)>15){point={x:buddy.x,z:buddy.z};kind=role==='anchor'?'hold':'advance';}else continue;}
      }
      // Flanquement croisé : les flankers alternent l'axe latéral gauche/droite autour de la menace.
      const spawn=ctx.map.spawns[team][0],observed=ctx.mode!=='hardpoint'&&ctx.mode!=='domination',dx=point.x-spawn.x,dz=point.z-spawn.z,len=Math.max(1,Math.hypot(dx,dz));
      let destination={...point};
      if(role==='flanker'&&kind!=='rotate'&&ctx.mode!=='hardpoint'){
        const side=flankSide;flankSide=-flankSide;
        destination={x:point.x+dz/len*side*8,z:point.z-dx/len*side*8};
        kind='flank';
      }else if(role==='anchor'&&observed){
        // Un anchor ou tireur de précision exploite un bâtiment visitable proche s'il offre un bon angle
        const vantage=(a.weapon.id==='dmr'||a.weapon.id==='marksman')
          ?enterables.find(b=>distance(b,point)>16&&distance(b,point)<52&&distance(b,a)<36)
          :undefined;
        destination=vantage?{x:vantage.x-vantage.w*.18,z:vantage.z}:{x:point.x-dx/len*13,z:point.z-dz/len*13};
      }else if(role==='anchor'&&!observed){
        destination={x:point.x+(a.id%2?1:-1)*1.8,z:point.z+1.4};
      }
      const cell=ctx.nav.nearest(destination);if(cell<0)continue;
      orders.set(a.id,{position:ctx.nav.point(cell),kind,expires:ctx.time+1.4});
    }
  }
  return orders;
}
