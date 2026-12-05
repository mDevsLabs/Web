/**
 * Arbre de dialogue en 5 échanges construit autour d'un script du catalogue :
 * 0 accueil (mémoire du PNJ, jour/nuit) → 1 ambiance du quartier → 2 réponse
 * à la question → 3 décision (choix du script, récompense) → 4 adieu.
 */

import type { DistrictId } from '../types.ts';
import type { DialogueScript } from './dialogue-catalog.ts';

export const DIALOGUE_STEPS = 5;
/** Index de l'échange où le joueur prend la décision récompensée du script. */
export const DIALOGUE_DECISION_STEP = 3;

export interface DialogueContext {
  script: DialogueScript;
  npcName: string;
  district: DistrictId;
  role: 'citizen' | 'defender';
  /** Nombre de conversations déjà terminées avec ce script (mémoire locale). */
  memory: number;
  night: boolean;
  seed: number;
}

export interface DialogueLine {
  text: string;
  choices: [string, string];
  /** Vrai à l'échange de décision : les choix sont ceux du script, avec récompense. */
  decision: boolean;
}

const SITUATIONS: Record<DistrictId, [string, string]> = {
  owl: [
    'La place centrale grouille de monde, mais les patrouilles se font rares depuis quelques jours.',
    'Les commerçants d’Owl ferment plus tôt, tout le monde guette la prochaine fusillade.',
  ],
  sylva: [
    'Sous la canopée, on entend tout : les pas, les murmures, et parfois des armes qu’on arme.',
    'Les serres de Sylva nourrissent la moitié de la ville, alors forcément, on les convoite.',
  ],
  givremur: [
    'Le froid ralentit tout le monde ici, sauf les pillards qui visent les labos cryo.',
    'À Givremur, une panne de chauffage peut faire plus de dégâts qu’une fusillade.',
  ],
  braise: [
    'Les fonderies tournent encore, mais la fumée cache bien des mauvaises intentions.',
    'À Braise, on répare tout, même les armes de ceux qu’on ne devrait pas aider.',
  ],
  port_aigue: [
    'Les docks reçoivent des conteneurs que personne ne réclame. Ça ne sent pas bon.',
    'Les marins racontent qu’un nouveau gang contrôle les quais la nuit.',
  ],
  apex_chantier: [
    'Les grues ne s’arrêtent jamais, et les vigiles du chantier sont à cran.',
    'Les bureaux d’Apex attirent les pirates : chaque terminal vaut de l’or.',
  ],
  foret_est: [
    'Les chênes et les fougères forment un vrai havre de paix, loin du vacarme des boulevards.',
    'Au crépuscule, les lucioles s’illuminent le long du Ruisseau d’Émeraude.',
  ],
  montagnes_ouest: [
    'La poudreuse est parfaite aujourd’hui sur les deux pistes de luge depuis le Refuge du Sommet !',
    'Le télésiège tourne en continu : la vue sur tout Blackowl depuis 44 m d’altitude est incroyable.',
  ],
  lac_nord: [
    'L’eau est si limpide près des pontons qu’on voit les bancs de truites et de carpes koï nager dessous.',
    'Beaucoup de promeneurs louent une barque au ponton central pour rejoindre l’Île du Belvédère.',
  ],
  zoo_sud: [
    'Les soigneurs veillent sur chaque biome, de la plaine africaine jusqu’à la banquise des manchots.',
    'Avez-vous traversé la Grande Volière dôme ? Les perroquets y volent juste au-dessus des visiteurs !',
  ],
};

const THREAT_ANSWERS: Record<DistrictId, string> = {
  owl: 'Des éclaireurs sans insigne, ils testent nos réactions avant de frapper.',
  sylva: 'Des braconniers armés qui se cachent dans les parcs, difficiles à repérer.',
  givremur: 'Une bande qui dévalise les caissons cryo pour revendre les réserves.',
  braise: 'Les écumeurs de Braise, ils rackettent les forgerons depuis l’incendie.',
  port_aigue: 'Les corsaires des docks, ils débarquent vite et repartent encore plus vite.',
  apex_chantier: 'Des pirates informatiques escortés par des gros bras, toujours près des bureaux.',
  foret_est: 'Ici la forêt est une réserve protégée : aucun groupe armé ne vient troubler la faune.',
  montagnes_ouest: 'Le seul vrai danger ici, c’est de prendre un virage de luge un peu trop vite !',
  lac_nord: 'Aucun danger sur le lac, juste des courants doux autour des îles et des pontons.',
  zoo_sud: 'Le zoo est entièrement sécurisé : seuls les soigneurs et les visiteurs circulent dans les allées.',
};

