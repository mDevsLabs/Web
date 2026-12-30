import { afterEach, describe, expect, it, vi } from "vitest";
import {
  getPluginManifest,
  getReadToolIdsForPluginIds,
  indexInstallationsByCanonicalId,
  resolvePluginId,
} from "@/lib/plugins/core/catalog";
import {
  getGallicaDocument,
  parseGallicaSruXml,
  searchGallicaDocuments,
  searchGallicaFullText,
} from "@/lib/plugins/packs/culture/gallica";
import {
  getDataGouvDataset,
  getFrenchCommune,
  listFrenchTerritories,
  searchDataGouvDatasets,
  searchFrenchCommunes,
} from "@/lib/plugins/packs/data/data-gouv-geo";
import {
  getEducationEstablishment,
  getParcoursupFormationStats,
  searchEducationEstablishments,
  searchParcoursupFormations,
} from "@/lib/plugins/packs/education/orientation";
import {
  getPubmedArticle,
  getPubmedRelatedArticles,
  searchPubmedArticles,
} from "@/lib/plugins/packs/research/recherche-scientifique";
import { clearPublicApiCache } from "@/lib/plugins/shared/public-api";

const TOOL_CALL_OPTIONS = {
  abortSignal: new AbortController().signal,
  context: {},
  messages: [],
  toolCallId: "test-call",
} as const;

type ExecutableTool = {
  execute?: (input: never, options: never) => unknown;
};

async function runTool<TInput>(
  tool: unknown,
  input: TInput
): Promise<Record<string, unknown>> {
  const execute = (tool as ExecutableTool).execute;
  expect(execute).toBeTypeOf("function");
  return (await execute?.(
    input as never,
    TOOL_CALL_OPTIONS as never
  )) as Record<string, unknown>;
}

afterEach(() => {
  clearPublicApiCache();
  vi.unstubAllGlobals();
});

describe("Plugin Orientation (Parcoursup & Annuaire Éducation nationale)", () => {
  it("recherche des formations Parcoursup et nettoie les guillemets ODSQL", async () => {
    const calls: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        calls.push(String(input));
        return Response.json({
          results: [
            {
              capa_fin: 120,
              cod_uai: "0751717J",
              dep: "75",
              dep_lib: "Paris",
              fili: "Licence",
              g_ea_lib_vx: "Sorbonne Université",
              lib_for_voe_ins: "Licence - Informatique",
              lien_form_psup:
                "https://dossier.parcoursup.fr/Candidats/public/fiches/afficherFicheFormation?g_ta_cod=1",
              select_form: "formation non sélective",
              session: "2025",
              taux_acces_ens: 42,
              ville_etab: "Paris",
              voe_tot: 3500,
            },
          ],
          total_count: 1,
        });
      })
    );

    const res = await runTool(searchParcoursupFormations, {
      department: "75",
      filiere: "Licence",
      limit: 5,
      offset: 0,
      query: 'informatique" test',
      selectivity: "all",
    });

    expect(calls[0]).toContain("data.enseignementsup-recherche.gouv.fr");
    expect(calls[0]).toContain("fr-esr-parcoursup/records");
    expect(calls[0]).not.toContain('informatique"');
    expect(res.formations).toMatchObject([
      {
        accessRatePct: 42,
        capacity: 120,
        establishment: "Sorbonne Université",
        uai: "0751717J",
      },
    ]);
  });

  it("rejette un code UAI ou département invalide sans requête réseau", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    const badStats = await runTool(getParcoursupFormationStats, {
      limit: 5,
      uai: "INVALID",
    });
    expect(String(badStats.error)).toContain("UAI");

    const badDep = await runTool(searchEducationEstablishments, {
      department: "999",
      limit: 5,
      offset: 0,
    });
    expect(String(badDep.error)).toContain("département");

    const badUai = await runTool(getEducationEstablishment, { uai: "123" });
    expect(String(badUai.error)).toContain("UAI");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("lit la fiche d'un établissement scolaire par UAI", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        Response.json({
          results: [
            {
              code_departement: "75",
              code_postal: "75005",
              etat: "OUVERT",
              hebergement: 1,
              identifiant_de_l_etablissement: "0750656F",
              nom_commune: "Paris",
              nom_etablissement: "Lycée Louis-le-Grand",
              statut_public_prive: "Public",
              type_etablissement: "Lycée",
              voie_generale: "1",
            },
          ],
          total_count: 1,
        })
      )
    );

    const res = await runTool(getEducationEstablishment, { uai: "0750656f" });
    expect(res.establishment).toMatchObject({
      city: "Paris",
      name: "Lycée Louis-le-Grand",
      tracks: { general: true },
      uai: "0750656F",
    });
  });
});

