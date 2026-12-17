"use client";

import { motion } from "motion/react";
import { CloudIcon as Cloud, CpuIcon as Cpu, EyeIcon as Eye, EyeOffIcon as EyeOff, LayersIcon as Layers, CalendarIcon as Calendar, ArrowRightIcon as ArrowRight } from "@mdevs/icons";
import Link from "next/link";
import Image from "next/image";
import { PageSearch } from "@/components/ui/search-bar";

type ModelCardData = {
  id: string;
  name: string;
  num: string;
  badge: string;
  description: string;
  tagline: string;
  parameters?: string;
  cloud?: boolean;
  vision: boolean;
  context: string;
  releaseDate: string;
  bannerImage: string;
  squareImage: string;
  color: string;
  shadowHover: string;
  borderHover: string;
  tags: string[];
  serieColor: string;
  serieBg: string;
};

const models3Cloud: ModelCardData[] = [
  {
    id: "mai-3-opal",
    name: "mAI-3-Opal",
    num: "01",
    badge: "Cloud • Texte + images + outils • 1M",
    description:
      "Le fleuron absolu de la génération mAI-3. Raisonnement approfondi, architecture logicielle critique et maîtrise des tâches complexes sur 1M de tokens.",
    tagline: "Tâches complexes et raisonnement puissant dans le cloud mAI.",
    cloud: true,
    vision: true,
    context: "1M tokens",
    releaseDate: "15/12/2026",
    bannerImage: "/mai-3-opal/mAI-3-Opal.png",
    squareImage: "/mai-3-opal/icon.png",
    color: "from-zinc-700 via-zinc-700 to-zinc-700",
    shadowHover: "hover:shadow-[0_8px_32px_0_rgba(168,85,247,0.25)]",
    borderHover: "hover:border-zinc-700/40",
    tags: ["Cloud (API mAI)", "Contexte 1M", "Raisonnement & Tools", "Plus+"],
    serieColor: "text-zinc-900",
    serieBg: "bg-zinc-700/10 border-zinc-700/20",
  },
  {
    id: "mai-3-apex",
    name: "mAI-3-Apex",
    num: "02",
    badge: "Cloud • Texte + images + outils • 1M",
    description:
      "L'intelligence à bas coût au meilleur rapport qualité/prix de la génération mAI-3. Idéal pour le code, les agents autonomes et les workflows d'entreprise.",
    tagline: "Intelligence au meilleur rapport qualité/prix sur 1M de tokens.",
    cloud: true,
    vision: true,
    context: "1M tokens",
    releaseDate: "15/12/2026",
    bannerImage: "/mai-3-apex/mAI-3-Apex.png",
    squareImage: "/mai-3-apex/icon.png",
    color: "from-amber-500 to-rose-600",
    shadowHover: "hover:shadow-[0_8px_32px_0_rgba(245,158,11,0.25)]",
    borderHover: "hover:border-amber-500/40",
    tags: ["Cloud (API mAI)", "Contexte 1M", "Qualité / Prix", "Plus+"],
    serieColor: "text-amber-600",
    serieBg: "bg-amber-500/10 border-amber-500/20",
  },
  {
    id: "mai-3-omni",
    name: "mAI-3-Omni",
    num: "03",
    badge: "Gratuit • Cloud • Images + outils • 1M",
    description:
      "Le modèle par défaut de mAI-3. Rapide, fluide et multimodal avec réflexion légère et appels d'outils sur 1M de tokens pour tous les utilisateurs.",
    tagline: "Quotidien, réflexion légère et polyvalence 1M accessible gratuitement.",
    cloud: true,
    vision: true,
    context: "1M tokens",
    releaseDate: "15/12/2026",
    bannerImage: "/mai-3-omni/mAI-3-Omni.png",
    squareImage: "/mai-3-omni/icon.png",
    color: "from-zinc-700 via-zinc-700 to-zinc-900",
    shadowHover: "hover:shadow-[0_8px_32px_0_rgba(6,182,212,0.25)]",
    borderHover: "hover:border-zinc-500/40",
    tags: ["Gratuit (Free+)", "Cloud (API mAI)", "Contexte 1M", "Vision & Tools"],
    serieColor: "text-zinc-900",
    serieBg: "bg-zinc-700/10 border-zinc-700/20",
  },
];

