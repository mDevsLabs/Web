import { tool } from "ai";
import { z } from "zod";
import {
  contactHeaders,
  fetchPublicJson,
  sourceRef,
  truncateText,
} from "../../../shared/public-api";

const ANNUAIRE_ENDPOINT =
  "https://data.education.gouv.fr/api/explore/v2.1/catalog/datasets/fr-en-annuaire-education/records";
const headers = contactHeaders("mAI-Web");

const UAI_PATTERN = /^[0-9]{7}[A-Z]$/i;
const DEPARTMENT_PATTERN =
  /^(?:0[1-9]|[1-8][0-9]|9[0-5]|2[AB]|97[1-6]|98[4-9])$/i;
const POSTAL_CODE_PATTERN = /^\d{5}$/;

const odsRecordSchema = z.object({
  results: z.array(z.record(z.string(), z.unknown())).default([]),
  total_count: z.number().int().nonnegative().optional(),
});

function sanitizeOdsLiteral(value: string): string {
  return value.replaceAll('"', "").replaceAll("\\", "").trim();
}

function asString(value: unknown, max = 240): string | null {
  if (typeof value === "number" && Number.isFinite(value)) {
    return String(value);
  }
  return truncateText(value, max);
}

function asNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function asBoolean(value: unknown): boolean | null {
  if (typeof value === "boolean") {
    return value;
  }
  if (value === 1 || value === "1") {
    return true;
  }
  if (value === 0 || value === "0") {
    return false;
  }
  return null;
}

function normalizeDepartment(value: string): string {
  const clean = value.trim().toUpperCase();
  if (/^[1-9]$/.test(clean)) {
    return `0${clean}`;
  }
  return clean;
}

function mapEstablishment(record: Record<string, unknown>) {
  const uai = asString(record.identifiant_de_l_etablissement, 16);
  const position =
    record.position && typeof record.position === "object"
      ? (record.position as Record<string, unknown>)
      : null;

  return {
    academy: asString(record.libelle_academie, 120),
    address: asString(record.adresse_1, 200),
    city: asString(record.nom_commune, 120),
    department: asString(record.libelle_departement, 120),
    departmentCode: asString(record.code_departement, 8),
    email: asString(record.mail, 160),
    enrollment: asNumber(record.nombre_d_eleves),
    latitude: position ? asNumber(position.lat) : asNumber(record.latitude),
    longitude: position ? asNumber(position.lon) : asNumber(record.longitude),
    name: asString(record.nom_etablissement, 240),
    phone: asString(record.telephone, 40),
    postalCode: asString(record.code_postal, 12),
    region: asString(record.libelle_region, 120),
    status: asString(record.statut_public_prive, 40),
    tracks: {
      general: asBoolean(record.voie_generale),
      professional: asBoolean(record.voie_professionnelle),
      technological: asBoolean(record.voie_technologique),
    },
    type: asString(record.type_etablissement, 80),
    uai,
    website: asString(record.web, 240),
  };
}