describe("Plugin data.gouv & Géo API", () => {
  it("recherche des jeux de données et récupère une fiche data.gouv.fr", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes("/datasets/demo-slug/")) {
          return Response.json({
            description: "Données ouvertes de démonstration",
            id: "abc123",
            license: "fr-lo",
            page: "https://www.data.gouv.fr/fr/datasets/demo-slug/",
            resources: [
              {
                format: "csv",
                id: "r1",
                title: "export.csv",
                url: "https://www.data.gouv.fr/fr/datasets/r/1",
              },
            ],
            slug: "demo-slug",
            title: "Jeu démo",
          });
        }
        return Response.json({
          data: [
            {
              id: "abc123",
              license: "fr-lo",
              organization: { name: "Etalab" },
              resources: [{ format: "CSV" }, { format: "GeoJSON" }],
              slug: "demo-slug",
              title: "Jeu démo",
            },
          ],
          page: 1,
          page_size: 10,
          total: 1,
        });
      })
    );

    const search = await runTool(searchDataGouvDatasets, {
      page: 1,
      pageSize: 10,
      query: "demo",
    });
    expect(search.datasets).toMatchObject([
      {
        formats: ["csv", "geojson"],
        id: "abc123",
        organization: "Etalab",
      },
    ]);

    const detail = await runTool(getDataGouvDataset, {
      datasetId: "demo-slug",
      maxResources: 5,
    });
    expect(detail.dataset).toMatchObject({
      resourceCount: 1,
      slug: "demo-slug",
    });
  });

  it("interroge les communes et territoires via geo.api.gouv.fr", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes("/communes/44109")) {
          return Response.json({
            centre: { coordinates: [-1.55, 47.21] },
            code: "44109",
            codesPostaux: ["44000", "44100"],
            departement: { code: "44", nom: "Loire-Atlantique" },
            nom: "Nantes",
            population: 325_070,
          });
        }
        if (url.includes("/regions")) {
          return Response.json([{ code: "11", nom: "Île-de-France" }]);
        }
        return Response.json([
          {
            code: "44109",
            codeDepartement: "44",
            codesPostaux: ["44000"],
            nom: "Nantes",
            population: 325_070,
          },
        ]);
      })
    );

    const search = await runTool(searchFrenchCommunes, {
      limit: 5,
      name: "Nantes",
    });
    expect(search.communes).toMatchObject([
      { codeInsee: "44109", name: "Nantes" },
    ]);

    const commune = await runTool(getFrenchCommune, { codeInsee: "44109" });
    expect(commune.commune).toMatchObject({
      center: { latitude: 47.21, longitude: -1.55 },
      departement: "Loire-Atlantique",
    });

    const regions = await runTool(listFrenchTerritories, {
      level: "regions",
      limit: 20,
    });
    expect(regions.territories).toEqual([{ code: "11", nom: "Île-de-France" }]);

    const bad = await runTool(searchFrenchCommunes, {
      lat: 48.8,
      limit: 5,
    });
    expect(String(bad.error)).toContain("longitude");
  });
});

describe("PubMed dans Recherche scientifique", () => {
  it("recherche, lit un abstract structuré XML et trouve des articles liés", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes("esearch.fcgi")) {
          return Response.json({
            esearchresult: { count: "2", idlist: ["31428826"] },
          });
        }
        if (url.includes("esummary.fcgi")) {
          return Response.json({
            result: {
              "31428826": {
                articleids: [{ idtype: "doi", value: "10.1000/xyz" }],
                authors: [{ name: "Curie M" }],
                fulljournalname: "Nature Medicine",
                pubdate: "2024 Jan",
                title: "CRISPR <i>study</i>",
                uid: "31428826",
              },
            },
          });
        }
        if (url.includes("elink.fcgi")) {
          return Response.json({
            linksets: [
              {
                linksetdbs: [
                  {
                    linkname: "pubmed_pubmed",
                    links: ["31428826", "31428826"],
                  },
                ],
              },
            ],
          });
        }
        return new Response(
          `<PubmedArticleSet>
  <PubmedArticle>
    <MedlineCitation>
      <Article>
        <ArticleTitle>CRISPR <i>clinical</i> study</ArticleTitle>
        <Journal><Title>Nature Medicine</Title></Journal>
        <Abstract>
          <AbstractText Label="BACKGROUND">Contexte initial.</AbstractText>
          <AbstractText Label="RESULTS">Résultats clés.</AbstractText>
        </Abstract>
        <AuthorList><Author><LastName>Curie</LastName><ForeName>Marie</ForeName></Author></AuthorList>
      </Article>
      <MeshHeadingList><MeshHeading><DescriptorName>CRISPR-Cas Systems</DescriptorName></MeshHeading></MeshHeadingList>
    </MedlineCitation>
    <PubmedData><ArticleIdList><ArticleId IdType="doi">10.1000/xyz</ArticleId><ArticleId IdType="pmc">PMC12345</ArticleId></ArticleIdList></PubmedData>
  </PubmedArticle>
</PubmedArticleSet>`,
          { status: 200 }
        );
      })
    );

    const search = await runTool(searchPubmedArticles, {
      limit: 5,
      query: "crispr",
      sort: "relevance",
      start: 0,
    });
    expect(search.articles).toMatchObject([
      {
        authors: ["Curie M"],
        doi: "10.1000/xyz",
        pmid: "31428826",
        title: "CRISPR study",
      },
    ]);

    const article = await runTool(getPubmedArticle, {
      pmid: "https://pubmed.ncbi.nlm.nih.gov/31428826/",
    });
    expect(article.article).toMatchObject({
      abstract: "BACKGROUND: Contexte initial.\n\nRESULTS: Résultats clés.",
      authors: ["Marie Curie"],
      meshTerms: ["CRISPR-Cas Systems"],
      pmcid: "PMC12345",
    });

    const related = await runTool(getPubmedRelatedArticles, {
      limit: 5,
      pmid: "31428826",
    });
    expect(related.total).toBe(0);

    const bad = await runTool(getPubmedArticle, { pmid: "not-a-pmid" });
    expect(String(bad.error)).toContain("PMID");
  });
});