const models3Oss: ModelCardData[] = [
  {
    id: "mai-3-oss",
    name: "mAI-3-OSS",
    num: "04",
    badge: "Open Source • Cloud & Local • 256K",
    description:
      "Modèle open source multimodal pour la réflexion légère et les tâches moyennes. Contexte 256K, vision et outils en local comme sur l'API Cloud mAI.",
    tagline: "Réflexion légère et tâches moyennes, ouvert et souverain (256K).",
    parameters: "4B paramètres",
    cloud: false,
    vision: true,
    context: "256K tokens",
    releaseDate: "15/12/2026",
    bannerImage: "/mai-3-oss/mAI-3-OSS.png",
    squareImage: "/mai-3-oss/mAI-3-OSS.png",
    color: "from-zinc-900 to-zinc-900",
    shadowHover: "hover:shadow-[0_8px_32px_0_rgba(124,58,237,0.25)]",
    borderHover: "hover:border-zinc-700/40",
    tags: ["Cloud mAI & Local", "Contexte 256K", "Vision & Tools", "Plus+"],
    serieColor: "text-zinc-900",
    serieBg: "bg-zinc-700/10 border-zinc-700/20",
  },
  {
    id: "mai-3-coder-oss",
    name: "mAI-3-Coder-OSS",
    num: "05",
    badge: "Open Source • Code • 256K",
    description:
      "Modèle open source spécialisé en développement multi-langages, génération de correctifs et usage d'outils. Contexte 256K en local ou Cloud mAI.",
    tagline: "Conçu pour coder dans de multiples langages avec outils (256K).",
    parameters: "4B paramètres",
    cloud: false,
    vision: true,
    context: "256K tokens",
    releaseDate: "15/12/2026",
    bannerImage: "/mai-3-oss/mAI-3-OSS-Coder.png",
    squareImage: "/mai-3-oss/mAI-3-OSS-Coder.png",
    color: "from-zinc-900 to-zinc-900",
    shadowHover: "hover:shadow-[0_8px_32px_0_rgba(16,185,129,0.25)]",
    borderHover: "hover:border-zinc-700/40",
    tags: ["Cloud mAI & Local", "Multi-langages", "Contexte 256K", "Plus+"],
    serieColor: "text-zinc-900",
    serieBg: "bg-zinc-700/10 border-zinc-700/20",
  },
  {
    id: "mai-3-omni-oss",
    name: "mAI-3-Omni-OSS",
    num: "06",
    badge: "Gratuit • Open Source • 256K",
    description:
      "Version ouverte la plus agile de mAI-3 pour la vitesse et les tâches quotidiennes. 256K de contexte, images et outils gratuits sur l'API Cloud mAI.",
    tagline: "Vitesse, efficacité et tâches du quotidien accessibles gratuitement.",
    parameters: "2B paramètres",
    cloud: false,
    vision: true,
    context: "256K tokens",
    releaseDate: "15/12/2026",
    bannerImage: "/mai-3-oss/mAI-3-OSS-Omni.png",
    squareImage: "/mai-3-oss/mAI-3-OSS-Omni.png",
    color: "from-zinc-700 to-zinc-900",
    shadowHover: "hover:shadow-[0_8px_32px_0_rgba(14,165,233,0.25)]",
    borderHover: "hover:border-zinc-700/40",
    tags: ["Gratuit (Free+)", "Cloud mAI & Local", "Contexte 256K", "Vision & Tools"],
    serieColor: "text-zinc-900",
    serieBg: "bg-zinc-700/10 border-zinc-700/20",
  },
];

