"use client";

import {
  ChevronDownIcon as ChevronDown,
  DownloadIcon as Download,
  MenuIcon as Menu,
  SearchIcon as Search,
  XIcon as X,
} from "@mdevs/icons";
import { Button } from "@mdevs/ui/primitives/button";
import dynamic from "next/dynamic";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { AppSwitcherMenu } from "@/components/common/app-switcher";
import { AccountMenu } from "@/components/site/navbar/account-menu";
import { DesktopNavigation } from "@/components/site/navbar/desktop-navigation";
import { MobileNavigation } from "@/components/site/navbar/mobile-navigation";
import { SocialLinks } from "@/components/site/navbar/social-links";
import { useNavbarAccount } from "@/components/site/navbar/use-navbar-account";
import { useScrolled } from "@/components/site/navbar/use-scrolled";
import { Link } from "@/components/site/router";
import { PageSearch } from "@/components/site/ui/search-bar";
import type { ChangelogsByProject } from "@/lib/site/changelog";
import type { NewsArticle } from "@/lib/site/news";

const CommandMenu = dynamic(
  () => import("@/components/site/command-menu").then((mod) => mod.CommandMenu),
  { ssr: false }
);

interface NavbarProps {
  changelogs?: ChangelogsByProject;
  news?: NewsArticle[];
}

export function Navbar({ changelogs, news }: NavbarProps) {
  const pathname = usePathname();
  const account = useNavbarAccount();
  const scrolled = useScrolled();
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const [isCommandOpen, setIsCommandOpen] = useState(false);

  return (
    <>
      <header
        className={`fixed top-[calc(env(safe-area-inset-top,0px)+1rem)] left-1/2 -translate-x-1/2 z-50 w-[96%] max-w-6xl xl:max-w-7xl rounded-3xl md:rounded-full px-4 md:px-8 py-2 md:py-3 glass [--glass-blur:12px] transition-[background-color,box-shadow] duration-300 ease-ios ${
          scrolled ? "glass-elev" : ""
        }`}
      >
        <div className="w-full max-w-7xl mx-auto flex items-center justify-between">
          <AppSwitcherMenu
            align="start"
            isAuthenticated={account.isAuthenticated}
            side="bottom"
          >
            <button
              className="flex items-center gap-1 cursor-pointer rounded-xl p-1 hover:bg-black/5 transition-colors"
              title="Changer d'application mAI"
              type="button"
            >
              <img
                alt="mAI"
                height={48}
                src="/site/logo.png"
                style={{ height: "40px", objectFit: "contain", width: "auto" }}
                width={160}
              />
              <ChevronDown className="w-3.5 h-3.5 text-slate-400 -ml-1" />
            </button>
          </AppSwitcherMenu>

          <DesktopNavigation pathname={pathname} />

          <div className="flex items-center gap-2 md:gap-3 lg:gap-4">
            {/* Recherche globale du site (desktop) */}
            <div className="hidden lg:block">
              <PageSearch
                className="w-44 xl:w-60"
                placeholder="Rechercher…"
                type="all"
                variant="navbar"
              />
            </div>

            <AccountMenu account={account} />
            <SocialLinks variant="desktop" />

            {/* CTA Télécharger (desktop) */}
            <Link
              className="hidden lg:inline-flex items-center gap-1.5 rounded-full bg-slate-900 px-4 py-2 text-sm font-semibold text-white shadow-sm transition-[background-color,transform] duration-200 hover:bg-slate-800 active:scale-[0.97]"
              href="/downloads"
            >
              <Download className="w-4 h-4" />
              Télécharger
            </Link>

            {/* Recherche (mobile & tablette) */}
            <Button
              aria-label="Rechercher"
              className="lg:hidden !h-11 !w-11 !min-h-11 !min-w-11 !justify-center !rounded-full !p-0 text-slate-600 transition-[background-color,transform] duration-150 hover:bg-black/5 active:scale-95"
              onClick={() => {
                setIsMobileMenuOpen(false);
                setIsCommandOpen(true);
              }}
              variant="ghost"
            >
              <Search className="w-5 h-5" />
            </Button>

            {/* Mobile Menu Toggle */}
            <Button
              aria-expanded={isMobileMenuOpen}
              aria-haspopup="dialog"
              aria-label={
                isMobileMenuOpen
                  ? "Fermer la navigation"
                  : "Ouvrir la navigation"
              }
              className="md:hidden !h-11 !w-11 !min-h-11 !min-w-11 !justify-center !rounded-full !p-0 text-slate-600 transition-[background-color,transform] duration-150 hover:bg-black/5 active:scale-95"
              onClick={() => setIsMobileMenuOpen(!isMobileMenuOpen)}
              variant="ghost"
            >
              {isMobileMenuOpen ? (
                <X className="w-5 h-5" />
              ) : (
                <Menu className="w-5 h-5" />
              )}
            </Button>
          </div>
        </div>
      </header>

      <MobileNavigation
        account={account}
        onOpenChange={setIsMobileMenuOpen}
        open={isMobileMenuOpen}
        pathname={pathname}
      />
      <CommandMenu
        changelogs={changelogs}
        news={news}
        open={isCommandOpen}
        setOpen={setIsCommandOpen}
      />
    </>
  );
}
