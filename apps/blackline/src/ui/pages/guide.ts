import { DISTRICT_IDS, DISTRICTS } from '../../blackworld/districts.ts';
import { keyLabel, normalizeBindings } from '../../keybindings.ts';
import type { Profile, Settings } from '../../types.ts';
import { blacklineLogo, blackworldLogo } from '../brand-logos.ts';
import { escape } from '../format.ts';
import { icon } from '../icons.ts';

export type GuideTab = 'blackworld' | 'blackline';

interface GuideStep {
  title: string;
  tag: string;
  text: string;
  tip: string;
  art: string;
  symbol: string;
}

export const BLACKWORLD_GUIDE_STEPS: readonly GuideStep[] = [
  {
    title: 'Parcourez Blackowl librement.',
    tag: '01 / EXPLORATION',
    text: 'BlackWorld 2.0 vous plonge dans Blackowl, une métropole ouverte de 1 000 × 1 000 m répartie en 6 quartiers aux ambiances et dangers propres. Déplacez-vous à pied ou en véhicule, explorez chaque secteur pour débloquer le voyage rapide et consultez la carte complète pour placer un marqueur GPS.',
    tip: 'Sur mobile, tournez votre appareil en paysage. Appuyez sur M (ou touchez la mini-carte) pour ouvrir la carte de Blackowl, et sur T pour le téléphone OWL-OS (banque, GPS, missions, maison, Pass).',
    art: 'briefing',
    symbol: 'BW',
  },
  {
    title: 'Entrez dans les lieux et dialoguez.',
    tag: '02 / LIEUX & CITOYENS',
    text: 'Blackowl compte 88 bâtiments visitables et 27 archétypes : boutiques BW, armurerie, clinique, restaurant, cinéma, serre, banque ou chantier. Approchez-vous d’une porte ouverte ou d’un habitant puis interagissez. Les dialogues à choix [1] ou [2] influencent votre réputation et rapportent des BW.',
    tip: 'Visiter de nouveaux bâtiments et terminer des dialogues fait progresser vos succès ainsi que vos contrats quotidiens. Les citoyens suivent des routines : boutiques, cafés, repos, discussions.',
    art: 'movement',
    symbol: 'E',
  },
  {
    title: 'Conduisez et rejoignez votre maison.',
    tag: '03 / VÉHICULES & GARAGE',
    text: 'Montez dans une voiture ou une moto avec E, ou volez un véhicule du trafic — le conducteur est éjecté et fuit. Au volant, Sprint devient un boost et Saut tire le frein à main. La carrosserie absorbe les dégâts, mais passe par la fumée, le feu, puis l’explosion après 6 s : un coup fatal vous laisse 2 s pour sauter.',
    tip: 'Au plus 6 véhicules sont gérés à la fois ; un véhicule détruit réapparaît après 120 s. Votre maison dispose d’un garage de 2 places, d’une boîte aux lettres et de domotique (TV, PC, alarme).',
    art: 'movement',
    symbol: '⌁',
  },
  {
    title: 'Gérez factions et fusillades.',
    tag: '04 / FACTIONS & COMBAT',
    text: 'Chaque quartier abrite sa faction et son niveau de danger (★ à ★★★). Aucune fusillade n’éclate sans provocation : viser 1,5 s à moins de 22 m, tirer, infliger des dégâts ou toucher à un membre de faction suffit. Reprenez l’avantage avec les couverts, les toits et votre arsenal.',
    tip: 'Utilisez C ou CTRL (bouton BAS sur mobile) pour vous accroupir à couvert, et ESPACE (SAUT) pour franchir les murets. La vue seule ne rend jamais un citoyen hostile.',
    art: 'aim',
    symbol: '⊕',
  },
  {
    title: 'Quêtes, difficulté et boutique BW.',
    tag: '05 / PROGRESSION',
    text: 'Accomplissez vos 5 quêtes du jour, vos 5 quêtes hebdomadaires et les 30 succès pour accumuler BW et XP. Dépensez vos BW en ville ou dans l’onglet Boutique (armes, skins, tenues, véhicules, boosts). La difficulté (facile / normal / difficile) se change à tout moment, à l’accueil comme en pause.',
    tip: 'Chaque arme dispose de 200 niveaux de maîtrise et d’accessoires dans l’Arsenal. Le rendu suit la fréquence réelle de votre écran et adapte le LOD avant la résolution : la fluidité reste prioritaire.',
    art: 'collection',
    symbol: '✧',
  },
];

