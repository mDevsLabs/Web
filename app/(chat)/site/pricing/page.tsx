"use client";

import {
  ArrowRightIcon as ArrowRight,
  BotIcon as Bot,
  CheckCircle2Icon as CheckCircle2,
  CloudIcon as Cloud,
  GaugeIcon as Gauge,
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
import { motion } from "motion/react";
import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useRef, useState } from "react";
import { useWindowSize } from "react-use";
import { useAuth } from "@/components/site/auth-provider";
import { PricingCheckoutPanel } from "@/components/site/pricing/checkout-panel";
import { DowngradeFreeDialog } from "@/components/site/pricing/downgrade-free-dialog";
import { UpgradeCelebration } from "@/components/site/pricing/upgrade-celebration";
import Link from "@/components/site/router";
import { getTierRank } from "@/lib/auth/plan";
import type {
  BillingProfileInput,
  PaidPlanSlug,
} from "@/lib/site/pricing-checkout";

interface PlanItem {
  agentsWeb?: string;
  apiRequests: string;
  audioTokens: string;
  badge?: string;
  cloudStorage: string;
  dailyImages: string;
  id: string;
  isPopular?: boolean;
  maiTokens: string;
  mayAccess: string;
  name: string;
  periodLabel: string;
  pluginsMCP?: string;
  priceDisplay: string;
  priceSecondary: string;
  priorityFeatures?: string;
  subtitle: string;
  vibe?: string;
}

