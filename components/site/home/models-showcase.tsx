"use client";

import {
  ArrowRightIcon as ArrowRight,
  CheckIcon as Check,
  CloudIcon as Cloud,
  CopyIcon as Copy,
  CpuIcon as Cpu,
  EyeIcon as Eye,
  TerminalIcon as Terminal,
  WrenchIcon as Wrench,
} from "@mdevs/icons";
import { motion } from "motion/react";
import Image from "next/image";
import { useState } from "react";
import Link from "@/components/site/router";
import { modelsData } from "@/lib/site/models-data";

export function ModelsShowcase() {
  const [copiedTag, setCopiedTag] = useState<string | null>(null);

  // Série mise en avant : la nouvelle génération mAI-3 (Cloud 1M + Open Source 256K)
  const flagshipModels = modelsData.filter((m) => m.id.startsWith("mai-3"));

  const handleCopy = (text: string) => {
    navigator.clipboard.writeText(text);
    setCopiedTag(text);
    setTimeout(() => setCopiedTag(null), 2500);
  };

  return (
    <section className="w-full py-6 md:py-10">
      <motion.div
        className="flex flex-col md:flex-row md:items-end justify-between mb-8 gap-4"
        initial={{ opacity: 0, y: 20 }}
        transition={{ duration: 0.6, ease: "easeOut" }}
        viewport={{ amount: 0.1, once: true }}
        whileInView={{ opacity: 1, y: 0 }}
      >
        <div>
          <h2 className="text-3xl sm:text-4xl md:text-5xl font-black italic tracking-tighter uppercase text-slate-900">
            Série{" "}
            <span className="text-transparent bg-clip-text bg-gradient-to-r from-zinc-900 via-zinc-600 to-zinc-700">
              mAI-3
            </span>
          </h2>
          <p className="text-slate-500 text-sm sm:text-base font-light mt-1 max-w-xl">
            La nouvelle génération mAI : 3 modèles Cloud (1M de tokens) et 3
            modèles Open Source (256K), tous compatibles images, outils et
            exécution Cloud sur la plateforme mAI.
          </p>
        </div>

        <Link
          className="group inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-white/60 backdrop-blur-md border border-slate-200 hover:border-zinc-300 text-slate-900 text-sm font-bold transition-all shadow-sm w-fit"
          href="/models"
        >
          Voir tous les modèles ({modelsData.length})
          <ArrowRight className="w-4 h-4 text-zinc-900 group-hover:translate-x-1 transition-transform" />
        </Link>
      </motion.div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        {flagshipModels.map((model, index) => (
          <motion.div
            className="group relative bg-white/80 backdrop-blur-md border border-slate-200/80 rounded-3xl p-6 hover:border-zinc-500/60 transition-all duration-300 shadow-[0_4px_20px_rgba(0,0,0,0.03)] hover:shadow-xl flex flex-col justify-between overflow-hidden"
            initial={{ opacity: 0, scale: 0.95, y: 30 }}
            key={model.id}
            transition={{ delay: index * 0.1, duration: 0.4, ease: "easeOut" }}
            viewport={{ amount: 0.1, once: true }}
            whileHover={{
              transition: { duration: 0.2, ease: "easeOut" },
              y: -6,
            }}
            whileInView={{ opacity: 1, scale: 1, y: 0 }}
          >
            <div>
              {/* Header card avec l'image ou icône */}
              <div className="flex items-center justify-between mb-4">
                <div className="relative w-14 h-14 rounded-2xl overflow-hidden bg-slate-900 shadow-md flex items-center justify-center shrink-0 group-hover:scale-105 transition-transform duration-300">
                  {model.squareImage ? (
                    <Image
                      alt={model.name}
                      className="w-full h-full object-cover rounded-2xl"
                      height={56}
                      src={model.squareImage}
                      width={56}
                    />
                  ) : (
                    <Cpu className="w-7 h-7 text-zinc-500" />
                  )}
                </div>
                <span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider px-2.5 py-0.5 rounded-full bg-zinc-700/10 text-zinc-800 border border-zinc-700/20">
                  <Cloud className="w-3 h-3" />{" "}
                  {model.cloud ? "Cloud mAI" : "Local & Cloud"}
                </span>
              </div>

              {/* Titre & Badges */}
              <h3 className="text-2xl font-black text-slate-900 mb-2 group-hover:text-zinc-900 transition-colors">
                {model.name}
              </h3>

              <div className="flex flex-wrap gap-1.5 mb-4">
                {model.vision && (
                  <span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider px-2.5 py-0.5 rounded-full bg-zinc-700/10 text-zinc-800 border border-zinc-700/20">
                    <Eye className="w-3 h-3" /> Vision
                  </span>
                )}
                <span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider px-2.5 py-0.5 rounded-full bg-zinc-700/10 text-zinc-800 border border-zinc-700/20">
                  {model.context} Contexte
                </span>
                <span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider px-2.5 py-0.5 rounded-full bg-zinc-700/10 text-zinc-800 border border-zinc-700/20">
                  <Wrench className="w-3 h-3" /> Tools & Thinking
                </span>
              </div>

              <p className="text-slate-600 text-xs sm:text-sm leading-relaxed mb-6 font-normal">
                {model.tagline}
              </p>
            </div>

            <div className="space-y-3 pt-4 border-t border-slate-200/60">
              {/* Identifiant plateforme en cloud ou commande Ollama en local */}
              <div className="flex items-center justify-between bg-slate-900 text-slate-200 p-2.5 rounded-2xl text-xs font-mono">
                <div className="flex items-center gap-2 truncate pr-2">
                  {model.cloud ? (
                    <Cloud className="w-3.5 h-3.5 text-zinc-500 shrink-0" />
                  ) : (
                    <Terminal className="w-3.5 h-3.5 text-zinc-500 shrink-0" />
                  )}
                  <span className="truncate text-slate-300 select-all">
                    {model.cloud ? model.id : `ollama run ${model.ollamaTag}`}
                  </span>
                </div>
                <motion.button
                  className="p-1.5 rounded-xl hover:bg-slate-800 text-slate-300 hover:text-white transition-colors shrink-0"
                  onClick={() =>
                    handleCopy(
                      model.cloud ? model.id : model.ollamaTag || model.id
                    )
                  }
                  title={
                    model.cloud
                      ? "Copier l'identifiant du modèle"
                      : "Copier la commande Ollama"
                  }
                  whileTap={{ scale: 0.9 }}
                >
                  {(model.cloud ? model.id : model.ollamaTag || model.id) ===
                  copiedTag ? (
                    <Check className="w-3.5 h-3.5 text-zinc-500" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" />
                  )}
                </motion.button>
              </div>

              <div className="flex items-center gap-2">
                <Link
                  className="w-full text-center py-2.5 rounded-xl bg-slate-900 text-white font-bold text-xs hover:bg-zinc-900 transition-colors"
                  href={`/models/${model.id}`}
                >
                  Fiche Technique
                </Link>
              </div>
            </div>
          </motion.div>
        ))}
      </div>
    </section>
  );
}
