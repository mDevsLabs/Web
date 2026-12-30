"use client";

import { GiftIcon, HeartIcon, ShieldIcon, ZapIcon } from "@mdevs/icons";
import { Badge, Button, Dialog, Input, Spinner } from "@mdevs/ui/primitives";
import { AnimatePresence, motion } from "framer-motion";
import { useEffect, useState } from "react";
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
  const [articleAOffrir, setArticleAOffrir] = useState<ShopItem | null>(null);
  const [amiSelectionne, setAmiSelectionne] = useState("");
  const [messageCadeau, setMessageCadeau] = useState("");
  const [envoiCadeau, setEnvoiCadeau] = useState(false);
  const [nowMs, setNowMs] = useState<number | null>(null);

  useEffect(() => {
    setNowMs(Date.now());
  }, []);
  const { data: socialData } = useSWR<{
    friends: Array<{ displayName: string; userId: string; username: string }>;
  }>("/api/quizzly/amis", fetcher);

  async function offrir() {
    if (!articleAOffrir || !amiSelectionne) return;
    setEnvoiCadeau(true);
    try {
      const res = await fetch("/api/quizzly/boutique/offrir", {
        body: JSON.stringify({
          itemId: articleAOffrir.id,
          message: messageCadeau.trim() || undefined,
          toUserId: amiSelectionne,
        }),
        headers: { "Content-Type": "application/json" },
        method: "POST",
      });
      const body = (await res.json().catch(() => null)) as {
        message?: string;
      } | null;
      if (!res.ok) {
        toast.error(body?.message || "Impossible d'envoyer ce cadeau.");
        return;
      }
      toast.success(`${articleAOffrir.label} offert avec succès !`);
      setArticleAOffrir(null);
      setMessageCadeau("");
      await Promise.all([mutate(), resume.mutate()]);
    } finally {
      setEnvoiCadeau(false);
    }
  }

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
      <div className="flex h-64 items-center justify-center p-8 text-sm text-muted-foreground">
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
    nowMs !== null &&
    data.xpBoostUntil !== null &&
    Date.parse(data.xpBoostUntil) > nowMs;
  const bouclierActif = data.leagueShieldWeek === data.weekKey;

  return (
    <div className="mx-auto flex max-w-7xl flex-col gap-6 p-4 sm:p-6 lg:p-8">
      <ConfettisBonneReponse actif={confettis} />
      <Dialog
        closeLabel="Fermer"
        onOpenChange={(open) => {
          if (!open) setArticleAOffrir(null);
        }}
        open={Boolean(articleAOffrir)}
        title={
          articleAOffrir
            ? `Offrir : ${articleAOffrir.label} (${articleAOffrir.price} gemmes)`
            : "Offrir un cadeau"
        }
      >
        <div className="flex flex-col gap-3 pt-2">
          {(socialData?.friends.length ?? 0) === 0 ? (
            <p className="text-xs text-muted-foreground">
              Ajoutez d&apos;abord un ami dans l&apos;onglet Amis pour lui
              offrir des articles.
            </p>
          ) : (
            <>
              <select
                className="field-input text-xs"
                onChange={(e) => setAmiSelectionne(e.target.value)}
                value={amiSelectionne}
              >
                <option value="">Choisir un ami…</option>
                {socialData?.friends.map((f) => (
                  <option key={f.userId} value={f.userId}>
                    {f.displayName} {f.username ? `(@${f.username})` : ""}
                  </option>
                ))}
              </select>
              <Input
                onChange={(e) => setMessageCadeau(e.target.value)}
                placeholder="Petit mot d'encouragement (optionnel)"
                value={messageCadeau}
              />
              <Button
                disabled={envoiCadeau || !amiSelectionne}
                onClick={() => void offrir()}
                type="button"
              >
                <GiftIcon className="size-4" />
                <span>{envoiCadeau ? "Envoi…" : "Confirmer le cadeau"}</span>
              </Button>
            </>
          )}
        </div>
      </Dialog>

      {/* En-tête avec compteurs */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-border pb-5">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-foreground sm:text-3xl">
            Boutique & Récompenses
          </h1>
          <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs font-medium text-muted-foreground">
            <span className="text-sm font-semibold text-q-gem">
              {data.gems} gemmes
            </span>
            <span>·</span>
            <span>
              {data.streakFreezes} / {STREAK_FREEZE_MAX} gel
              {data.streakFreezes > 1 ? "s" : ""} de série
            </span>
            <span>·</span>
            <span className="inline-flex items-center gap-1">
              <HeartIcon className="size-3.5 text-q-heart" />
              {data.hearts} / {HEARTS_MAX} cœurs
            </span>
            {boosterActif ? (
              <Badge
                className="inline-flex items-center gap-1 text-q-level"
                tone="accent"
              >
                <ZapIcon className="size-3" />
                Double XP actif
              </Badge>
            ) : null}
            {bouclierActif ? (
              <Badge
                className="inline-flex items-center gap-1 text-info"
                tone="accent"
              >
                <ShieldIcon className="size-3" />
                Bouclier actif
              </Badge>
            ) : null}
          </div>
        </div>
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
            className="rounded-2xl border border-q-level/30 bg-q-level/10 p-3 text-sm font-semibold text-q-level"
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
              className="surface-quizzly-card group flex flex-col justify-between p-6 transition-colors hover:border-q-level/40"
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
                        className="absolute -top-2 right-0 rounded-full bg-q-level px-2.5 py-1 text-xs font-medium text-q-on shadow-xs"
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
                    <h2 className="truncate text-base font-medium text-foreground">
                      {article.label}
                    </h2>
                    <Badge className="shrink-0 text-[10px]" tone="neutral">
                      {ETIQUETTE_KIND[article.kind]}
                    </Badge>
                  </div>
                  <p className="text-sm font-semibold text-q-gem">
                    {article.price === 0
                      ? "Gratuit"
                      : `${article.price} gemmes`}
                  </p>
                  <p className="mt-1 line-clamp-2 text-xs font-normal text-muted-foreground">
                    {article.description}
                  </p>
                </div>
              </div>

              {/* Boutons d'action */}
              <div className="mt-5 flex items-center gap-2 border-t border-border pt-4">
                <Button
                  className={cn(
                    "min-h-11 flex-1 touch-manipulation rounded-full px-4 text-center text-xs font-medium sm:min-h-9",
                    possede || cadeauPris || bouclierPose
                      ? "cursor-default bg-muted text-muted-foreground"
                      : "bg-q-level text-q-on hover:opacity-90"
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
                {article.price > 0 && article.kind !== "daily" && (
                  <Button
                    aria-label={`Offrir ${article.label} à un ami`}
                    onClick={() => {
                      setAmiSelectionne("");
                      setArticleAOffrir(article);
                    }}
                    size="sm"
                    title="Offrir à un ami"
                    type="button"
                    variant="soft"
                  >
                    <GiftIcon className="size-4" />
                    <span className="hidden sm:inline">Offrir</span>
                  </Button>
                )}
              </div>
            </motion.div>
          );
        })}
      </div>
    </div>
  );
}
