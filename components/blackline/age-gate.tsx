"use client";

/**
 * ============================================================================
 * ACCUEIL DE BLACKLINE — PRÉSENTATION, ÉNERGIE ET CONFIRMATION D'ÂGE
 * ============================================================================
 *
 * POURQUOI CET ÉCRAN
 *
 * L'entrée dans le jeu n'était qu'une modale de confirmation d'âge posée sur
 * un fond vide : rien ne disait ce qu'on allait lancer, ni ce que cela allait
 * coûter à la machine. L'accueil réunit donc trois choses, dans cet ordre de
 * lecture :
 *
 *   1. CE QUE C'EST — le jeu, ses chiffres, ses trois promesses (solo, local,
 *      réglages partagés par le compte) ;
 *   2. CE QUE ÇA CONSOMME — le profil énergétique de l'appareil et la
 *      dérogation de session éventuelle, dite en clair ;
 *   3. CE QUE ÇA DEMANDE — la confirmation d'âge, qui reste la dernière
 *      action avant le montage du moteur.
 *
 * LA RÈGLE DE L'ÂGE A CHANGÉ ICI, ET NULLE PART AILLEURS
 *
 * La confirmation est demandée à CHAQUE entrée par défaut. L'utilisateur peut
 * cocher « Ne plus demander sur cet appareil » (décoché) : l'hôte retient alors
 * l'accord dans le `localStorage` du navigateur, jamais en base ni sur le
 * compte. Le composant, lui, reste PUR : il ne lit ni n'écrit le stockage, il
 * rend une décision et l'hôte l'applique.
 *
 * L'ÉCRAN EST UN DIALOGUE
 *
 * Il porte `role="dialog"` et `aria-modal`, le focus entre sur la
 * confirmation, et `Échap` ne le ferme pas : c'est une condition d'accès, pas
 * une fenêtre à refermer. Le refus n'est pas une impasse — il laisse place à
 * un message et un retour vers mAI.
 */

import {
  CpuIcon,
  CrosshairIcon,
  HardDriveIcon,
  MoonStarIcon,
  ShieldAlertIcon,
  TrophyIcon,
  UsersIcon,
  ZapIcon,
} from "@mdevs/icons";
import Image from "next/image";
import { useEffect, useRef, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  type DevicePowerProfile,
  formatPowerLabel,
  type SessionDerogation,
} from "@/lib/blackline/power";

export type AgeGateResult = "accepted" | "refused";

/** Décision rendue par l'écran : la réponse, et l'intention de la retenir. */
export type AgeGateDecision = {
  remember: boolean;
  result: AgeGateResult;
};

type BlacklineAgeGateProps = {
  onDecide: (decision: AgeGateDecision) => void;
  /** Profil énergétique lu par l'hôte, s'il a pu être obtenu. */
  power?: DevicePowerProfile | null;
  /** Dérogation de session décidée par l'hôte (jamais écrite en base). */
  derogation?: SessionDerogation | null;
};

/** Les trois promesses du jeu, affichées telles quelles. */
const PROMESSES = [
  {
    icon: UsersIcon,
    text: "Monde ouvert Blackowl et 4 modes d’escouade en arènes tactiques.",
    title: "Deux expériences",
  },
  {
    icon: TrophyIcon,
    text: "XP, armes et carrière restent sur cet appareil, avec export et import.",
    title: "Progression locale",
  },
  {
    icon: HardDriveIcon,
    text: "Vos réglages suivent votre compte mAI ; la progression, elle, reste ici.",
    title: "Réglages partagés",
  },
] as const;

/** Chiffres de présentation des deux expériences. */
const CHIFFRES = [
  { label: "Quartiers", value: "10" },
  { label: "Arènes", value: "4" },
  { label: "Modes", value: "4 + BW" },
  { label: "Armes", value: "12" },
] as const;