const models25: ModelCardData[] = [
  {
    id: "mai-2.5-opal",
    name: "mAI-2.5-Opal",
    num: "01",
    badge: "Cloud • Texte + images • 1M",
    description:
      "Le fleuron absolu de la génération mAI-2.5. Puissance cognitive maximale, raisonnement approfondi (thinking), ingénierie logicielle avancée et utilisation autonome de l'ordinateur.",
    tagline: "Le fleuron de l'intelligence cognitive et du computer use.",
    cloud: true,
    vision: true,
    context: "1M tokens",
    releaseDate: "19/11/2026",
    bannerImage: "/mai-2.5-opal/mAI-2.5-Opal.png",
    squareImage: "/mai-2.5-opal/icon.png",
    color: "from-zinc-700 via-zinc-700 to-zinc-700",
    shadowHover: "hover:shadow-[0_8px_32px_0_rgba(168,85,247,0.25)]",
    borderHover: "hover:border-zinc-700/40",
    tags: ["Cloud (API mAI)", "Contexte 1M", "Thinking & Tools", "Flagship", "Computer Use"],
    serieColor: "text-zinc-900",
    serieBg: "bg-zinc-700/10 border-zinc-700/20",
  },
  {
    id: "mai-2.5-apex",
    name: "mAI-2.5-Apex",
    num: "02",
    badge: "Cloud • Texte + images • 1M",
    description:
      "L'alliance de la rigueur analytique sans compromis et de très hautes performances. Conçu pour le code critique, l'audit de sécurité, les mathématiques et les missions d'ingénierie.",
    tagline: "Rigueur analytique absolue et haute performance.",
    cloud: true,
    vision: true,
    context: "1M tokens",
    releaseDate: "19/11/2026",
    bannerImage: "/mai-2.5-apex/mAI-2.5-Apex.png",
    squareImage: "/mai-2.5-apex/icon.png",
    color: "from-amber-500 to-rose-600",
    shadowHover: "hover:shadow-[0_8px_32px_0_rgba(245,158,11,0.25)]",
    borderHover: "hover:border-amber-500/40",
    tags: ["Cloud (API mAI)", "Contexte 1M", "Rigueur & Sécurité", "High Perf"],
    serieColor: "text-amber-600",
    serieBg: "bg-amber-500/10 border-amber-500/20",
  },
  {
    id: "mai-2.5-omni",
    name: "mAI-2.5-Omni",
    num: "03",
    badge: "Cloud • Texte + images • 1M",
    description:
      "La version polyvalente, fluide et ultra-réactive de la génération 2.5. Conçu pour motoriser toutes les tâches du quotidien avec une latence minimale et une grande intelligence pratique.",
    tagline: "Polyvalence quotidienne, vitesse d'exécution et productivité.",
    cloud: true,
    vision: true,
    context: "1M tokens",
    releaseDate: "19/11/2026",
    bannerImage: "/mai-2.5-omni/mAI-2.5-Omni.png",
    squareImage: "/mai-2.5-omni/icon.png",
    color: "from-zinc-700 via-zinc-700 to-zinc-900",
    shadowHover: "hover:shadow-[0_8px_32px_0_rgba(6,182,212,0.25)]",
    borderHover: "hover:border-zinc-500/40",
    tags: ["Cloud (API mAI)", "Contexte 1M", "Ultra-rapide", "Quotidien"],
    serieColor: "text-zinc-900",
    serieBg: "bg-zinc-700/10 border-zinc-700/20",
  },
];

const models2: ModelCardData[] = [
  {
    id: "mai-2",
    name: "mAI-2",
    num: "01",
    badge: "Cloud • Texte + images • 1M",
    description:
      "Le modèle principal de la génération mAI-2. Raisonnement, codage, vitesse et création, avec un contexte pouvant atteindre 1 million de tokens. S'exécute dans le cloud via l'API mAI — aucune installation locale.",
    tagline: "Notre modèle phare, au meilleur prix.",
    cloud: true,
    vision: true,
    context: "1M tokens",
    releaseDate: "25/10/2026",
    bannerImage: "/mai-2/mai-2-169.png",
    squareImage: "/mai-2/icon.png",
    color: "from-zinc-700 to-zinc-900",
    shadowHover: "hover:shadow-[0_8px_32px_0_rgba(14,165,233,0.25)]",
    borderHover: "hover:border-zinc-700/40",
    tags: ["Cloud (API mAI)", "Contexte 1M", "Texte + images", "Flagship"],
    serieColor: "text-zinc-900",
    serieBg: "bg-zinc-700/10 border-zinc-700/20",
  },
  {
    id: "mai-2-mini",
    name: "mAI-2-Mini",
    num: "02",
    badge: "Cloud • Texte + images • 1M",
    description:
      "Le modèle équilibré de la génération mAI-2 : une expérience plus légère et accessible, qui conserve les fondations essentielles — raisonnement, codage et multimodalité texte + images.",
    tagline: "Notre modèle équilibré pour les tâches du quotidien.",
    cloud: true,
    vision: true,
    context: "1M tokens",
    releaseDate: "25/10/2026",
    bannerImage: "/mai-2/mai-2-169.png",
    squareImage: "/mai-2/mai-galaxy.png",
    color: "from-zinc-500 to-zinc-900",
    shadowHover: "hover:shadow-[0_8px_32px_0_rgba(45,212,191,0.25)]",
    borderHover: "hover:border-zinc-500/40",
    tags: ["Cloud (API mAI)", "Contexte 1M", "Texte + images", "Équilibré"],
    serieColor: "text-zinc-900",
    serieBg: "bg-zinc-700/10 border-zinc-700/20",
  },
];

