"use client";

import {
  ChevronDownIcon as ChevronDown,
  DownloadIcon as Download,
  LogOutIcon as LogOut,
} from "@mdevs/icons";
import { useState } from "react";
import {
  checkLinkActive,
  checkSubActive,
  navLinks,
} from "@/components/site/navbar/navigation-config";
import { SocialLinks } from "@/components/site/navbar/social-links";
import type { NavbarAccount } from "@/components/site/navbar/use-navbar-account";
import { HostLink, Link } from "@/components/site/router";
import { Sheet } from "@/components/site/sheet";
import { PageSearch } from "@/components/site/ui/search-bar";
import { toast } from "@/components/site/ui/toast-provider";

interface MobileNavigationProps {
  account: NavbarAccount;
  onOpenChange: (open: boolean) => void;
  open: boolean;
  pathname: string;
}

export function MobileNavigation({
  open,
  onOpenChange,
  pathname,
  account,
}: MobileNavigationProps) {
  const [activeSubmenu, setActiveSubmenu] = useState<string | null>(null);
  const [activeNestedSubmenu, setActiveNestedSubmenu] = useState<string | null>(
    null
  );

  const toggleSubmenu = (name: string) => {
    setActiveSubmenu((current) => (current === name ? null : name));
  };

  const toggleNestedSubmenu = (name: string) => {
    setActiveNestedSubmenu((current) => (current === name ? null : name));
  };

  return (
    <Sheet label="Navigation" onOpenChange={onOpenChange} open={open}>
      <nav aria-label="Navigation mobile" className="flex flex-col gap-2 p-4">
        <div className="px-1 pb-1">
          <PageSearch placeholder="Rechercher dans tout le site…" type="all" />
        </div>

        {navLinks.map((link) => {
          const hasSubitems = !!link.subitems;
          const isActive = checkLinkActive(link, pathname);
          const isSubmenuOpen = activeSubmenu === link.name;

          return (
            <div
              className="flex flex-col rounded-2xl overflow-hidden"
              key={link.name}
            >
              <div className="flex items-center justify-between w-full">
                {link.name === "Plus" ? (
                  <button
                    aria-expanded={isSubmenuOpen}
                    className={`flex min-h-[44px] flex-1 items-center gap-2 rounded-2xl px-4 py-3 text-left text-sm font-semibold transition-colors ${
                      isActive
                        ? "bg-zinc-100 text-zinc-950"
                        : "text-zinc-800 hover:bg-zinc-100"
                    }`}
                    onClick={() => toggleSubmenu(link.name)}
                    type="button"
                  >
                    {link.name}
                  </button>
                ) : (
                  <Link
                    aria-current={isActive ? "page" : undefined}
                    className={`flex min-h-[44px] flex-1 items-center gap-2 rounded-2xl px-4 py-3 text-sm font-semibold transition-colors ${
                      isActive
                        ? "bg-zinc-100 text-zinc-950"
                        : "text-zinc-800 hover:bg-zinc-100"
                    }`}
                    href={link.href}
                    onClick={() => onOpenChange(false)}
                  >
                    {link.name}
                  </Link>
                )}
                {hasSubitems && (
                  <button
                    aria-expanded={isSubmenuOpen}
                    aria-label={`${isSubmenuOpen ? "Fermer" : "Ouvrir"} le sous-menu ${link.name}`}
                    className={`mr-2 flex h-11 w-11 items-center justify-center rounded-xl text-zinc-600 transition-transform hover:bg-zinc-100 ${
                      isSubmenuOpen ? "rotate-180" : ""
                    }`}
                    onClick={() => toggleSubmenu(link.name)}
                    type="button"
                  >
                    <ChevronDown aria-hidden="true" className="h-4 w-4" />
                  </button>
                )}
              </div>

              {hasSubitems && isSubmenuOpen && (
                <div className="pl-6 pr-4 pb-2 flex flex-col gap-1 bg-black/[0.02] border-t border-black/5">
                  {link.subitems?.map((subitem) => {
                    const hasNested = !!subitem.subitems;
                    const isNestedOpen = activeNestedSubmenu === subitem.name;
                    const isSubActive = checkSubActive(subitem, pathname);

                    return (
                      <div className="flex flex-col" key={subitem.name}>
                        <div className="flex items-center justify-between">
                          <Link
                            className={`flex-1 px-4 py-3 rounded-xl text-xs font-semibold transition-colors flex items-center justify-between ${
                              isSubActive
                                ? "bg-zinc-50 text-zinc-900"
                                : "text-slate-600 hover:bg-black/5 hover:text-slate-900"
                            }`}
                            href={subitem.href}
                            onClick={() => onOpenChange(false)}
                          >
                            <span>{subitem.name}</span>
                            {pathname === subitem.href && (
                              <span className="w-2 h-2 rounded-full bg-zinc-700" />
                            )}
                          </Link>
                          {hasNested && (
                            <button
                              aria-expanded={isNestedOpen}
                              aria-label={`${isNestedOpen ? "Fermer" : "Ouvrir"} le sous-menu ${subitem.name}`}
                              className={`p-2 rounded-lg hover:bg-black/5 text-slate-500 transition-transform ${
                                isNestedOpen ? "rotate-180" : ""
                              }`}
                              onClick={() => toggleNestedSubmenu(subitem.name)}
                              type="button"
                            >
                              <ChevronDown className="w-4 h-4" />
                            </button>
                          )}
                        </div>

                        {hasNested && isNestedOpen && (
                          <div className="pl-4 pr-2 py-1 flex flex-col gap-1 border-l-2 border-zinc-200 ml-3 my-1">
                            {subitem.subitems?.map((nested) => (
                              <Link
                                className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors flex items-center justify-between ${
                                  pathname === nested.href
                                    ? "bg-zinc-100/60 text-zinc-800 font-semibold"
                                    : "text-slate-600 hover:bg-black/5"
                                }`}
                                href={nested.href}
                                key={nested.name}
                                onClick={() => onOpenChange(false)}
                              >
                                <span>{nested.name}</span>
                              </Link>
                            ))}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })}

        {/* CTA Télécharger (mobile) */}
        <Link
          className="mt-2 flex items-center justify-center gap-2 rounded-2xl bg-slate-900 px-4 py-3 text-sm font-semibold text-white transition-transform active:scale-[0.98]"
          href="/downloads"
          onClick={() => onOpenChange(false)}
        >
          <Download className="w-4 h-4" />
          Télécharger
        </Link>

        {account.isAuthenticated ? (
          <button
            className="mt-2 flex items-center justify-center gap-2 rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-semibold text-red-700 transition-colors hover:bg-red-100"
            onClick={() => {
              onOpenChange(false);
              account.logout();
              toast.success("Déconnecté avec succès");
            }}
            type="button"
          >
            <LogOut className="w-4 h-4" />
            Se déconnecter
          </button>
        ) : (
          <HostLink
            className="mt-2 flex items-center justify-center gap-2 rounded-2xl bg-zinc-900 px-4 py-3 text-sm font-semibold text-white transition-colors hover:bg-zinc-700"
            href={account.authHref}
            onClick={() => onOpenChange(false)}
          >
            Connexion
          </HostLink>
        )}

        <SocialLinks variant="mobile" />
      </nav>
    </Sheet>
  );
}
