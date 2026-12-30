import { tool } from "ai";
import { z } from "zod";
import {
  contactHeaders,
  fetchPublicJson,
  sourceRef,
  truncateText,
} from "../../../shared/public-api";

const PARCOURSUP_ENDPOINT =
  "https://data.enseignementsup-recherche.gouv.fr/api/explore/v2.1/catalog/datasets/fr-esr-parcoursup/records";
const headers = contactHeaders("mAI-Web");

const UAI_PATTERN = /^[0-9]{7}[A-Z]$/i;
const DEPARTMENT_PATTERN =
  /^(?:0[1-9]|[1-8][0-9]|9[0-5]|2[AB]|97[1-6]|98[4-9])$/i;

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

function normalizeDepartment(value: string): string {
  const clean = value.trim().toUpperCase();
  if (/^[1-9]$/.test(clean)) {
    return `0${clean}`;
  }
  return clean;
}

function mapFormationSummary(record: Record<string, unknown>) {
  return {
    academy: asString(record.acad_mies, 120),
    accessRatePct: asNumber(record.taux_acces_ens),
    applications: asNumber(record.voe_tot),
    capacity: asNumber(record.capa_fin),
    city: asString(record.ville_etab, 120),
    department: asString(record.dep_lib, 120),
    departmentCode: asString(record.dep, 8),
    establishment: asString(record.g_ea_lib_vx, 240),
    filiere: asString(record.fili, 120),
    formation: asString(record.lib_for_voe_ins, 300),
    parcoursupUrl: asString(record.lien_form_psup, 300),
    region: asString(record.region_etab_aff, 120),
    selectivity: asString(record.select_form, 120),
    session: asString(record.session, 8),
    status: asString(record.contrat_etab, 80),
    uai: asString(record.cod_uai, 16),
  };
}

export const searchParcoursupFormations = tool({
  description:
    "Recherche des formations post-bac dans les données ouvertes Parcoursup (filière, ville, département, établissement, taux d'accès et capacité).",
  execute: async ({
    city,
    department,
    filiere,
    limit,
    offset,
    query,
    selectivity,
  }) => {
    const clauses: string[] = [];
    if (query?.trim()) {
      clauses.push(`search("${sanitizeOdsLiteral(query)}")`);
    }
    if (department?.trim()) {
      const dep = normalizeDepartment(department);
      if (!DEPARTMENT_PATTERN.test(dep)) {
        return { error: "Code département invalide (ex. 75, 69, 2A, 971)." };
      }
      clauses.push(`dep="${dep}"`);
    }
    if (city?.trim()) {
      clauses.push(`search(ville_etab, "${sanitizeOdsLiteral(city)}")`);
    }
    if (filiere?.trim()) {
      clauses.push(`search(fili, "${sanitizeOdsLiteral(filiere)}")`);
    }
    if (selectivity === "selective") {
      clauses.push('select_form="formation sélective"');
    } else if (selectivity === "non-selective") {
      clauses.push('select_form="formation non sélective"');
    }

    const url = new URL(PARCOURSUP_ENDPOINT);
    if (clauses.length > 0) {
      url.searchParams.set("where", clauses.join(" AND "));
    }
    url.searchParams.set("limit", String(limit));
    url.searchParams.set("offset", String(offset));
    url.searchParams.set("order_by", "voe_tot DESC");

    const result = await fetchPublicJson<unknown>(url.href, headers, {
      timeoutMs: 12_000,
    });
    if (!result.ok) {
      return { error: result.error };
    }
    const parsed = odsRecordSchema.safeParse(result.data);
    if (!parsed.success) {
      return { error: "Réponse invalide de l'API Parcoursup." };
    }

    const formations = parsed.data.results.map(mapFormationSummary);
    const total = parsed.data.total_count ?? offset + formations.length;
    return {
      formations,
      hasMore: offset + formations.length < total,
      nextOffset: offset + formations.length,
      source: sourceRef(url.href, "Parcoursup — Données ouvertes MESR"),
      total,
    };
  },
  inputSchema: z.object({
    city: z.string().trim().max(120).optional(),
    department: z.string().trim().max(5).optional(),
    filiere: z
      .string()
      .trim()
      .max(100)
      .optional()
      .describe("Ex. Licence, BTS, BUT, CPGE, Ecole d'Ingénieur"),
    limit: z.number().int().min(1).max(20).default(10),
    offset: z.number().int().min(0).max(500).default(0),
    query: z.string().trim().max(160).optional(),
    selectivity: z.enum(["all", "selective", "non-selective"]).default("all"),
  }),
});

export const getParcoursupFormationStats = tool({
  description:
    "Récupère les statistiques détaillées d'admission Parcoursup (taux d'accès, origine du bac, mentions, boursiers) par code UAI d'établissement ou intitulé de formation.",
  execute: async ({ limit, query, uai }) => {
    const clauses: string[] = [];
    if (uai?.trim()) {
      const cleanUai = uai.trim().toUpperCase();
      if (!UAI_PATTERN.test(cleanUai)) {
        return {
          error:
            "Code UAI invalide (7 chiffres suivis d'une lettre, ex. 0751717J).",
        };
      }
      clauses.push(`cod_uai="${cleanUai}"`);
    }
    if (query?.trim()) {
      clauses.push(`search("${sanitizeOdsLiteral(query)}")`);
    }
    if (clauses.length === 0) {
      return {
        error: "Précisez au moins un code UAI ou un mot-clé de formation.",
      };
    }

    const url = new URL(PARCOURSUP_ENDPOINT);
    url.searchParams.set("where", clauses.join(" AND "));
    url.searchParams.set("limit", String(limit));
    url.searchParams.set("order_by", "voe_tot DESC");

    const result = await fetchPublicJson<unknown>(url.href, headers, {
      timeoutMs: 12_000,
    });
    if (!result.ok) {
      return { error: result.error };
    }
    const parsed = odsRecordSchema.safeParse(result.data);
    if (!parsed.success) {
      return { error: "Réponse invalide de l'API Parcoursup." };
    }

    const formations = parsed.data.results.map((record) => ({
      ...mapFormationSummary(record),
      admitted: {
        bacGeneralPct: asNumber(record.pct_bg),
        bacProPct: asNumber(record.pct_bp),
        bacTechPct: asNumber(record.pct_bt),
        femalePct: asNumber(record.pct_f),
        honorsMentionPct: asNumber(record.pct_b),
        noMentionPct: asNumber(record.pct_sansmention),
        scholarshipPct: asNumber(record.pct_bours),
        total: asNumber(record.acc_tot),
        veryGoodMentionPct: asNumber(record.pct_tb),
      },
      offers: asNumber(record.prop_tot),
      rankOfLastCalled: asNumber(record.ran_grp1),
    }));

    return {
      formations,
      source: sourceRef(url.href, "Parcoursup — Statistiques détaillées MESR"),
      total: parsed.data.total_count ?? formations.length,
    };
  },
  inputSchema: z.object({
    limit: z.number().int().min(1).max(10).default(5),
    query: z.string().trim().max(160).optional(),
    uai: z.string().trim().max(10).optional(),
  }),
});
