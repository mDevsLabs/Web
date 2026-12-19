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
import { Suspense, useState } from "react";
import { AppSwitcherMenu } from "@/components/common/app-switcher";
import { LoginInviteBanner } from "@/components/site/login-invite-banner";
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
        className={`fixed top-0 left-0 right-0 z-50 w-full border-b border-zinc-200 bg-white/[0.97] pt-[env(safe-area-inset-top,0px)] backdrop-blur-xl transition-shadow duration-200 ${
          scrolled ? "shadow-sm" : ""
        }`}
      >
        <div className="mx-auto w-full max-w-7xl px-4 py-2.5 sm:px-6 md:px-8">
          <div className="flex items-center justify-between gap-3">
            <AppSwitcherMenu
              align="start"
              isAuthenticated={account.isAuthenticated}
              side="bottom"
            >
              <button
                aria-label="Changer d'application mAI"
                className="flex min-h-[44px] items-center gap-1 rounded-xl px-1 transition-colors hover:bg-zinc-100"
                title="Changer d'application mAI"
                type="button"
              >
                <img
                  alt="mAI"
                  height={40}
                  src="/site/logo.png"
                  style={{
                    height: "34px",
                    objectFit: "contain",
                    width: "auto",
                  }}
                  width={136}
                />
                <ChevronDown
                  aria-hidden="true"
                  className="h-3.5 w-3.5 text-zinc-500 -ml-1"
                />
              </button>
            </AppSwitcherMenu>

            <DesktopNavigation pathname={pathname} />

            <div className="flex items-center gap-2 md:gap-3">
              {/* Recherche globale du site (desktop) */}
              <div className="hidden lg:block">
                <PageSearch
                  className="w-44 xl:w-56"
                  placeholder="Rechercher…"
                  type="all"
                  variant="navbar"
                />
              </div>

              <AccountMenu account={account} />
              <SocialLinks variant="desktop" />

              {/* CTA Télécharger (desktop) */}
              <Link
                className="hidden min-h-[40px] items-center gap-1.5 rounded-full bg-zinc-950 px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-zinc-800 lg:inline-flex dark:bg-white dark:text-zinc-950 dark:hover:bg-zinc-200"
                href="/downloads"
              >
                <Download aria-hidden="true" className="h-4 w-4" />
                Télécharger
              </Link>

              {/* Recherche (mobile & tablette) */}
              <Button
                aria-label="Rechercher"
                className="lg:hidden !h-11 !w-11 !min-h-11 !min-w-11 !justify-center !rounded-full !p-0 text-zinc-700 hover:bg-zinc-100"
                onClick={() => {
                  setIsMobileMenuOpen(false);
                  setIsCommandOpen(true);
                }}
                variant="ghost"
              >
                <Search aria-hidden="true" className="h-5 w-5" />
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
                className="md:hidden !h-11 !w-11 !min-h-11 !min-w-11 !justify-center !rounded-full !p-0 text-zinc-700 hover:bg-zinc-100"
                onClick={() => setIsMobileMenuOpen(!isMobileMenuOpen)}
                variant="ghost"
              >
                {isMobileMenuOpen ? (
                  <X aria-hidden="true" className="h-5 w-5" />
                ) : (
                  <Menu aria-hidden="true" className="h-5 w-5" />
                )}
              </Button>
            </div>
          </div>
          <Suspense fallback={null}>
            <LoginInviteBanner />
          </Suspense>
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