export function BlacklineAgeGate({
  onDecide,
  power = null,
  derogation = null,
}: BlacklineAgeGateProps) {
  const [refuse, setRefuse] = useState(false);
  // Décoché par défaut : personne ne renonce à la question sans le dire.
  const [remember, setRemember] = useState(false);
  const confirmerRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    // Le focus entre dans l'écran : la confirmation est la seule action qui
    // mène au jeu, et le clavier ne doit pas rester sur le document hôte.
    confirmerRef.current?.focus();
  }, []);

  return (
    <div
      aria-labelledby="blackline-age-titre"
      aria-modal="true"
      className="absolute inset-0 z-50 overflow-y-auto bg-zinc-950/95 text-white p-0 pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)]"
      onKeyDown={(event) => {
        // `Échap` ne ferme pas : la question doit recevoir une réponse.
        if (event.key === "Escape") {
          event.preventDefault();
        }
      }}
      role="dialog"
    >
      <div className="mx-auto flex min-h-full w-full max-w-4xl flex-col gap-4 p-4 sm:gap-6 sm:p-8">
        {/* En-tête : le mot-symbole et la classification. */}
        <header className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-4">
          <div>
            <p className="font-mono text-[10px] uppercase tracking-[0.4em] text-zinc-400">
              mAI · Opération Horizon
            </p>
            <h1 className="mt-1 font-black text-3xl tracking-tight text-white sm:text-4xl">
              BLACKLINE
            </h1>
          </div>
          <Badge className="gap-1.5 border-warning/40 bg-warning/10 text-warning px-3 py-1 text-[11px] font-bold uppercase tracking-wider">
            <ShieldAlertIcon className="size-3.5" />
            PEGI 16
          </Badge>
        </header>

        {/* Héros : la promesse du jeu en une phrase. */}
        <section className="grid gap-4 lg:grid-cols-[1.4fr_1fr]">
          <div className="surface-card flex flex-col gap-3 border-white/10 bg-zinc-900/70 p-4 sm:p-5">
            <p className="text-2xl font-black leading-tight text-white sm:text-3xl">
              CHAQUE ANGLE <span className="text-zinc-300">COMPTE.</span>
            </p>
            <p className="max-w-prose text-sm leading-relaxed text-zinc-300">
              Explorez librement la métropole de Blackowl dans{" "}
              <strong className="text-white">BlackWorld</strong> ou commandez
              votre escouade dans les 4 modes de{" "}
              <strong className="text-white">BlackLine Classique</strong> —
              directement dans cet onglet.
            </p>
            <dl className="mt-1 grid grid-cols-2 gap-2 sm:grid-cols-4">
              {CHIFFRES.map((chiffre) => (
                <div
                  className="rounded-xl border border-white/10 bg-black/40 px-3 py-2"
                  key={chiffre.label}
                >
                  <dt className="font-mono text-[10px] uppercase tracking-wider text-zinc-400">
                    {chiffre.label}
                  </dt>
                  <dd className="font-black text-xl text-white">
                    {chiffre.value}
                  </dd>
                </div>
              ))}
            </dl>
          </div>

          {/* Énergie : ce que le jeu va demander à la machine. */}
          <div className="surface-card flex flex-col gap-2 border-white/10 bg-zinc-900/70 p-4 sm:p-5">
            <div className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-wider text-white">
              <ZapIcon className="size-3.5" />
              Énergie &amp; ressources
            </div>
            <p className="flex items-center gap-2 text-sm text-zinc-100">
              <CpuIcon className="size-3.5 text-zinc-400" />
              {power ? formatPowerLabel(power) : "Alimentation inconnue"}
            </p>
            <p className="text-xs leading-relaxed text-zinc-400">
              {derogation?.reason ??
                "Aucune dérogation : les réglages de votre compte s'appliquent tels quels."}
            </p>
            <div className="mt-1 flex items-start gap-2 rounded-xl border border-white/10 bg-black/40 p-2.5">
              <MoonStarIcon className="mt-0.5 size-3.5 shrink-0 text-zinc-200" />
              <p className="text-[11px] leading-relaxed text-zinc-300">
                Pendant la partie, <strong>mAI se met en veille</strong> :
                animations coupées, notifications et rafraîchissements
                suspendus, temps réel arrêté. C&apos;est ce qui laisse le GPU au
                jeu.
              </p>
            </div>
          </div>
        </section>

        {/* Les trois promesses, en clair. */}
        <section className="grid gap-2 sm:grid-cols-3">
          {PROMESSES.map((promesse) => (
            <div
              className="rounded-xl border border-white/10 bg-zinc-900/60 p-3"
              key={promesse.title}
            >
              <p className="flex items-center gap-1.5 text-xs font-bold text-white">
                <promesse.icon className="size-3.5 text-zinc-300" />
                {promesse.title}
              </p>
              <p className="mt-1 text-[11px] leading-relaxed text-zinc-400">
                {promesse.text}
              </p>
            </div>
          ))}
        </section>

        {/* Confirmation d'âge — la dernière question avant le moteur. */}
        <section className="surface-card flex flex-col gap-4 border-white/10 bg-zinc-900/70 p-4 sm:p-5">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-start">
            <Image
              alt="Classification PEGI 16"
              className="h-auto w-24 shrink-0 rounded-lg ring-1 ring-white/20"
              height={610}
              src="/images/blackline/pegi-16.jpg"
              width={500}
            />
            <div className="flex flex-col gap-2">
              <h2
                className="flex items-center gap-2 text-base font-bold text-white"
                id="blackline-age-titre"
              >
                <ShieldAlertIcon className="size-4 text-warning" />
                Un jeu de combat, classé 16+
              </h2>
              <p className="text-sm text-zinc-300">
                Le jeu représente des armes à feu, des affrontements et des
                éliminations. Il s&apos;adresse aux personnes de{" "}
                <strong className="text-white">16 ans ou plus</strong>. Par
                défaut, cette confirmation vous est redemandée à chaque
                lancement.
              </p>
            </div>
          </div>

          {refuse ? (
            <div className="flex flex-col gap-3 rounded-xl border border-white/10 bg-black/40 p-3">
              <p className="text-sm text-zinc-100">
                Blackline n&apos;est pas accessible aux moins de 16 ans. Vous
                pouvez continuer à utiliser mAI normalement.
              </p>
              <Button
                asChild
                className="w-fit border-white/25 bg-white/5 text-white hover:bg-white/15"
                variant="outline"
              >
                <a href="/">Retour à mAI</a>
              </Button>
            </div>
          ) : (
            <div className="flex flex-col gap-3">
              <label className="flex w-fit cursor-pointer items-start gap-2.5 rounded-xl border border-white/10 bg-black/40 px-3 py-2.5">
                <Checkbox
                  checked={remember}
                  className="mt-0.5 border-white/40 data-[state=checked]:bg-white data-[state=checked]:text-black"
                  id="blackline-age-remember"
                  onCheckedChange={(checked) => setRemember(checked === true)}
                />
                <span className="flex flex-col gap-0.5">
                  <span className="text-xs font-semibold text-white">
                    Ne plus demander sur cet appareil
                  </span>
                  <span className="text-[11px] leading-relaxed text-zinc-400">
                    L&apos;accord reste sur ce navigateur, jamais sur votre
                    compte. Il se révoque dans les paramètres de Blackline.
                  </span>
                </span>
              </label>

              <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
                <Button
                  className="gap-2 bg-white text-zinc-950 hover:bg-zinc-200"
                  onClick={() => onDecide({ remember, result: "accepted" })}
                  ref={confirmerRef}
                  type="button"
                >
                  <CrosshairIcon className="size-4" />
                  J&apos;ai 16 ans ou plus — lancer le jeu
                </Button>
                <Button
                  className="border-white/25 bg-white/5 text-white hover:bg-white/15 sm:ml-auto"
                  onClick={() => setRefuse(true)}
                  type="button"
                  variant="outline"
                >
                  J&apos;ai moins de 16 ans
                </Button>
              </div>
            </div>
          )}
        </section>

        <p className="text-center text-[10px] uppercase tracking-wider text-zinc-500">
          Le jeu ne consomme aucun token IA · Progression stockée sur cet
          appareil
        </p>
      </div>
    </div>
  );
}