export const BLACKLINE_GUIDE_STEPS: readonly GuideStep[] = [
  {
    title: 'Bougez, observez, survivez.',
    tag: '01 / MOUVEMENT',
    text: 'Gardez une immersion constante à la première personne. Utilisez les couverts, gérez votre endurance en sprint, sautez (ESPACE) par-dessus les obstacles et accroupissez-vous (C ou CTRL : appui court pour basculer, maintien prolongé pour garder la posture, ou en sprint pour glisser).',
    tip: 'La mini-carte indique vos alliés et les accès aux toits. Un indicateur vous avertit dès qu’une grenade atterrit à proximité.',
    art: 'movement',
    symbol: '↗',
  },
  {
    title: 'Visez avant de tirer.',
    tag: '02 / COMBAT',
    text: 'La visée réduit fortement la dispersion. Adaptez votre cadence avec le sélecteur de tir (Auto, Rafale, Semi) et rechargez derrière un couvert. Votre sac transporte jusqu’à 5 éléments : armes, kit de soins (+60 PV), plaque d’armure ou grenades.',
    tip: 'Changer d’arme annule le rechargement en cours. Le SG-8 tire six plombs par cartouche ; le LM-60 offre 60 cartouches au prix d’une mobilité réduite.',
    art: 'aim',
    symbol: '⊕',
  },
  {
    title: 'Prenez de la hauteur.',
    tag: '03 / ÉCHELLES',
    text: 'Repérez les échelles jaunes sur les façades pour grimper rapidement sur les toits. Deux bâtiments par arène disposent aussi d’une entrée intérieure, d’escaliers et de fenêtres ouvertes pour contrôler les lignes de tir.',
    tip: 'Sauter vous détache instantanément d’une échelle. Les objectifs et caisses de ravitaillement au sol ne se capturent pas depuis un toit.',
    art: 'ladder',
    symbol: '▥',
  },
  {
    title: 'Jouez l’objectif.',
    tag: '04 / MODES',
    text: 'Match à mort : première équipe à 40 éliminations. Domination : capturez et tenez A, B et C jusqu’à 200 points. Point stratégique : sécurisez la zone tournante toutes les 40 s jusqu’à 150 points. Survie : une vie face à des vagues successives.',
    tip: 'Deux équipes présentes dans une même zone la contestent. Passez sur les caisses au sol pour récupérer soins et munitions.',
    art: 'objective',
    symbol: '◇',
  },
  {
    title: 'Coordonnez l’escouade et vos séries.',
    tag: '05 / ESCOUADE',
    text: 'Donnez des ordres tactiques à vos alliés IA (Assaut, Défense, Suivre, Libre) et enchaînez les éliminations sans tomber pour activer vos bonus de série : Radar tactique, Surcharge et Frappe.',
    tip: 'Les pièces gagnées avec l’XP servent à renforcer les rangs de puissance de chaque arme dans l’Arsenal.',
    art: 'collection',
    symbol: 'B/',
  },
];

function districtsMarkup(profile: Profile) {
  const bw = profile.blackworld;
  return `<div class="guide-districts">
    <div class="section-row">
      <h2><span>01</span> LES ${DISTRICT_IDS.length} SECTEURS &amp; BIOMES DE BLACKOWL</h2>
      <span class="quiet">SECTEURS, FACTIONS &amp; DANGER ${icon('shield')}</span>
    </div>
    <div class="bw-districts-grid">
      ${DISTRICT_IDS.map((id, idx) => {
        const d = DISTRICTS[id];
        const found = bw?.discoveredDistricts?.includes(id) ?? id === 'owl';
        const rep = bw?.reputation?.[id] ?? (id === 'owl' ? 20 : 0);
        const dangerLabel = d.dangerLevel === 0
          ? 'ZONE SÛRE'
          : `${'★'.repeat(d.dangerLevel)}${'☆'.repeat(3 - d.dangerLevel)}`;
        return `<article class="bw-district-card ${found ? 'discovered' : ''}" style="--district-accent:${d.accentHex}">
          <div class="bw-district-head">
            <span class="bw-district-num">${String(idx + 1).padStart(2, '0')}</span>
            <span class="bw-district-badge">${found ? 'DÉCOUVERT' : 'À EXPLORER'}</span>
          </div>
          <h3>${d.name}</h3>
          <span class="bw-district-tag">${d.tagline}</span>
          <p>${d.description}</p>
          <div class="bw-district-faction"><span>FACTION</span><strong>${escape(d.factionName)}</strong></div>
          <div class="bw-district-meta">
            <span>DANGER ${dangerLabel}</span>
            <span>RÉP. ${rep >= 0 ? `+${rep}` : rep}</span>
          </div>
        </article>`;
      }).join('')}
    </div>
  </div>`;
}