export const searchEducationEstablishments = tool({
  description:
    "Recherche des établissements scolaires (écoles, collèges, lycées, EREA, CIO) dans l'annuaire officiel de l'Éducation nationale.",
  execute: async ({
    city,
    department,
    limit,
    offset,
    postalCode,
    query,
    status,
    type,
  }) => {
    const clauses: string[] = ['etat="OUVERT"'];
    if (query?.trim()) {
      clauses.push(`search("${sanitizeOdsLiteral(query)}")`);
    }
    if (department?.trim()) {
      const dep = normalizeDepartment(department);
      if (!DEPARTMENT_PATTERN.test(dep)) {
        return {
          error: "Code département invalide (ex. 75, 69, 2A, 971).",
        };
      }
      clauses.push(`code_departement="${dep}"`);
    }
    if (city?.trim()) {
      clauses.push(`search(nom_commune, "${sanitizeOdsLiteral(city)}")`);
    }
    if (postalCode?.trim()) {
      if (!POSTAL_CODE_PATTERN.test(postalCode.trim())) {
        return { error: "Code postal invalide (5 chiffres attendus)." };
      }
      clauses.push(`code_postal="${postalCode.trim()}"`);
    }
    if (type) {
      clauses.push(`type_etablissement="${sanitizeOdsLiteral(type)}"`);
    }
    if (status) {
      clauses.push(`statut_public_prive="${sanitizeOdsLiteral(status)}"`);
    }

    const url = new URL(ANNUAIRE_ENDPOINT);
    url.searchParams.set("where", clauses.join(" AND "));
    url.searchParams.set("limit", String(limit));
    url.searchParams.set("offset", String(offset));

    const result = await fetchPublicJson<unknown>(url.href, headers, {
      timeoutMs: 12_000,
    });
    if (!result.ok) {
      return { error: result.error };
    }
    const parsed = odsRecordSchema.safeParse(result.data);
    if (!parsed.success) {
      return {
        error: "Réponse invalide de l'annuaire de l'Éducation nationale.",
      };
    }

    const establishments = parsed.data.results.map(mapEstablishment);
    const total = parsed.data.total_count ?? offset + establishments.length;
    return {
      establishments,
      hasMore: offset + establishments.length < total,
      nextOffset: offset + establishments.length,
      source: sourceRef(url.href, "Annuaire de l'Éducation nationale"),
      total,
    };
  },
  inputSchema: z.object({
    city: z.string().trim().max(120).optional(),
    department: z.string().trim().max(5).optional(),
    limit: z.number().int().min(1).max(25).default(10),
    offset: z.number().int().min(0).max(500).default(0),
    postalCode: z.string().trim().max(10).optional(),
    query: z.string().trim().max(160).optional(),
    status: z.enum(["Public", "Privé"]).optional(),
    type: z.enum(["Ecole", "Collège", "Lycée", "EREA", "CIO"]).optional(),
  }),
});

export const getEducationEstablishment = tool({
  description:
    "Consulte la fiche détaillée d'un établissement scolaire par son code UAI (ex. 0750656F).",
  execute: async ({ uai }) => {
    const clean = uai.trim().toUpperCase();
    if (!UAI_PATTERN.test(clean)) {
      return {
        error:
          "Code UAI invalide (7 chiffres suivis d'une lettre, ex. 0750656F).",
      };
    }
    const url = new URL(ANNUAIRE_ENDPOINT);
    url.searchParams.set("where", `identifiant_de_l_etablissement="${clean}"`);
    url.searchParams.set("limit", "1");

    const result = await fetchPublicJson<unknown>(url.href, headers, {
      timeoutMs: 12_000,
    });
    if (!result.ok) {
      return { error: result.error };
    }
    const parsed = odsRecordSchema.safeParse(result.data);
    if (!parsed.success) {
      return {
        error: "Réponse invalide de l'annuaire de l'Éducation nationale.",
      };
    }
    const record = parsed.data.results[0];
    if (!record) {
      return {
        error: `Aucun établissement trouvé pour le code UAI « ${clean} ».`,
      };
    }
    const establishment = mapEstablishment(record);
    return {
      details: {
        boarding: asBoolean(record.hebergement),
        canteen: asBoolean(record.restauration),
        europeanSection: asBoolean(record.section_europeenne),
        internationalSection: asBoolean(record.section_internationale),
        openingDate: asString(record.date_ouverture, 32),
        sportsSection: asBoolean(record.section_sport),
        state: asString(record.etat, 40),
        ulis: asBoolean(record.ulis),
      },
      establishment,
      source: sourceRef(
        `https://data.education.gouv.fr/explore/dataset/fr-en-annuaire-education/table/?q=${encodeURIComponent(clean)}`,
        `Annuaire Éducation — ${establishment.name ?? clean}`
      ),
    };
  },
  inputSchema: z.object({
    uai: z.string().trim().min(8).max(10),
  }),
});
