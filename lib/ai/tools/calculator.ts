import { tool } from "ai";
import { z } from "zod";
import { CONSTANTS, SUPPORTED_FUNCTIONS } from "./calculator/constants";
import { CONVERSION_TABLES, convert } from "./calculator/conversions";
import {
  formatNumber,
  MAX_EXPR_LENGTH,
  safeEvalExpression,
} from "./calculator/evaluator";

export const calculator = tool({
  description:
    "Effectuer des calculs mathématiques précis : arithmétique, pourcentages (X % de Y, ajout d'un pourcentage, variation entre deux valeurs — operation='percentage', ne jamais calculer un pourcentage de tête), trigonométrie, logarithmes, puissances et racines, OU convertir des unités (longueur, masse, température, temps, volume, données, énergie, pression, vitesse, surface, angle). Supporte les constantes pi, e, tau, phi.",
  execute: async (input) => {
    if (
      input.operation === "convert" &&
      input.category &&
      input.value !== undefined &&
      input.fromUnit !== undefined &&
      input.toUnit !== undefined
    ) {
      const value = Number(input.value);
      if (!Number.isFinite(value)) {
        return { error: "La valeur à convertir est invalide." };
      }
      const result = convert(
        input.category,
        value,
        String(input.fromUnit),
        String(input.toUnit)
      );
      if (!result) {
        return {
          availableUnits: Object.keys(
            CONVERSION_TABLES[input.category]?.units ?? {}
          ),
          error: `Conversion impossible. Unité inconnue. Catégorie : ${input.category}. Unités disponibles listées ci-dessus.`,
        };
      }
      return {
        ...result,
        formatted: `${formatNumber(value)} ${result.from} = ${formatNumber(result.result)} ${result.to}`,
      };
    }

    if (
      input.operation === "evaluate" &&
      typeof input.expression === "string"
    ) {
      const result = safeEvalExpression(input.expression);
      return {
        explanation:
          result.result === undefined
            ? undefined
            : `Résultat du calcul : ${result.formatted}`,
        expression: input.expression,
        ...result,
      };
    }

    if (input.operation === "list_units" && input.category) {
      const cat = CONVERSION_TABLES[input.category];
      if (!cat) {
        return {
          availableCategories: Object.keys(CONVERSION_TABLES),
          error: `Catégorie inconnue : ${input.category}. Catégories disponibles listées ci-dessus.`,
        };
      }
      return {
        category: input.category,
        units: Object.entries(cat.units).map(([key, unit]) => ({
          aliases: unit.aliases ?? [],
          key,
        })),
      };
    }

    if (input.operation === "list_categories") {
      return {
        categories: Object.keys(CONVERSION_TABLES),
        constants: Object.keys(CONSTANTS),
        supportedFunctions: SUPPORTED_FUNCTIONS,
      };
    }

    if (
      input.operation === "convert_temperature" &&
      input.value !== undefined
    ) {
      const from = String(input.fromUnit).toLowerCase();
      const to = String(input.toUnit).toLowerCase();
      const result = convert("temperature", Number(input.value), from, to);
      if (!result) {
        return {
          error:
            "Unités de température invalides. Utilisez celsius, fahrenheit ou kelvin.",
        };
      }
      return {
        ...result,
        formatted: `${formatNumber(Number(input.value))} ${result.from} = ${formatNumber(result.result)} ${result.to}`,
      };
    }

    if (input.operation === "percentage" && input.percentage !== undefined) {
      const pct = Number(input.percentage);
      const base = Number(input.base ?? 0);
      if (!Number.isFinite(pct) || !Number.isFinite(base)) {
        return { error: "Pourcentage ou base invalide." };
      }
      const op = input.mode ?? "of";
      let result: number;
      let description: string;
      if (op === "of") {
        result = (pct / 100) * base;
        description = `${pct}% de ${base} = ${formatNumber(result)}`;
      } else if (op === "change") {
        result = base * (1 + pct / 100);
        description = `${base} + ${pct}% = ${formatNumber(result)}`;
      } else {
        result = ((base - pct) / pct) * 100;
        description = `Variation de ${pct} à ${base} = ${formatNumber(result)}%`;
      }
      return { description, formatted: description, result };
    }

    if (input.operation === "percentage") {
      return {
        error: "Fournissez un pourcentage (et optionnellement une base).",
      };
    }

    return {
      error:
        "Opération invalide. Spécifiez operation='evaluate' avec expression, ou operation='convert' avec category/value/fromUnit/toUnit.",
    };
  },
  inputSchema: z.object({
    base: z
      .number()
      .optional()
      .describe("Valeur de base (pour percentage, défaut 0)"),
    category: z
      .enum([
        "angle",
        "area",
        "data",
        "energy",
        "length",
        "mass",
        "pressure",
        "speed",
        "temperature",
        "time",
        "volume",
      ])
      .optional()
      .describe("Catégorie de conversion"),
    expression: z
      .string()
      .min(1)
      .max(MAX_EXPR_LENGTH)
      .optional()
      .describe(
        "Expression mathématique à évaluer (ex: '2*pi*5', 'sqrt(16)+3', 'log10(100)')"
      ),
    fromUnit: z
      .string()
      .min(1)
      .max(20)
      .optional()
      .describe("Unité source (ex: 'km', 'celsius', 'GB')"),
    mode: z
      .enum(["of", "change", "delta"])
      .optional()
      .describe(
        "Mode pourcentage : 'of' (X% de Y), 'change' (Y + X%), 'delta' (variation de X à Y)"
      ),
    operation: z
      .enum([
        "evaluate",
        "convert",
        "convert_temperature",
        "list_units",
        "list_categories",
        "percentage",
      ])
      .describe("Opération à effectuer"),
    percentage: z
      .number()
      .optional()
      .describe("Valeur du pourcentage (pour operation='percentage')"),
    toUnit: z
      .string()
      .min(1)
      .max(20)
      .optional()
      .describe("Unité cible (ex: 'miles', 'fahrenheit', 'TB')"),
    value: z
      .number()
      .optional()
      .describe(
        "Valeur à convertir (utilisée avec convert/convert_temperature)"
      ),
  }),
});
