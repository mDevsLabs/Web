"use client";

import { GiftIcon, HeartIcon, ShieldIcon, ZapIcon } from "@mdevs/icons";
import { Badge, Button, Spinner } from "@mdevs/ui";
import { AnimatePresence, motion } from "framer-motion";
import { useState } from "react";
import { toast } from "sonner";
import useSWR from "swr";
import { ConfettisBonneReponse } from "@/components/quizzly/confetti";
import { useResumeQuizzly } from "@/components/quizzly/shell";
import { VignetteArticle } from "@/components/quizzly/vignettes";
import { HEARTS_MAX, STREAK_FREEZE_MAX } from "@/lib/quizzly/rules";
import type { ShopItem, ShopKind } from "@/lib/quizzly/shop";
import { cn, fetcher } from "@/lib/utils";

type Boutique = {
  dailyGiftClaimed: boolean;
  equippedBadge?: string | null;
  equippedFrame?: string | null;
  equippedTitle?: string | null;
  gems: number;
  hearts: number;
  items: ShopItem[];
  leagueShieldWeek: string | null;
  ownedBadges?: string[];
  ownedFrames: string[];
  ownedTitles?: string[];
  streakFreezes: number;
  weekKey: string;
  xpBoostUntil: string | null;
};

type CategorieFiltre = "all" | "badge" | "bonus" | "frame" | "title";

const FILTRES_BOUTIQUE: readonly { id: CategorieFiltre; label: string }[] = [
  { id: "all", label: "Tout" },
  { id: "bonus", label: "Bonus & Cœurs" },
  { id: "frame", label: "Cadres" },
  { id: "title", label: "Titres" },
  { id: "badge", label: "Insignes" },
];

const ETIQUETTE_KIND: Record<ShopKind, string> = {
  badge: "Insigne",
  boost: "Booster",
  daily: "Cadeau",
  frame: "Cadre",
  freeze: "Protection",
  hearts: "Soin",
  shield: "Ligue",
  title: "Titre",
};

function correspondFiltre(kind: ShopKind, filtre: CategorieFiltre): boolean {
  if (filtre === "all") {
    return true;
  }
  if (filtre === "bonus") {
    return (
      kind === "daily" ||
      kind === "boost" ||
      kind === "shield" ||
      kind === "freeze" ||
      kind === "hearts"
    );
  }
  return kind === filtre;
}

