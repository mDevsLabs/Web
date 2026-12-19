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
        className={`${BUTTON_CLASS} min-h-[40px] border-zinc-300 bg-white text-zinc-900 hover:bg-zinc-50`}
        onClick={() => {
          account.logout();
          toast.success("Déconnecté avec succès");
        }}
        type="button"
      >
        <LogOut aria-hidden="true" className="h-4 w-4" />
        Se déconnecter
      </button>
    );
  }

  return (
    <HostLink
      className={`${BUTTON_CLASS} min-h-[40px] border-zinc-300 bg-white text-zinc-900 hover:bg-zinc-50`}
      href={account.authHref}
    >
      Connexion
    </HostLink>
  );
}
