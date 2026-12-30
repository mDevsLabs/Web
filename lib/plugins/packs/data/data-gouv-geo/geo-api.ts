import { tool } from "ai";
import { z } from "zod";
import {
  contactHeaders,
  fetchPublicJson,
  sourceRef,
} from "../../../shared/public-api";

const GEO_API_BASE = "https://geo.api.gouv.fr";
const headers = contactHeaders("mAI-Web");

const INSEE_CODE_PATTERN = /^(?:[0-9]{5}|[0-9][AB][0-9]{3})$/i;
const DEPARTMENT_PATTERN =
  /^(?:0[1-9]|[1-8][0-9]|9[0-5]|2[AB]|97[1-6]|98[4-9])$/i;
const REGION_PATTERN = /^\d{2}$/;
const POSTAL_CODE_PATTERN = /^\d{5}$/;

const communeSchema = z.object({
  centre: z
    .object({
      coordinates: z.tuple([z.number(), z.number()]).optional(),
    })
    .optional(),
  code: z.string(),
  codeDepartement: z.string().optional(),
  codeEpci: z.string().optional(),
  codeRegion: z.string().optional(),
  codesPostaux: z.array(z.string()).optional(),
  departement: z.object({ code: z.string(), nom: z.string() }).optional(),
  epci: z.object({ code: z.string(), nom: z.string() }).optional(),
  nom: z.string(),
  population: z.number().optional(),
  region: z.object({ code: z.string(), nom: z.string() }).optional(),
  siren: z.string().optional(),
  surface: z.number().optional(),
});

const territorySchema = z.object({
  code: z.string(),
  codeRegion: z.string().optional(),
  nom: z.string(),
  population: z.number().optional(),
  zone: z.string().optional(),
});

function formatCommune(commune: z.infer<typeof communeSchema>) {
  return {
    center: commune.centre?.coordinates
      ? {
          latitude: commune.centre.coordinates[1],
          longitude: commune.centre.coordinates[0],
        }
      : null,
    codeDepartement:
      commune.codeDepartement ?? commune.departement?.code ?? null,
    codeInsee: commune.code,
    codeRegion: commune.codeRegion ?? commune.region?.code ?? null,
    departement: commune.departement?.nom ?? null,
    epci: commune.epci?.nom ?? null,
    name: commune.nom,
    population: commune.population ?? null,
    postalCodes: commune.codesPostaux ?? [],
    region: commune.region?.nom ?? null,
    siren: commune.siren ?? null,
    surfaceHectares: commune.surface ?? null,
  };
}

export const searchFrenchCommunes = tool({
  description:
    "Recherche des communes françaises via l'API Géo (nom, code postal, département, région ou coordonnées GPS).",
  execute: async ({
    department,
    lat,
    limit,
    lon,
    name,
    postalCode,
    region,
  }) => {
    const url = new URL(`${GEO_API_BASE}/communes`);
    let hasFilter = false;

    if (name?.trim()) {
      url.searchParams.set("nom", name.trim());
      url.searchParams.set("boost", "population");
      hasFilter = true;
    }
    if (postalCode?.trim()) {
      if (!POSTAL_CODE_PATTERN.test(postalCode.trim())) {
        return { error: "Code postal invalide (5 chiffres attendus)." };
      }
      url.searchParams.set("codePostal", postalCode.trim());
      hasFilter = true;
    }
    if (department?.trim()) {
      const dep = department.trim().toUpperCase();
      if (!DEPARTMENT_PATTERN.test(dep)) {
        return { error: "Code département invalide (ex. 75, 69, 2A, 971)." };
      }
      url.searchParams.set("codeDepartement", dep);
      hasFilter = true;
    }
    if (region?.trim()) {
      if (!REGION_PATTERN.test(region.trim())) {
        return { error: "Code région invalide (2 chiffres attendus, ex. 11)." };
      }
      url.searchParams.set("codeRegion", region.trim());
      hasFilter = true;
    }
    if (lat !== undefined && lon !== undefined) {
      url.searchParams.set("lat", String(lat));
      url.searchParams.set("lon", String(lon));
      hasFilter = true;
    } else if (lat !== undefined || lon !== undefined) {
      return {
        error: "Fournissez à la fois la latitude (lat) et la longitude (lon).",
      };
    }

    if (!hasFilter) {
      return {
        error:
          "Indiquez au moins un critère : nom, code postal, département, région ou coordonnées.",
      };
    }

    url.searchParams.set(
      "fields",
      "nom,code,codesPostaux,population,surface,codeDepartement,codeRegion,centre"
    );
    url.searchParams.set("limit", String(limit));

    const result = await fetchPublicJson<unknown>(url.href, headers);
    if (!result.ok) {
      return { error: result.error };
    }
    const parsed = z.array(communeSchema).safeParse(result.data);
    if (!parsed.success) {
      return { error: "Réponse invalide de l'API Géo (communes)." };
    }

    return {
      communes: parsed.data.slice(0, limit).map(formatCommune),
      source: sourceRef(url.href, "API Géo — Communes françaises (INSEE)"),
      total: parsed.data.length,
    };
  },
  inputSchema: z.object({
    department: z.string().trim().max(5).optional(),
    lat: z.number().min(-90).max(90).optional(),
    limit: z.number().int().min(1).max(25).default(10),
    lon: z.number().min(-180).max(180).optional(),
    name: z.string().trim().max(120).optional(),
    postalCode: z.string().trim().max(10).optional(),
    region: z.string().trim().max(5).optional(),
  }),
});