const models15: ModelCardData[] = [
  {
    id: "mai-1.5-light",
    name: "mAI-1.5-Light",
    num: "01",
    badge: "4B • Vision • Tools • 256K",
    description:
      "Assistant IA local ultra-rapide et multimodal de nouvelle génération 1.5. Léger (4B), équipé de la vision, du raisonnement approfondi (thinking) et des appels d'outils (tools) 100% en local.",
    tagline: "Ultra-rapide, vision, thinking & tools (4B).",
    parameters: "4B",
    vision: true,
    context: "256K tokens",
    releaseDate: "28/08/2026",
    bannerImage: "/mai-1.5-light/mAI-1.5-Light.png",
    squareImage: "/mai-1.5-light/mAI-1.5-Light.png",
    color: "from-zinc-500 to-zinc-700",
    shadowHover: "hover:shadow-[0_8px_32px_0_rgba(6,182,212,0.25)]",
    borderHover: "hover:border-zinc-500/40",
    tags: ["4B Paramètres", "Vision Multimodale", "Thinking", "Tools", "Contexte 256K"],
    serieColor: "text-zinc-900",
    serieBg: "bg-zinc-700/10 border-zinc-700/20",
  },
  {
    id: "mai-1.5-apex",
    name: "mAI-1.5-Apex",
    num: "02",
    badge: "9B • Vision • Tools • 256K",
    description:
      "Le modèle Flagship d'élite de la série 1.5. Avec 9 milliards de paramètres, il combine une puissance de calcul maximale, la vision haute précision, le raisonnement (thinking) et l'exécution d'outils.",
    tagline: "Le sommet de la gamme. Flagship, vision, thinking & tools.",
    parameters: "9B",
    vision: true,
    context: "256K tokens",
    releaseDate: "28/08/2026",
    bannerImage: "/mai-1.5-apex/mAI-1.5-Apex.png",
    squareImage: "/mai-1.5-apex/mAI-1.5-Apex.png",
    color: "from-amber-500 to-rose-600",
    shadowHover: "hover:shadow-[0_8px_32px_0_rgba(245,158,11,0.25)]",
    borderHover: "hover:border-amber-500/40",
    tags: ["9B Paramètres", "Flagship", "Vision", "Thinking", "Tools"],
    serieColor: "text-amber-600",
    serieBg: "bg-amber-500/10 border-amber-500/20",
  },
  {
    id: "mai-1.5-opal",
    name: "mAI-1.5-Opal",
    num: "03",
    badge: "27B • Vision • Tools • 256K",
    description:
      "L'équilibre parfait entre vélocité et haute intelligence. Modèle 27B surpuissant avec vision multimodale, raisonnement pas-à-pas (thinking) et function calling (tools) pour les projets exigeants.",
    tagline: "Haute intelligence (27B), vision, thinking & tools.",
    parameters: "27B",
    vision: true,
    context: "256K tokens",
    releaseDate: "28/08/2026",
    bannerImage: "/mai-1.5-opal/mAI-1.5-Opal.png",
    squareImage: "/mai-1.5-opal/mAI-1.5-Opal.png",
    color: "from-zinc-700 to-zinc-900",
    shadowHover: "hover:shadow-[0_8px_32px_0_rgba(99,102,241,0.25)]",
    borderHover: "hover:border-zinc-700/40",
    tags: ["27B Paramètres", "Haute Intelligence", "Vision", "Thinking", "Tools"],
    serieColor: "text-zinc-900",
    serieBg: "bg-zinc-700/10 border-zinc-700/20",
  },
];

