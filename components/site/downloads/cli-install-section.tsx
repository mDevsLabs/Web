"use client";

import {
  CheckIcon as Check,
  CopyIcon as Copy,
  ExternalLinkIcon as ExternalLink,
  TerminalIcon as Terminal,
} from "@mdevs/icons";
import { useState } from "react";
import { toast } from "sonner";
import { CLI_INSTALL_METHODS } from "@/lib/site/downloads-data";

/**
 * Bloc d'installation du CLI officiel mAI (`mai`) sur `/site/downloads`.
 *
 * Expose les méthodes cURL et npm / npx avec bouton de copie et version
 * synchronisée avec le `package.json` racine.
 */
export function CliInstallSection({ version }: { version: string }) {
  const [methodId, setMethodId] =
    useState<(typeof CLI_INSTALL_METHODS)[number]["id"]>("curl");
  const [copiedCommand, setCopiedCommand] = useState<string | null>(null);

  const activeMethod =
    CLI_INSTALL_METHODS.find((method) => method.id === methodId) ??
    CLI_INSTALL_METHODS[0];

  const handleCopy = async (command: string) => {
    try {
      await navigator.clipboard.writeText(command);
      setCopiedCommand(command);
      toast.success("Commande copiée dans le presse-papiers.");
      window.setTimeout(() => {
        setCopiedCommand((prev) => (prev === command ? null : prev));
      }, 2000);
    } catch {
      toast.error("Impossible de copier la commande depuis ce navigateur.");
    }
  };

  return (
    <section
      aria-labelledby="downloads-cli-heading"
      className="rounded-3xl border border-zinc-200 bg-white p-5 shadow-xs sm:p-7"
    >
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex size-8 items-center justify-center rounded-xl bg-zinc-100 text-zinc-900">
              <Terminal className="size-4" />
            </span>
            <h2
              className="text-xl font-bold tracking-tight text-zinc-950"
              id="downloads-cli-heading"
            >
              mAI CLI
            </h2>
            <span className="inline-flex items-center rounded-full border border-zinc-200 bg-zinc-50 px-2.5 py-0.5 text-xs font-semibold text-zinc-800">
              v{version}
            </span>
          </div>
          <p className="max-w-2xl text-sm text-zinc-600">
            Installez l&apos;outil en ligne de commande{" "}
            <code className="rounded bg-zinc-100 px-1.5 py-0.5 font-mono text-xs text-zinc-900">
              mai
            </code>{" "}
            pour interagir avec mAI depuis votre terminal via cURL ou npm.
          </p>
        </div>

        <div
          aria-label="Méthode d'installation du CLI"
          className="inline-flex self-start rounded-xl border border-zinc-200 bg-zinc-100 p-1"
          role="tablist"
        >
          {CLI_INSTALL_METHODS.map((method) => {
            const active = method.id === activeMethod.id;
            return (
              <button
                aria-selected={active}
                className={`rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-colors ${
                  active
                    ? "bg-zinc-950 text-white shadow-xs"
                    : "text-zinc-600 hover:text-zinc-950"
                }`}
                key={method.id}
                onClick={() => {
                  setMethodId(method.id);
                  setCopiedCommand(null);
                }}
                role="tab"
                type="button"
              >
                {method.label}
              </button>
            );
          })}
        </div>
      </div>

      <div className="mt-5 space-y-3">
        {activeMethod.commands.map((item) => {
          const isCopied = copiedCommand === item.command;
          return (
            <div
              className="rounded-2xl border border-zinc-200 bg-zinc-50 p-3.5"
              key={item.id}
            >
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold text-zinc-900">
                  {item.label}
                </span>
                <span className="text-xs text-zinc-500">{item.note}</span>
              </div>
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                <code className="flex-1 overflow-x-auto rounded-xl border border-zinc-200 bg-white px-3.5 py-2.5 font-mono text-xs text-zinc-900 select-all">
                  {item.command}
                </code>
                <button
                  aria-label={`Copier la commande : ${item.label}`}
                  className="inline-flex min-h-[38px] shrink-0 items-center justify-center gap-1.5 rounded-xl border border-zinc-300 bg-white px-3.5 py-2 text-xs font-semibold text-zinc-900 transition-colors hover:bg-zinc-100"
                  onClick={() => void handleCopy(item.command)}
                  type="button"
                >
                  {isCopied ? (
                    <>
                      <Check className="size-3.5 text-success" />
                      <span>Copié</span>
                    </>
                  ) : (
                    <>
                      <Copy className="size-3.5" />
                      <span>Copier</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          );
        })}
      </div>

      <div className="mt-4 flex flex-wrap items-center justify-between gap-2 text-xs text-zinc-500">
        <span>
          Après installation :{" "}
          <code className="rounded bg-zinc-100 px-1.5 py-0.5 font-mono text-zinc-800">
            mai auth login
          </code>{" "}
          puis{" "}
          <code className="rounded bg-zinc-100 px-1.5 py-0.5 font-mono text-zinc-800">
            mai
          </code>
          .
        </span>
        {activeMethod.id === "curl" ? (
          <a
            className="inline-flex items-center gap-1 font-medium text-zinc-900 underline decoration-zinc-300 underline-offset-2 hover:text-zinc-700"
            href="/install.sh"
            rel="noreferrer"
            target="_blank"
          >
            <span>Voir le script install.sh</span>
            <ExternalLink className="size-3" />
          </a>
        ) : (
          <span>Paquet officiel : @mdevs/cli</span>
        )}
      </div>
    </section>
  );
}
