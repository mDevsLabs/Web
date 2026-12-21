"use client";

import { motion } from "framer-motion";
import Link from "next/link";
import { Shimmer } from "@/components/ai-elements/shimmer";
import { MayAvatar } from "@/components/may/may-avatar";
import { Button } from "@/components/ui/button";
import { MAI_UPGRADE_URL } from "@/lib/constants";

/**
 * Écrans d'attente, de connexion, de paywall et d'indisponibilité affichés
 * avant l'ouverture effective du fil May.
 */

export function MayShellLoadingState() {
  return (
    <div className="flex h-[100dvh] w-full flex-col items-center justify-center gap-4 bg-background px-4">
      <motion.div
        animate={{ opacity: 1, scale: 1 }}
        className="flex flex-col items-center gap-3"
        initial={{ opacity: 0, scale: 0.94 }}
        transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
      >
        <MayAvatar
          mood="coucou"
          priority
          state="breathing"
          variant="onboarding"
        />
        <Shimmer as="p" className="text-xs font-medium" duration={1.4}>
          Ouverture de May…
        </Shimmer>
      </motion.div>
    </div>
  );
}

export function MayShellAuthError() {
  return (
    <div className="flex h-[100dvh] w-full flex-col items-center justify-center bg-background px-4 text-center">
      <motion.div
        animate={{ opacity: 1, y: 0 }}
        className="flex flex-col items-center gap-4"
        initial={{ opacity: 0, y: 10 }}
        transition={{ duration: 0.3, ease: [0.22, 1, 0.36, 1] }}
      >
        <MayAvatar
          interactive
          mood="coucou"
          state="breathing"
          variant="onboarding"
        />
        <h1 className="text-xl font-semibold">
          Connectez-vous pour retrouver May
        </h1>
        <Button asChild>
          <Link href="/login">Se connecter</Link>
        </Button>
      </motion.div>
    </div>
  );
}

export function MayShellFreePaywall() {
  return (
    <div className="flex min-h-[100dvh] w-full flex-col items-center justify-center bg-background px-4 py-12">
      <motion.div
        animate={{ opacity: 1, scale: 1, y: 0 }}
        className="surface-card max-w-lg space-y-5 text-center"
        initial={{ opacity: 0, scale: 0.98, y: 12 }}
        transition={{ duration: 0.32, ease: [0.22, 1, 0.36, 1] }}
      >
        <div className="flex justify-center">
          <MayAvatar
            interactive
            mood="coucou"
            priority
            state="breathing"
            variant="hero"
          />
        </div>
        <div className="space-y-2">
          <h1 className="text-2xl font-bold tracking-tight">Rencontrez May</h1>
          <p className="text-sm leading-relaxed text-muted-foreground">
            Votre assistante personnelle et compagne conversationnelle dans un
            fil unique infini : briefing quotidien à la première ouverture,
            revue de vos plugins, mémoire partagée, tâches en arrière-plan et
            réactions emoji.
          </p>
        </div>
        <p className="surface-muted text-xs text-muted-foreground">
          May est incluse à l&apos;identique dans les forfaits{" "}
          <strong className="text-foreground">Plus, Pro et Max</strong> (seul le
          quota global diffère).
        </p>
        <div className="flex flex-wrap justify-center gap-2">
          <Button asChild variant="outline">
            <Link href="/">Retour à Chat</Link>
          </Button>
          <Button asChild>
            <Link href={MAI_UPGRADE_URL}>Découvrir les forfaits</Link>
          </Button>
        </div>
      </motion.div>
    </div>
  );
}

export function MayShellUnavailableError({
  isFlag,
  onRetry,
}: {
  isFlag: boolean;
  onRetry: () => void;
}) {
  return (
    <div className="flex h-[100dvh] w-full flex-col items-center justify-center bg-background px-4 text-center">
      <motion.div
        animate={{ opacity: 1, y: 0 }}
        className="flex flex-col items-center gap-4"
        initial={{ opacity: 0, y: 10 }}
        transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
      >
        <MayAvatar state="breathing" variant="onboarding" />
        <h1 className="text-lg font-semibold">
          {isFlag
            ? "May arrive bientôt sur votre compte"
            : "Impossible d'ouvrir May pour le moment"}
        </h1>
        <p className="max-w-md text-sm text-muted-foreground">
          {isFlag
            ? "May est actuellement en phase d'accès progressif avant son ouverture générale."
            : "Une erreur temporaire est survenue. Réessayez dans quelques instants."}
        </p>
        <div className="flex gap-2">
          <Button asChild variant="outline">
            <Link href="/">Retour à Chat</Link>
          </Button>
          {isFlag ? null : (
            <Button onClick={onRetry} type="button">
              Réessayer
            </Button>
          )}
        </div>
      </motion.div>
    </div>
  );
}
