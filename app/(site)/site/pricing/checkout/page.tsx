"use client";

import { ArrowLeftIcon as ArrowLeft } from "@mdevs/icons";
import { Alert } from "@mdevs/ui/primitives/alert";
import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { useWindowSize } from "react-use";
import { useAuth } from "@/components/site/auth-provider";
import { PricingCheckoutPanel } from "@/components/site/pricing/checkout-panel";
import { UpgradeCelebration } from "@/components/site/pricing/upgrade-celebration";
import Link, { HostLink, useSiteRouter } from "@/components/site/router";
import type {
  BillingProfileInput,
  PaidPlanSlug,
} from "@/lib/site/pricing-checkout";

function isPaidPlanSlug(value: string): value is PaidPlanSlug {
  return value === "plus" || value === "pro" || value === "max";
}

function PricingCheckoutContent() {
  const { isAuthenticated, user, verifyUpgradeCode } = useAuth();
  const router = useSiteRouter();
  const searchParams = useSearchParams();
  const { height, width } = useWindowSize();
  const planParam = (searchParams.get("plan") || "").toLowerCase().trim();
  const currentTier = (user?.tier || "free").toLowerCase().trim();

  const [selectedPlan, setSelectedPlan] = useState<PaidPlanSlug>(
    isPaidPlanSlug(planParam) ? planParam : "pro"
  );
  const [upgrading, setUpgrading] = useState(false);
  const [showCelebration, setShowCelebration] = useState(false);
  const [unlockedBannerTier, setUnlockedBannerTier] = useState<string | null>(
    null
  );

  useEffect(() => {
    if (isPaidPlanSlug(planParam)) {
      setSelectedPlan(planParam);
    }
  }, [planParam]);

  const handleSelectPlan = (planId: PaidPlanSlug) => {
    setSelectedPlan(planId);
    router.replace(`/pricing/checkout?plan=${planId}`, { scroll: false });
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

  const redirectTarget = encodeURIComponent(
    `/site/pricing/checkout?plan=${selectedPlan}`
  );

  return (
    <div className="mx-auto max-w-6xl space-y-6 pb-10">
      <UpgradeCelebration
        height={height}
        show={showCelebration}
        width={width}
      />

      <div>
        <Link
          className="inline-flex min-h-[40px] items-center gap-2 rounded-full border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-4 py-2 text-sm font-medium text-zinc-800 dark:text-zinc-200 transition-colors hover:bg-zinc-50 dark:hover:bg-zinc-800"
          href="/pricing"
        >
          <ArrowLeft aria-hidden="true" className="h-4 w-4" />
          Retour aux tarifs
        </Link>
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

      <PricingCheckoutPanel
        currentTier={currentTier}
        defaultEmail={user?.email || ""}
        defaultName={user?.username || ""}
        defaultPhone={user?.phone || ""}
        isAuthenticated={isAuthenticated}
        loginHref={`/login?redirectUrl=${redirectTarget}`}
        onSelectPlan={handleSelectPlan}
        onSubmitCheckout={handleCheckoutSubmit}
        selectedPlan={selectedPlan}
        submitting={upgrading}
      />
    </div>
  );
}

export default function PricingCheckoutPage() {
  return (
    <Suspense
      fallback={
        <div className="mx-auto flex min-h-[50vh] max-w-6xl items-center justify-center">
          <div className="h-8 w-8 animate-spin rounded-full border-2 border-zinc-950 border-t-transparent dark:border-white dark:border-t-transparent" />
        </div>
      }
    >
      <PricingCheckoutContent />
    </Suspense>
  );
}