describe("Plugin Gallica (BnF)", () => {
  const SAMPLE_SRU = `<?xml version="1.0" encoding="UTF-8"?>
<srw:searchRetrieveResponse xmlns:srw="http://www.loc.gov/zing/srw/">
  <srw:numberOfRecords>42</srw:numberOfRecords>
  <srw:records>
    <srw:record>
      <srw:recordData>
        <oai_dc:dc xmlns:dc="http://purl.org/dc/elements/1.1/">
          <dc:title>Les Misérables</dc:title>
          <dc:creator>Hugo, Victor (1802-1885)</dc:creator>
          <dc:date>1862</dc:date>
          <dc:type>monographie</dc:type>
          <dc:language>fre</dc:language>
          <dc:identifier>https://gallica.bnf.fr/ark:/12148/bpt6k1040174f</dc:identifier>
        </oai_dc:dc>
      </srw:recordData>
    </srw:record>
  </srw:records>
</srw:searchRetrieveResponse>`;

  it("parse le XML SRU Dublin Core et échappe les guillemets CQL", async () => {
    const parsed = parseGallicaSruXml(SAMPLE_SRU);
    expect(parsed.total).toBe(42);
    expect(parsed.records[0]).toMatchObject({
      ark: "ark:/12148/bpt6k1040174f",
      creators: ["Hugo, Victor (1802-1885)"],
      date: "1862",
      title: "Les Misérables",
    });

    const calls: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        calls.push(String(input));
        return new Response(SAMPLE_SRU, { status: 200 });
      })
    );

    const search = await runTool(searchGallicaDocuments, {
      creator: "Hugo",
      field: "dc.title",
      limit: 5,
      query: 'Misérables"',
      startRecord: 1,
      yearFrom: 1850,
      yearTo: 1870,
    });
    expect(calls[0]).toContain("gallica.bnf.fr/SRU");
    expect(search.documents).toHaveLength(1);

    const doc = await runTool(getGallicaDocument, {
      arkId: "https://gallica.bnf.fr/ark:/12148/bpt6k1040174f",
    });
    expect(doc.document).toMatchObject({ ark: "ark:/12148/bpt6k1040174f" });

    const ft = await runTool(searchGallicaFullText, {
      exactPhrase: true,
      limit: 3,
      phrase: "Jean Valjean",
    });
    expect(ft.total).toBe(42);

    const invalidRange = await runTool(searchGallicaDocuments, {
      field: "gallica",
      limit: 5,
      query: "Hugo",
      startRecord: 1,
      yearFrom: 1900,
      yearTo: 1800,
    });
    expect(String(invalidRange.error)).toContain("yearFrom");
  });
});

describe("Alias de compatibilité des plugins fusionnés", () => {
  it("résout les anciens IDs et fusionne les installations en doublon", () => {
    expect(resolvePluginId("weather")).toBe("meteo");
    expect(resolvePluginId("air-quality")).toBe("meteo");
    expect(resolvePluginId("pubmed")).toBe("pubmed");
    expect(resolvePluginId("openalex")).toBe("recherche-scientifique");
    expect(getPluginManifest("wikipedia")?.id).toBe("wikimedia");

    const indexed = indexInstallationsByCanonicalId([
      { isEnabled: false, pluginId: "weather", version: "1.0.0" },
      { isEnabled: true, pluginId: "air-quality", version: "1.1.0" },
    ]);
    expect(indexed.size).toBe(1);
    expect(indexed.get("meteo")).toMatchObject({
      isEnabled: true,
      pluginId: "meteo",
    });

    expect(
      getReadToolIdsForPluginIds(["weather", "air-quality"]).sort()
    ).toEqual([
      "compareWeather",
      "getAirQuality",
      "getAirQualityOutlook",
      "getWeather",
    ]);
  });
});