export function BoutiqueQuizzly() {
  const resume = useResumeQuizzly();
  const { data, error, isLoading, mutate } = useSWR<Boutique>(
    "/api/quizzly/boutique",
    fetcher
  );

  const [filtre, setFiltre] = useState<CategorieFiltre>("all");
  const [message, setMessage] = useState<string | null>(null);
  const [enCours, setEnCours] = useState<string | null>(null);
  const [fete, setFete] = useState<string | null>(null);
  const [secousse, setSecousse] = useState<string | null>(null);
  const [confettis, setConfettis] = useState(false);

  async function acheter(article: ShopItem) {
    if (article.price > 0 && data && data.gems < article.price) {
      setSecousse(article.id);
      window.setTimeout(() => setSecousse(null), 500);
      toast.error("Tu n'as pas assez de gemmes pour cet article !");
      return;
    }
    setEnCours(article.id);
    setMessage(null);
    setSecousse(null);
    try {
      const reponse = await fetch("/api/quizzly/boutique", {
        body: JSON.stringify({ itemId: article.id }),
        headers: { "Content-Type": "application/json" },
        method: "POST",
      });
      const corps = (await reponse.json().catch(() => null)) as {
        message?: string;
      } | null;
      if (!reponse.ok) {
        throw new Error(corps?.message || "Achat refusé.");
      }
      setFete(article.id);
      if (article.kind === "daily") {
        setConfettis(true);
        setTimeout(() => setConfettis(false), 2000);
      }
      setMessage(`${article.label} est à toi.`);
      toast.success(`${article.label} obtenu avec succès !`);
      window.setTimeout(
        () => setFete((actuel) => (actuel === article.id ? null : actuel)),
        1600
      );
      await mutate();
      await resume.mutate();
    } catch (raison) {
      setSecousse(article.id);
      window.setTimeout(() => setSecousse(null), 500);
      setMessage(raison instanceof Error ? raison.message : "Achat refusé.");
      toast.error(raison instanceof Error ? raison.message : "Achat refusé.");
    } finally {
      setEnCours(null);
    }
  }

  if (isLoading) {
    return (
      <div className="flex h-64 items-center justify-center p-8 text-sm text-slate-500">
        <div className="flex items-center gap-2">
          <Spinner label="Chargement de la boutique" />
          <span>Chargement de la boutique…</span>
        </div>
      </div>
    );
  }
  if (error || !data) {
    return (
      <p className="p-8 text-center text-sm text-destructive">
        La boutique n'a pas pu être chargée.
      </p>
    );
  }

  const ownedTitles = data.ownedTitles ?? [];
  const ownedBadges = data.ownedBadges ?? [];
  const articlesVisibles = data.items.filter((article) =>
    correspondFiltre(article.kind, filtre)
  );
  const boosterActif =
    data.xpBoostUntil !== null && Date.parse(data.xpBoostUntil) > Date.now();
  const bouclierActif = data.leagueShieldWeek === data.weekKey;

  return (
    <div className="mx-auto flex max-w-7xl flex-col gap-6 p-4 sm:p-6 lg:p-8">
      <ConfettisBonneReponse actif={confettis} />

      {/* En-tête avec compteurs */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-blue-100 pb-5 dark:border-blue-900/30">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900 sm:text-3xl dark:text-white">
            Boutique & Récompenses
          </h1>
          <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs font-medium text-slate-500 dark:text-slate-400">
            <span className="text-sm font-semibold text-blue-600 dark:text-blue-400">
              {data.gems} gemmes
            </span>
            <span>·</span>
            <span>
              {data.streakFreezes} / {STREAK_FREEZE_MAX} gel
              {data.streakFreezes > 1 ? "s" : ""} de série
            </span>
            <span>·</span>
            <span className="inline-flex items-center gap-1">
              <HeartIcon className="size-3.5 text-rose-500" />
              {data.hearts} / {HEARTS_MAX} cœurs
            </span>
            {boosterActif ? (
              <Badge
                className="inline-flex items-center gap-1 text-blue-600 dark:text-blue-400"
                tone="accent"
              >
                <ZapIcon className="size-3" />
                Double XP actif
              </Badge>
            ) : null}
            {bouclierActif ? (
              <Badge
                className="inline-flex items-center gap-1 text-sky-600 dark:text-sky-400"
                tone="accent"
              >
                <ShieldIcon className="size-3" />
                Bouclier actif
              </Badge>
            ) : null}
          </div>
        </div>

        <Button
          className="min-h-11 rounded-full bg-blue-600 px-5 text-xs font-medium text-white hover:bg-blue-500 sm:min-h-9"
          onClick={() =>
            toast.info(
              "Choisissez un ami dans votre liste d'amis pour lui offrir un cadeau !"
            )
          }
          size="sm"
          type="button"
          variant="solid"
        >
          <GiftIcon className="size-4" />
          <span>Offrir un cadeau</span>
        </Button>
      </div>

      {/* Filtres de catégories */}
      <div
        aria-label="Catégories de la boutique"
        className="flex flex-wrap items-center gap-2"
        role="tablist"
      >
        {FILTRES_BOUTIQUE.map((onglet) => {
          const compte = data.items.filter((article) =>
            correspondFiltre(article.kind, onglet.id)
          ).length;
          const actif = filtre === onglet.id;
          return (
            <button
              aria-selected={actif}
              className="chip min-h-11 cursor-pointer touch-manipulation gap-1.5 px-4 text-xs font-medium sm:min-h-0"
              data-active={actif ? "true" : "false"}
              key={onglet.id}
              onClick={() => setFiltre(onglet.id)}
              role="tab"
              type="button"
            >
              <span>{onglet.label}</span>
              <span className="text-[11px] opacity-75">({compte})</span>
            </button>
          );
        })}
      </div>

      <AnimatePresence>
        {message ? (
          <motion.div
            animate={{ opacity: 1, y: 0 }}
            className="rounded-2xl border border-blue-200 bg-blue-50/80 p-3 text-sm font-semibold text-blue-700 dark:border-blue-900 dark:bg-blue-950/50 dark:text-blue-300"
            exit={{ opacity: 0 }}
            initial={{ opacity: 0, y: 6 }}
          >
            {message}
          </motion.div>
        ) : null}
      </AnimatePresence>

      {/* Grille des articles de la boutique */}
      <div className="grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-3">
        {articlesVisibles.map((article) => {
          const possede =
            (article.kind === "frame" &&
              data.ownedFrames.includes(article.id)) ||
            (article.kind === "title" && ownedTitles.includes(article.id)) ||
            (article.kind === "badge" && ownedBadges.includes(article.id));
          const equipe =
            (article.kind === "frame" && data.equippedFrame === article.id) ||
            (article.kind === "title" && data.equippedTitle === article.id) ||
            (article.kind === "badge" && data.equippedBadge === article.id);
          const cadeauPris = article.kind === "daily" && data.dailyGiftClaimed;
          const bouclierPose =
            article.kind === "shield" && data.leagueShieldWeek === data.weekKey;
          const libelle = equipe
            ? "Équipé"
            : possede
              ? "Possédé"
              : cadeauPris
                ? "Récupéré"
                : bouclierPose
                  ? "Actif"
                  : article.kind === "daily"
                    ? "Récupérer"
                    : article.kind === "boost" || article.kind === "shield"
                      ? "Activer"
                      : enCours === article.id
                        ? "Achat…"
                        : "Acheter";

          return (
            <motion.div
              animate={
                secousse === article.id
                  ? { x: [0, -8, 8, -4, 0] }
                  : fete === article.id
                    ? { rotate: [0, -1.5, 1.5, 0], scale: [1, 1.04, 1] }
                    : { scale: 1, x: 0 }
              }
              className="surface-quizzly-card group flex flex-col justify-between p-6 transition-colors hover:border-blue-300/80 dark:hover:border-blue-800"
              key={article.id}
              transition={{ duration: secousse === article.id ? 0.35 : 0.45 }}
            >
              <div className="flex items-start gap-4">
                <div className="relative shrink-0">
                  <VignetteArticle id={article.id} />
                  <AnimatePresence>
                    {fete === article.id && (
                      <motion.span
                        animate={{ opacity: 1, y: -8 }}
                        className="absolute -top-2 right-0 rounded-full bg-blue-600 px-2.5 py-1 text-xs font-medium text-white shadow-xs"
                        exit={{ opacity: 0 }}
                        initial={{ opacity: 0, y: 8 }}
                      >
                        {article.kind === "daily" ? "+5" : `−${article.price}`}
                      </motion.span>
                    )}
                  </AnimatePresence>
                </div>

                <div className="flex min-w-0 flex-1 flex-col gap-1">
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="truncate text-base font-medium text-slate-900 dark:text-white">
                      {article.label}
                    </h2>
                    <Badge className="shrink-0 text-[10px]" tone="neutral">
                      {ETIQUETTE_KIND[article.kind]}
                    </Badge>
                  </div>
                  <p className="text-sm font-semibold text-blue-600 dark:text-blue-400">
                    {article.price === 0
                      ? "Gratuit"
                      : `${article.price} gemmes`}
                  </p>
                  <p className="mt-1 line-clamp-2 text-xs font-normal text-slate-500 dark:text-slate-400">
                    {article.description}
                  </p>
                </div>
              </div>

              {/* Boutons d'action */}
              <div className="mt-5 flex items-center gap-2 border-t border-slate-100 pt-4 dark:border-slate-800">
                <Button
                  className={cn(
                    "min-h-11 flex-1 touch-manipulation rounded-full px-4 text-center text-xs font-medium sm:min-h-9",
                    possede || cadeauPris || bouclierPose
                      ? "cursor-default bg-slate-100 text-slate-400 dark:bg-slate-800 dark:text-slate-500"
                      : "bg-blue-600 text-white hover:bg-blue-500"
                  )}
                  disabled={
                    possede ||
                    cadeauPris ||
                    bouclierPose ||
                    enCours === article.id
                  }
                  onClick={() => acheter(article)}
                  size="sm"
                  type="button"
                  variant={
                    possede || cadeauPris || bouclierPose ? "soft" : "solid"
                  }
                >
                  {enCours === article.id ? "Achat…" : libelle}
                </Button>

                {article.kind !== "daily" && (
                  <div className="flex flex-col items-end gap-0.5">
                    <Button
                      aria-describedby={`gift-unavailable-${article.id}`}
                      aria-label={`Offrir ${article.label} — envoi de cadeaux entre amis indisponible`}
                      className="min-h-11 cursor-not-allowed touch-manipulation rounded-full border border-slate-200 bg-slate-100/80 px-4 text-xs font-medium text-slate-500 sm:min-h-9 dark:border-slate-800 dark:bg-slate-800/60 dark:text-slate-400"
                      disabled
                      size="sm"
                      title="L'envoi de cadeaux entre amis est temporairement désactivé."
                      type="button"
                      variant="outline"
                    >
                      Offrir
                    </Button>
                    <span
                      className="text-[10px] text-slate-500 dark:text-slate-400"
                      id={`gift-unavailable-${article.id}`}
                    >
                      Cadeaux désactivés
                    </span>
                  </div>
                )}
              </div>
            </motion.div>
          );
        })}
      </div>
    </div>
  );
}
