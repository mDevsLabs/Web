/**
 * Tests unitaires pour la boutique étendue, les cadeaux et les fiches de synthèse Quizzly.
 */

import { describe, expect, it } from "vitest";
import {
  achatImpossible,
  appliquerAchat,
  normaliserCosmetiques,
} from "@/lib/quizzly/rules";
import {
  articleBoutique,
  classeCadre,
  estKindBoutique,
  libelleArticle,
  listerArticlesBoutique,
  SHOP_ITEMS,
} from "@/lib/quizzly/shop";
import { FICHES_SYNTHESE } from "@/lib/quizzly/synthese-data";

describe("Quizzly Boutique Étendue", () => {
  it("contient les nouveaux cadres diamant, améthyste, rubis, saphir, émeraude, solaire et nébuleuse", () => {
    const articles = listerArticlesBoutique();
    const diamant = articles.find((a) => a.id === "cadre-diamant");
    const amethyste = articles.find((a) => a.id === "cadre-amethyste");
    const rubis = articles.find((a) => a.id === "cadre-rubis");
    const saphir = articles.find((a) => a.id === "cadre-saphir");
    const emeraude = articles.find((a) => a.id === "cadre-emeraude");
    const solaire = articles.find((a) => a.id === "cadre-solaire");
    const nebuleuse = articles.find((a) => a.id === "cadre-nebuleuse");

    expect(diamant?.price).toBe(600);
    expect(diamant?.kind).toBe("frame");
    expect(amethyste?.price).toBe(500);
    expect(amethyste?.kind).toBe("frame");
    expect(rubis?.kind).toBe("frame");
    expect(saphir?.kind).toBe("frame");
    expect(emeraude?.kind).toBe("frame");
    expect(solaire?.kind).toBe("frame");
    expect(nebuleuse?.kind).toBe("frame");
  });

  it("publie les nouveaux titres, insignes et consommables sans identifiant en double", () => {
    const ids = new Set(SHOP_ITEMS.map((item) => item.id));
    expect(ids.size).toBe(SHOP_ITEMS.length);
    expect(SHOP_ITEMS.length).toBeGreaterThanOrEqual(29);
    expect(estKindBoutique("title")).toBe(true);
    expect(estKindBoutique("badge")).toBe(true);
    expect(estKindBoutique("inconnu")).toBe(false);
    expect(libelleArticle("titre-legende")).toBe("Légende de Quizzly");
    expect(libelleArticle("badge-couronne")).toBe("Insigne Couronne royale");
    expect(libelleArticle(null)).toBeNull();
  });

  it("gère les classes CSS des nouveaux cadres", () => {
    expect(classeCadre("cadre-diamant")).toBe("ring-2 ring-cyan-400");
    expect(classeCadre("cadre-amethyste")).toBe("ring-2 ring-purple-500");
    expect(classeCadre("cadre-or")).toBe("ring-2 ring-q-streak");
    expect(classeCadre("cadre-rubis")).toBe("ring-2 ring-rose-500");
    expect(classeCadre("cadre-saphir")).toBe("ring-2 ring-blue-500");
    expect(classeCadre("cadre-emeraude")).toBe("ring-2 ring-emerald-500");
    expect(classeCadre("cadre-solaire")).toContain("ring-amber-400");
    expect(classeCadre("cadre-nebuleuse")).toContain("ring-indigo-500");
  });

  it("gère l'achat de titres, insignes, soin d'un cœur et pack de gels", () => {
    const coeurUnite = articleBoutique("coeur-unite");
    const packGels = articleBoutique("double-gel-serie");
    const titre = articleBoutique("titre-curieux");
    const badge = articleBoutique("badge-flamme");
    expect(coeurUnite && packGels && titre && badge).toBeTruthy();
    if (!coeurUnite || !packGels || !titre || !badge) {
      return;
    }

    const base = {
      gems: 1000,
      hearts: 3,
      ownedBadges: [],
      ownedFrames: [],
      ownedTitles: [],
      streakFreezes: 0,
    };

    const apresSoin = appliquerAchat(coeurUnite, base);
    expect(apresSoin.hearts).toBe(4);
    expect(apresSoin.gems).toBe(975);

    const apresPackGels = appliquerAchat(packGels, apresSoin);
    expect(apresPackGels.streakFreezes).toBe(2);
    expect(achatImpossible(packGels, { ...base, streakFreezes: 1 })).toMatch(
      /place|gels/i
    );

    const apresTitre = appliquerAchat(titre, apresPackGels);
    expect(apresTitre.ownedTitles).toEqual(["titre-curieux"]);
    expect(achatImpossible(titre, apresTitre)).toMatch(/déjà/);

    const apresBadge = appliquerAchat(badge, apresTitre);
    expect(apresBadge.ownedBadges).toEqual(["badge-flamme"]);
    expect(achatImpossible(badge, apresBadge)).toMatch(/déjà/);
  });

  it("fusionne un article persistant avec le catalogue statique", () => {
    const articleCustom = {
      description: "Pour les plus illustres érudits.",
      id: "titre-legende-vivante",
      kind: "boost" as const,
      label: "Légende Vivante",
      price: 999,
    };

    const lookup = articleBoutique("titre-legende-vivante", [articleCustom]);
    expect(lookup).toBeDefined();
    expect(lookup?.label).toBe("Légende Vivante");
    expect(lookup?.price).toBe(999);

    const liste = listerArticlesBoutique([articleCustom]);
    expect(liste.some((a) => a.id === "titre-legende-vivante")).toBe(true);
  });
});