const models12: ModelCardData[] = [
  {
    id: "mai-1.2-light",
    name: "mAI-1.2-Light",
    num: "01",
    badge: "3B • Vision • 256K",
    description:
      "Assistant IA local ultra-rapide et multimodal. Léger, capable de voir tes visuels et de gérer tes requêtes au quotidien — productivité, code, résumé et analyse d'images sans envoyer tes données dans le cloud.",
    tagline: "Légèreté maximale, vision intégrée, productivité au quotidien.",
    parameters: "3B",
    vision: true,
    context: "256K tokens",
    releaseDate: "22/07/2026",
    bannerImage: "/mai-1.2-light/mai-1.2-light.png",
    squareImage: "/mai-1.2-light/mai-1.2-light.png",
    color: "from-zinc-500 to-zinc-700",
    shadowHover: "hover:shadow-[0_8px_32px_0_rgba(52,211,153,0.25)]",
    borderHover: "hover:border-zinc-500/40",
    tags: ["3B Paramètres", "Vision Multimodale", "Contexte 256K", "Local-first"],
    serieColor: "text-zinc-900",
    serieBg: "bg-zinc-700/10 border-zinc-700/20",
  },
  {
    id: "mai-1.2-apex",
    name: "mAI-1.2-Apex",
    num: "02",
    badge: "9B • Vision • 256K",
    description:
      "Le top tier de la famille mAI. Conçu pour les performances maximales avec vision multimodale, raisonnement avancé, code complexe et RAG lourd — tout en gardant 100% de tes données en local.",
    tagline: "Puissance brute, zéro cloud, performances Apex.",
    parameters: "9B",
    vision: true,
    context: "256K tokens",
    releaseDate: "22/07/2026",
    bannerImage: "/mai-1.2-apex/mai-1.2-apex.png",
    squareImage: "/mai-1.2-apex/mai-1.2-apex.png",
    color: "from-rose-500 to-orange-500",
    shadowHover: "hover:shadow-[0_8px_32px_0_rgba(244,63,94,0.25)]",
    borderHover: "hover:border-rose-500/40",
    tags: ["9B Paramètres", "Vision Multimodale", "Contexte 256K", "Haut de gamme"],
    serieColor: "text-rose-600",
    serieBg: "bg-rose-500/10 border-rose-500/20",
  },
  {
    id: "mai-1.2-opal",
    name: "mAI-1.2-Opal",
    num: "03",
    badge: "33B • 256K",
    description:
      "Le sweet spot parfait entre rapidité et intelligence. Équilibré et ultra-fluide, pour la productivité, le code, les résumés et le RAG sans envoyer vos données dans le cloud.",
    tagline: "L'équilibre parfait : puissance et fluidité.",
    parameters: "33B",
    vision: false,
    context: "256K tokens",
    releaseDate: "22/07/2026",
    bannerImage: "/mai-1.2-opal/mai-1.2-opal.png",
    squareImage: "/mai-1.2-opal/mai-1.2-opal.png",
    color: "from-zinc-700 to-zinc-900",
    shadowHover: "hover:shadow-[0_8px_32px_0_rgba(139,92,246,0.25)]",
    borderHover: "hover:border-zinc-700/40",
    tags: ["33B Paramètres", "Vision Multimodale", "Contexte 256K", "Équilibré"],
    serieColor: "text-zinc-900",
    serieBg: "bg-zinc-700/10 border-zinc-700/20",
  },
];

const models1: ModelCardData[] = [
  {
    id: "mai-1",
    name: "mAI-1",
    num: "01",
    badge: "12B • Vision • 256K",
    description:
      "Assistant IA local puissant, multimodal et orienté productivité. Propulsé par Gemma 4 12B, conçu pour le raisonnement, le code et l'analyse d'images.",
    tagline: "La version complète et surpuissante de la famille mAI.",
    parameters: "12B",
    vision: true,
    context: "256K tokens",
    releaseDate: "11/07/2026",
    bannerImage: "/mai-1/mai-1.png",
    squareImage: "/mai-1/mai-1-carre.png",
    color: "from-zinc-700 to-zinc-900",
    shadowHover: "hover:shadow-[0_8px_32px_0_rgba(168,85,247,0.25)]",
    borderHover: "hover:border-zinc-700/40",
    tags: ["12B Paramètres", "Vision Multimodale", "Contexte 256K", "Local-first"],
    serieColor: "text-zinc-900",
    serieBg: "bg-zinc-700/10 border-zinc-700/20",
  },
  {
    id: "mai-1-light",
    name: "mAI-1-Light",
    num: "02",
    badge: "3B • Ultra Rapide • 128K",
    description:
      "Assistant IA local ultra-léger et rapide. Propulsé par IBM Granite 4.1 3B, adapté aux machines modestes pour les réponses instantanées et le travail quotidien.",
    tagline: "Vitesse, efficacité et légèreté sur n'importe quel ordinateur.",
    parameters: "3B",
    vision: false,
    context: "128K tokens",
    releaseDate: "11/07/2026",
    bannerImage: "/mai-1-light/mai-1-light.png",
    squareImage: "/mai-1-light/mai-1-light-carre.png",
    color: "from-zinc-700 to-zinc-700",
    shadowHover: "hover:shadow-[0_8px_32px_0_rgba(59,130,246,0.25)]",
    borderHover: "hover:border-zinc-700/40",
    tags: ["3B Paramètres", "Texte Uniquement", "Contexte 128K", "Léger & Rapide"],
    serieColor: "text-zinc-900",
    serieBg: "bg-zinc-700/10 border-zinc-700/20",
  },
];

