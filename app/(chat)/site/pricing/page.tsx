"use client";

import {
  ArrowRightIcon as ArrowRight,
  BotIcon as Bot,
  CheckCircle2Icon as CheckCircle2,
  CloudIcon as Cloud,
  ImageIcon,
  KeyRoundIcon as KeyRound,
  SparklesIcon as Sparkles,
  UsersIcon as Users,
  Volume2Icon as Volume2,
  WrenchIcon as Wrench,
  ZapIcon as Zap,
} from "@mdevs/icons";
import { Alert } from "@mdevs/ui/primitives/alert";
import { Badge } from "@mdevs/ui/primitives/badge";
import { Button } from "@mdevs/ui/primitives/button";
import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useRef, useState } from "react";
import { useWindowSize } from "react-use";
import { useAuth } from "@/components/site/auth-provider";
import { PricingCheckoutPanel } from "@/components/site/pricing/checkout-panel";
import { DowngradeFreeDialog } from "@/components/site/pricing/downgrade-free-dialog";
import { UpgradeCelebration } from "@/components/site/pricing/upgrade-celebration";
import Link, { HostLink } from "@/components/site/router";
import { getTierRank } from "@/lib/auth/plan";
import { TIER_KEYS, TIER_LIMITS, type TierKey } from "@/lib/plans/tier-limits";
import {
  type BillingProfileInput,
  type PaidPlanSlug,
  PLAN_PRICING_SPECS,
} from "@/lib/site/pricing-checkout";

const GIB = 1024 * 1024 * 1024;
const NUMBER_FR = new Intl.NumberFormat("fr-FR");

function formatTokenCount(tokens: number): string {
  return `${NUMBER_FR.format(tokens)} tokens / semaine`;
}

function formatStorageGo(bytes: number): string {
  return `${Math.round(bytes / GIB)} Go`;
}

function formatAgents(agents: number | null): string {
  return agents === null ? "Illimités" : `${agents} agents`;
}

const PLAN_META: Record<
  TierKey,
  {
    badge?: string;
    isRecommended?: boolean;
    mayAccess: string;
    pluginsMCP?: string;
    priorityFeatures?: string;
    subtitle: string;
    vibe?: string;
  }
> = {
  free: {
    mayAccess: "Non incluse (forfaits Plus, Pro et Max)",
    pluginsMCP: "Inclus",
    subtitle: "Découvrez mAI sans engagement.",
  },
  max: {
    mayAccess: "Incluse, avec son espace cloud (quota Max)",
    priorityFeatures: "Accès prioritaire aux nouveautés",
    subtitle: "Pour un usage intensif au quotidien.",
    vibe: "Expérience étendue dans Vibe",
  },
  plus: {
    mayAccess: "Incluse, avec son espace cloud (quota Plus)",
    subtitle: "Pour un usage régulier et complet.",
    vibe: "Expérience étendue dans Vibe",
  },
  pro: {
    badge: "Recommandé",
    isRecommended: true,
    mayAccess: "Incluse, avec son espace cloud (quota Pro)",
    subtitle: "L'équilibre idéal pour travailler chaque jour.",
    vibe: "Expérience étendue dans Vibe",
  },
};

const PLANS = TIER_KEYS.map((key) => {
  const pricing = PLAN_PRICING_SPECS[key];
  const limits = TIER_LIMITS[key];
  const meta = PLAN_META[key];

  return {
    agentsLabel: formatAgents(limits.agents),
    audioTokens: formatTokenCount(limits.speechWeeklyTokens),
    badge: meta.badge,
    cloudStorage: formatStorageGo(limits.storageBytes),
    dailyImages: `${limits.imagesPerDay} images / jour`,
    id: key,
    isRecommended: Boolean(meta.isRecommended),
    maiTokens: formatTokenCount(limits.chatWeeklyTokens),
    mayAccess: meta.mayAccess,
    name: pricing.name,
    periodLabel: `/ ${pricing.periodLabel.replace(/^par\s+/i, "")}`,
    pluginsMCP: meta.pluginsMCP,
    priceDisplay: pricing.eurLabel,
    priceSecondary: `${pricing.usdLabel} / mois`,
    priorityFeatures: meta.priorityFeatures,
    searchResults: `${limits.searchResults} résultats / source`,
    subtitle: meta.subtitle,
    vibe: meta.vibe,
  };
});

