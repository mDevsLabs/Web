import { labelForMood, type MusicMoodId } from "./types";

/**
 * Métadonnées éditoriales générées en français pour les pistes locales
 * embarquées dans `public/music/`.
 *
 * Ces descriptions, genres, ambiances et tags enrichissent automatiquement
 * les MP3 locaux (sans champ artiste) et servent aussi à la recherche interne,
 * aux mix automatiques et à l'assistant mAI Music.
 */

export type LocalTrackEditorialMeta = {
  album?: string | null;
  description: string;
  genre: string;
  isFeatured?: boolean;
  mood: MusicMoodId;
  tags: string[];
  title?: string;
};

export const LOCAL_TRACK_METADATA_BY_SLUG: Record<
  string,
  LocalTrackEditorialMeta
> = {
  bankroll: {
    album: "mAI Originals",
    description:
      "Un titre hip-hop affirmé et énergique porté par un flow percutant, célébrant l'ambition, l'indépendance et l'envie de tracer sa propre route sans suivre les règles établies.",
    genre: "Hip-Hop",
    isFeatured: true,
    mood: "energie",
    tags: ["hip-hop", "rap", "ambition", "confiance", "energie"],
  },
  "bay-from-above": {
    album: "mAI Originals",
    description:
      "Une ballade indie pop lumineuse et apaisante contemplant une baie vue du ciel, entre marais côtiers, dunes mouvantes, oiseaux marins et voiliers s'éloignant vers le large.",
    genre: "Indie Pop",
    mood: "detente",
    tags: ["indie-pop", "baie", "nature", "calme", "detente"],
    title: "Bay from Above",
  },
  "celestial-drift": {
    album: "mAI Originals",
    description:
      "Une escapade sonore aérienne et cosmique pensée pour ralentir le rythme, évoquant une dérive paisible entre nébuleuses et horizons silencieux.",
    genre: "Ambient",
    mood: "detente",
    tags: ["ambient", "spatial", "calme", "evasion", "detente"],
  },
  "cybernetic-decay": {
    album: "mAI Originals",
    description:
      "Une pièce électronique futuriste aux teintes sombres et hypnotiques, inspirée d'un univers cybernétique où résonnent textures synthétiques et tension nocturne.",
    genre: "Électro",
    mood: "nuit",
    tags: ["electro", "cyberpunk", "sombre", "futuriste", "synthe"],
  },
  "deep-ocean-calm": {
    album: "mAI Originals",
    description:
      "Une immersion sonore paisible et profonde évoquant le calme des abysses et le mouvement régulier des vagues, idéale pour décompresser ou méditer.",
    genre: "Ambient",
    mood: "detente",
    tags: ["ambient", "ocean", "calme", "profond", "detente"],
  },
  "digital-cosmos": {
    album: "mAI Originals",
    description:
      "Une exploration électronique spatiale mêlant pulsations numériques et nappes cosmiques, conçue pour accompagner les longues sessions de concentration et de création.",
    genre: "Électro",
    mood: "focus",
    tags: ["electro", "cosmos", "numerique", "spatial", "focus"],
  },
  "direction-dubai": {
    album: "mAI Originals",
    description:
      "Un morceau de rap français déterminé sur la persévérance et la réussite, mêlant rêves d'évasion en première classe, travail acharné et envie d'avancer malgré les obstacles.",
    genre: "Rap FR",
    mood: "energie",
    tags: ["rap-fr", "motivation", "reussite", "voyage", "ambition"],
    title: "Direction Dubaï",
  },
  dreamy: {
    album: "mAI Originals",
    description:
      "Une parenthèse douce et enveloppante aux harmonies flottantes, idéale pour accompagner les moments de concentration calme, de lecture ou de rêverie.",
    genre: "Lo-Fi",
    mood: "chill",
    tags: ["lofi", "chill", "douceur", "focus", "detente"],
  },
  "euphoria-rising": {
    album: "mAI Originals",
    description:
      "Une montée électronique lumineuse et entraînante qui gagne en intensité mesure après mesure, taillée pour stimuler la motivation et l'énergie positive.",
    genre: "Électro",
    isFeatured: true,
    mood: "energie",
    tags: ["electro", "euphorie", "energie", "dynamique", "motivation"],
  },
  "euphoric-horizons": {
    album: "mAI Originals",
    description:
      "Une fresque électronique solaire et ascendante portée par des synthés ouverts et une rythmique vibrante, idéale pour relancer l'élan créatif vers de nouveaux horizons.",
    genre: "Électro",
    mood: "energie",
    tags: ["electro", "euphorie", "horizons", "energie", "positif"],
    title: "Euphoric Horizons",
  },
  "furia-noturna": {
    album: "mAI Originals",
    description:
      "Un morceau nocturne nerveux et intense aux accents brésiliens, porté par des basses incisives et un tempo soutenu pour les sessions nocturnes pleines d'adrénaline.",
    genre: "Électro",
    mood: "nuit",
    tags: ["electro", "nuit", "intense", "adrenaline", "rythme"],
    title: "Fúria Noturna",
  },
  "good-old-days": {
    album: "mAI Originals",
    description:
      "Une chanson pop nostalgique et chaleureuse évoquant le retour dans les rues de son enfance et la beauté précieuse des instants que l'on regrettera un jour.",
    genre: "Pop",
    mood: "detente",
    tags: ["pop", "nostalgie", "souvenirs", "melodie", "detente"],
  },
  "green-screen-door": {
    album: "mAI Originals",
    description:
      "Une ballade indie pop sincère et intime autour des liens familiaux discrets et des petits détails du quotidien qui traversent les années sans s'effacer.",
    genre: "Indie Pop",
    mood: "chill",
    tags: ["indie-pop", "chill", "intime", "emotion", "souvenirs"],
  },
  "midnight-study": {
    album: "mAI Originals",
    description:
      "Une boucle feutrée et apaisante pensée pour les sessions tardives d'étude, de lecture ou de code, alliant douceur nocturne et concentration continue.",
    genre: "Lo-Fi",
    mood: "focus",
    tags: ["lofi", "focus", "etude", "minuit", "concentration"],
  },
  "mirror-on-the-wall": {
    album: "mAI Originals",
    description:
      "Un titre pop émouvant et introspectif sur le regard porté sur soi, les doutes face au miroir et la quête d'apaisement et de confiance intérieure.",
    genre: "Pop",
    mood: "nuit",
    tags: ["pop", "introspection", "emotion", "confiance", "miroir"],
  },
  "neo-pulse": {
    album: "mAI Originals",
    description:
      "Une impulsion synthwave électrique et rythmée aux sonorités futuristes, idéale pour garder un rythme constant pendant le code ou l'entraînement.",
    genre: "Synthwave",
    mood: "energie",
    tags: ["synthwave", "futuriste", "pulse", "energie", "electro"],
  },
  "neon-drive": {
    album: "mAI Originals",
    description:
      "Une virée nocturne en synthwave portée par des nappes rétro-futuristes et un élan régulier, parfaite pour rouler de nuit ou coder sous les néons.",
    genre: "Synthwave",
    mood: "nuit",
    tags: ["synthwave", "neon", "route", "nuit", "retro"],
  },
  "neon-horizons": {
    album: "mAI Originals",
    description:
      "Un voyage synthwave lumineux et rétro-futuriste traversé de nappes néon, taillé pour garder le cap lors de longues sessions de travail ou de route nocturne.",
    genre: "Synthwave",
    isFeatured: true,
    mood: "focus",
    tags: ["synthwave", "neon", "retro", "focus", "nuit"],
  },
  "neon-skyline": {
    album: "mAI Originals",
    description:
      "Un panorama synthwave nocturne illuminé par les gratte-ciel et les reflets néon, mêlant pulsations rétro-futuristes et atmosphère urbaine immersive.",
    genre: "Synthwave",
    mood: "nuit",
    tags: ["synthwave", "neon", "ville", "nuit", "retro"],
    title: "Neon Skyline",
  },
  "night-pages": {
    album: "mAI Originals",
    description:
      "Une parenthèse lo-fi calme et feutrée, taillée pour tourner des pages tard le soir, écrire au calme ou se concentrer dans une atmosphère douce.",
    genre: "Lo-Fi",
    mood: "focus",
    tags: ["lofi", "lecture", "nuit", "focus", "calme"],
  },
  "obsidian-pulse": {
    album: "mAI Originals",
    description:
      "Une pièce électronique sombre et magnétique aux textures d'obsidienne, soutenue par une pulsation profonde parfaite pour les ambiances nocturnes et immersives.",
    genre: "Électro",
    mood: "nuit",
    tags: ["electro", "sombre", "nuit", "pulse", "atmospherique"],
  },
  "one-in-space": {
    album: "mAI Originals",
    description:
      "Une ballade cosmique et nostalgique évoquant l'enfance, les souvenirs qui s'estompent et le lien invisible qui persiste même à travers l'immensité de l'espace.",
    genre: "Ambient",
    mood: "nuit",
    tags: ["espace", "nostalgie", "souvenirs", "cosmos", "emotion"],
  },
  paradise: {
    album: "mAI Originals",
    description:
      "Un morceau pop lumineux et libérateur où une rencontre illumine soudain les rues sombres de la ville et ouvre l'horizon vers un nouveau départ.",
    genre: "Pop",
    mood: "epique",
    tags: ["pop", "lumiere", "espoir", "ville", "epique"],
  },
  "problem-child": {
    album: "mAI Originals",
    description:
      "Un hymne hip-hop rebelle et sans filtre qui assume sa différence, porté par un message d'indépendance, de résilience et de détermination face aux critiques.",
    genre: "Hip-Hop",
    mood: "energie",
    tags: ["hip-hop", "rap", "rebelle", "independant", "resilience"],
  },
  skyward: {
    album: "mAI Originals",
    description:
      "Un titre hip-hop ambitieux et déterminé sur l'ascension par le travail acharné, l'envie de tout créer soi-même et de viser toujours plus haut.",
    genre: "Hip-Hop",
    mood: "energie",
    tags: ["hip-hop", "rap", "ambition", "motivation", "energie"],
    title: "Skyward",
  },
  "souvenirs-d-enfance": {
    album: "mAI Originals",
    description:
      "Une chanson française tendre et lumineuse dédiée aux amis d'enfance, aux fous rires partagés et à l'insouciance des jeux d'autrefois qui restent gravés dans le cœur.",
    genre: "Chanson FR",
    mood: "detente",
    tags: ["chanson-fr", "enfance", "souvenirs", "nostalgie", "detente"],
    title: "Souvenirs D'enfance",
  },
  "sovereign-ascent": {
    album: "mAI Originals",
    description:
      "Une montée cinématique ample et solennelle au souffle épique, taillée pour accompagner les moments décisifs, les projets ambitieux et les grandes perspectives.",
    genre: "Cinématique",
    mood: "epique",
    tags: ["cinematique", "epique", "ascension", "grandiose", "orchestral"],
  },
  "starlight-odyssey": {
    album: "mAI Originals",
    description:
      "Une odyssée lumineuse à travers les étoiles mêlant grandeur spatiale et élans mélodiques, invitant à la rêverie et à l'exploration.",
    genre: "Cinématique",
    mood: "epique",
    tags: ["cinematique", "etoiles", "odyssee", "spatial", "epique"],
  },
  "stellar-horizon": {
    album: "mAI Originals",
    description:
      "Une fresque cinématique stellaire aux accents amples et contemplatifs, idéale pour prendre de la hauteur et s'évader vers les horizons lointains.",
    genre: "Cinématique",
    mood: "epique",
    tags: ["cinematique", "spatial", "horizon", "epique", "evasion"],
  },
  "summer-gold": {
    album: "mAI Originals",
    description:
      "Un titre solaire et euphorique gorgé de lumière d'été, célébrant la chaleur du rivage, l'adrénaline du coucher de soleil et l'élan irrésistible vers les sommets.",
    genre: "Pop",
    mood: "energie",
    tags: ["pop", "ete", "soleil", "energie", "feel-good"],
  },
  "take-me-there": {
    album: "mAI Originals",
    description:
      "Un morceau lumineux et dépaysant qui invite à laisser le stress du quotidien derrière soi, entre plages de sable blanc, palmiers, eau turquoise et brise d'été.",
    genre: "Pop",
    mood: "detente",
    tags: ["pop", "evasion", "soleil", "vacances", "plage"],
  },
  "twilight-dreams": {
    album: "mAI Originals",
    description:
      "Une ambiance crépusculaire et onirique suspendue entre la nuit et l'aube, explorant le silence intérieur et la frontière surréaliste entre rêve et réalité.",
    genre: "Électro",
    mood: "nuit",
    tags: ["electro", "crepuscule", "reve", "nocturne", "atmospherique"],
  },
  "velocity-shift": {
    album: "mAI Originals",
    description:
      "Une pièce électronique tendue et précise à l'accélération progressive, taillée pour maintenir un flux constant lors des sessions intenses de code et de conception.",
    genre: "Électro",
    mood: "focus",
    tags: ["electro", "vitesse", "focus", "dynamique", "code"],
    title: "Velocity Shift",
  },
  "voice-away": {
    album: "mAI Originals",
    description:
      "Un titre introspectif et chargé d'émotion ancré dans la nuit, parlant de vulnérabilité, d'espoir retrouvé et de la force d'un nouveau départ quand tout semble à une voix de distance.",
    genre: "Pop",
    mood: "epique",
    tags: ["pop", "emotion", "espoir", "minuit", "resilience"],
  },
  "we-are-free": {
    album: "mAI Originals",
    description:
      "Un hymne lumineux de liberté et d'aventure qui invite à sortir de sa zone de confort, à affronter les tempêtes et à avancer guidé par l'horizon.",
    genre: "Pop",
    mood: "epique",
    tags: ["pop", "liberte", "aventure", "espoir", "motivation"],
  },
};

/** Génère une description française cohérente lorsqu'un nouveau MP3 est déposé dans `public/music/`. */
export function buildFallbackTrackDescription(params: {
  genre: string;
  lyrics: string | null;
  mood: string;
  title: string;
}): string {
  const moodLabel = labelForMood(params.mood).toLowerCase();
  if (params.lyrics) {
    const cleanedFirstLine = params.lyrics
      .split(/\r?\n/)
      .map((line) => line.replace(/^\[[^\]]+\]\s*/, "").trim())
      .find((line) => line.length >= 16);
    if (cleanedFirstLine) {
      return `Création originale mAI Music (${params.genre}, ambiance ${moodLabel}) — « ${params.title} », introduite par : « ${cleanedFirstLine.slice(0, 110)} ».`;
    }
  }
  return `Création originale mAI Music (${params.genre}) à l'ambiance ${moodLabel}, pensée pour accompagner vos sessions d'écoute.`;
}
