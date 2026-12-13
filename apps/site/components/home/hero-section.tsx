"use client";

import { motion } from "motion/react";
import { useState } from "react";
import { ArrowRightIcon as ArrowRight, LayersIcon as Layers, SparklesIcon as Sparkles, TerminalIcon as Terminal, ShieldCheckIcon as ShieldCheck, DatabaseIcon as Database, CpuIcon as Cpu, CopyIcon as Copy, CheckIcon as Check } from "@mdevs/icons";
import Link from "next/link";

const HERO_INSTALL_CMD = "curl -fsSL https://mai-officiel.vercel.app/install.sh | bash";

export function HeroSection() {
  const [copied, setCopied] = useState(false);

  const copyInstall = () => {
    void navigator.clipboard?.writeText(HERO_INSTALL_CMD);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };
  return (
    <div className="flex flex-col items-center justify-center text-center relative z-10 pt-2 pb-6">
      {/* Titre Principal */}
      <motion.div
        initial={{ opacity: 0, y: 30 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.8, ease: [0.16, 1, 0.3, 1] }}
        className="flex flex-col items-center max-w-4xl"
      >
        <motion.h1
          initial={{ opacity: 0, scale: 0.95, y: 20 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          transition={{ duration: 0.8, ease: "easeOut" }}
          className="text-4xl sm:text-6xl md:text-8xl font-black italic tracking-tighter mb-4 leading-[0.9] md:leading-[0.85] uppercase text-slate-900 select-none"
        >
          Just <span className="text-transparent bg-clip-text bg-gradient-to-r from-purple-600 via-blue-600 to-emerald-500">build.</span>
        </motion.h1>

        <motion.p
          initial={{ opacity: 0, y: 15 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.8, delay: 0.15, ease: "easeOut" }}
          className="text-base sm:text-xl md:text-2xl font-semibold text-slate-800 tracking-tight max-w-2xl mb-4"
        >
          L&apos;écosystème IA et outils développeur conçu par <span className="text-purple-600 font-bold">mDevsLabs</span>.
        </motion.p>

        <motion.p
          initial={{ opacity: 0, y: 15 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.8, delay: 0.25, ease: "easeOut" }}
          className="text-sm sm:text-base md:text-lg text-slate-600 max-w-2xl mb-8 font-normal leading-relaxed px-4"
        >
          Découvrez la plateforme unifiée mAI, nos modèles d&apos;IA de pointe, notre moteur d&apos;agents autonomes et notre API souveraine haute performance.
        </motion.p>

        {/* Boutons d'Action */}
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.8, delay: 0.35, ease: "easeOut" }}
          className="flex flex-col sm:flex-row items-center gap-4 w-full sm:w-auto px-4 sm:px-0 mb-10"
        >
          

          <Link href="/downloads#coder" className="w-full sm:w-auto">
            <motion.button
              whileHover={{ scale: 1.04, y: -2 }}
              whileTap={{ scale: 0.96 }}
              className="w-full sm:w-auto px-8 py-4 rounded-2xl md:rounded-full bg-gradient-to-r from-purple-600 via-blue-600 to-slate-900 text-white font-bold flex items-center justify-center gap-2.5 shadow-[0_10px_30px_rgba(147,51,234,0.3)] hover:shadow-[0_15px_35px_rgba(147,51,234,0.4)] transition-all"
            >
              Télécharger mAI Code
              <ArrowRight className="w-5 h-5" />
            </motion.button>
          </Link>

          <Link href="/models" className="w-full sm:w-auto">
            <motion.button
              whileHover={{ scale: 1.04, y: -2 }}
              whileTap={{ scale: 0.96 }}
              className="w-full sm:w-auto px-8 py-4 rounded-2xl md:rounded-full bg-white/60 backdrop-blur-md border border-slate-200 text-slate-900 font-bold flex items-center justify-center gap-2.5 hover:bg-white/90 hover:border-purple-300 transition-all shadow-sm"
            >
              <Sparkles className="w-5 h-5 text-purple-600" />
              Découvrir les Modèles
            </motion.button>
          </Link>

          <Link href="/docs" className="w-full sm:w-auto">
            <motion.button
              whileHover={{ scale: 1.04, y: -2 }}
              whileTap={{ scale: 0.96 }}
              className="w-full sm:w-auto px-6 py-4 rounded-2xl md:rounded-full bg-white/30 backdrop-blur-md border border-white/60 text-slate-700 font-medium flex items-center justify-center gap-2 hover:bg-white/60 transition-all"
            >
              <Terminal className="w-4 h-4" />
              Documentation
            </motion.button>
          </Link>
        </motion.div>

        <motion.div
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.4, duration: 0.6 }}
          className="mb-10 w-full max-w-2xl px-4 sm:px-0"
        >
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 rounded-2xl bg-slate-950/95 border border-slate-800 px-3.5 py-2.5 shadow-md text-left">
            <div className="flex items-center gap-2 min-w-0 flex-1 overflow-x-auto">
              <Terminal className="w-4 h-4 text-purple-400 shrink-0" />
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 shrink-0">
                mAI Code
              </span>
              <code className="font-mono text-xs text-slate-100 whitespace-nowrap select-all">
                {HERO_INSTALL_CMD}
              </code>
            </div>
            <div className="flex items-center justify-end gap-1.5 shrink-0">
              <button
                type="button"
                onClick={copyInstall}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white text-slate-950 hover:bg-purple-100 text-xs font-bold transition-colors cursor-pointer"
              >
                {copied ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-emerald-600" />
                    <span>Copié</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" />
                    <span>Copier</span>
                  </>
                )}
              </button>
              <Link
                href="/downloads"
                className="px-2.5 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-slate-300 text-xs font-medium border border-slate-800 transition-colors"
              >
                Desktop &amp; OS
              </Link>
            </div>
          </div>
        </motion.div>

        {/* Grille de Statistiques / KPIs */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3 md:gap-6 w-full max-w-4xl">
          {[
            { label: "Modèles IA Disponibles", value: "8+", icon: Cpu, color: "text-purple-600" },
            { label: "Projets", value: "5", icon: Layers, color: "text-blue-600" },
            { label: "Tokens de Contexte Max", value: "1M", icon: Database, color: "text-emerald-600" },
            { label: "Respect de la Vie Privée", value: "100%", icon: ShieldCheck, color: "text-amber-600" },
          ].map((stat, i) => (
            <motion.div
              key={stat.label}
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              whileHover={{ y: -4, transition: { duration: 0.2 } }}
              transition={{ delay: 0.45 + i * 0.08, duration: 0.5 }}
              className="bg-white/40 backdrop-blur-xl border border-white/60 rounded-2xl p-4 flex flex-col items-center text-center shadow-[0_4px_20px_rgba(0,0,0,0.03)] hover:border-purple-200 transition-colors"
            >
              <stat.icon className={`w-5 h-5 ${stat.color} mb-1.5`} />
              <span className="text-2xl md:text-3xl font-black tracking-tight text-slate-900">
                {stat.value}
              </span>
              <span className="text-xs font-medium text-slate-500 mt-0.5">
                {stat.label}
              </span>
            </motion.div>
          ))}
        </div>
      </motion.div>
    </div>
  );
}