const SUPPLY_ANSWERS: Record<DistrictId, string> = {
  owl: 'La Boutique BW de la place a tout ce qu’il faut, et l’armurerie n’est pas loin.',
  sylva: 'La serre partage ses récoltes avec ceux qui protègent le quartier.',
  givremur: 'Les labos cryo gardent des caissons d’armure pour les urgences.',
  braise: 'Passez à la forge : les établis ont toujours des munitions et des grenades.',
  port_aigue: 'Les hangars du port débordent d’équipement, il suffit de savoir où chercher.',
  apex_chantier: 'Les conteneurs du chantier contiennent armure et fumigènes, servez-vous.',
  foret_est: 'Passez au Pavillon des Gardes Forestiers à l’entrée Est, ils ont des soins et cartes des sentiers.',
  montagnes_ouest: 'Le Chalet des Cimes en bas et le Refuge en haut servent boissons chaudes et équipements.',
  lac_nord: 'La Capitainerie du Lac prête des barques et offre de quoi se rafraîchir sur le quai principal.',
  zoo_sud: 'La Clinique Vétérinaire et le Pavillon d’Accueil du Zoo proposent soins, boissons et infos sur les espèces.',
};

const ROLE_QUESTIONS: Record<'citizen' | 'defender', [string, string]> = {
  citizen: ['Vous avez besoin d’aide ?', 'Vous vous sentez en sécurité ici ?'],
  defender: ['Votre escouade tient le coup ?', 'Il vous faudrait des renforts ?'],
};

const ROLE_ANSWERS: Record<'citizen' | 'defender', [string, string]> = {
  citizen: [
    'Justement, il y a quelque chose…',
    'Pas vraiment, et c’est pour ça que je vous arrête.',
  ],
  defender: [
    'On tient, mais de justesse. Écoutez plutôt…',
    'Toujours, mais d’abord il faut régler un problème.',
  ],
};

function opening(ctx: DialogueContext): string {
  const intro =
    ctx.memory <= 0
      ? `On ne se connaît pas encore : ${ctx.npcName}, ${ctx.script.speakerTitle.charAt(0).toLowerCase()}${ctx.script.speakerTitle.slice(1)}.`
      : ctx.memory < 3
        ? 'Tiens, vous revoilà ! On s’est déjà parlé, vous vous souvenez ?'
        : 'Toujours un plaisir de vous revoir, vous êtes un habitué maintenant.';
  return ctx.night ? `Vous traînez dehors à cette heure-ci ? ${intro}` : intro;
}

/** Construit la réplique de l'échange `step` en fonction des choix déjà faits (`path`). */
export function dialogueLine(ctx: DialogueContext, step: number, path: readonly number[]): DialogueLine {
  const pick = (i: number) => (path[i] === 1 ? 1 : 0);
  switch (step) {
    case 0:
      return {
        text: opening(ctx),
        choices: ['Salut ! Comment ça se passe par ici ?', 'Droit au but : qu’est-ce qui se trame ?'],
        decision: false,
      };
    case 1: {
      const tone = pick(0) === 0 ? 'Gentil de demander.' : 'Direct, j’aime ça.';
      return {
        text: `${tone} ${SITUATIONS[ctx.district][Math.abs(ctx.seed) % 2]}`,
        choices: ['Qui pose problème en ce moment ?', 'Où trouver de quoi s’équiper ?'],
        decision: false,
      };
    }
    case 2:
      return {
        text: pick(1) === 0 ? THREAT_ANSWERS[ctx.district] : SUPPLY_ANSWERS[ctx.district],
        choices: ROLE_QUESTIONS[ctx.role],
        decision: false,
      };
    case 3:
      return {
        text: `${ROLE_ANSWERS[ctx.role][pick(2)]} ${ctx.script.greeting}`,
        choices: [ctx.script.choices[0].label, ctx.script.choices[1].label],
        decision: true,
      };
    default:
      return {
        text: ctx.script.choices[pick(DIALOGUE_DECISION_STEP)].reply,
        choices: ['À plus tard !', 'Restez prudent.'],
        decision: false,
      };
  }
}

/** Récompense pleine au premier échange avec ce script, moitié ensuite. */
export function dialogueRewardScale(memory: number): number {
  return memory <= 0 ? 1 : 0.5;
}
