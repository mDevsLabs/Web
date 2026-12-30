"use client";

import dynamic from "next/dynamic";
import { usePathname, useRouter } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { matchGlobalShortcut } from "@/lib/shortcuts/catalog";

// Chargés à la demande dès la première ouverture (`⌘K`/`Ctrl+K` ou `Ctrl+/`),
// afin de ne pas alourdir le bundle initial des pages publiques (`/site`, `/login`).
const SuiteCommandBar = dynamic(
  () =>
    import("@/components/common/suite-command-bar").then(
      (mod) => mod.SuiteCommandBar
    ),
  { ssr: false }
);

const ShortcutsHelpDialog = dynamic(
  () =>
    import("@/components/common/shortcuts-help-dialog").then(
      (mod) => mod.ShortcutsHelpDialog
    ),
  { ssr: false }
);

/**
 * Hôte universel de la barre de commande et des raccourcis clavier globaux
 * pour toute la suite mAI.
 *
 * Placé à la racine (`app/layout.tsx`), il centralise `Ctrl/⌘+K` (instance
 * unique, sans doublon avec `SearchDialog`), `Ctrl/⌘+/` (aide des raccourcis)
 * et les commandes rapides `Ctrl/⌘+Shift+…` / `Ctrl/⌘+,`.
 */
export function SuiteCommandBarHost() {
  const [open, setOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const pathname = usePathname() ?? "/";
  const router = useRouter();

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      const matched = matchGlobalShortcut(event, pathname);
      if (!matched) {
        return;
      }
      event.preventDefault();
      if (matched.action.kind === "open_command_bar") {
        setHelpOpen(false);
        setOpen((current) => !current);
        return;
      }
      if (matched.action.kind === "open_help") {
        setOpen(false);
        setHelpOpen((current) => !current);
        return;
      }
      if (matched.action.kind === "navigate") {
        setOpen(false);
        setHelpOpen(false);
        router.push(matched.action.href);
      }
    };

    const handleOpenCommandBar = () => {
      setHelpOpen(false);
      setOpen(true);
    };
    const handleOpenHelp = () => {
      setOpen(false);
      setHelpOpen(true);
    };

    window.addEventListener("keydown", handleKeyDown);
    window.addEventListener("open-suite-command-bar", handleOpenCommandBar);
    window.addEventListener("open-shortcuts-help", handleOpenHelp);

    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener(
        "open-suite-command-bar",
        handleOpenCommandBar
      );
      window.removeEventListener("open-shortcuts-help", handleOpenHelp);
    };
  }, [pathname, router]);

  return (
    <Suspense fallback={null}>
      {open ? <SuiteCommandBar onOpenChange={setOpen} open={open} /> : null}
      {helpOpen ? (
        <ShortcutsHelpDialog onOpenChange={setHelpOpen} open={helpOpen} />
      ) : null}
    </Suspense>
  );
}