export const getFrenchCommune = tool({
  description:
    "Récupère la fiche officielle d'une commune française à partir de son code INSEE (ex. 75056, 44109, 2A004).",
  execute: async ({ codeInsee }) => {
    const clean = codeInsee.trim().toUpperCase();
    if (!INSEE_CODE_PATTERN.test(clean)) {
      return {
        error: "Code INSEE invalide (ex. 75056, 44109, 2A004).",
      };
    }
    const url = new URL(`${GEO_API_BASE}/communes/${clean}`);
    url.searchParams.set(
      "fields",
      "nom,code,codesPostaux,population,surface,centre,departement,region,epci,siren"
    );

    const result = await fetchPublicJson<unknown>(url.href, headers);
    if (!result.ok) {
      return { error: result.error };
    }
    const parsed = communeSchema.safeParse(result.data);
    if (!parsed.success) {
      return { error: "Réponse invalide de l'API Géo pour cette commune." };
    }

    return {
      commune: formatCommune(parsed.data),
      source: sourceRef(url.href, `API Géo — ${parsed.data.nom}`),
    };
  },
  inputSchema: z.object({
    codeInsee: z.string().trim().min(5).max(6),
  }),
});

export const listFrenchTerritories = tool({
  description:
    "Liste les régions françaises, les départements (tous ou d'une région), ou les principales communes d'un département via l'API Géo.",
  execute: async ({ department, level, limit, region }) => {
    let endpoint = `${GEO_API_BASE}/regions`;
    let fields = "nom,code,zone";
    let label = "API Géo — Régions de France";

    if (level === "departements") {
      if (region?.trim()) {
        if (!REGION_PATTERN.test(region.trim())) {
          return {
            error: "Code région invalide (2 chiffres attendus, ex. 11).",
          };
        }
        endpoint = `${GEO_API_BASE}/regions/${region.trim()}/departements`;
        label = `API Géo — Départements de la région ${region.trim()}`;
      } else {
        endpoint = `${GEO_API_BASE}/departements`;
        label = "API Géo — Départements de France";
      }
      fields = "nom,code,codeRegion,zone";
    } else if (level === "communes") {
      const dep = department?.trim().toUpperCase() ?? "";
      if (!DEPARTMENT_PATTERN.test(dep)) {
        return {
          error:
            "Pour lister des communes, précisez un code département valide (ex. 75, 69, 2A).",
        };
      }
      endpoint = `${GEO_API_BASE}/departements/${dep}/communes`;
      fields = "nom,code,population";
      label = `API Géo — Communes du département ${dep}`;
    }

    const url = new URL(endpoint);
    url.searchParams.set("fields", fields);

    const result = await fetchPublicJson<unknown>(url.href, headers);
    if (!result.ok) {
      return { error: result.error };
    }
    const parsed = z.array(territorySchema).safeParse(result.data);
    if (!parsed.success) {
      return { error: "Réponse invalide de l'API Géo (territoires)." };
    }

    const items =
      level === "communes"
        ? [...parsed.data]
            .sort((a, b) => (b.population ?? 0) - (a.population ?? 0))
            .slice(0, limit)
        : parsed.data.slice(0, limit);

    return {
      level,
      source: sourceRef(url.href, label),
      territories: items,
      total: parsed.data.length,
      truncated: parsed.data.length > items.length,
    };
  },
  inputSchema: z.object({
    department: z.string().trim().max(5).optional(),
    level: z.enum(["regions", "departements", "communes"]).default("regions"),
    limit: z.number().int().min(1).max(110).default(50),
    region: z.string().trim().max(5).optional(),
  }),
});
