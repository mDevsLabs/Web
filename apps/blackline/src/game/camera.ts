import type { Game } from '../game.ts';
import { obscuredBySmoke } from './smoke.ts';
import { reticleEnemy } from './targeting.ts';

export function crosshairEnemy(this:Game,padding=0){
  const a=this.player;
  const target=reticleEnemy(a,this.actors??[],this.world.map.props,this.eye(a),padding,this.world.dynamicCollisionBoxes?.()??[]);
  if(!target)return null;
  // L'aide à la visée ne traverse pas un nuage dense : la fumée masque
  // réellement la cible, pour le joueur comme pour les bots.
  if(obscuredBySmoke(this.eye(a),this.eye(target),this.smokeClouds,this.time))return null;
  return !this.blackworld||this.blackworld.isHostile(target)?target:null;
}
