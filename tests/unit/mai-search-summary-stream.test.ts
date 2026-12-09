import { describe, expect, it } from "vitest";
import {
  collectCitedSourceIndices,
  collectSummarySources,
  createThinkSplitter,
  formatSummarySourceCitations,
  mergeStreamText,
  mergeSummarySources,
  readSummaryStream,
  type SummarySource,
  type SummaryStreamEvent,
  selectSummarySources,
  stripThinkTags,
} from "@/lib/search/summary-stream";

function sseResponse(blocks: string[]): Response {
  const encoder = new TextEncoder();
  return new Response(
    new ReadableStream<Uint8Array>({
      start(controller) {
        for (const block of blocks) {
          controller.enqueue(encoder.encode(block));
        }
        controller.close();
      },
    }),
    { headers: { "content-type": "text/event-stream" } }
  );
}

describe("sources de la synthèse mAI Search", () => {
  it("déduplique, normalise et plafonne les sources", () => {
    const initial = Array.from({ length: 8 }, (_, index) => ({
      title: `Résultat ${index}`,
      url: `https://exemple.fr/page-${index}`,
    }));
    const sources = collectSummarySources({
      initial: [
        { title: "Doublon", url: "https://www.exemple.fr/a" },
        ...initial,
        { title: "Invalide", url: "javascript:alert(1)" },
      ],
      target: { title: "Cible", url: "https://cible.fr/article" },
      toolResults: [
        {
          output: {
            results: [
              { title: "Outil", url: "https://outil.fr/x" },
              { title: "Doublon outil", url: "https://exemple.fr/a" },
            ],
          },
        },
      ],
    });
    expect(sources).toHaveLength(12);
    expect(sources[0].url).toBe("https://cible.fr/article");
    expect(sources[0].type).toBe("target");
    expect(sources[1].domain).toBe("exemple.fr");
    expect(sources.some((source) => source.url === "https://outil.fr/x")).toBe(
      true
    );
    expect(sources.every((source) => source.url.startsWith("http"))).toBe(true);
  });

  it("réserve des places à chaque origine au lieu des huit premiers résultats", () => {
    const web: SummarySource[] = Array.from({ length: 6 }, (_, index) => ({
      domain: `web${index}.fr`,
      id: `w${index}`,
      origin: "web",
      title: `Web ${index}`,
      type: "web",
      url: `https://web${index}.fr/article`,
    }));
    const wikipedia: SummarySource = {
      domain: "fr.wikipedia.org",
      id: "wiki",
      origin: "wikipedia",
      title: "Wikipédia",
      type: "web",
      url: "https://fr.wikipedia.org/wiki/Sujet",
    };
    const github: SummarySource = {
      domain: "github.com",
      id: "gh",
      origin: "github",
      title: "Dépôt",
      type: "github",
      url: "https://github.com/owner/repo",
    };
    const arxiv: SummarySource = {
      domain: "arxiv.org",
      id: "arxiv",
      origin: "arxiv",
      title: "Préprint",
      type: "arxiv",
      url: "https://arxiv.org/abs/2401.12345",
    };

    const selected = selectSummarySources([...web, wikipedia, github, arxiv]);
    expect(selected).toHaveLength(8);
    expect(new Set(selected.map((source) => source.origin))).toEqual(
      new Set(["web", "wikipedia", "github", "arxiv"])
    );
    expect(selected).toContainEqual(wikipedia);
    expect(selected).toContainEqual(github);
    expect(selected).toContainEqual(arxiv);
  });

  it("ajoute des sources sans renuméroter la sélection initiale", () => {
    const initial = Array.from({ length: 3 }, (_, index) => ({
      domain: `initial${index}.fr`,
      id: `i${index}`,
      title: `Initial ${index}`,
      type: "web" as const,
      url: `https://initial${index}.fr/a`,
    }));
    const extra = [
      ...initial,
      {
        domain: "outil.fr",
        id: "outil",
        title: "Outil",
        type: "web" as const,
        url: "https://outil.fr/x",
      },
    ];
    const merged = mergeSummarySources(initial, extra);
    expect(merged.slice(0, initial.length)).toEqual(initial);
    expect(merged).toHaveLength(4);
    expect(merged.at(-1)?.url).toBe("https://outil.fr/x");
  });

  it("détecte les indices cités dans le texte, singuliers et pluriels", () => {
    const cited = collectCitedSourceIndices(
      "Comme le montre [Source 2], et [Sources 1 à 3], puis [Source 4, Source 5]."
    );
    expect([...cited].sort((a, b) => a - b)).toEqual([1, 2, 3, 4, 5]);
  });

  it("lit un flux SSE fragmenté et ignore une ligne illisible", async () => {
    const events: SummaryStreamEvent[] = [];
    const response = sseResponse([
      'data: {"type":"sources","sources":[{"id":"https://a.fr","title":"A","url":"https://a.fr","domain":"a.fr","type":"web"}]}\n\n',
      'data: {"type":"text-delta","delta":"Bon',
      'jour"}\n\ndata: pas-du-json\n\n',
      'data: {"type":"done"}\n\n',
    ]);
    await readSummaryStream(response, (event) => events.push(event));
    expect(events).toHaveLength(3);
    expect(events[0].type).toBe("sources");
    expect(events[1]).toEqual({ delta: "Bonjour", type: "text-delta" });
    expect(events[2]).toEqual({ type: "done" });
  });
});

