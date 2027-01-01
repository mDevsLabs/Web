"use client";

import {
  ArrowLeft,
  ArrowRight,
  BellIcon as Bell,
  Check,
  Plus,
  ShieldAlert,
  Sparkles,
  X,
} from "@mdevs/icons";
import { AnimatePresence, motion } from "framer-motion";
import { useState } from "react";
import { toast } from "sonner";
import { MayAvatar } from "@/components/may/may-avatar";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import {
  DEFAULT_MAY_WRITE_CATEGORIES,
  MAY_WRITE_CATEGORIES,
  MAY_WRITE_CATEGORY_LABELS,
  type MayEmojiLevel,
  type MayProactivityLevel,
  type MayReactionsMode,
  type MayResponseLength,
  type MayTone,
  type MayWriteCategoriesConfig,
} from "@/lib/may/contracts";
import { cn } from "@/lib/utils";

const SUGGESTED_INTEREST_CATEGORIES: Array<{
  category: string;
  items: string[];
}> = [
  {
    category: "Tech & IA",
    items: [
      "Intelligence artificielle",
      "Développement logiciel",
      "Design produit",
      "Cybersécurité",
      "Hardware & gadgets",
    ],
  },
  {
    category: "Culture & Créativité",
    items: [
      "Cinéma & séries",
      "Musique",
      "Littérature",
      "Photographie",
      "Jeux vidéo",
    ],
  },
  {
    category: "Sciences & Découverte",
    items: ["Astronomie", "Sciences", "Environnement", "Histoire", "Voyages"],
  },
  {
    category: "Quotidien & Loisirs",
    items: [
      "Cuisine",
      "Sport & course",
      "Entrepreneuriat",
      "Productivité",
      "Architecture",
    ],
  },
];

const TONE_LABELS: Record<MayTone, string> = {
  calm: "Calme et posé",
  direct: "Direct et synthétique",
  playful: "Enjoué et complice",
  warm_natural: "Chaleureux et naturel",
};

const REACTIONS_LABELS: Record<MayReactionsMode, string> = {
  discreet: "discrètes",
  expressive: "expressives",
  off: "désactivées",
};