export function guideMarkup(
  profile: Profile,
  settings: Settings,
  mobile: boolean,
  tab: GuideTab = 'blackworld',
  activeStep?: number,
) {
  const isBW = tab === 'blackworld';
  const steps = isBW ? BLACKWORLD_GUIDE_STEPS : BLACKLINE_GUIDE_STEPS;
  const fallbackStep = isBW ? (profile.guideStep ?? 0) : 0;
  const step = Math.max(0, Math.min(steps.length - 1, activeStep ?? fallbackStep));
  const card = steps[step];
  const binds = normalizeBindings(settings.bindings);
  const key = (action: keyof typeof binds) => escape(binds[action].map(keyLabel).join(' / '));

  const controls = isBW
    ? (mobile
        ? [
            ['Déplacement', 'Joystick gauche'],
            ['Interagir', 'Bouton contextuel'],
            ['Dialogues', 'Choix tactiles [1] / [2]'],
            ['Carte GPS', 'Toucher la mini-carte'],
            ['Saut / Accroupir', 'Boutons SAUT / BAS'],
            ['Combat', 'Boutons TIR & VISÉE'],
          ]
        : [
            ['Déplacement', [key('forward'), key('left'), key('back'), key('right')].join(' · ')],
            ['Saut / Accroupir', key('jump') + ' / ' + key('crouch')],
            ['Interagir / Véhicule', key('interact')],
            ['Dialogues', 'Touches 1 / 2'],
            ['Smartphone / Villa', 'T'],
            ['Carte complète', 'M'],
     ['Missions, contrats & quêtes', key('missions')],
            ['Mode tir / Inspecter', 'X / I'],
            ['Pause', 'Échap / ' + key('pause')],
          ])
    : (mobile
        ? [
            ['Déplacement', 'Joystick gauche'],
            ['Regarder', 'Glissez à droite'],
            ['Saut / Accroupir', 'Boutons SAUT / BAS'],
            ['Tirer', 'TIR manuel ou auto'],
            ['Viser', 'Bouton VISÉE'],
            ['Échelle', 'MONTER / DESCENDRE'],
            ['Armes', 'Emplacements en bas'],
          ]
        : [
            ['Déplacement', [key('forward'), key('left'), key('back'), key('right')].join(' · ')],
            ['Saut / Accroupir', key('jump') + ' / ' + key('crouch')],
            ['Sprint', key('sprint')],
            ['Viser / Tirer', 'Clic droit / gauche'],
            ['Recharger / Mêlée', key('reload') + ' / ' + key('melee')],
            ['Échelle', key('interact')],
            ['Ordres escouade', 'F1 · F2 · F3'],
            ['Pause', 'Échap / ' + key('pause')],
          ]);

  const isLastStep = step === steps.length - 1;
  const sideCta = isBW
    ? `<button type="button" class="primary-button" id="bw-deploy">ENTRER DANS BLACKWORLD</button>`
    : `<button type="button" class="secondary-button" data-guide-training>JOUER EN RECRUE</button>`;

  return `<section class="sub-screen guide-screen ${isBW ? 'guide-mode-bw' : 'guide-mode-bl'}">
    <div class="eyebrow"><span class="line"></span> GUIDE DE JEU</div>
    <h1 class="page-title">${isBW ? 'GUIDE BLACKWORLD' : 'GUIDE BLACKLINE'}<span>.</span></h1>
    <p class="page-intro">${isBW
      ? 'Tout ce qu’il faut pour explorer Blackowl, comprendre ses 6 quartiers, interagir avec les habitants et progresser.'
      : 'Prenez vos repères en arènes tactiques : déplacements, tir, hauteur, objectifs et escouade.'}</p>

    <div class="guide-tabs" role="tablist" aria-label="Parties du guide">
      <button type="button" role="tab" aria-selected="${isBW}" data-guide-tab="blackworld" class="guide-tab guide-tab-bw ${isBW ? 'active' : ''}">
        ${blackworldLogo('mark')}
        <span><b>BLACKWORLD</b><small>Monde ouvert &amp; 6 quartiers</small></span>
      </button>
      <button type="button" role="tab" aria-selected="${!isBW}" data-guide-tab="blackline" class="guide-tab guide-tab-bl ${!isBW ? 'active' : ''}">
        ${blacklineLogo('mark')}
        <span><b>BLACKLINE</b><small>Modes classiques &amp; arènes</small></span>
      </button>
    </div>

    <nav class="guide-steps cols-${steps.length}" aria-label="Étapes du guide">
      ${steps.map((s, i) => `<button type="button" data-guide-step="${i}" class="${step === i ? 'active' : ''} ${i < step ? 'done' : ''}" aria-current="${step === i ? 'step' : 'false'}"><b>${String(i + 1).padStart(2, '0')}</b><span>${s.tag.split(' / ')[1]}</span></button>`).join('')}
    </nav>

    <div class="guide-layout">
      <article class="guide-card">
        <div class="guide-art guide-${card.art}" aria-hidden="true">
          <div class="guide-grid"></div>
          <span class="guide-symbol">${card.symbol}</span>
          <i></i>
          <b>${card.tag}</b>
        </div>
        <div class="guide-copy">
          <span class="tiny-overline">${card.tag}</span>
          <h2>${card.title}</h2>
          <p>${card.text}</p>
          <div class="guide-tip"><b>CONSEIL TERRAIN</b><span>${card.tip}</span></div>
          <div class="guide-actions">
            <button type="button" class="secondary-button" data-guide-step="${step - 1}" ${step === 0 ? 'disabled' : ''}>PRÉCÉDENT</button>
            ${isLastStep
              ? '<button type="button" class="primary-button" data-guide-finish>TERMINER LE GUIDE →</button>'
              : `<button type="button" class="primary-button" data-guide-step="${step + 1}">SUIVANT →</button>`}
          </div>
        </div>
      </article>
      <aside class="guide-controls">
        <span class="tiny-overline">VOS COMMANDES / ${mobile ? 'MOBILE' : 'PC'}</span>
        <h2>Les essentiels.</h2>
        ${controls.map(([label, value]) => `<div><span>${label}</span><kbd>${value}</kbd></div>`).join('')}
        <small>Commandes et réglages : dans les paramètres de votre compte mAI (Applications → Blackline).</small>
        ${sideCta}
        <small>${profile.guideComplete ? 'Guide terminé. Vous pouvez le relire à tout moment.' : 'Vous pouvez quitter et reprendre le guide à tout moment.'}</small>
      </aside>
    </div>

    <section class="sub-card save-panel" id="save-panel" aria-labelledby="save-panel-title">
      <div class="section-row">
        <h2 id="save-panel-title"><span>SAUVEGARDE</span> LOCALE &amp; TRANSFERT JSON</h2>
        <span class="quiet">PROGRESSION SUR CET APPAREIL</span>
      </div>
      <p>Votre progression est stockée localement sur cet appareil. Exportez-la régulièrement en JSON pour disposer d’une copie de secours.</p>
      <div class="guide-actions">
        <button type="button" class="secondary-button" data-save-export>EXPORTER JSON</button>
        <label class="secondary-button" style="cursor:pointer;">IMPORTER JSON<input type="file" accept="application/json,.json" data-save-import hidden></label>
        <button type="button" class="text-button" data-save-reset>RÉINITIALISER</button>
      </div>
    </section>

    ${isBW ? districtsMarkup(profile) : ''}
  </section>`;
}
