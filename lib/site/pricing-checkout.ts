/**
 * Contrats partagés du tunnel de commande & facturation mAI (/site/pricing).
 *
 * Ce module définit les tarifs mensuels officiels (€/$), la validation stricte
 * de l'adresse de facturation et des coordonnées client, ainsi que l'unique
 * moyen de paiement supporté (« code »).
 */

import { z } from "zod";

export type BillingCurrency = "EUR" | "USD";
export type PaymentMethodId = "code";
export type PaidPlanSlug = "plus" | "pro" | "max";

export interface PlanPricingSpec {
  eurAmount: number;
  eurLabel: string;
  id: "free" | PaidPlanSlug;
  name: "Free" | "Plus" | "Pro" | "Max";
  periodLabel: string;
  usdAmount: number;
  usdLabel: string;
}

export const PLAN_PRICING_SPECS: Record<
  PlanPricingSpec["id"],
  PlanPricingSpec
> = {
  free: {
    eurAmount: 0,
    eurLabel: "0 €",
    id: "free",
    name: "Free",
    periodLabel: "par mois",
    usdAmount: 0,
    usdLabel: "0 $",
  },
  plus: {
    eurAmount: 4.99,
    eurLabel: "4,99 €",
    id: "plus",
    name: "Plus",
    periodLabel: "par mois",
    usdAmount: 5.49,
    usdLabel: "5,49 $",
  },
  pro: {
    eurAmount: 14.99,
    eurLabel: "14,99 €",
    id: "pro",
    name: "Pro",
    periodLabel: "par mois",
    usdAmount: 15.99,
    usdLabel: "15,99 $",
  },
  max: {
    eurAmount: 29.99,
    eurLabel: "29,99 €",
    id: "max",
    name: "Max",
    periodLabel: "par mois",
    usdAmount: 31.99,
    usdLabel: "31,99 $",
  },
};

export const PAYMENT_METHOD_OPTIONS = [
  {
    description:
      "Activez immédiatement votre abonnement mAI à l'aide d'un code d'accès officiel. Aucune carte bancaire n'est requise.",
    id: "code" as const,
    label: "Code",
  },
] as const;

export const BILLING_COUNTRIES = [
  "France",
  "Belgique",
  "Suisse",
  "Canada",
  "Luxembourg",
  "Allemagne",
  "Espagne",
  "Italie",
  "Royaume-Uni",
  "États-Unis",
  "Autre",
] as const;

export const billingProfileSchema = z.object({
  addressLine1: z
    .string()
    .trim()
    .min(3, "Saisissez votre adresse de facturation.")
    .max(160, "Adresse trop longue."),
  addressLine2: z.string().trim().max(160).optional().default(""),
  city: z
    .string()
    .trim()
    .min(2, "Saisissez votre ville.")
    .max(80, "Nom de ville trop long."),
  company: z.string().trim().max(120).optional().default(""),
  contactEmail: z
    .string()
    .trim()
    .email("Saisissez un e-mail de facturation valide.")
    .max(160),
  country: z
    .string()
    .trim()
    .min(2, "Sélectionnez un pays.")
    .max(80)
    .default("France"),
  currency: z.enum(["EUR", "USD"]).default("EUR"),
  fullName: z
    .string()
    .trim()
    .min(2, "Saisissez votre nom complet ou raison sociale.")
    .max(120, "Nom trop long."),
  phone: z
    .string()
    .trim()
    .min(6, "Saisissez un numéro de téléphone de contact.")
    .max(40, "Numéro de téléphone invalide."),
  postalCode: z
    .string()
    .trim()
    .min(2, "Saisissez votre code postal.")
    .max(24, "Code postal invalide."),
  taxId: z.string().trim().max(64).optional().default(""),
});

export type BillingProfileInput = z.infer<typeof billingProfileSchema>;

export interface StoredBillingProfile extends BillingProfileInput {
  lastPlan?: string | null;
  lastPriceLabel?: string | null;
  paymentMethod: PaymentMethodId;
  updatedAt?: string | null;
}

export function formatTierBillingLabel(
  tierOrId: string,
  currency: BillingCurrency = "EUR"
): string {
  const key = tierOrId.trim().toLowerCase() as PlanPricingSpec["id"];
  const spec = PLAN_PRICING_SPECS[key] ?? PLAN_PRICING_SPECS.free;
  if (spec.id === "free") {
    return "0 € / mois";
  }
  const primary = currency === "USD" ? spec.usdLabel : spec.eurLabel;
  const secondary = currency === "USD" ? spec.eurLabel : spec.usdLabel;
  return `${primary} / mois (${secondary} / mois)`;
}