function ModelCard({ model, index }: { model: ModelCardData; index: number }) {
  return (
    <motion.div
      key={model.id}
      initial={{ opacity: 0, scale: 0.95 }}
      animate={{ opacity: 1, scale: 1 }}
      transition={{ delay: 0.2 + index * 0.1 }}
      className={`group relative bg-white/40 backdrop-blur-md border border-white/60 rounded-3xl p-6 md:p-8 ${model.borderHover} transition-all duration-300 overflow-hidden shadow-[0_8px_32px_0_rgba(31,38,135,0.07)] ${model.shadowHover} flex flex-col justify-between`}
    >
      {/* Numéro décoratif */}
      <div className="absolute top-0 right-0 p-6 opacity-5 group-hover:opacity-10 transition-opacity pointer-events-none">
        <div className="text-7xl font-black italic tracking-tighter select-none text-slate-900">
          {model.num}
        </div>
      </div>

      <div className="relative z-10">
        {/* En-tête avec image et titre */}
        <div className="flex items-center gap-4 mb-6">
          <div className="w-20 h-20 rounded-2xl bg-white/50 backdrop-blur-md border border-white/80 shadow-[0_8px_32px_0_rgba(31,38,135,0.08)] flex items-center justify-center overflow-hidden shrink-0 group-hover:scale-105 transition-transform duration-300">
            <Image
              src={model.squareImage}
              alt={`${model.name} logo`}
              width={80}
              height={80}
              sizes="80px"
              className="w-full h-full object-cover"
            />
          </div>
          <div>
            <h2 className="text-3xl md:text-4xl font-black text-slate-900 tracking-tight">
              {model.name}
            </h2>
          </div>
        </div>

        {/* Image Bannière */}
        <div className="relative w-full h-44 rounded-2xl overflow-hidden mb-6 border border-white/60 shadow-sm group-hover:shadow-md transition-all">
          <Image
            src={model.bannerImage}
            alt={`${model.name} banner`}
            fill
            sizes="(max-width: 768px) 100vw, 50vw"
            className="object-cover group-hover:scale-105 transition-transform duration-500"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-slate-950/40 via-transparent to-transparent"></div>
          <div className="absolute bottom-3 left-3">
            <span className="text-[11px] px-3 py-1 rounded-full bg-slate-900/80 backdrop-blur-md text-white font-medium shadow">
              {model.badge}
            </span>
          </div>
        </div>

        {/* Description */}
        <p className="text-slate-600 text-sm leading-relaxed mb-6">
          {model.description}
        </p>

        {/* Spécifications techniques */}
        <div className="grid grid-cols-2 gap-3 mb-6 p-4 rounded-2xl bg-white/30 backdrop-blur-sm border border-white/50">
          <div className="flex items-center gap-2 text-xs font-medium text-slate-700">
            {model.cloud ? (
              <Cloud className="w-4 h-4 text-zinc-700 shrink-0" />
            ) : (
              <Cpu className="w-4 h-4 text-zinc-700 shrink-0" />
            )}
            <span>
              {model.cloud ? "Exécution" : "Paramètres"} :{" "}
              <strong>{model.cloud ? "Cloud (API mAI)" : model.parameters}</strong>
            </span>
          </div>
          <div className="flex items-center gap-2 text-xs font-medium text-slate-700">
            {model.vision ? (
              <Eye className="w-4 h-4 text-zinc-700 shrink-0" />
            ) : (
              <EyeOff className="w-4 h-4 text-slate-400 shrink-0" />
            )}
            <span>Vision : <strong>{model.vision ? "Oui (Multimodal)" : "Non (Texte)"}</strong></span>
          </div>
          <div className="flex items-center gap-2 text-xs font-medium text-slate-700">
            <Layers className="w-4 h-4 text-zinc-700 shrink-0" />
            <span>Contexte : <strong>{model.context}</strong></span>
          </div>
          <div className="flex items-center gap-2 text-xs font-medium text-slate-700">
            <Calendar className="w-4 h-4 text-amber-500 shrink-0" />
            <span>
              Sortie : <strong>{model.releaseDate}</strong>
            </span>
          </div>
        </div>
      </div>

      {/* Actions / Liens */}
      <div className="relative z-10 pt-4 border-t border-black/5 flex items-center justify-between">
        <Link
          href={`/models/${model.id}`}
          className="w-full inline-flex items-center justify-center gap-2 px-6 py-3 rounded-2xl bg-slate-900 text-white font-bold hover:bg-slate-800 transition-all shadow-md group-hover:shadow-lg text-sm"
        >
          Découvrir {model.name}
          <ArrowRight className="w-4 h-4 group-hover:translate-x-1 transition-transform" />
        </Link>
      </div>
    </motion.div>
  );
}

