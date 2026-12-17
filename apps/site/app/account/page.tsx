"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { ExternalLinkIcon as ExternalLink, GaugeIcon as Gauge, Loader2Icon as Loader2, LogOutIcon as LogOut } from "@mdevs/icons";
import { toast } from "@/components/ui/toast-provider";

import { useAuth } from "@/components/auth-provider";
import { ACCOUNT_SECTION_IDS, AccountNavigation, type AccountSectionId } from "@/components/account/account-navigation";
import { DevicesSection } from "@/components/account/devices-section";
import { ProfileSection } from "@/components/account/profile-section";
import { useAccountDashboard } from "@/components/account/use-account-dashboard";

export default function AccountPage() {
  const router = useRouter();
  const { logout } = useAuth();
  const dashboard = useAccountDashboard();
  const [activeSection, setActiveSection] = useState<string>("profil");

  const scrollTo = useCallback((id: string) => {
    const element = document.getElementById(id);
    if (!element) return;
    const y = element.getBoundingClientRect().top + window.scrollY - 100;
    window.scrollTo({ top: y, behavior: "smooth" });
  }, []);

  useEffect(() => {
    const handleScroll = () => {
      let current: AccountSectionId = "profil";
      for (const section of ACCOUNT_SECTION_IDS) {
        const element = document.getElementById(section);
        if (element && element.getBoundingClientRect().top <= 150) {
          current = section;
        }
      }
      setActiveSection(current);
    };

    window.addEventListener("scroll", handleScroll, { passive: true });
    handleScroll();
    return () => window.removeEventListener("scroll", handleScroll);
  }, []);

  useEffect(() => {
    if (dashboard.authLoading || !dashboard.isAuthenticated) return;
    const hash = window.location.hash.replace("#", "");
    if (!hash) return;

    const timer = window.setTimeout(() => scrollTo(hash), 150);
    return () => window.clearTimeout(timer);
  }, [dashboard.authLoading, dashboard.isAuthenticated, scrollTo]);

  useEffect(() => {
    const handleHashChange = () => {
      const hash = window.location.hash.replace("#", "");
      if (hash) scrollTo(hash);
    };
    window.addEventListener("hashchange", handleHashChange);
    return () => window.removeEventListener("hashchange", handleHashChange);
  }, [scrollTo]);

  useEffect(() => {
    if (!dashboard.authLoading && !dashboard.isAuthenticated) {
      router.replace("/account/login?next=%2Faccount");
    }
  }, [dashboard.authLoading, dashboard.isAuthenticated, router]);

  const handleLogout = () => {
    logout();
    toast.success("Déconnecté");
    router.push("/account/login");
  };

  if (dashboard.authLoading || !dashboard.isAuthenticated || !dashboard.user) {
    return (
      <div className="flex justify-center py-20 text-slate-500">
        <Loader2 className="w-6 h-6 animate-spin" />
      </div>
    );
  }

  return (
    <div className="max-w-5xl mx-auto pb-12 space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-black text-slate-900 tracking-tight">Paramètres du compte</h1>
          <p className="text-slate-600 text-sm mt-1">
            Gérez votre profil et vos appareils connectés.
          </p>
        </div>
        <button
          type="button"
          onClick={handleLogout}
          className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-full border border-red-200 bg-red-50 text-red-700 text-sm font-semibold hover:bg-red-100 transition-colors shrink-0 cursor-pointer"
        >
          <LogOut className="w-4 h-4" /> Se déconnecter
        </button>
      </div>

      <div className="rounded-2xl border border-zinc-200/70 bg-zinc-50/70 px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-3 text-sm text-slate-700">
          <Gauge className="w-4 h-4 text-zinc-900 shrink-0" />
          <span>
            Le suivi détaillé de vos quotas et limites hebdomadaires est centralisé directement dans mAI.
          </span>
        </div>
        <a
          href="https://mai-officiel.vercel.app/settings?tab=usage"
          target="_blank"
          rel="noreferrer"
          className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-white border border-zinc-200 text-zinc-800 hover:bg-zinc-100/70 text-xs font-bold transition-colors shrink-0 w-fit"
        >
          <span>Voir mes quotas dans mAI</span>
          <ExternalLink className="w-3.5 h-3.5" />
        </a>
      </div>

      <div className="flex flex-col md:flex-row gap-8">
        <AccountNavigation activeSection={activeSection} onNavigate={scrollTo} />

        <div className="flex-1 space-y-8">
          <ProfileSection />
          <DevicesSection />
        </div>
      </div>
    </div>
  );
}