export function MayOnboarding({
  initialTimezone,
  onCompleted,
}: {
  initialTimezone: string;
  onCompleted: () => Promise<void> | void;
}) {
  const [step, setStep] = useState(1);
  const [direction, setDirection] = useState(1);
  const [interests, setInterests] = useState<string[]>([]);
  const [customInterest, setCustomInterest] = useState("");
  const [tone, setTone] = useState<MayTone>("warm_natural");
  const [emojiLevel, setEmojiLevel] = useState<MayEmojiLevel>("balanced");
  const [responseLength, setResponseLength] =
    useState<MayResponseLength>("balanced");
  const [proactivityLevel, setProactivityLevel] =
    useState<MayProactivityLevel>("balanced");
  const [mayReactionsMode, setMayReactionsMode] =
    useState<MayReactionsMode>("discreet");
  const [writeCategories, setWriteCategories] =
    useState<MayWriteCategoriesConfig>({ ...DEFAULT_MAY_WRITE_CATEGORIES });
  const [pushStatus, setPushStatus] = useState<
    "idle" | "granted" | "denied" | "unsupported"
  >("idle");
  const [submitting, setSubmitting] = useState(false);

  const detectedTimezone =
    typeof Intl === "undefined"
      ? initialTimezone
      : Intl.DateTimeFormat().resolvedOptions().timeZone || initialTimezone;

  const toggleInterest = (label: string) => {
    setInterests((prev) =>
      prev.includes(label) ? prev.filter((i) => i !== label) : [...prev, label]
    );
  };

  const addCustomInterest = () => {
    const clean = customInterest.trim();
    if (!clean) return;
    if (!interests.some((i) => i.toLowerCase() === clean.toLowerCase())) {
      setInterests((prev) => [...prev, clean.slice(0, 80)]);
    }
    setCustomInterest("");
  };

  const requestPush = async () => {
    if (typeof window === "undefined" || !("Notification" in window)) {
      setPushStatus("unsupported");
      return;
    }
    try {
      const perm = await Notification.requestPermission();
      setPushStatus(perm === "granted" ? "granted" : "denied");
    } catch {
      setPushStatus("denied");
    }
  };

  const handleFinish = async () => {
    if (interests.length === 0) {
      toast.error("Choisissez au moins un centre d'intérêt.");
      setDirection(-1);
      setStep(2);
      return;
    }
    setSubmitting(true);
    try {
      const res = await fetch("/api/may/onboarding", {
        body: JSON.stringify({
          emojiLevel,
          interests,
          mayReactionsMode,
          proactivityLevel,
          responseLength,
          timezone: detectedTimezone,
          tone,
          writeCategories,
        }),
        headers: { "Content-Type": "application/json" },
        method: "POST",
      });
      if (!res.ok) {
        const err = (await res.json().catch(() => ({}))) as {
          message?: string;
        };
        toast.error(err.message || "Impossible de démarrer May.");
        return;
      }
      await onCompleted();
    } catch {
      toast.error("Erreur réseau pendant la configuration de May.");
    } finally {
      setSubmitting(false);
    }
  };

  const totalSteps = 6;

  return (
    <div className="mx-auto flex min-h-[100dvh] w-full max-w-2xl flex-col justify-between px-4 py-8 sm:px-6">
      {/* Progression */}
      <div className="space-y-3">
        <div className="flex items-center justify-between text-xs text-muted-foreground">
          <span>Configuration de May</span>
          <span>
            Étape {step} / {totalSteps}
          </span>
        </div>
        <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
          <motion.div
            animate={{ width: `${(step / totalSteps) * 100}%` }}
            className="h-full rounded-full bg-foreground"
            initial={false}
            transition={{ duration: 0.32, ease: [0.22, 1, 0.36, 1] }}
          />
        </div>
      </div>

      {/* Contenu étape */}
      <div className="my-8 flex-1 overflow-x-hidden">
        <AnimatePresence custom={direction} initial={false} mode="wait">
          {step === 1 && (
            <motion.div
              animate={{ opacity: 1, x: 0 }}
              className="surface-card space-y-5 text-center"
              exit={{ opacity: 0, x: direction > 0 ? -24 : 24 }}
              initial={{ opacity: 0, x: direction > 0 ? 24 : -24 }}
              key="step-1"
              transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
            >
              <div className="flex justify-center">
                <MayAvatar
                  interactive
                  mood="coucou"
                  priority
                  state="breathing"
                  variant="onboarding"
                />
              </div>
              <div className="space-y-2">
                <h1 className="text-2xl font-semibold tracking-tight">
                  Faites connaissance avec May
                </h1>
                <p className="mx-auto max-w-lg text-sm leading-relaxed text-muted-foreground">
                  May est votre assistante personnelle et compagne
                  conversationnelle dans mAI. Elle vit dans un{" "}
                  <strong className="text-foreground">
                    fil unique et continu
                  </strong>
                  , synchronisé sur Web, Desktop et mobile.
                </p>
              </div>
              <div className="grid gap-3 text-left sm:grid-cols-3">
                <div className="surface-muted space-y-1 p-3">
                  <p className="text-xs font-medium">Briefing quotidien</p>
                  <p className="text-xs text-muted-foreground">
                    Dès la première ouverture du jour, vos actualités ciblées et
                    la revue utile de vos plugins.
                  </p>
                </div>
                <div className="surface-muted space-y-1 p-3">
                  <p className="text-xs font-medium">Mémoire partagée</p>
                  <p className="text-xs text-muted-foreground">
                    Visible, modifiable et supprimable à tout moment dans vos
                    paramètres, sans import de vos anciens chats.
                  </p>
                </div>
                <div className="surface-muted space-y-1 p-3">
                  <p className="text-xs font-medium">Proactivité maîtrisée</p>
                  <p className="text-xs text-muted-foreground">
                    Elle agit selon vos permissions et demande toujours votre
                    accord pour toute action sensible.
                  </p>
                </div>
              </div>
            </motion.div>
          )}

          {step === 2 && (
            <motion.div
              animate={{ opacity: 1, x: 0 }}
              className="surface-card space-y-5"
              exit={{ opacity: 0, x: direction > 0 ? -24 : 24 }}
              initial={{ opacity: 0, x: direction > 0 ? 24 : -24 }}
              key="step-2"
              transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
            >
              <div>
                <h2 className="text-xl font-semibold">
                  Quels sujets vous intéressent ?
                </h2>
                <p className="mt-1 text-sm text-muted-foreground">
                  Choisissez au moins un sujet pour personnaliser votre premier
                  briefing et vos veilles. Vous pourrez tout modifier plus tard.
                </p>
              </div>

              <div className="space-y-4">
                {SUGGESTED_INTEREST_CATEGORIES.map((group) => (
                  <div className="space-y-2" key={group.category}>
                    <p className="text-xs font-medium text-muted-foreground">
                      {group.category}
                    </p>
                    <div className="flex flex-wrap gap-2">
                      {group.items.map((item) => {
                        const active = interests.includes(item);
                        return (
                          <button
                            className="chip"
                            data-active={active}
                            key={item}
                            onClick={() => toggleInterest(item)}
                            type="button"
                          >
                            {active && <Check className="mr-1 size-3" />}
                            {item}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>

              <div className="space-y-2 pt-2">
                <label
                  className="text-xs font-medium text-muted-foreground"
                  htmlFor="may-custom-interest"
                >
                  Ajouter un sujet libre
                </label>
                <div className="flex gap-2">
                  <Input
                    className="flex-1"
                    id="may-custom-interest"
                    onChange={(e) => setCustomInterest(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        addCustomInterest();
                      }
                    }}
                    placeholder="Ex. : horlogerie, Rust, urbanisme…"
                    value={customInterest}
                  />
                  <Button
                    onClick={addCustomInterest}
                    type="button"
                    variant="outline"
                  >
                    <Plus className="mr-1 size-4" />
                    Ajouter
                  </Button>
                </div>
              </div>

              <AnimatePresence initial={false}>
                {interests.length > 0 && (
                  <motion.div
                    animate={{ opacity: 1, height: "auto" }}
                    className="flex flex-wrap gap-1.5 border-t border-border/60 pt-3"
                    exit={{ opacity: 0, height: 0 }}
                    initial={{ opacity: 0, height: 0 }}
                    transition={{ duration: 0.2 }}
                  >
                    {interests.map((item) => (
                      <motion.span
                        animate={{ opacity: 1, scale: 1 }}
                        className="inline-flex items-center gap-1 rounded-full bg-foreground px-2.5 py-1 text-xs text-background"
                        exit={{ opacity: 0, scale: 0.8 }}
                        initial={{ opacity: 0, scale: 0.8 }}
                        key={item}
                        layout
                        transition={{
                          damping: 22,
                          stiffness: 420,
                          type: "spring",
                        }}
                      >
                        {item}
                        <button
                          aria-label={`Retirer ${item}`}
                          className="cursor-pointer transition-opacity hover:opacity-80"
                          onClick={() => toggleInterest(item)}
                          type="button"
                        >
                          <X className="size-3" />
                        </button>
                      </motion.span>
                    ))}
                  </motion.div>
                )}
              </AnimatePresence>
            </motion.div>
          )}

          {step === 3 && (
            <motion.div
              animate={{ opacity: 1, x: 0 }}
              className="surface-card space-y-5"
              exit={{ opacity: 0, x: direction > 0 ? -24 : 24 }}
              initial={{ opacity: 0, x: direction > 0 ? 24 : -24 }}
              key="step-3"
              transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
            >
              <div>
                <h2 className="text-xl font-semibold">Style de May</h2>
                <p className="mt-1 text-sm text-muted-foreground">
                  Choisissez comment elle s&apos;adresse à vous. Tout reste
                  ajustable à tout moment.
                </p>
              </div>

              <div className="space-y-3">
                <p className="text-xs font-medium text-muted-foreground">Ton</p>
                <div className="grid gap-2 sm:grid-cols-2">
                  {(
                    [
                      [
                        "warm_natural",
                        "Chaleureux et naturel",
                        "Direct, humain, jamais corporate",
                      ],
                      [
                        "direct",
                        "Direct et synthétique",
                        "Droit au but, clair et efficace",
                      ],
                      ["calm", "Calme et posé", "Doux, structuré et rassurant"],
                      [
                        "playful",
                        "Enjoué et complice",
                        "Vif, avec une touche d'humour léger",
                      ],
                    ] as const
                  ).map(([value, title, desc]) => (
                    <motion.button
                      className={cn(
                        "cursor-pointer rounded-xl border p-3 text-left transition-colors",
                        tone === value
                          ? "border-foreground bg-muted/60 shadow-2xs"
                          : "border-border/60 hover:bg-muted/30"
                      )}
                      key={value}
                      onClick={() => setTone(value)}
                      type="button"
                      whileTap={{ scale: 0.985 }}
                    >
                      <p className="text-sm font-medium">{title}</p>
                      <p className="text-xs text-muted-foreground">{desc}</p>
                    </motion.button>
                  ))}
                </div>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-2">
                  <p className="text-xs font-medium text-muted-foreground">
                    Emojis dans ses réponses
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {(
                      [
                        ["none", "Aucun"],
                        ["subtle", "Discrets"],
                        ["balanced", "Équilibrés"],
                        ["expressive", "Expressifs"],
                      ] as const
                    ).map(([val, label]) => (
                      <button
                        className="chip"
                        data-active={emojiLevel === val}
                        key={val}
                        onClick={() => setEmojiLevel(val)}
                        type="button"
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="space-y-2">
                  <p className="text-xs font-medium text-muted-foreground">
                    Longueur des réponses
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {(
                      [
                        ["concise", "Courtes"],
                        ["balanced", "Équilibrées"],
                        ["detailed", "Détaillées"],
                      ] as const
                    ).map(([val, label]) => (
                      <button
                        className="chip"
                        data-active={responseLength === val}
                        key={val}
                        onClick={() => setResponseLength(val)}
                        type="button"
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="space-y-2">
                  <p className="text-xs font-medium text-muted-foreground">
                    Proactivité dans le fil
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {(
                      [
                        ["low", "Sobre"],
                        ["balanced", "Équilibrée"],
                        ["high", "Initiative"],
                      ] as const
                    ).map(([val, label]) => (
                      <button
                        className="chip"
                        data-active={proactivityLevel === val}
                        key={val}
                        onClick={() => setProactivityLevel(val)}
                        type="button"
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="space-y-2">
                  <p className="text-xs font-medium text-muted-foreground">
                    Réactions emoji de May
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {(
                      [
                        ["off", "Désactivées"],
                        ["discreet", "Discrètes"],
                        ["expressive", "Expressives"],
                      ] as const
                    ).map(([val, label]) => (
                      <button
                        className="chip"
                        data-active={mayReactionsMode === val}
                        key={val}
                        onClick={() => setMayReactionsMode(val)}
                        type="button"
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            </motion.div>
          )}

          {step === 4 && (
            <motion.div
              animate={{ opacity: 1, x: 0 }}
              className="surface-card space-y-5"
              exit={{ opacity: 0, x: direction > 0 ? -24 : 24 }}
              initial={{ opacity: 0, x: direction > 0 ? 24 : -24 }}
              key="step-4"
              transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
            >
              <div>
                <h2 className="text-xl font-semibold">
                  Permissions d&apos;écriture
                </h2>
                <p className="mt-1 text-sm text-muted-foreground">
                  Les écritures non destructives sont activées par défaut par
                  catégorie et désactivables en un clic.
                </p>
              </div>

              <div className="space-y-2.5">
                {MAY_WRITE_CATEGORIES.map((cat) => {
                  const meta = MAY_WRITE_CATEGORY_LABELS[cat];
                  const enabled = writeCategories[cat];
                  return (
                    <label
                      className="flex cursor-pointer items-start justify-between gap-4 rounded-xl border border-border/60 p-3 hover:bg-muted/30"
                      key={cat}
                    >
                      <div>
                        <p className="text-sm font-medium">{meta.label}</p>
                        <p className="text-xs text-muted-foreground">
                          {meta.description}
                        </p>
                      </div>
                      <Checkbox
                        checked={enabled}
                        className="mt-1 shrink-0"
                        onCheckedChange={(checked) =>
                          setWriteCategories((prev) => ({
                            ...prev,
                            [cat]: Boolean(checked),
                          }))
                        }
                      />
                    </label>
                  );
                })}
              </div>

              <div className="surface-muted flex items-start gap-2.5 p-3 text-xs text-muted-foreground">
                <ShieldAlert className="mt-0.5 size-4 shrink-0 text-warning" />
                <p>
                  <strong className="text-foreground">
                    Jamais automatiques :
                  </strong>{" "}
                  suppression, paiement, envoi externe, changement de
                  permissions ou changement de sécurité exigeront toujours votre
                  approbation explicite, même si la catégorie est activée.
                </p>
              </div>
            </motion.div>
          )}

          {step === 5 && (
            <motion.div
              animate={{ opacity: 1, x: 0 }}
              className="surface-card space-y-5"
              exit={{ opacity: 0, x: direction > 0 ? -24 : 24 }}
              initial={{ opacity: 0, x: direction > 0 ? 24 : -24 }}
              key="step-5"
              transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
            >
              <div className="flex items-start gap-3">
                <div className="flex size-10 shrink-0 items-center justify-center rounded-xl border border-border/60 bg-muted/50">
                  <Bell className="size-5" />
                </div>
                <div>
                  <h2 className="text-xl font-semibold">
                    Notifications urgentes uniquement
                  </h2>
                  <p className="mt-1 text-sm text-muted-foreground">
                    May ne vous dérange jamais pour les briefings ordinaires,
                    les tâches courantes ou les réactions emoji. Elle envoie un
                    push uniquement pour une approbation urgente, une alerte
                    sécurité plugin, ou un rattrapage après plusieurs jours
                    d&apos;absence.
                  </p>
                </div>
              </div>

              <div className="surface-muted space-y-3 p-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <span className="text-sm font-medium">
                    Autoriser les notifications push
                  </span>
                  <Button
                    disabled={pushStatus === "granted"}
                    onClick={requestPush}
                    size="sm"
                    type="button"
                    variant={pushStatus === "granted" ? "secondary" : "default"}
                  >
                    {pushStatus === "granted"
                      ? "Notifications autorisées"
                      : "Activer les alertes urgentes"}
                  </Button>
                </div>
                {pushStatus === "denied" && (
                  <p className="text-xs text-muted-foreground">
                    Refus enregistré sans blocage : vous pourrez toujours
                    activer ou révoquer vos appareils dans les paramètres May.
                  </p>
                )}
                {pushStatus === "unsupported" && (
                  <p className="text-xs text-muted-foreground">
                    Ce navigateur ne prend pas en charge les notifications push.
                    Les alertes apparaîtront dans la cloche mAI.
                  </p>
                )}
              </div>
            </motion.div>
          )}

          {step === 6 && (
            <motion.div
              animate={{ opacity: 1, x: 0 }}
              className="surface-card space-y-5"
              exit={{ opacity: 0, x: direction > 0 ? -24 : 24 }}
              initial={{ opacity: 0, x: direction > 0 ? 24 : -24 }}
              key="step-6"
              transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
            >
              <div className="flex items-center gap-3">
                <MayAvatar mood="contente" state="breathing" variant="header" />
                <div>
                  <h2 className="text-xl font-semibold">Tout est prêt</h2>
                  <p className="text-sm text-muted-foreground">
                    Voici le résumé de vos choix avant de rencontrer May.
                  </p>
                </div>
              </div>

              <dl className="divide-y divide-border/60 text-sm">
                <div className="flex justify-between gap-4 py-2.5">
                  <dt className="text-muted-foreground">
                    Centres d&apos;intérêt
                  </dt>
                  <dd className="text-right font-medium">
                    {interests.join(", ")}
                  </dd>
                </div>
                <div className="flex justify-between gap-4 py-2.5">
                  <dt className="text-muted-foreground">
                    Style &amp; réactions
                  </dt>
                  <dd className="text-right font-medium">
                    {TONE_LABELS[tone]} · réactions{" "}
                    {REACTIONS_LABELS[mayReactionsMode]}
                  </dd>
                </div>
                <div className="flex justify-between gap-4 py-2.5">
                  <dt className="text-muted-foreground">Fuseau horaire</dt>
                  <dd className="text-right font-medium">{detectedTimezone}</dd>
                </div>
                <div className="flex justify-between gap-4 py-2.5">
                  <dt className="text-muted-foreground">
                    Catégories d&apos;écriture actives
                  </dt>
                  <dd className="text-right font-medium">
                    {
                      MAY_WRITE_CATEGORIES.filter((c) => writeCategories[c])
                        .length
                    }{" "}
                    / {MAY_WRITE_CATEGORIES.length}
                  </dd>
                </div>
              </dl>

              <div className="surface-muted flex items-center gap-2 p-3 text-xs text-muted-foreground">
                <Sparkles className="size-4 shrink-0" />
                <span>
                  En continuant, votre fil unique May est créé et votre premier
                  briefing démarre immédiatement en streaming.
                </span>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {/* Navigation bas */}
      <div className="flex items-center justify-between border-t border-border/60 pt-4">
        <Button
          disabled={step === 1 || submitting}
          onClick={() => {
            setDirection(-1);
            setStep((s) => Math.max(1, s - 1));
          }}
          type="button"
          variant="ghost"
        >
          <ArrowLeft className="mr-1.5 size-4" />
          Retour
        </Button>

        {step < totalSteps ? (
          <Button
            disabled={step === 2 && interests.length === 0}
            onClick={() => {
              setDirection(1);
              setStep((s) => Math.min(totalSteps, s + 1));
            }}
            type="button"
          >
            Continuer
            <ArrowRight className="ml-1.5 size-4" />
          </Button>
        ) : (
          <Button disabled={submitting} onClick={handleFinish} type="button">
            {submitting ? "Préparation…" : "Rencontrer May"}
          </Button>
        )}
      </div>
    </div>
  );
}