export default function ModelsPage() {
  return (
    <div className="flex flex-col gap-10 md:gap-16">
      {/* Hero Section */}
      <div className="text-left space-y-2">
        <motion.h1
          initial={{ opacity: 0, y: -20 }}
          animate={{ opacity: 1, y: 0 }}
          className="text-4xl sm:text-5xl md:text-7xl font-black italic tracking-tighter leading-[0.9] md:leading-[0.85] uppercase text-slate-900"
        >
          Modèles <br className="hidden sm:block" />
          <span className="text-transparent bg-clip-text bg-gradient-to-r from-zinc-700 via-zinc-700 to-zinc-700">
            mDevsLabs
          </span>
        </motion.h1>

        <motion.p
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ delay: 0.1 }}
          className="text-slate-500 text-base md:text-lg font-light mt-2 md:mt-4 max-w-2xl"
        >
          Explorez la gamme de modèles mAI : la nouvelle génération mAI-3 (Cloud 1M et Open Source 256K), mAI-2.5, mAI-2 et les modèles locaux via Ollama.
        </motion.p>

        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ delay: 0.15 }}
          className="pt-3"
        >
          <PageSearch type="model" placeholder="Rechercher un modèle…" />
        </motion.div>
      </div>

      {/* ─── Section mAI-3 (Nouvelle Génération Cloud 1M) ───────────── */}
      <motion.section
        id="mai-3"
        className="scroll-mt-24"
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ delay: 0.05 }}
      >
        <div className="mb-3">
          <h2 className="text-2xl md:text-3xl font-black text-slate-900 tracking-tight">
            Série <span className="text-transparent bg-clip-text bg-gradient-to-r from-zinc-900 via-amber-500 to-zinc-700">mAI-3</span>
          </h2>
          <p className="text-slate-500 text-sm font-light mt-1 max-w-2xl">
            Notre nouvelle génération Cloud à 1 million de tokens : raisonnement avancé, excellent rapport qualité/prix et polyvalence quotidienne avec vision et outils natifs.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-8 mt-6">
          {models3Cloud.map((model, index) => (
            <ModelCard key={model.id} model={model} index={index} />
          ))}
        </div>
      </motion.section>

      {/* ─── Section mAI-3 OSS (Open Source 256K & Cloud mAI) ───────── */}
      <motion.section
        id="mai-3-oss"
        className="scroll-mt-24"
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ delay: 0.08 }}
      >
        <div className="mb-3">
          <h2 className="text-2xl md:text-3xl font-black text-slate-900 tracking-tight">
            Série <span className="text-transparent bg-clip-text bg-gradient-to-r from-zinc-900 via-zinc-700 to-zinc-700">mAI-3 OSS</span>
          </h2>
          <p className="text-slate-500 text-sm font-light mt-1 max-w-2xl">
            Modèles open source et locaux 256K avec vision et outils, également exécutables directement dans le Cloud via l&apos;API mAI.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-8 mt-6">
          {models3Oss.map((model, index) => (
            <ModelCard key={model.id} model={model} index={index} />
          ))}
        </div>
      </motion.section>

      {/* ─── Section mAI-2.5 (Génération Cloud) ─────────────── */}
      <motion.section
        id="mai-2.5"
        className="scroll-mt-24"
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ delay: 0.1 }}
      >
        <div className="mb-3">
          <h2 className="text-2xl md:text-3xl font-black text-slate-900 tracking-tight">
            Série <span className="text-transparent bg-clip-text bg-gradient-to-r from-zinc-900 via-amber-500 to-zinc-700">mAI-2.5</span>
          </h2>
          <p className="text-slate-500 text-sm font-light mt-1 max-w-2xl">
            La toute nouvelle génération mAI dans le cloud : avancées décisives sur le raisonnement (thinking), le codage de pointe et l&apos;utilisation autonome de l&apos;ordinateur (computer use).
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-8 mt-6">
          {models25.map((model, index) => (
            <ModelCard key={model.id} model={model} index={index} />
          ))}
        </div>
      </motion.section>

      {/* ─── Section mAI-2 (Génération cloud) ───────────────────────── */}
      <motion.section
        id="mai-2"
        className="scroll-mt-24"
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ delay: 0.15 }}
      >
        <div className="mb-3">
          <h2 className="text-2xl md:text-3xl font-black text-slate-900 tracking-tight">
            Série <span className="text-transparent bg-clip-text bg-gradient-to-r from-zinc-700 via-zinc-700 to-zinc-700">mAI-2</span>
          </h2>
          <p className="text-slate-500 text-sm font-light mt-1 max-w-2xl">
            La nouvelle génération de mAI, exécutée dans le cloud via l&apos;API mAI : contexte jusqu&apos;à 1 million de tokens, texte + images, disponible pour tous les forfaits.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-8 mt-6">
          {models2.map((model, index) => (
            <ModelCard key={model.id} model={model} index={index} />
          ))}
        </div>
      </motion.section>

      {/* ─── Section mAI-1.5 (Nouvelle Génération 1.5) ───────────────────────── */}
      <motion.section
        id="mai-1.5"
        className="scroll-mt-24"
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ delay: 0.15 }}
      >
        <div className="mb-3">
          <h2 className="text-2xl md:text-3xl font-black text-slate-900 tracking-tight">
            Série <span className="text-transparent bg-clip-text bg-gradient-to-r from-zinc-700 via-amber-500 to-zinc-900">mAI-1.5</span>
          </h2>
          <p className="text-slate-500 text-sm font-light mt-1 max-w-2xl">
            La toute dernière génération mAI : vision multimodale intégrée, mode thinking (raisonnement étape par étape) et support natif des appels d'outils (tools) 100% en local.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-8 mt-6">
          {models15.map((model, index) => (
            <ModelCard key={model.id} model={model} index={index} />
          ))}
        </div>
      </motion.section>

      {/* ─── Section mAI-1.2 (Génération 1.2) ─────────────────────────── */}
      <motion.section
        id="mai-1.2"
        className="scroll-mt-24"
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ delay: 0.3 }}
      >
        <div className="mb-3">
          <h2 className="text-2xl md:text-3xl font-black text-slate-900 tracking-tight">
            Série <span className="text-transparent bg-clip-text bg-gradient-to-r from-zinc-700 via-zinc-700 to-rose-500">mAI-1.2</span>
          </h2>
          <p className="text-slate-500 text-sm font-light mt-1 max-w-2xl">
            Rapides et intelligents, 100% en local via Ollama. Tous les modèles mAI-1.2 sont multimodaux, à l'exception de mAI-1.2-Opal, qui reste orienté texte.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-8 mt-6">
          {models12.map((model, index) => (
            <ModelCard key={model.id} model={model} index={index} />
          ))}
        </div>
      </motion.section>

      {/* ─── Section mAI-1 (Première Génération) ───────────────────────────── */}
      <motion.section
        id="mai-1"
        className="scroll-mt-24"
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ delay: 0.5 }}
      >
        <div className="mb-3">
          <h2 className="text-2xl md:text-3xl font-black text-slate-900 tracking-tight">
            Série <span className="text-transparent bg-clip-text bg-gradient-to-r from-zinc-700 to-zinc-700">mAI-1</span>
          </h2>
          <p className="text-slate-500 text-sm font-light mt-1 max-w-2xl">
            La première génération de modèles locaux mDevsLabs. Robustes, éprouvés et toujours disponibles via Ollama.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-8 mt-6">
          {models1.map((model, index) => (
            <ModelCard key={model.id} model={model} index={index} />
          ))}
        </div>
      </motion.section>
    </div>
  );
}
