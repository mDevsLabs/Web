/**
 * Contrats partagés du tunnel de commande & facturation mAI (Site autonome).
 *
 * Synchronisé avec `lib/site/pricing-checkout.ts` du dépôt principal.
 */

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

export interface BillingProfileInput {
  addressLine1: string;
  addressLine2?: string;
  city: string;
  company?: string;
  contactEmail: string;
  country: string;
  currency: BillingCurrency;
  fullName: string;
  phone: string;
  postalCode: string;
  taxId?: string;
}

export interface StoredBillingProfile extends BillingProfileInput {
  lastPlan?: string | null;
  lastPriceLabel?: string | null;
  paymentMethod: PaymentMethodId;
  updatedAt?: string | null;
}

export function validateBillingProfileClient(
  input: BillingProfileInput
): string | null {
  if (!input.fullName || input.fullName.trim().length < 2) {
    return "Saisissez votre nom complet ou raison sociale.";
  }
  if (
    !input.contactEmail ||
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(input.contactEmail.trim())
  ) {
    return "Saisissez un e-mail de facturation valide.";
  }
  if (!input.phone || input.phone.trim().length < 6) {
    return "Saisissez un numéro de téléphone de contact.";
  }
  if (!input.addressLine1 || input.addressLine1.trim().length < 3) {
    return "Saisissez votre adresse de facturation.";
  }
  if (!input.postalCode || input.postalCode.trim().length < 2) {
    return "Saisissez votre code postal.";
  }
  if (!input.city || input.city.trim().length < 2) {
    return "Saisissez votre ville.";
  }
  if (!input.country || input.country.trim().length < 2) {
    return "Sélectionnez un pays.";
  }
  return null;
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