function isPaidPlanSlug(value: string): value is PaidPlanSlug {
  return value === "plus" || value === "pro" || value === "max";
}

function PricingContent() {
  const { isAuthenticated, switchToFreePlan, user, verifyUpgradeCode } =
    useAuth();
  const searchParams = useSearchParams();
  const { height, width } = useWindowSize();
  const selectedPlanParam = (searchParams.get("plan") || "")
    .toLowerCase()
    .trim();
  const currentTier = (user?.tier || "free").toLowerCase().trim();
  const planRefs = useRef<Record<string, HTMLDivElement | null>>({});

  const [selectedCheckoutPlan, setSelectedCheckoutPlan] =
    useState<PaidPlanSlug>(
      isPaidPlanSlug(selectedPlanParam) ? selectedPlanParam : "pro"
    );
  const [upgrading, setUpgrading] = useState(false);
  const [downgradeOpen, setDowngradeOpen] = useState(false);
  const [downgrading, setDowngrading] = useState(false);
  const [downgradeError, setDowngradeError] = useState("");
  const [showCelebration, setShowCelebration] = useState(false);
  const [unlockedBannerTier, setUnlockedBannerTier] = useState<string | null>(
    null
  );

  useEffect(() => {
    if (isPaidPlanSlug(selectedPlanParam)) {
      setSelectedCheckoutPlan(selectedPlanParam);
    }
    if (selectedPlanParam && planRefs.current[selectedPlanParam]) {
      planRefs.current[selectedPlanParam]?.scrollIntoView({
        behavior: "smooth",
        block: "center",
      });
    }
  }, [selectedPlanParam]);

  const scrollToCheckout = (planId: PaidPlanSlug) => {
    setSelectedCheckoutPlan(planId);
    const target = document.getElementById("checkout-payment");
    target?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  const handleCheckoutSubmit = async (payload: {
    billing: BillingProfileInput;
    code: string;
    paymentMethod: "code";
  }) => {
    setUpgrading(true);
    try {
      const nextTier = await verifyUpgradeCode(payload.code, {
        billing: payload.billing,
        paymentMethod: payload.paymentMethod,
      });
      setUnlockedBannerTier(nextTier);
      setShowCelebration(true);
      window.setTimeout(() => setShowCelebration(false), 6000);
    } finally {
      setUpgrading(false);
    }
  };

  const handleConfirmDowngradeFree = async () => {
    setDowngradeError("");
    setDowngrading(true);
    try {
      await switchToFreePlan();
      setDowngradeOpen(false);
      setUnlockedBannerTier(null);
    } catch (err) {
      setDowngradeError(
        err instanceof Error
          ? err.message
          : "Impossible de revenir au forfait Free."
      );
    } finally {
      setDowngrading(false);
    }
  };

  return (
    <div className="mx-auto max-w-7xl space-y-12 pb-10">
      <UpgradeCelebration
        height={height}
        show={showCelebration}
        width={width}
      />

      {/* En-tête */}
      <div className="mx-auto max-w-3xl space-y-4 text-center">
        <div className="inline-flex items-center gap-2 rounded-full border border-zinc-200 bg-zinc-100 px-3.5 py-1 text-xs font-semibold text-zinc-900">
          Abonnements et paiement
        </div>

        <h1 className="text-3xl font-bold tracking-tight text-zinc-950 sm:text-4xl md:text-5xl">
          Choisissez votre forfait mAI
        </h1>

        <p className="text-base leading-relaxed text-zinc-600 md:text-lg">
          Tarifs mensuels affichés en euros et en dollars, quotas hebdomadaires
          remis à zéro chaque lundi à 00 h 00 UTC et activation immédiate par
          code d&apos;accès.
        </p>
      </div>

      {unlockedBannerTier && (
        <Alert live tone="success">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <span className="font-semibold">
              Votre compte est désormais au forfait {unlockedBannerTier}.
            </span>
            <HostLink
              className="text-xs font-semibold underline"
              href="/settings"
            >
              Voir mes quotas
            </HostLink>
          </div>
        </Alert>
      )}

      {/* Grille des forfaits */}
      <div className="grid grid-cols-1 items-stretch gap-6 md:grid-cols-2 lg:grid-cols-4">
        {PLANS.map((plan) => {
          const isCurrent = currentTier === plan.id;
          const currentRank = getTierRank(currentTier);
          const planRank = getTierRank(plan.id);
          const isDowngradeToFree = plan.id === "free" && currentRank > 0;
          const isPaid = isPaidPlanSlug(plan.id);
          const isHighlighted = plan.isRecommended;

          return (
            <div
              className={`relative flex flex-col justify-between rounded-3xl bg-white p-6 transition-colors ${
                isHighlighted
                  ? "border-2 border-zinc-950 shadow-lg"
                  : "border border-zinc-200 hover:border-zinc-400"
              }`}
              key={plan.id}
              ref={(el) => {
                planRefs.current[plan.id] = el;
              }}
            >
              {plan.badge && (
                <div className="absolute -top-3 left-1/2 -translate-x-1/2">
                  <span className="inline-flex items-center rounded-full bg-zinc-950 px-3 py-1 text-[11px] font-semibold text-white">
                    {plan.badge}
                  </span>
                </div>
              )}

              <div className="space-y-6">
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="text-xl font-bold text-zinc-950">
                      {plan.name}
                    </h2>
                    {isCurrent && <Badge tone="neutral">Actuel</Badge>}
                  </div>
                  <p className="mt-1 min-h-8 text-xs font-medium text-zinc-600">
                    {plan.subtitle}
                  </p>

                  {/* Montant et période */}
                  <div className="mt-4 border-t border-zinc-100 pt-3">
                    <div className="flex items-baseline gap-1.5">
                      <span className="text-3xl font-bold tracking-tight text-zinc-950">
                        {plan.priceDisplay}
                      </span>
                      <span className="text-xs font-medium text-zinc-600">
                        {plan.periodLabel}
                      </span>
                    </div>
                    <p className="mt-0.5 text-xs font-medium text-zinc-600">
                      {plan.priceSecondary}
                    </p>
                  </div>
                </div>

                {/* Action */}
                <div className="pt-1">
                  {isCurrent ? (
                    <div className="flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-xl bg-zinc-100 px-4 py-2.5 text-center text-xs font-semibold text-zinc-800">
                      <CheckCircle2
                        aria-hidden="true"
                        className="h-4 w-4 text-zinc-900"
                      />
                      Forfait actuel
                    </div>
                  ) : isAuthenticated ? (
                    isDowngradeToFree ? (
                      <Button
                        className="min-h-[44px] w-full text-xs font-semibold"
                        onClick={() => {
                          setDowngradeError("");
                          setDowngradeOpen(true);
                        }}
                        size="md"
                        variant="outline"
                      >
                        Revenir à Free
                        <ArrowRight
                          aria-hidden="true"
                          className="h-3.5 w-3.5"
                        />
                      </Button>
                    ) : currentRank > planRank ? (
                      <div className="flex min-h-[44px] w-full items-center justify-center rounded-xl bg-zinc-100 px-4 py-2.5 text-center text-xs font-semibold text-zinc-600">
                        Inclus dans {user?.tier || "votre forfait"}
                      </div>
                    ) : (
                      <Button
                        className="min-h-[44px] w-full text-xs font-semibold"
                        onClick={() =>
                          scrollToCheckout(plan.id as PaidPlanSlug)
                        }
                        size="md"
                        variant={isHighlighted ? "solid" : "outline"}
                      >
                        <KeyRound aria-hidden="true" className="h-3.5 w-3.5" />
                        Choisir {plan.name}
                      </Button>
                    )
                  ) : plan.id === "free" ? (
                    <HostLink
                      className="flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-xl border border-zinc-300 bg-white px-4 py-2.5 text-center text-xs font-semibold text-zinc-950 transition-colors hover:bg-zinc-50"
                      href="/login?redirectUrl=%2Fsite%2Fpricing"
                    >
                      Commencer gratuitement
                      <ArrowRight aria-hidden="true" className="h-3.5 w-3.5" />
                    </HostLink>
                  ) : isPaid ? (
                    <Button
                      className="min-h-[44px] w-full text-xs font-semibold"
                      onClick={() => scrollToCheckout(plan.id as PaidPlanSlug)}
                      size="md"
                      variant={isHighlighted ? "solid" : "outline"}
                    >
                      Choisir {plan.name}
                      <ArrowRight aria-hidden="true" className="h-3.5 w-3.5" />
                    </Button>
                  ) : null}
                </div>

                {/* Caractéristiques */}
                <ul className="space-y-3 border-t border-zinc-100 pt-4 text-xs">
                  <li className="flex items-start gap-2.5">
                    <span className="mt-0.5 rounded-lg bg-zinc-100 p-1 text-zinc-900">
                      <Sparkles aria-hidden="true" className="h-3.5 w-3.5" />
                    </span>
                    <div>
                      <p className="font-semibold text-zinc-950">
                        May (assistante personnelle)
                      </p>
                      <p className="text-zinc-600">{plan.mayAccess}</p>
                    </div>
                  </li>

                  <li className="flex items-start gap-2.5">
                    <span className="mt-0.5 rounded-lg bg-zinc-100 p-1 text-zinc-900">
                      <Zap aria-hidden="true" className="h-3.5 w-3.5" />
                    </span>
                    <div>
                      <p className="font-semibold text-zinc-950">
                        Tokens mAI Web
                      </p>
                      <p className="text-zinc-600">{plan.maiTokens}</p>
                    </div>
                  </li>

                  <li className="flex items-start gap-2.5">
                    <span className="mt-0.5 rounded-lg bg-zinc-100 p-1 text-zinc-900">
                      <Cloud aria-hidden="true" className="h-3.5 w-3.5" />
                    </span>
                    <div>
                      <p className="font-semibold text-zinc-950">
                        Stockage cloud
                      </p>
                      <p className="text-zinc-600">{plan.cloudStorage}</p>
                    </div>
                  </li>

                  <li className="flex items-start gap-2.5">
                    <span className="mt-0.5 rounded-lg bg-zinc-100 p-1 text-zinc-900">
                      <ImageIcon aria-hidden="true" className="h-3.5 w-3.5" />
                    </span>
                    <div>
                      <p className="font-semibold text-zinc-950">Images</p>
                      <p className="text-zinc-600">{plan.dailyImages}</p>
                    </div>
                  </li>

                  <li className="flex items-start gap-2.5">
                    <span className="mt-0.5 rounded-lg bg-zinc-100 p-1 text-zinc-900">
                      <Volume2 aria-hidden="true" className="h-3.5 w-3.5" />
                    </span>
                    <div>
                      <p className="font-semibold text-zinc-950">
                        Audio (synthèse vocale)
                      </p>
                      <p className="text-zinc-600">{plan.audioTokens}</p>
                    </div>
                  </li>

                  <li className="flex items-start gap-2.5">
                    <span className="mt-0.5 rounded-lg bg-zinc-100 p-1 text-zinc-900">
                      <Bot aria-hidden="true" className="h-3.5 w-3.5" />
                    </span>
                    <div>
                      <p className="font-semibold text-zinc-950">
                        Agents personnalisés
                      </p>
                      <p className="text-zinc-600">{plan.agentsLabel}</p>
                    </div>
                  </li>

                  {plan.pluginsMCP && (
                    <li className="flex items-start gap-2.5">
                      <span className="mt-0.5 rounded-lg bg-zinc-100 p-1 text-zinc-900">
                        <Wrench aria-hidden="true" className="h-3.5 w-3.5" />
                      </span>
                      <div>
                        <p className="font-semibold text-zinc-950">
                          Plugins et MCP
                        </p>
                        <p className="text-zinc-600">{plan.pluginsMCP}</p>
                      </div>
                    </li>
                  )}

                  {plan.vibe && (
                    <li className="flex items-start gap-2.5">
                      <span className="mt-0.5 rounded-lg bg-zinc-100 p-1 text-zinc-900">
                        <Users aria-hidden="true" className="h-3.5 w-3.5" />
                      </span>
                      <div>
                        <p className="font-semibold text-zinc-950">Vibe</p>
                        <p className="text-zinc-600">{plan.vibe}</p>
                      </div>
                    </li>
                  )}

                  {plan.priorityFeatures && (
                    <li className="flex items-start gap-2.5">
                      <span className="mt-0.5 rounded-lg bg-zinc-100 p-1 text-zinc-900">
                        <Sparkles aria-hidden="true" className="h-3.5 w-3.5" />
                      </span>
                      <div>
                        <p className="font-semibold text-zinc-950">
                          Nouveautés prioritaires
                        </p>
                        <p className="text-zinc-600">{plan.priorityFeatures}</p>
                      </div>
                    </li>
                  )}
                </ul>
              </div>
            </div>
          );
        })}
      </div>

      {/* Tableau comparatif responsive */}
      <section aria-labelledby="pricing-comparison-title" className="space-y-4">
        <div className="space-y-1">
          <h2
            className="text-2xl font-bold tracking-tight text-zinc-950"
            id="pricing-comparison-title"
          >
            Comparatif détaillé des quotas
          </h2>
          <p className="text-sm text-zinc-600">
            Toutes les limites ci-dessous proviennent directement de la
            configuration 1.0.0 de la plateforme.
          </p>
        </div>

        <div className="overflow-x-auto rounded-2xl border border-zinc-200 bg-white">
          <table className="w-full min-w-[640px] border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-zinc-200 bg-zinc-50">
                <th
                  className="px-4 py-3 font-semibold text-zinc-950"
                  scope="col"
                >
                  Caractéristique
                </th>
                {PLANS.map((plan) => (
                  <th
                    className={`px-4 py-3 font-semibold text-zinc-950 ${
                      plan.isRecommended ? "bg-zinc-100" : ""
                    }`}
                    key={plan.id}
                    scope="col"
                  >
                    {plan.name}
                    {plan.isRecommended ? " (Recommandé)" : ""}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100 text-xs sm:text-sm">
              <tr>
                <th className="px-4 py-3 font-medium text-zinc-800" scope="row">
                  Tarif mensuel
                </th>
                {PLANS.map((plan) => (
                  <td
                    className={`px-4 py-3 text-zinc-700 ${
                      plan.isRecommended ? "bg-zinc-50 font-semibold" : ""
                    }`}
                    key={plan.id}
                  >
                    {plan.priceDisplay} (
                    {plan.priceSecondary.replace(" / mois", "")})
                  </td>
                ))}
              </tr>
              <tr>
                <th className="px-4 py-3 font-medium text-zinc-800" scope="row">
                  Tokens mAI Web
                </th>
                {PLANS.map((plan) => (
                  <td
                    className={`px-4 py-3 text-zinc-700 ${
                      plan.isRecommended ? "bg-zinc-50" : ""
                    }`}
                    key={plan.id}
                  >
                    {NUMBER_FR.format(TIER_LIMITS[plan.id].chatWeeklyTokens)} /
                    sem.
                  </td>
                ))}
              </tr>
              <tr>
                <th className="px-4 py-3 font-medium text-zinc-800" scope="row">
                  Audio (synthèse vocale)
                </th>
                {PLANS.map((plan) => (
                  <td
                    className={`px-4 py-3 text-zinc-700 ${
                      plan.isRecommended ? "bg-zinc-50" : ""
                    }`}
                    key={plan.id}
                  >
                    {NUMBER_FR.format(TIER_LIMITS[plan.id].speechWeeklyTokens)}{" "}
                    / sem.
                  </td>
                ))}
              </tr>
              <tr>
                <th className="px-4 py-3 font-medium text-zinc-800" scope="row">
                  Génération d&apos;images
                </th>
                {PLANS.map((plan) => (
                  <td
                    className={`px-4 py-3 text-zinc-700 ${
                      plan.isRecommended ? "bg-zinc-50" : ""
                    }`}
                    key={plan.id}
                  >
                    {plan.dailyImages}
                  </td>
                ))}
              </tr>
              <tr>
                <th className="px-4 py-3 font-medium text-zinc-800" scope="row">
                  Stockage cloud
                </th>
                {PLANS.map((plan) => (
                  <td
                    className={`px-4 py-3 text-zinc-700 ${
                      plan.isRecommended ? "bg-zinc-50" : ""
                    }`}
                    key={plan.id}
                  >
                    {plan.cloudStorage}
                  </td>
                ))}
              </tr>
              <tr>
                <th className="px-4 py-3 font-medium text-zinc-800" scope="row">
                  Agents personnalisés
                </th>
                {PLANS.map((plan) => (
                  <td
                    className={`px-4 py-3 text-zinc-700 ${
                      plan.isRecommended ? "bg-zinc-50" : ""
                    }`}
                    key={plan.id}
                  >
                    {plan.agentsLabel}
                  </td>
                ))}
              </tr>
              <tr>
                <th className="px-4 py-3 font-medium text-zinc-800" scope="row">
                  mAI Search
                </th>
                {PLANS.map((plan) => (
                  <td
                    className={`px-4 py-3 text-zinc-700 ${
                      plan.isRecommended ? "bg-zinc-50" : ""
                    }`}
                    key={plan.id}
                  >
                    {plan.searchResults}
                  </td>
                ))}
              </tr>
              <tr>
                <th className="px-4 py-3 font-medium text-zinc-800" scope="row">
                  May (assistante personnelle)
                </th>
                {PLANS.map((plan) => (
                  <td
                    className={`px-4 py-3 text-zinc-700 ${
                      plan.isRecommended ? "bg-zinc-50" : ""
                    }`}
                    key={plan.id}
                  >
                    {plan.id === "free" ? "Non incluse" : "Incluse"}
                  </td>
                ))}
              </tr>
            </tbody>
          </table>
        </div>

        <p className="text-sm text-zinc-600">
          Une question sur les forfaits ou les quotas ? Consultez la foire aux
          questions sur la page{" "}
          <Link
            className="font-semibold text-zinc-950 underline underline-offset-4 hover:text-zinc-700"
            href="/support"
          >
            Assistance
          </Link>
          .
        </p>
      </section>

      {/* Section Paiement & Facturation (seul moyen de paiement : Code) */}
      <PricingCheckoutPanel
        currentTier={currentTier}
        defaultEmail={user?.email || ""}
        defaultName={user?.username || ""}
        defaultPhone={user?.phone || ""}
        isAuthenticated={isAuthenticated}
        loginHref="/login?redirectUrl=%2Fsite%2Fpricing"
        onSelectPlan={setSelectedCheckoutPlan}
        onSubmitCheckout={handleCheckoutSubmit}
        selectedPlan={selectedCheckoutPlan}
        submitting={upgrading}
      />

      <DowngradeFreeDialog
        currentTierName={user?.tier || "Payant"}
        error={downgradeError}
        onClose={() => setDowngradeOpen(false)}
        onConfirm={handleConfirmDowngradeFree}
        open={downgradeOpen}
        submitting={downgrading}
      />
    </div>
  );
}

export default function PricingPage() {
  return (
    <Suspense
      fallback={
        <div className="mx-auto flex min-h-[50vh] max-w-7xl items-center justify-center">
          <div className="h-8 w-8 animate-spin rounded-full border-2 border-zinc-950 border-t-transparent" />
        </div>
      }
    >
      <PricingContent />
    </Suspense>
  );
}
