"use client";

import { LogOutIcon as LogOut } from "@mdevs/icons";
import type { NavbarAccount } from "@/components/site/navbar/use-navbar-account";
import { HostLink } from "@/components/site/router";
import { toast } from "@/components/site/ui/toast-provider";

const BUTTON_CLASS =
  "hidden md:inline-flex items-center gap-2 rounded-full border px-3.5 py-1.5 text-sm font-semibold transition-[background-color,border-color,color,transform] duration-200 active:scale-[0.97]";

export function AccountMenu({ account }: { account: NavbarAccount }) {
  if (account.isAuthenticated) {
    return (
      <button
        className={`${BUTTON_CLASS} border-red-200 bg-red-50 text-red-700 hover:bg-red-100`}
        onClick={() => {
          account.logout();
          toast.success("Déconnecté avec succès");
        }}
        type="button"
      >
        <LogOut className="w-4 h-4" />
        Se déconnecter
      </button>
    );
  }

  return (
    <HostLink
      className={`${BUTTON_CLASS} border-black/10 bg-black/5 text-slate-700 hover:bg-black/10`}
      href={account.authHref}
    >
      Connexion
    </HostLink>
  );
}
