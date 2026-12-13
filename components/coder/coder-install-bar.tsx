"use client";

import {
  CheckIcon,
  CopyIcon,
  ExternalLinkIcon,
  TerminalIcon,
} from "@mdevs/icons";
import Link from "next/link";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";

const INSTALL_COMMANDS = [
  {
    command: "curl -fsSL https://mai-officiel.vercel.app/install.sh | bash",
    id: "cli",
    label: "CLI Terminal (`mai`)",
  },
  {
    command:
      "curl -fsSL https://mai-officiel.vercel.app/install.sh | bash -s -- --desktop",
    id: "desktop",
    label: "Bureau + CLI",
  },
] as const;

export function CoderInstallBar() {
  const [selected, setSelected] =
    useState<(typeof INSTALL_COMMANDS)[number]["id"]>("cli");
  const [copied, setCopied] = useState(false);

  const active =
    INSTALL_COMMANDS.find((entry) => entry.id === selected) ??
    INSTALL_COMMANDS[0];

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(active.command);
      setCopied(true);
      toast.success("Commande d’installation copiée !");
      setTimeout(() => setCopied(false), 2000);
    } catch {
      toast.error("Copie impossible depuis ce navigateur.");
    }
  };

  return (
    <div className="w-full rounded-2xl border border-border/70 bg-muted/40 p-3.5 text-left">
      <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs font-semibold text-foreground">
          <TerminalIcon className="size-3.5 text-info" />
          <span>Installation rapide via cURL</span>
        </div>
        <div className="flex items-center gap-1.5">
          {INSTALL_COMMANDS.map((entry) => (
            <button
              className={`rounded-lg px-2.5 py-1 text-[11px] font-medium transition-colors cursor-pointer ${
                selected === entry.id
                  ? "bg-foreground text-background"
                  : "bg-background/70 text-muted-foreground hover:text-foreground"
              }`}
              key={entry.id}
              onClick={() => {
                setSelected(entry.id);
                setCopied(false);
              }}
              type="button"
            >
              {entry.label}
            </button>
          ))}
        </div>
      </div>

      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
        <code className="flex-1 overflow-x-auto rounded-xl border border-border/70 bg-background px-3 py-2 font-mono text-xs text-foreground select-all">
          {active.command}
        </code>
        <div className="flex shrink-0 items-center gap-1.5">
          <Button
            className="gap-1.5"
            onClick={() => void handleCopy()}
            size="sm"
            type="button"
            variant="secondary"
          >
            {copied ? (
              <>
                <CheckIcon className="size-3.5 text-success" />
                <span>Copié</span>
              </>
            ) : (
              <>
                <CopyIcon className="size-3.5" />
                <span>Copier</span>
              </>
            )}
          </Button>
          <Button asChild size="sm" variant="ghost">
            <Link href="/install.sh" rel="noreferrer" target="_blank">
              <span>install.sh</span>
              <ExternalLinkIcon className="ml-1 size-3 opacity-70" />
            </Link>
          </Button>
        </div>
      </div>
    </div>
  );
}