describe("séparation réflexion / réponse", () => {
  it("retire les balises de réflexion du texte visible", () => {
    expect(
      stripThinkTags("<think>Je compare les sources.</think>Réponse.")
    ).toBe("Réponse.");
  });

  it("restitue une balise coupée entre deux chunks", () => {
    const splitter = createThinkSplitter();
    const first = splitter.push("Avant <thi");
    const second = splitter.push("nk>Calcul</think>Après");
    const tail = splitter.flush();
    const pieces = [...first, ...second, ...tail];
    expect(
      pieces
        .filter((piece) => piece.kind === "text")
        .map((piece) => piece.delta)
        .join("")
    ).toBe("Avant Après");
    expect(
      pieces
        .filter((piece) => piece.kind === "reasoning")
        .map((piece) => piece.delta)
        .join("")
    ).toBe("Calcul");
  });

  it("ne répète pas un delta déjà cumulé et préserve les flux légitimes", () => {
    expect(mergeStreamText("Bon", "Bonjour")).toBe("Bonjour");
    expect(mergeStreamText("Bonjour", " le monde")).toBe("Bonjour le monde");
    expect(mergeStreamText("Bonjour.", ".")).toBe("Bonjour..");
    expect(mergeStreamText("encore ", "encore ")).toBe("encore encore ");
  });

  it("transforme les citations [Source n] en titres entre parenthèses avec hyperliens", () => {
    const sources: SummarySource[] = [
      {
        domain: "fr.wikipedia.org",
        id: "1",
        origin: "wikipedia",
        title: "Élection présidentielle française de 2027",
        type: "web",
        url: "https://fr.wikipedia.org/wiki/Presidentielle_2027",
      },
      {
        domain: "vie-publique.fr",
        id: "2",
        origin: "web",
        title: "Calendrier électoral",
        type: "web",
        url: "https://www.vie-publique.fr/calendrier",
      },
      {
        domain: "lemonde.fr",
        id: "3",
        origin: "web",
        title: "Analyse politique",
        type: "web",
        url: "https://www.lemonde.fr/analyse",
      },
    ];

    expect(
      formatSummarySourceCitations(
        "Le scrutin approche [Source 1] et les dates sont connues [Sources 1 et 2]. Synthèse globale [Sources 1 à 3].",
        sources
      )
    ).toBe(
      "Le scrutin approche ([1 · Élection présidentielle française de 2027](https://fr.wikipedia.org/wiki/Presidentielle_2027)) et les dates sont connues ([1 · Élection présidentielle française de 2027](https://fr.wikipedia.org/wiki/Presidentielle_2027), [2 · Calendrier électoral](https://www.vie-publique.fr/calendrier)). Synthèse globale ([1 · Élection présidentielle française de 2027](https://fr.wikipedia.org/wiki/Presidentielle_2027), [2 · Calendrier électoral](https://www.vie-publique.fr/calendrier), [3 · Analyse politique](https://www.lemonde.fr/analyse))."
    );
  });
});
