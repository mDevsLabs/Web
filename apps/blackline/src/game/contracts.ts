import type { Actor } from '../ai.ts';
import type { BlackWorldSnapshot } from '../blackworld/blackworld-controller.ts';
import type { Supply } from '../mission.ts';
import type { MatchResult,Objective } from '../types.ts';
import type { World } from '../world.ts';
import type { PerformanceStats } from './perf-telemetry.ts';
export type { PerformanceStats } from './perf-telemetry.ts';
export type GameState='menu'|'playing'|'paused'|'dead'|'ending';
export interface HUDData {
  state:GameState;hp:number;armor?:number;ammo:number;reserve:number;weapon:string;weaponId:string;reload:number;tacticalReload?:boolean;grenades:number;
  smokes?:number;flashes?:number;armorPlates?:number;fireMode?:'auto'|'burst'|'semi';inspecting?:boolean;
  classicOrder?:'follow'|'hold'|'assault';uavActive?:boolean;overchargeActive?:boolean;flashBlind?:number;holdingBreath?:boolean;
  stamina:number;sprinting?:boolean;sprintExhausted?:boolean;score:[number,number];target:number;remaining:number;elapsed:number;mode:string;wave:number;nextWave:number;
  kills:number;deaths:number;streak:number;playerScore?:number;yaw:number;hit:number;headshot:boolean;damage:number;fps:number;resolution:string;perfStats?:PerformanceStats;
  objectives:Objective[];actors:Actor[];player:Actor;map:World['map'];aiming:boolean;scoreboard:boolean;
  ladderLabel?:string;autoFiring?:boolean;grenadeFuse?:number;grenadeDanger:boolean; traversalHint:string; elevation:number; posture?:'stand'|'crouch'|'slide'|'air'|'seated'; jumpKey?:string; crouchKey?:string; scoped:boolean;opticSize?:number;opticX?:number;opticY?:number;weaponLevel?:number;
  /** Opacité 0–1 du voile de fumée devant la caméra. */
  smokeVeil?:number;
  /** Vrai pendant la séquence de lancer d'une grenade. */
  throwing?:boolean;
  supplies:Supply[];pointIndex:number;pointNext:number;pointRemaining:number;
  blackworld?:BlackWorldSnapshot|null;
  bwBalance?:number;
}
export interface GameHooks {
  hud:(data:HUDData)=>void;state:(state:GameState)=>void;event:(type:string,data:Record<string,unknown>)=>void;
  end:(result:MatchResult)=>void;performance:(fps:number,resolution:string,stats?:PerformanceStats)=>void;
}
