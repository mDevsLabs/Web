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
  "midnight-study": {
    album: "mAI Originals",
    description:
      "Une boucle feutrée et apaisante pensée pour les sessions tardives d'étude, de lecture ou de code, alliant douceur nocturne et concentration continue.",
    genre: "Lo-Fi",
    mood: "focus",
    tags: ["lofi", "focus", "etude", "minuit", "concentration"],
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
  "one-in-space": {
    album: "mAI Originals",
    description:
      "Une ballade cosmique et nostalgique évoquant l'enfance, les souvenirs qui s'estompent et le lien invisible qui persiste même à travers l'immensité de l'espace.",
    genre: "Ambient",
    mood: "nuit",
    tags: ["espace", "nostalgie", "souvenirs", "cosmos", "emotion"],
  },
  "problem-child": {
    album: "mAI Originals",
    description:
      "Un hymne hip-hop rebelle et sans filtre qui assume sa différence, porté par un message d'indépendance, de résilience et de détermination face aux critiques.",
    genre: "Hip-Hop",
    mood: "energie",
    tags: ["hip-hop", "rap", "rebelle", "independant", "resilience"],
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
