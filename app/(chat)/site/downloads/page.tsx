"use client";

import {
  CheckIcon as Check,
  Code2Icon as Code2,
  CopyIcon as Copy,
  DownloadIcon as Download,
  ExternalLinkIcon as ExternalLink,
  MonitorIcon as Monitor,
  TerminalIcon as Terminal,
  UsersIcon as Users,
} from "@mdevs/icons";
import { motion } from "motion/react";
import Image from "next/image";
import { useState } from "react";
import { toast } from "react-hot-toast";
import { PageSearch } from "@/components/site/ui/search-bar";
import {
  OFFICIAL_APPS,
  PLATFORM_DEVICE_ICONS,
} from "@/lib/site/downloads-data";

const APP_APPEARANCE: Record<
  string,
  {
    borderHover: string;
    icon: typeof Monitor;
    iconColor: string;
  }
> = {
  "code-2": {
    borderHover: "hover:border-blue-500/30",
    icon: Code2,
    iconColor: "text-blue-400",
  },
  monitor: {
    borderHover: "hover:border-purple-500/30",
    icon: Monitor,
    iconColor: "text-purple-400",
  },
  users: {
    borderHover: "hover:border-purple-500/30",
    icon: Users,
    iconColor: "text-purple-400",
  },
};

export default function DownloadPage() {
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const handleCopy = (command: string, key: string, label: string) => {
    navigator.clipboard.writeText(command);
    setCopiedKey(key);
    toast.success(`Commande ${label} copiée !`);
    setTimeout(() => {
      setCopiedKey(null);
    }, 2000);
  };

  return (
    <div className="flex flex-col gap-10 md:gap-16 max-w-6xl mx-auto">
      {/* Hero Section */}
      <div className="text-left space-y-2">
        <motion.h1
          animate={{ opacity: 1, y: 0 }}
          className="text-4xl sm:text-5xl md:text-7xl font-black italic tracking-tighter leading-[0.9] md:leading-[0.85] uppercase text-slate-900"
          initial={{ opacity: 0, y: -20 }}
        >
          Télécharger
        </motion.h1>

        <motion.p
          animate={{ opacity: 1 }}
          className="text-slate-500 text-base md:text-lg font-light mt-2 md:mt-4 max-w-2xl"
          initial={{ opacity: 0 }}
          transition={{ delay: 0.1 }}
        >
          Retrouvez les liens de téléchargement officiels pour nos applications
          et les commandes d&apos;installation de nos modèles d&apos;IA.
        </motion.p>

        <motion.div
          animate={{ opacity: 1 }}
          className="pt-3"
          initial={{ opacity: 0 }}
          transition={{ delay: 0.15 }}
        >
          <PageSearch
            placeholder="Rechercher une application, un modèle…"
            type="download"
          />
        </motion.div>
      </div>

      <div className="grid grid-cols-1 gap-12">
        {/* ─────────────────────────────────────────────
            SECTION 1 : APPLICATIONS OFFICIELLES
        ───────────────────────────────────────────── */}
        <div className="space-y-6">
          <div className="border-b border-slate-200/80 pb-3">
            <h2 className="text-2xl font-black italic tracking-tight uppercase text-slate-900">
              Applications{" "}
              <span className="text-purple-600">Bureau &amp; Mobile</span>
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Installez les applications officielles mAI sur tous vos appareils.
            </p>
          </div>

          <div className="bg-slate-950 text-slate-100 rounded-3xl p-5 md:p-6 border border-slate-800 shadow-lg flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div className="space-y-1">
              <div className="inline-flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-purple-300">
                <Terminal className="w-4 h-4" />
                <span>
                  Installation rapide mAI Code en 1 ligne (macOS / Linux / WSL)
                </span>
              </div>
              <p className="text-xs text-slate-400">
                Télécharge le binaire signé, vérifie son empreinte SHA-256 et
                prépare <code className="text-slate-200 font-mono">mai</code>{" "}
                (ajoutez{" "}
                <code className="text-slate-200 font-mono">--desktop</code> pour
                l&apos;interface graphique).
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-white text-slate-950 hover:bg-purple-100 font-bold text-xs transition-colors cursor-pointer"
                onClick={() =>
                  handleCopy(
                    "curl -fsSL https://mai-officiel.vercel.app/install.sh | bash",
                    "banner-curl-cli",
                    "mAI Code CLI (cURL)"
                  )
                }
                type="button"
              >
                {copiedKey === "banner-curl-cli" ? (
                  <Check className="w-3.5 h-3.5 text-emerald-600" />
                ) : (
                  <Copy className="w-3.5 h-3.5" />
                )}
                <span>Copier CLI (`mai`)</span>
              </button>
              <button
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-slate-800 text-slate-100 hover:bg-slate-700 border border-slate-700 font-bold text-xs transition-colors cursor-pointer"
                onClick={() =>
                  handleCopy(
                    "curl -fsSL https://mai-officiel.vercel.app/install.sh | bash -s -- --desktop",
                    "banner-curl-desktop",
                    "mAI Code Bureau + CLI"
                  )
                }
                type="button"
              >
                {copiedKey === "banner-curl-desktop" ? (
                  <Check className="w-3.5 h-3.5 text-emerald-400" />
                ) : (
                  <Copy className="w-3.5 h-3.5" />
                )}
                <span>Copier Bureau + CLI</span>
              </button>
              <a
                className="inline-flex items-center gap-1 px-3 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-slate-300 border border-slate-800 text-xs font-medium transition-colors"
                href="/install.sh"
                rel="noreferrer"
                target="_blank"
              >
                <span>install.sh</span>
                <ExternalLink className="w-3 h-3 opacity-70" />
              </a>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-6">
            {OFFICIAL_APPS.map((app, idx) => {
              const appearance = APP_APPEARANCE[app.iconKey] ?? {
                borderHover: "hover:border-purple-500/30",
                icon: Monitor,
                iconColor: "text-purple-400",
              };
              const IconComponent = appearance.icon;
              return (
                <motion.section
                  animate={{ opacity: 1, y: 0 }}
                  className={`group bg-white/40 backdrop-blur-md border border-white/60 shadow-[0_8px_32px_0_rgba(31,38,135,0.07)] rounded-3xl p-6 md:p-8 ${appearance.borderHover} transition-all duration-300 relative overflow-hidden`}
                  id={app.id}
                  initial={{ opacity: 0, y: 20 }}
                  key={app.id}
                  transition={{ delay: 0.1 * idx }}
                >
                  <div className="flex flex-col lg:flex-row items-start lg:items-center justify-between gap-6">
                    <div className="flex items-start md:items-center gap-5">
                      <div className="w-16 h-16 md:w-20 md:h-20 rounded-2xl bg-slate-900 shadow-md flex items-center justify-center p-3 shrink-0">
                        <IconComponent
                          className={`w-8 h-8 md:w-10 md:h-10 ${appearance.iconColor}`}
                        />
                      </div>
                      <div>
                        <h3 className="text-2xl md:text-3xl font-black text-slate-900 tracking-tight">
                          {app.name}
                        </h3>
                        <p className="text-slate-600 text-sm mt-1 max-w-xl">
                          {app.description}
                        </p>

                        {/* Commandes de terminal si applicable */}
                        {[app.terminalCommand, app.secondaryTerminalCommand]
                          .filter((cmd): cmd is NonNullable<typeof cmd> =>
                            Boolean(cmd)
                          )
                          .map((cmd) => (
                            <div
                              className="mt-2.5 flex flex-col sm:flex-row items-start sm:items-center gap-2 max-w-2xl"
                              key={cmd.key}
                            >
                              <div className="p-2.5 px-3 rounded-xl bg-slate-950 text-slate-100 font-mono text-xs border border-slate-800 shadow-inner flex items-center gap-2 flex-1 w-full overflow-x-auto">
                                <span className="text-slate-400 text-[10px] uppercase font-bold tracking-wider shrink-0">
                                  {cmd.label}
                                </span>
                                <code className="text-slate-100 font-semibold select-all whitespace-nowrap">
                                  {cmd.command}
                                </code>
                              </div>
                              <button
                                className="px-4 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-bold text-xs transition-all shadow-xs flex items-center gap-1.5 cursor-pointer shrink-0"
                                onClick={() =>
                                  handleCopy(
                                    cmd.command,
                                    cmd.key,
                                    `${app.name} (${cmd.label})`
                                  )
                                }
                                type="button"
                              >
                                {copiedKey === cmd.key ? (
                                  <>
                                    <Check className="w-3.5 h-3.5 text-emerald-400" />
                                    <span>Copié !</span>
                                  </>
                                ) : (
                                  <>
                                    <Copy className="w-3.5 h-3.5" />
                                    <span>Copier</span>
                                  </>
                                )}
                              </button>
                            </div>
                          ))}
                      </div>
                    </div>

                    {/* Boutons par plateforme avec lien releases/latest */}
                    {app.platforms && app.platforms.length > 0 && (
                      <div className="flex flex-wrap items-center gap-2 w-full lg:w-auto mt-2 lg:mt-0">
                        {app.platforms.map((plat) => {
                          const device = PLATFORM_DEVICE_ICONS[plat.label];
                          return (
                            <a
                              className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-2xl bg-white text-slate-900 border border-slate-200 hover:bg-slate-900 hover:text-white font-bold transition-all shadow-xs text-xs"
                              href={plat.url}
                              key={plat.label}
                              rel="noreferrer"
                              target="_blank"
                            >
                              {device ? (
                                <span className="inline-flex items-center justify-center w-5 h-5 rounded-md bg-white border border-slate-200/70 shrink-0">
                                  <Image
                                    alt=""
                                    className="w-3.5 h-3.5 object-contain"
                                    height={14}
                                    src={device.src}
                                    width={14}
                                  />
                                </span>
                              ) : (
                                <Download className="w-3.5 h-3.5 opacity-70" />
                              )}
                              <span>{plat.label}</span>
                              {plat.subtitle && (
                                <span className="text-[10px] font-medium opacity-70">
                                  {plat.subtitle}
                                </span>
                              )}
                              <ExternalLink className="w-3 h-3 opacity-50" />
                            </a>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </motion.section>
              );
            })}
          </div>
        </div>

        {/* ─────────────────────────────────────────────
            SECTION 2 : MODÈLES IA (mAI 1.5, 1.2, 1)
        ───────────────────────────────────────────── */}
        <div className="space-y-6 pt-4 border-t border-slate-200/80">
          <div className="border-b border-slate-200/80 pb-3">
            <h2 className="text-2xl font-black italic tracking-tight uppercase text-slate-900">
              Modèles <span className="text-blue-600">mAI Locaux</span>
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Commandes d&apos;exécution et de téléchargement local via Ollama
              et Hugging Face CLI.
            </p>
          </div>

          {/* Section mAI-1.5-Light */}
          <motion.section
            animate={{ opacity: 1, y: 0 }}
            className="group bg-white/40 backdrop-blur-md border border-white/60 shadow-[0_8px_32px_0_rgba(31,38,135,0.07)] rounded-3xl p-6 md:p-8 hover:border-cyan-500/30 transition-all duration-300 relative overflow-hidden"
            initial={{ opacity: 0, y: 20 }}
          >
            <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-6">
              <div className="flex items-start md:items-center gap-5">
                <div className="w-16 h-16 md:w-20 md:h-20 rounded-2xl bg-white/50 backdrop-blur-md border border-white/80 shadow-[0_8px_32px_0_rgba(31,38,135,0.08)] flex items-center justify-center p-1 shrink-0 overflow-hidden">
                  <Image
                    alt="mAI-1.5-Light logo"
                    className="w-full h-full object-cover rounded-xl"
                    height={80}
                    sizes="80px"
                    src="/site/mai-1.5-light/mAI-1.5-Light.png"
                    width={80}
                  />
                </div>
                <div>
                  <h3 className="text-2xl md:text-3xl font-black text-slate-900 tracking-tight">
                    mAI-1.5-Light
                  </h3>
                  <p className="text-slate-600 text-sm mt-1 max-w-xl">
                    Assistant IA local 4B ultra-rapide et multimodal. Vision
                    intégrée, thinking & tools pour une agilité quotidienne
                    maximale.
                  </p>
                  <div className="mt-3 flex flex-col gap-2 max-w-md">
                    <div className="p-3 rounded-xl bg-slate-950 text-slate-100 font-mono text-xs border border-slate-800 shadow-inner flex flex-col gap-1">
                      <span className="text-slate-500 text-[10px] uppercase font-bold tracking-wider">
                        Ollama
                      </span>
                      <code className="text-slate-100 font-semibold select-all">
                        ollama run mDevsLabs/mAI-1.5-Light
                      </code>
                    </div>
                    <div className="p-3 rounded-xl bg-slate-950 text-slate-100 font-mono text-xs border border-slate-800 shadow-inner flex flex-col gap-1">
                      <span className="text-slate-500 text-[10px] uppercase font-bold tracking-wider">
                        Hugging Face CLI
                      </span>
                      <code className="text-slate-100 font-semibold select-all">
                        hf download mDevsLabs/mAI-1.5-Light
                      </code>
                    </div>
                  </div>
                </div>
              </div>

              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 w-full md:w-auto">
                <button
                  className="inline-flex items-center justify-center gap-2 px-6 py-3 rounded-2xl bg-slate-900 text-white font-bold hover:bg-slate-800 transition-all shadow-md text-sm whitespace-nowrap cursor-pointer"
                  onClick={() =>
                    handleCopy(
                      "ollama run mDevsLabs/mAI-1.5-Light",
                      "mai-1.5-light-ollama",
                      "mAI-1.5-Light Ollama"
                    )
                  }
                >
                  {copiedKey === "mai-1.5-light-ollama" ? (
                    <>
                      <Check className="w-4 h-4 text-emerald-400" />
                      Copié !
                    </>
                  ) : (
                    <>
                      <Copy className="w-4 h-4" />
                      Ollama
                    </>
                  )}
                </button>
                <button
                  className="inline-flex items-center justify-center gap-2 px-6 py-3 rounded-2xl bg-[#FFD21E] text-slate-900 font-bold hover:bg-yellow-400 transition-all shadow-md text-sm whitespace-nowrap cursor-pointer"
                  onClick={() =>
                    handleCopy(
                      "hf download mDevsLabs/mAI-1.5-Light",
                      "mai-1.5-light-hf",
                      "mAI-1.5-Light Hugging Face"
                    )
                  }
                >
                  {copiedKey === "mai-1.5-light-hf" ? (
                    <>
                      <Check className="w-4 h-4 text-emerald-700" />
                      Copié !
                    </>
                  ) : (
                    <>
                      <Copy className="w-4 h-4" />
                      Hugging Face
                    </>
                  )}
                </button>
              </div>
            </div>
          </motion.section>

          {/* Section mAI-1.5-Apex */}
          <motion.section
            animate={{ opacity: 1, y: 0 }}
            className="group bg-white/40 backdrop-blur-md border border-white/60 shadow-[0_8px_32px_0_rgba(31,38,135,0.07)] rounded-3xl p-6 md:p-8 hover:border-amber-500/30 transition-all duration-300 relative overflow-hidden"
            initial={{ opacity: 0, y: 20 }}
          >
            <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-6">
              <div className="flex items-start md:items-center gap-5">
                <div className="w-16 h-16 md:w-20 md:h-20 rounded-2xl bg-white/50 backdrop-blur-md border border-white/80 shadow-[0_8px_32px_0_rgba(31,38,135,0.08)] flex items-center justify-center p-1 shrink-0 overflow-hidden">
                  <Image
                    alt="mAI-1.5-Apex logo"
                    className="w-full h-full object-cover rounded-xl"
                    height={80}
                    sizes="80px"
                    src="/site/mai-1.5-apex/mAI-1.5-Apex.png"
                    width={80}
                  />
                </div>
                <div>
                  <h3 className="text-2xl md:text-3xl font-black text-slate-900 tracking-tight">
                    mAI-1.5-Apex
                  </h3>
                  <p className="text-slate-600 text-sm mt-1 max-w-xl">
                    Le top tier Flagship 9B de la famille mAI. Puissance
                    maximale, vision multimodale, raisonnement approfondi et
                    outils — zéro cloud.
                  </p>
                  <div className="mt-3 flex flex-col gap-2 max-w-md">
                    <div className="p-3 rounded-xl bg-slate-950 text-slate-100 font-mono text-xs border border-slate-800 shadow-inner flex flex-col gap-1">
                      <span className="text-slate-500 text-[10px] uppercase font-bold tracking-wider">
                        Ollama
                      </span>
                      <code className="text-slate-100 font-semibold select-all">
                        ollama run mDevsLabs/mAI-1.5-Apex
                      </code>
                    </div>
                    <div className="p-3 rounded-xl bg-slate-950 text-slate-100 font-mono text-xs border border-slate-800 shadow-inner flex flex-col gap-1">
                      <span className="text-slate-500 text-[10px] uppercase font-bold tracking-wider">
                        Hugging Face CLI
                      </span>
                      <code className="text-slate-100 font-semibold select-all">
                        hf download mDevsLabs/mAI-1.5-Apex
                      </code>
                    </div>
                  </div>
                </div>
              </div>

              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 w-full md:w-auto">
                <button
                  className="inline-flex items-center justify-center gap-2 px-6 py-3 rounded-2xl bg-slate-900 text-white font-bold hover:bg-slate-800 transition-all shadow-md text-sm whitespace-nowrap cursor-pointer"
                  onClick={() =>
                    handleCopy(
                      "ollama run mDevsLabs/mAI-1.5-Apex",
                      "mai-1.5-apex-ollama",
                      "mAI-1.5-Apex Ollama"
                    )
                  }
                >
                  {copiedKey === "mai-1.5-apex-ollama" ? (
                    <>
                      <Check className="w-4 h-4 text-emerald-400" />
                      Copié !
                    </>
                  ) : (
                    <>
                      <Copy className="w-4 h-4" />
                      Ollama
                    </>
                  )}
                </button>
                <button
                  className="inline-flex items-center justify-center gap-2 px-6 py-3 rounded-2xl bg-[#FFD21E] text-slate-900 font-bold hover:bg-yellow-400 transition-all shadow-md text-sm whitespace-nowrap cursor-pointer"
                  onClick={() =>
                    handleCopy(
                      "hf download mDevsLabs/mAI-1.5-Apex",
                      "mai-1.5-apex-hf",
                      "mAI-1.5-Apex Hugging Face"
                    )
                  }
                >
                  {copiedKey === "mai-1.5-apex-hf" ? (
                    <>
                      <Check className="w-4 h-4 text-emerald-700" />
                      Copié !
                    </>
                  ) : (
                    <>
                      <Copy className="w-4 h-4" />
                      Hugging Face
                    </>
                  )}
                </button>
              </div>
            </div>
          </motion.section>

          {/* Section mAI-1.5-Opal */}
          <motion.section
            animate={{ opacity: 1, y: 0 }}
            className="group bg-white/40 backdrop-blur-md border border-white/60 shadow-[0_8px_32px_0_rgba(31,38,135,0.07)] rounded-3xl p-6 md:p-8 hover:border-indigo-500/30 transition-all duration-300 relative overflow-hidden"
            initial={{ opacity: 0, y: 20 }}
          >
            <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-6">
              <div className="flex items-start md:items-center gap-5">
                <div className="w-16 h-16 md:w-20 md:h-20 rounded-2xl bg-white/50 backdrop-blur-md border border-white/80 shadow-[0_8px_32px_0_rgba(31,38,135,0.08)] flex items-center justify-center p-1 shrink-0 overflow-hidden">
                  <Image
                    alt="mAI-1.5-Opal logo"
                    className="w-full h-full object-cover rounded-xl"
                    height={80}
                    sizes="80px"
                    src="/site/mai-1.5-opal/mAI-1.5-Opal.png"
                    width={80}
                  />
                </div>
                <div>
                  <h3 className="text-2xl md:text-3xl font-black text-slate-900 tracking-tight">
                    mAI-1.5-Opal
                  </h3>
                  <p className="text-slate-600 text-sm mt-1 max-w-xl">
                    Le sweet spot 27B ultime entre vélocité et haute
                    intelligence. Multimodal avec vision, thinking et tools 100%
                    local.
                  </p>
                  <div className="mt-3 flex flex-col gap-2 max-w-md">
                    <div className="p-3 rounded-xl bg-slate-950 text-slate-100 font-mono text-xs border border-slate-800 shadow-inner flex flex-col gap-1">
                      <span className="text-slate-500 text-[10px] uppercase font-bold tracking-wider">
                        Ollama
                      </span>
                      <code className="text-slate-100 font-semibold select-all">
                        ollama run mDevsLabs/mAI-1.5-Opal
                      </code>
                    </div>
                    <div className="p-3 rounded-xl bg-slate-950 text-slate-100 font-mono text-xs border border-slate-800 shadow-inner flex flex-col gap-1">
                      <span className="text-slate-500 text-[10px] uppercase font-bold tracking-wider">
                        Hugging Face CLI
                      </span>
                      <code className="text-slate-100 font-semibold select-all">
                        hf download mDevsLabs/mAI-1.5-Opal
                      </code>
                    </div>
                  </div>
                </div>
              </div>

              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 w-full md:w-auto">
                <button
                  className="inline-flex items-center justify-center gap-2 px-6 py-3 rounded-2xl bg-slate-900 text-white font-bold hover:bg-slate-800 transition-all shadow-md text-sm whitespace-nowrap cursor-pointer"
                  onClick={() =>
                    handleCopy(
                      "ollama run mDevsLabs/mAI-1.5-Opal",
                      "mai-1.5-opal-ollama",
                      "mAI-1.5-Opal Ollama"
                    )
                  }
                >
                  {copiedKey === "mai-1.5-opal-ollama" ? (
                    <>
                      <Check className="w-4 h-4 text-emerald-400" />
                      Copié !
                    </>
                  ) : (
                    <>
                      <Copy className="w-4 h-4" />
                      Ollama
                    </>
                  )}
                </button>
                <button
                  className="inline-flex items-center justify-center gap-2 px-6 py-3 rounded-2xl bg-[#FFD21E] text-slate-900 font-bold hover:bg-yellow-400 transition-all shadow-md text-sm whitespace-nowrap cursor-pointer"
                  onClick={() =>
                    handleCopy(
                      "hf download mDevsLabs/mAI-1.5-Opal",
                      "mai-1.5-opal-hf",
                      "mAI-1.5-Opal Hugging Face"
                    )
                  }
                >
                  {copiedKey === "mai-1.5-opal-hf" ? (
                    <>
                      <Check className="w-4 h-4 text-emerald-700" />
                      Copié !
                    </>
                  ) : (
                    <>
                      <Copy className="w-4 h-4" />
                      Hugging Face
                    </>
                  )}
                </button>
              </div>
            </div>
          </motion.section>

          {/* Section mAI-1.2-Light */}
          <motion.section
            animate={{ opacity: 1, y: 0 }}
            className="group bg-white/40 backdrop-blur-md border border-white/60 shadow-[0_8px_32px_0_rgba(31,38,135,0.07)] rounded-3xl p-6 md:p-8 hover:border-emerald-500/30 transition-all duration-300 relative overflow-hidden"
            initial={{ opacity: 0, y: 20 }}
          >
            <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-6">
              <div className="flex items-start md:items-center gap-5">
                <div className="w-16 h-16 md:w-20 md:h-20 rounded-2xl bg-white/50 backdrop-blur-md border border-white/80 shadow-[0_8px_32px_0_rgba(31,38,135,0.08)] flex items-center justify-center p-1 shrink-0 overflow-hidden">
                  <Image
                    alt="mAI-1.2-Light logo"
                    className="w-full h-full object-cover rounded-xl"
                    height={80}
                    sizes="80px"
                    src="/site/mai-1.2-light/mai-1.2-light.png"
                    width={80}
                  />
                </div>
                <div>
                  <h3 className="text-2xl md:text-3xl font-black text-slate-900 tracking-tight">
                    mAI-1.2-Light
                  </h3>
                  <p className="text-slate-600 text-sm mt-1 max-w-xl">
                    Assistant IA local ultra-rapide et multimodal. Vision
                    intégrée, légèreté maximale et productivité au quotidien.
                  </p>
                  <div className="mt-3 flex flex-col gap-2 max-w-md">
                    <div className="p-3 rounded-xl bg-slate-950 text-slate-100 font-mono text-xs border border-slate-800 shadow-inner flex flex-col gap-1">
                      <span className="text-slate-500 text-[10px] uppercase font-bold tracking-wider">
                        Ollama
                      </span>
                      <code className="text-slate-100 font-semibold select-all">
                        ollama run mDevsLabs/mAI-1.2-Light
                      </code>
                    </div>
                    <div className="p-3 rounded-xl bg-slate-950 text-slate-100 font-mono text-xs border border-slate-800 shadow-inner flex flex-col gap-1">
                      <span className="text-slate-500 text-[10px] uppercase font-bold tracking-wider">
                        Hugging Face CLI
                      </span>
                      <code className="text-slate-100 font-semibold select-all">
                        hf download mDevsLabs/mAI-1.2-Light
                      </code>
                    </div>
                  </div>
                </div>
              </div>

              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 w-full md:w-auto">
                <button
                  className="inline-flex items-center justify-center gap-2 px-6 py-3 rounded-2xl bg-slate-900 text-white font-bold hover:bg-slate-800 transition-all shadow-md text-sm whitespace-nowrap cursor-pointer"
                  onClick={() =>
                    handleCopy(
                      "ollama run mDevsLabs/mAI-1.2-Light",
                      "mai-1.2-light-ollama",
                      "mAI-1.2-Light Ollama"
                    )
                  }
                >
                  {copiedKey === "mai-1.2-light-ollama" ? (
                    <>
                      <Check className="w-4 h-4 text-emerald-400" />
                      Copié !
                    </>
                  ) : (
                    <>
                      <Copy className="w-4 h-4" />
                      Ollama
                    </>
                  )}
                </button>
                <button
                  className="inline-flex items-center justify-center gap-2 px-6 py-3 rounded-2xl bg-[#FFD21E] text-slate-900 font-bold hover:bg-yellow-400 transition-all shadow-md text-sm whitespace-nowrap cursor-pointer"
                  onClick={() =>
                    handleCopy(
                      "hf download mDevsLabs/mAI-1.2-Light",
                      "mai-1.2-light-hf",
                      "mAI-1.2-Light Hugging Face"
                    )
                  }
                >
                  {copiedKey === "mai-1.2-light-hf" ? (
                    <>
                      <Check className="w-4 h-4 text-emerald-700" />
                      Copié !
                    </>
                  ) : (
                    <>
                      <Copy className="w-4 h-4" />
                      Hugging Face
                    </>
                  )}
                </button>
              </div>
            </div>
          </motion.section>

          {/* Section mAI-1.2-Apex */}
          <motion.section
            animate={{ opacity: 1, y: 0 }}
            className="group bg-white/40 backdrop-blur-md border border-white/60 shadow-[0_8px_32px_0_rgba(31,38,135,0.07)] rounded-3xl p-6 md:p-8 hover:border-rose-500/30 transition-all duration-300 relative overflow-hidden"
            initial={{ opacity: 0, y: 20 }}
          >
            <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-6">
              <div className="flex items-start md:items-center gap-5">
                <div className="w-16 h-16 md:w-20 md:h-20 rounded-2xl bg-white/50 backdrop-blur-md border border-white/80 shadow-[0_8px_32px_0_rgba(31,38,135,0.08)] flex items-center justify-center p-1 shrink-0 overflow-hidden">
                  <Image
                    alt="mAI-1.2-Apex logo"
                    className="w-full h-full object-cover rounded-xl"
                    height={80}
                    sizes="80px"
                    src="/site/mai-1.2-apex/mai-1.2-apex.png"
                    width={80}
                  />
                </div>
                <div>
                  <h3 className="text-2xl md:text-3xl font-black text-slate-900 tracking-tight">
                    mAI-1.2-Apex
                  </h3>
                  <p className="text-slate-600 text-sm mt-1 max-w-xl">
                    Le top tier de la famille mAI. Performances maximales,
                    vision multimodale et raisonnement avancé — zéro cloud.
                  </p>
                  <div className="mt-3 flex flex-col gap-2 max-w-md">
                    <div className="p-3 rounded-xl bg-slate-950 text-slate-100 font-mono text-xs border border-slate-800 shadow-inner flex flex-col gap-1">
                      <span className="text-slate-500 text-[10px] uppercase font-bold tracking-wider">
                        Ollama
                      </span>
                      <code className="text-slate-100 font-semibold select-all">
                        ollama run mDevsLabs/mAI-1.2-Apex
                      </code>
                    </div>
                    <div className="p-3 rounded-xl bg-slate-950 text-slate-100 font-mono text-xs border border-slate-800 shadow-inner flex flex-col gap-1">
                      <span className="text-slate-500 text-[10px] uppercase font-bold tracking-wider">
                        Hugging Face CLI
                      </span>
                      <code className="text-slate-100 font-semibold select-all">
                        hf download mDevsLabs/mAI-1.2-Apex
                      </code>
                    </div>
                  </div>
                </div>
              </div>

              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 w-full md:w-auto">
                <button
                  className="inline-flex items-center justify-center gap-2 px-6 py-3 rounded-2xl bg-slate-900 text-white font-bold hover:bg-slate-800 transition-all shadow-md text-sm whitespace-nowrap cursor-pointer"
                  onClick={() =>
                    handleCopy(
                      "ollama run mDevsLabs/mAI-1.2-Apex",
                      "mai-1.2-apex-ollama",
                      "mAI-1.2-Apex Ollama"
                    )
                  }
                >
                  {copiedKey === "mai-1.2-apex-ollama" ? (
                    <>
                      <Check className="w-4 h-4 text-emerald-400" />
                      Copié !
                    </>
                  ) : (
                    <>
                      <Copy className="w-4 h-4" />
                      Ollama
                    </>
                  )}
                </button>
                <button
                  className="inline-flex items-center justify-center gap-2 px-6 py-3 rounded-2xl bg-[#FFD21E] text-slate-900 font-bold hover:bg-yellow-400 transition-all shadow-md text-sm whitespace-nowrap cursor-pointer"
                  onClick={() =>
                    handleCopy(
                      "hf download mDevsLabs/mAI-1.2-Apex",
                      "mai-1.2-apex-hf",
                      "mAI-1.2-Apex Hugging Face"
                    )
                  }
                >
                  {copiedKey === "mai-1.2-apex-hf" ? (
                    <>
                      <Check className="w-4 h-4 text-emerald-700" />
                      Copié !
                    </>
                  ) : (
                    <>
                      <Copy className="w-4 h-4" />
                      Hugging Face
                    </>
                  )}
                </button>
              </div>
            </div>
          </motion.section>

          {/* Section mAI-1.2-Opal */}
          <motion.section
            animate={{ opacity: 1, y: 0 }}
            className="group bg-white/40 backdrop-blur-md border border-white/60 shadow-[0_8px_32px_0_rgba(31,38,135,0.07)] rounded-3xl p-6 md:p-8 hover:border-violet-500/30 transition-all duration-300 relative overflow-hidden"
            initial={{ opacity: 0, y: 20 }}
          >
            <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-6">
              <div className="flex items-start md:items-center gap-5">
                <div className="w-16 h-16 md:w-20 md:h-20 rounded-2xl bg-white/50 backdrop-blur-md border border-white/80 shadow-[0_8px_32px_0_rgba(31,38,135,0.08)] flex items-center justify-center p-1 shrink-0 overflow-hidden">
                  <Image
                    alt="mAI-1.2-Opal logo"
                    className="w-full h-full object-cover rounded-xl"
                    height={80}
                    sizes="80px"
                    src="/site/mai-1.2-opal/mai-1.2-opal.png"
                    width={80}
                  />
                </div>
                <div>
                  <h3 className="text-2xl md:text-3xl font-black text-slate-900 tracking-tight">
                    mAI-1.2-Opal
                  </h3>
                  <p className="text-slate-600 text-sm mt-1 max-w-xl">
                    Le sweet spot parfait entre rapidité et intelligence.
                    Ultra-fluide, multimodal et 100% local via Ollama.
                  </p>
                  <div className="mt-3 flex flex-col gap-2 max-w-md">
                    <div className="p-3 rounded-xl bg-slate-950 text-slate-100 font-mono text-xs border border-slate-800 shadow-inner flex flex-col gap-1">
                      <span className="text-slate-500 text-[10px] uppercase font-bold tracking-wider">
                        Ollama
                      </span>
                      <code className="text-slate-100 font-semibold select-all">
                        ollama run mDevsLabs/mAI-1.2-Opal
                      </code>
                    </div>
                    <div className="p-3 rounded-xl bg-slate-950 text-slate-100 font-mono text-xs border border-slate-800 shadow-inner flex flex-col gap-1">
                      <span className="text-slate-500 text-[10px] uppercase font-bold tracking-wider">
                        Hugging Face CLI
                      </span>
                      <code className="text-slate-100 font-semibold select-all">
                        hf download mDevsLabs/mAI-1.2-Opal
                      </code>
                    </div>
                  </div>
                </div>
              </div>

              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 w-full md:w-auto">
                <button
                  className="inline-flex items-center justify-center gap-2 px-6 py-3 rounded-2xl bg-slate-900 text-white font-bold hover:bg-slate-800 transition-all shadow-md text-sm whitespace-nowrap cursor-pointer"
                  onClick={() =>
                    handleCopy(
                      "ollama run mDevsLabs/mAI-1.2-Opal",
                      "mai-1.2-opal-ollama",
                      "mAI-1.2-Opal Ollama"
                    )
                  }
                >
                  {copiedKey === "mai-1.2-opal-ollama" ? (
                    <>
                      <Check className="w-4 h-4 text-emerald-400" />
                      Copié !
                    </>
                  ) : (
                    <>
                      <Copy className="w-4 h-4" />
                      Ollama
                    </>
                  )}
                </button>
                <button
                  className="inline-flex items-center justify-center gap-2 px-6 py-3 rounded-2xl bg-[#FFD21E] text-slate-900 font-bold hover:bg-yellow-400 transition-all shadow-md text-sm whitespace-nowrap cursor-pointer"
                  onClick={() =>
                    handleCopy(
                      "hf download mDevsLabs/mAI-1.2-Opal",
                      "mai-1.2-opal-hf",
                      "mAI-1.2-Opal Hugging Face"
                    )
                  }
                >
                  {copiedKey === "mai-1.2-opal-hf" ? (
                    <>
                      <Check className="w-4 h-4 text-emerald-700" />
                      Copié !
                    </>
                  ) : (
                    <>
                      <Copy className="w-4 h-4" />
                      Hugging Face
                    </>
                  )}
                </button>
              </div>
            </div>
          </motion.section>

          {/* Section mAI-1 */}
          <motion.section
            animate={{ opacity: 1, y: 0 }}
            className="group bg-white/40 backdrop-blur-md border border-white/60 shadow-[0_8px_32px_0_rgba(31,38,135,0.07)] rounded-3xl p-6 md:p-8 hover:border-purple-500/30 transition-all duration-300 relative overflow-hidden"
            initial={{ opacity: 0, y: 20 }}
          >
            <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-6">
              <div className="flex items-start md:items-center gap-5">
                <div className="w-16 h-16 md:w-20 md:h-20 rounded-2xl bg-white/50 backdrop-blur-md border border-white/80 shadow-[0_8px_32px_0_rgba(31,38,135,0.08)] flex items-center justify-center p-3 shrink-0">
                  <Image
                    alt="mAI-1 logo"
                    className="w-full h-full object-cover rounded-xl"
                    height={80}
                    sizes="80px"
                    src="/site/mai-1/mai-1-carre.png"
                    width={80}
                  />
                </div>
                <div>
                  <h3 className="text-2xl md:text-3xl font-black text-slate-900 tracking-tight">
                    mAI-1
                  </h3>
                  <p className="text-slate-600 text-sm mt-1 max-w-xl">
                    Assistant IA local puissant et multimodal. Raisonnement
                    complexe, génération de code et analyse d&apos;images.
                  </p>
                  <div className="mt-3 flex flex-col gap-2 max-w-md">
                    <div className="p-3 rounded-xl bg-slate-950 text-slate-100 font-mono text-xs border border-slate-800 shadow-inner flex flex-col gap-1">
                      <span className="text-slate-500 text-[10px] uppercase font-bold tracking-wider">
                        Ollama
                      </span>
                      <code className="text-slate-100 font-semibold select-all">
                        ollama run mDevsLabs/mAI-1
                      </code>
                    </div>
                    <div className="p-3 rounded-xl bg-slate-950 text-slate-100 font-mono text-xs border border-slate-800 shadow-inner flex flex-col gap-1">
                      <span className="text-slate-500 text-[10px] uppercase font-bold tracking-wider">
                        Hugging Face CLI
                      </span>
                      <code className="text-slate-100 font-semibold select-all">
                        hf download mDevsLabs/mAI-1
                      </code>
                    </div>
                  </div>
                </div>
              </div>

              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 w-full md:w-auto">
                <button
                  className="inline-flex items-center justify-center gap-2 px-6 py-3 rounded-2xl bg-slate-900 text-white font-bold hover:bg-slate-800 transition-all shadow-md text-sm whitespace-nowrap cursor-pointer"
                  onClick={() =>
                    handleCopy(
                      "ollama run mDevsLabs/mAI-1",
                      "mai-1-ollama",
                      "mAI-1 Ollama"
                    )
                  }
                >
                  {copiedKey === "mai-1-ollama" ? (
                    <>
                      <Check className="w-4 h-4 text-emerald-400" />
                      Copié !
                    </>
                  ) : (
                    <>
                      <Copy className="w-4 h-4" />
                      Ollama
                    </>
                  )}
                </button>
                <button
                  className="inline-flex items-center justify-center gap-2 px-6 py-3 rounded-2xl bg-[#FFD21E] text-slate-900 font-bold hover:bg-yellow-400 transition-all shadow-md text-sm whitespace-nowrap cursor-pointer"
                  onClick={() =>
                    handleCopy(
                      "hf download mDevsLabs/mAI-1",
                      "mai-1-hf",
                      "mAI-1 Hugging Face"
                    )
                  }
                >
                  {copiedKey === "mai-1-hf" ? (
                    <>
                      <Check className="w-4 h-4 text-emerald-700" />
                      Copié !
                    </>
                  ) : (
                    <>
                      <Copy className="w-4 h-4" />
                      Hugging Face
                    </>
                  )}
                </button>
              </div>
            </div>
          </motion.section>

          {/* Section mAI-1-Light */}
          <motion.section
            animate={{ opacity: 1, y: 0 }}
            className="group bg-white/40 backdrop-blur-md border border-white/60 shadow-[0_8px_32px_0_rgba(31,38,135,0.07)] rounded-3xl p-6 md:p-8 hover:border-blue-500/30 transition-all duration-300 relative overflow-hidden"
            initial={{ opacity: 0, y: 20 }}
          >
            <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-6">
              <div className="flex items-start md:items-center gap-5">
                <div className="w-16 h-16 md:w-20 md:h-20 rounded-2xl bg-white/50 backdrop-blur-md border border-white/80 shadow-[0_8px_32px_0_rgba(31,38,135,0.08)] flex items-center justify-center p-3 shrink-0">
                  <Image
                    alt="mAI-1-Light logo"
                    className="w-full h-full object-cover rounded-xl"
                    height={80}
                    sizes="80px"
                    src="/site/mai-1-light/mai-1-light-carre.png"
                    width={80}
                  />
                </div>
                <div>
                  <h3 className="text-2xl md:text-3xl font-black text-slate-900 tracking-tight">
                    mAI-1-Light
                  </h3>
                  <p className="text-slate-600 text-sm mt-1 max-w-xl">
                    Assistant IA local ultra-léger et ultra-rapide. Optimisé
                    pour tourner sur n&apos;importe quelle machine.
                  </p>
                  <div className="mt-3 flex flex-col gap-2 max-w-md">
                    <div className="p-3 rounded-xl bg-slate-950 text-slate-100 font-mono text-xs border border-slate-800 shadow-inner flex flex-col gap-1">
                      <span className="text-slate-500 text-[10px] uppercase font-bold tracking-wider">
                        Ollama
                      </span>
                      <code className="text-slate-100 font-semibold select-all">
                        ollama run mDevsLabs/mAI-1-Light
                      </code>
                    </div>
                    <div className="p-3 rounded-xl bg-slate-950 text-slate-100 font-mono text-xs border border-slate-800 shadow-inner flex flex-col gap-1">
                      <span className="text-slate-500 text-[10px] uppercase font-bold tracking-wider">
                        Hugging Face CLI
                      </span>
                      <code className="text-slate-100 font-semibold select-all">
                        hf download mDevsLabs/mAI-1-Light
                      </code>
                    </div>
                  </div>
                </div>
              </div>

              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 w-full md:w-auto">
                <button
                  className="inline-flex items-center justify-center gap-2 px-6 py-3 rounded-2xl bg-slate-900 text-white font-bold hover:bg-slate-800 transition-all shadow-md text-sm whitespace-nowrap cursor-pointer"
                  onClick={() =>
                    handleCopy(
                      "ollama run mDevsLabs/mAI-1-Light",
                      "mai-1-light-ollama",
                      "mAI-1-Light Ollama"
                    )
                  }
                >
                  {copiedKey === "mai-1-light-ollama" ? (
                    <>
                      <Check className="w-4 h-4 text-emerald-400" />
                      Copié !
                    </>
                  ) : (
                    <>
                      <Copy className="w-4 h-4" />
                      Ollama
                    </>
                  )}
                </button>
                <button
                  className="inline-flex items-center justify-center gap-2 px-6 py-3 rounded-2xl bg-[#FFD21E] text-slate-900 font-bold hover:bg-yellow-400 transition-all shadow-md text-sm whitespace-nowrap cursor-pointer"
                  onClick={() =>
                    handleCopy(
                      "hf download mDevsLabs/mAI-1-Light",
                      "mai-1-light-hf",
                      "mAI-1-Light Hugging Face"
                    )
                  }
                >
                  {copiedKey === "mai-1-light-hf" ? (
                    <>
                      <Check className="w-4 h-4 text-emerald-700" />
                      Copié !
                    </>
                  ) : (
                    <>
                      <Copy className="w-4 h-4" />
                      Hugging Face
                    </>
                  )}
                </button>
              </div>
            </div>
          </motion.section>
        </div>
      </div>
    </div>
  );
}