const PLANS: PlanItem[] = [
  {
    apiRequests: "500 requêtes / semaine",
    audioTokens: "30 000 000 tokens / semaine",
    cloudStorage: "10 GB",
    dailyImages: "5 images / jour",
    id: "free",
    maiTokens: "10 000 000 tokens / semaine",
    mayAccess: "Indisponible (réservée à Plus, Pro et Max)",
    name: "Free",
    periodLabel: "/ mois",
    pluginsMCP: "Inclus pour tous les forfaits",
    priceDisplay: "0 €",
    priceSecondary: "0 $ / mois",
    subtitle: "Découvrez ce que l'IA peut faire",
  },
  {
    agentsWeb: "15 Agents dans mAI Web",
    apiRequests: "1 500 requêtes / semaine",
    audioTokens: "75 000 000 tokens / semaine",
    cloudStorage: "20 GB Cloud",
    dailyImages: "10 images / jour",
    id: "plus",
    maiTokens: "20 000 000 tokens / semaine",
    mayAccess: "Incluse — avec son ordinateur cloud (quota global Plus)",
    name: "Plus",
    periodLabel: "/ mois",
    priceDisplay: "4,99 €",
    priceSecondary: "5,49 $ / mois",
    subtitle: "Bénéficiez d'une expérience complète",
    vibe: "Expérience améliorée dans Vibe",
  },
  {
    agentsWeb: "25 Agents dans mAI Web",
    apiRequests: "3 000 requêtes / semaine",
    audioTokens: "150 000 000 tokens / semaine",
    badge: "Recommandé",
    cloudStorage: "40 GB Cloud",
    dailyImages: "20 images / jour",
    id: "pro",
    isPopular: true,
    maiTokens: "30 000 000 tokens / semaine",
    mayAccess: "Incluse — avec son ordinateur cloud (quota global Pro)",
    name: "Pro",
    periodLabel: "/ mois",
    priceDisplay: "14,99 €",
    priceSecondary: "15,99 $ / mois",
    subtitle: "Maximisez votre productivité",
    vibe: "Expérience améliorée dans Vibe",
  },
  {
    agentsWeb: "Agents illimités dans mAI Web",
    apiRequests: "7 500 requêtes / semaine",
    audioTokens: "300 000 000 tokens / semaine",
    cloudStorage: "60 GB Cloud",
    dailyImages: "35 images / jour",
    id: "max",
    maiTokens: "50 000 000 tokens / semaine",
    mayAccess: "Incluse — avec son ordinateur cloud (quota global Max)",
    name: "Max",
    periodLabel: "/ mois",
    priceDisplay: "29,99 €",
    priceSecondary: "31,99 $ / mois",
    priorityFeatures: "Accès prioritaire aux nouvelles fonctionnalités",
    subtitle: "Puissance et limites maximales",
    vibe: "Expérience améliorée dans Vibe",
  },
];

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
  const currentTier = (user?.tier || "Free").toLowerCase().trim();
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
    <main className="min-h-[100dvh] pt-20 pb-14 px-4 md:px-8 max-w-7xl mx-auto space-y-12">
      <UpgradeCelebration
        height={height}
        show={showCelebration}
        width={width}
      />

      {/* En-tête */}
      <div className="text-center space-y-4 max-w-3xl mx-auto">
        <motion.div
          animate={{ opacity: 1, y: 0 }}
          className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-zinc-100 border border-zinc-200 text-zinc-900 text-xs font-bold"
          initial={{ opacity: 0, y: 12 }}
        >
          <Sparkles className="w-3.5 h-3.5" />
          Abonnements &amp; Paiement mAI
        </motion.div>

        <motion.h1
          animate={{ opacity: 1, y: 0 }}
          className="text-4xl md:text-5xl font-black text-zinc-950 tracking-tight"
          initial={{ opacity: 0, y: 16 }}
          transition={{ delay: 0.05 }}
        >
          Choisissez votre forfait mAI
        </motion.h1>

        <motion.p
          animate={{ opacity: 1, y: 0 }}
          className="text-zinc-600 text-base md:text-lg"
          initial={{ opacity: 0, y: 16 }}
          transition={{ delay: 0.1 }}
        >
          Tarifs mensuels clairs en € et $, quotas hebdomadaires généreux et
          activation immédiate par code après saisie de vos coordonnées de
          facturation.
        </motion.p>
      </div>

      {unlockedBannerTier && (
        <Alert live tone="success">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <span className="font-bold">
              Félicitations ! Votre compte est désormais au forfait{" "}
              {unlockedBannerTier}.
            </span>
            <Link className="text-xs font-bold underline" href="/site/account">
              Voir mes quotas
            </Link>
          </div>
        </Alert>
      )}

      {/* Grille des forfaits */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6 items-stretch">
        {PLANS.map((plan, index) => {
          const isCurrent = currentTier === plan.id;
          const isSelectedParam = selectedPlanParam === plan.id;
          const currentRank = getTierRank(currentTier);
          const planRank = getTierRank(plan.id);
          const isDowngradeToFree = plan.id === "free" && currentRank > 0;
          const isPaid = isPaidPlanSlug(plan.id);

          return (
            <motion.div
              animate={{ opacity: 1, y: 0 }}
              className={`relative rounded-3xl p-6 flex flex-col justify-between transition-all ${
                plan.isPopular
                  ? "bg-white border-2 border-zinc-950 shadow-[0_20px_50px_rgba(9,9,11,0.12)]"
                  : "bg-white border border-zinc-200 shadow-sm hover:border-zinc-400"
              } ${
                isSelectedParam || (isPaid && selectedCheckoutPlan === plan.id)
                  ? "ring-2 ring-zinc-900/20"
                  : ""
              }`}
              initial={{ opacity: 0, y: 20 }}
              key={plan.id}
              ref={(el) => {
                planRefs.current[plan.id] = el;
              }}
              transition={{ delay: index * 0.08 }}
            >
              {plan.badge && (
                <div className="absolute -top-3.5 left-1/2 -translate-x-1/2">
                  <Badge className="shadow-sm" tone="neutral">
                    {plan.badge}
                  </Badge>
                </div>
              )}

              <div className="space-y-6">
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="text-xl font-black text-zinc-950">
                      {plan.name}
                    </h2>
                    {isCurrent && <Badge tone="success">Actuel</Badge>}
                  </div>
                  <p className="text-xs text-zinc-500 font-medium mt-1 min-h-8">
                    {plan.subtitle}
                  </p>

                  {/* Montant & Période */}
                  <div className="mt-4 pt-3 border-t border-zinc-100">
                    <div className="flex items-baseline gap-1.5">
                      <span className="text-3xl font-black tracking-tight text-zinc-950">
                        {plan.priceDisplay}
                      </span>
                      <span className="text-xs font-semibold text-zinc-500">
                        {plan.periodLabel}
                      </span>
                    </div>
                    <p className="text-xs text-zinc-500 font-medium mt-0.5">
                      {plan.priceSecondary}
                    </p>
                  </div>
                </div>

                {/* Actions */}
                <div className="pt-1">
                  {isCurrent ? (
                    <div className="w-full py-2.5 px-4 rounded-xl bg-zinc-100 text-zinc-700 font-bold text-xs text-center flex items-center justify-center gap-1.5">
                      <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                      Forfait actuel
                    </div>
                  ) : isAuthenticated ? (
                    isDowngradeToFree ? (
                      <Button
                        className="w-full text-xs font-bold"
                        onClick={() => {
                          setDowngradeError("");
                          setDowngradeOpen(true);
                        }}
                        size="md"
                        variant="outline"
                      >
                        Revenir à Free
                        <ArrowRight className="w-3.5 h-3.5" />
                      </Button>
                    ) : currentRank > planRank ? (
                      <div className="w-full py-2.5 px-4 rounded-xl bg-zinc-100 text-zinc-500 font-bold text-xs text-center">
                        Inclus dans {user?.tier || "votre forfait"}
                      </div>
                    ) : (
                      <Button
                        className="w-full text-xs font-bold"
                        onClick={() =>
                          scrollToCheckout(plan.id as PaidPlanSlug)
                        }
                        size="md"
                        variant={
                          selectedCheckoutPlan === plan.id ? "solid" : "outline"
                        }
                      >
                        <KeyRound className="w-3.5 h-3.5" />
                        Choisir {plan.name}
                      </Button>
                    )
                  ) : plan.id === "free" ? (
                    <Link
                      className="w-full py-2.5 px-4 rounded-xl bg-zinc-950 text-white font-bold text-xs text-center flex items-center justify-center gap-1.5 hover:opacity-90 transition-opacity"
                      href="/login?redirectUrl=%2Fsite%2Fpricing"
                    >
                      Commencer gratuitement
                      <ArrowRight className="w-3.5 h-3.5" />
                    </Link>
                  ) : (
                    <Button
                      className="w-full text-xs font-bold"
                      onClick={() => scrollToCheckout(plan.id as PaidPlanSlug)}
                      size="md"
                      variant="solid"
                    >
                      Choisir {plan.name}
                      <ArrowRight className="w-3.5 h-3.5" />
                    </Button>
                  )}
                </div>

                {/* Caractéristiques */}
                <div className="space-y-3 pt-4 border-t border-zinc-100">
                  <div className="flex items-start gap-2.5">
                    <div className="p-1 rounded-lg bg-zinc-100 text-zinc-900 mt-0.5">
                      <Zap className="w-3.5 h-3.5" />
                    </div>
                    <div>
                      <p className="text-xs font-bold text-zinc-900">
                        May (assistante personnelle)
                      </p>
                      <p className="text-xs text-zinc-600 font-medium">
                        {plan.mayAccess}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-start gap-2.5">
                    <div className="p-1 rounded-lg bg-zinc-100 text-zinc-900 mt-0.5">
                      <Zap className="w-3.5 h-3.5" />
                    </div>
                    <div>
                      <p className="text-xs font-bold text-zinc-900">
                        Tokens mAI Web
                      </p>
                      <p className="text-xs text-zinc-600 font-medium">
                        {plan.maiTokens}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-start gap-2.5">
                    <div className="p-1 rounded-lg bg-zinc-100 text-zinc-900 mt-0.5">
                      <Gauge className="w-3.5 h-3.5" />
                    </div>
                    <div>
                      <p className="text-xs font-bold text-zinc-900">
                        Requêtes API
                      </p>
                      <p className="text-xs text-zinc-600 font-medium">
                        {plan.apiRequests}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-start gap-2.5">
                    <div className="p-1 rounded-lg bg-zinc-100 text-zinc-900 mt-0.5">
                      <Cloud className="w-3.5 h-3.5" />
                    </div>
                    <div>
                      <p className="text-xs font-bold text-zinc-900">
                        Stockage Cloud
                      </p>
                      <p className="text-xs text-zinc-600 font-medium">
                        {plan.cloudStorage}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-start gap-2.5">
                    <div className="p-1 rounded-lg bg-zinc-100 text-zinc-900 mt-0.5">
                      <ImageIcon className="w-3.5 h-3.5" />
                    </div>
                    <div>
                      <p className="text-xs font-bold text-zinc-900">
                        Quota Images
                      </p>
                      <p className="text-xs text-zinc-600 font-medium">
                        {plan.dailyImages}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-start gap-2.5">
                    <div className="p-1 rounded-lg bg-zinc-100 text-zinc-900 mt-0.5">
                      <Volume2 className="w-3.5 h-3.5" />
                    </div>
                    <div>
                      <p className="text-xs font-bold text-zinc-900">
                        Quota Audio (TTS)
                      </p>
                      <p className="text-xs text-zinc-600 font-medium">
                        {plan.audioTokens}
                      </p>
                    </div>
                  </div>

                  {plan.pluginsMCP && (
                    <div className="flex items-start gap-2.5">
                      <div className="p-1 rounded-lg bg-zinc-100 text-zinc-900 mt-0.5">
                        <Wrench className="w-3.5 h-3.5" />
                      </div>
                      <div>
                        <p className="text-xs font-bold text-zinc-900">
                          Plugins &amp; MCP
                        </p>
                        <p className="text-xs text-zinc-600 font-medium">
                          {plan.pluginsMCP}
                        </p>
                      </div>
                    </div>
                  )}

                  {plan.agentsWeb && (
                    <div className="flex items-start gap-2.5">
                      <div className="p-1 rounded-lg bg-zinc-100 text-zinc-900 mt-0.5">
                        <Bot className="w-3.5 h-3.5" />
                      </div>
                      <div>
                        <p className="text-xs font-bold text-zinc-900">
                          Agents
                        </p>
                        <p className="text-xs text-zinc-600 font-medium">
                          {plan.agentsWeb}
                        </p>
                      </div>
                    </div>
                  )}

                  {plan.vibe && (
                    <div className="flex items-start gap-2.5">
                      <div className="p-1 rounded-lg bg-zinc-100 text-zinc-900 mt-0.5">
                        <Users className="w-3.5 h-3.5" />
                      </div>
                      <div>
                        <p className="text-xs font-bold text-zinc-900">Vibe</p>
                        <p className="text-xs text-zinc-600 font-medium">
                          {plan.vibe}
                        </p>
                      </div>
                    </div>
                  )}

                  {plan.priorityFeatures && (
                    <div className="flex items-start gap-2.5">
                      <div className="p-1 rounded-lg bg-zinc-100 text-zinc-900 mt-0.5">
                        <Sparkles className="w-3.5 h-3.5" />
                      </div>
                      <div>
                        <p className="text-xs font-bold text-zinc-900">
                          Nouveautés prioritaires
                        </p>
                        <p className="text-xs text-zinc-600 font-medium">
                          {plan.priorityFeatures}
                        </p>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </motion.div>
          );
        })}
      </div>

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
    </main>
  );
}

export default function PricingPage() {
  return (
    <Suspense
      fallback={
        <main className="min-h-[100dvh] pt-20 pb-12 px-4 md:px-8 max-w-7xl mx-auto flex items-center justify-center">
          <div className="w-8 h-8 border-2 border-zinc-950 border-t-transparent rounded-full animate-spin" />
        </main>
      }
    >
      <PricingContent />
    </Suspense>
  );
}