describe("Quizzly Cosmétiques et Cadeaux", () => {
  it("normalise correctement les cadeaux reçus, envoyés et articles personnalisés", () => {
    const brute = {
      customItems: [],
      equippedFrame: "cadre-diamant",
      giftsReceived: [
        {
          claimed: false,
          gems: 50,
          id: "gift-1",
          message: "Bravo pour le quiz !",
          recipientId: "user-2",
          senderDisplayName: "Mathias",
          senderId: "user-1",
          senderUsername: "mathias",
          sentAt: "2026-11-01T10:00:00.000Z",
        },
      ],
      giftsSent: [],
      ownedFrames: ["cadre-ardoise", "cadre-diamant"],
    };

    const normalise = normaliserCosmetiques(brute);
    expect(normalise.equippedFrame).toBe("cadre-diamant");
    expect(normalise.ownedFrames).toContain("cadre-diamant");
    expect(normalise.giftsReceived).toHaveLength(1);
    expect(normalise.giftsReceived?.[0]?.gems).toBe(50);
    expect(normalise.giftsReceived?.[0]?.senderDisplayName).toBe("Mathias");
  });

  it("gère une structure vide de cosmétiques avec des valeurs par défaut sûres", () => {
    const normalise = normaliserCosmetiques(null);
    expect(normalise.equippedFrame).toBeNull();
    expect(normalise.equippedTitle).toBeNull();
    expect(normalise.equippedBadge).toBeNull();
    expect(normalise.ownedFrames).toEqual([]);
    expect(normalise.ownedTitles).toEqual([]);
    expect(normalise.ownedBadges).toEqual([]);
    expect(normalise.giftsReceived).toEqual([]);
    expect(normalise.giftsSent).toEqual([]);
    expect(normalise.customItems).toEqual([]);
  });

  it("refuse un titre ou insigne équipé absent de la collection", () => {
    const normalise = normaliserCosmetiques({
      equippedBadge: "badge-couronne",
      equippedTitle: "titre-curieux",
      ownedBadges: [],
      ownedTitles: ["titre-curieux", "titre-curieux"],
    });
    expect(normalise.ownedTitles).toEqual(["titre-curieux"]);
    expect(normalise.equippedTitle).toBe("titre-curieux");
    expect(normalise.equippedBadge).toBeNull();
  });
});

describe("Quizzly Synthèse Pédagogique", () => {
  it("contient un corpus riche de fiches de révision", () => {
    expect(FICHES_SYNTHESE.length).toBeGreaterThanOrEqual(10);
  });

  it("chaque fiche contient les éléments pédagogiques indispensables", () => {
    for (const fiche of FICHES_SYNTHESE) {
      expect(fiche.id).toBeTruthy();
      expect(fiche.title).toBeTruthy();
      expect(fiche.subjectId).toBeTruthy();
      expect(fiche.subjectLabel).toBeTruthy();
      expect(fiche.summary).toBeTruthy();
      expect(fiche.keyPoints.length).toBeGreaterThan(0);
      expect(fiche.commonMistakes.length).toBeGreaterThan(0);
      expect(fiche.schoolYears.length).toBeGreaterThan(0);
    }
  });

  it("couvre différentes matières dont maths, svt, histoire et français", () => {
    const matieres = new Set(FICHES_SYNTHESE.map((f) => f.subjectId));
    expect(matieres.has("mathematiques")).toBe(true);
    expect(matieres.has("svt")).toBe(true);
    expect(matieres.has("histoire-geographie")).toBe(true);
    expect(matieres.has("francais")).toBe(true);
  });
});

describe("Quizzly Préchargement & Correction", () => {
  it("corrige fidèlement une question unique pour le préchargement", async () => {
    const { corrigerQuestion } = await import("@/lib/quizzly/grade");
    const question = {
      correctAnswers: [1],
      explanation: "Paris est la capitale de la France.",
      id: "q1",
      options: ["Lyon", "Paris", "Marseille", "Bordeaux"],
      question: "Quelle est la capitale de la France ?",
      type: "single_choice" as const,
    };

    const juste = corrigerQuestion(question, [1]);
    expect(juste.correct).toBe(true);
    expect(juste.expectedIndexes).toEqual([1]);
    expect(juste.explanation).toBe("Paris est la capitale de la France.");

    const faux = corrigerQuestion(question, [0]);
    expect(faux.correct).toBe(false);
    expect(faux.expectedIndexes).toEqual([1]);
    expect(faux.givenIndexes).toEqual([0]);
  });
});
