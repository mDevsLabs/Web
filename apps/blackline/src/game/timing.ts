// Pas fixe : mouvement, timers et IA identiques quel que soit le FPS (jusqu'à 10 FPS).
export const SIMULATION_HZ=120;
export const SIMULATION_STEP=1/SIMULATION_HZ;
/** Temps de frame maximal absorbé (évite la spirale de la mort sous 10 FPS). */
export const MAX_FRAME_TIME=.1;

/** Accumulateur à pas fixe : simulation déterministe à 120 Hz, rendu interpolé via `alpha`. */
export class FixedStepClock{
  accumulator=0;
  constructor(readonly step=SIMULATION_STEP,readonly maxFrame=MAX_FRAME_TIME){}
  /**
   * Ajoute le temps écoulé et renvoie le nombre de pas fixes à simuler.
   * `maxSteps` plafonne le rattrapage : au-delà (très bas FPS), on abandonne le
   * retard accumulé et on passe en « slow-motion » plutôt que d'empiler une
   * douzaine de pas d'IA par frame — c'est ce qui faisait chuter un CPU à 3 FPS.
   */
  advance(elapsed:number,maxSteps=Infinity):number{
    const time=Number.isFinite(elapsed)?Math.min(this.maxFrame,Math.max(0,elapsed)):0;
    this.accumulator+=time;
    let steps=Math.floor((this.accumulator+1e-9)/this.step);
    if(steps>maxSteps){steps=maxSteps;this.accumulator=0;}
    else this.accumulator=Math.max(0,this.accumulator-steps*this.step);
    return steps;
  }
  /** Fraction [0,1) entre l'avant-dernier et le dernier état simulé. */
  get alpha():number{return Math.min(1,Math.max(0,this.accumulator/this.step));}
  reset():void{this.accumulator=0;}
}
