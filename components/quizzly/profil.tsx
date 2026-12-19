"use client";

import { Button, Input } from "@mdevs/ui";
import Link from "next/link";
import { useState } from "react";
import { CartePartageDialog } from "@/components/quizzly/carte-partage-dialog";
import { IconeClasse, IconeLigue, nomLigue } from "@/components/quizzly/icones";
import { BarreNiveau } from "@/components/quizzly/niveau";
import { RgpdQuizzlySection } from "@/components/quizzly/rgpd-section";
import { useResumeQuizzly } from "@/components/quizzly/shell";
import { StatistiquesQuizzly } from "@/components/quizzly/statistiques";
import { SuccesQuizzly } from "@/components/quizzly/succes";
import { InsigneQuizzly } from "@/components/quizzly/vignettes";
import { estLigue } from "@/lib/quizzly/leagues";
import { libelleAnnee, type SchoolYear } from "@/lib/quizzly/program";
import { classeCadre, libelleArticle } from "@/lib/quizzly/shop";
import { cn } from "@/lib/utils";

type OngletProfil = "profil" | "statistiques" | "succes";

const ONGLETS: { id: OngletProfil; label: string }[] = [
  { id: "profil", label: "Profil" },
  { id: "statistiques", label: "Statistiques" },
  { id: "succes", label: "Succès" },
];

export function ProfilQuizzly() {
  const { data, error, isLoading, mutate } = useResumeQuizzly();
  const [onglet, setOnglet] = useState<OngletProfil>("profil");
  const [nom, setNom] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [enCours, setEnCours] = useState(false);

  async function enregistrer(corps: {
    displayName?: string;
    equippedBadge?: string | null;
    equippedFrame?: string | null;
    equippedTitle?: string | null;
  }) {
    setEnCours(true);
    setMessage(null);
    try {
      const reponse = await fetch("/api/quizzly/profil", {
        body: JSON.stringify(corps),
        headers: { "Content-Type": "application/json" },
        method: "PUT",
      });
      const recu = (await reponse.json().catch(() => null)) as {
        message?: string;
      } | null;
      if (!reponse.ok) {
        throw new Error(recu?.message || "Enregistrement refusé.");
      }
      setMessage(
        corps.displayName === undefined
          ? corps.equippedTitle === undefined
            ? corps.equippedBadge === undefined
              ? "Cadre enregistré."
              : "Insigne enregistré."
            : "Titre enregistré."
          : "Profil enregistré. Le nom est aussi celui de Vibe et de Blackline."
      );
      if (corps.displayName !== undefined) {
        setNom(null);
      }
      await mutate();
    } catch (raison) {
      setMessage(
        raison instanceof Error ? raison.message : "Enregistrement refusé."
      );
    } finally {
      setEnCours(false);
    }
  }

  if (isLoading) {
    return (
      <p className="p-8 text-sm text-muted-foreground">Chargement du profil…</p>
    );
  }
  if (error || !data) {
    return (
      <p className="p-8 text-sm text-destructive">
        Le profil n'a pas pu être chargé.
      </p>
    );
  }

  const valeurNom = nom ?? data.displayName;
  const initiale = data.displayName.slice(0, 1).toUpperCase() || "?";
  const ligue = estLigue(data.league) ? data.league : "bronze";
  const annee = data.schoolYear as SchoolYear;

  return (
    <section className="mx-auto flex max-w-xl flex-col gap-4 p-4 sm:p-6">
      <div
        aria-label="Sections du profil"
        className="flex gap-1 rounded-full border border-border/70 bg-muted/50 p-1"
        role="tablist"
      >
        {ONGLETS.map((entree) => (
          <button
            aria-selected={onglet === entree.id}
            className={cn(
              "min-h-10 flex-1 rounded-full px-3 text-xs font-semibold transition-colors touch-manipulation",
              onglet === entree.id
                ? "bg-background text-foreground shadow-sm"
                : "text-muted-foreground hover:text-foreground"
            )}
            key={entree.id}
            onClick={() => setOnglet(entree.id)}
            role="tab"
            type="button"
          >
            {entree.label}
          </button>
        ))}
      </div>

      {onglet === "statistiques" ? (
        <StatistiquesQuizzly />
      ) : onglet === "succes" ? (
        <SuccesQuizzly />
      ) : (
        <>
          <div className="surface-card flex items-center gap-4">
            {data.avatarUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                alt=""
                className={cn(
                  "size-16 rounded-full object-cover",
                  classeCadre(data.equippedFrame)
                )}
                src={data.avatarUrl}
              />
            ) : (
              <span
                className={cn(
                  "flex size-16 items-center justify-center rounded-full bg-muted text-lg font-semibold",
                  classeCadre(data.equippedFrame)
                )}
              >
                {initiale}
              </span>
            )}
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2">
                <h1 className="truncate text-lg font-semibold">
                  {data.displayName}
                </h1>
                <InsigneQuizzly
                  extraItems={data.customShopItems}
                  id={data.equippedBadge}
                />
              </div>
              {data.equippedTitle ? (
                <p className="mt-0.5 inline-flex rounded-full bg-q-level/12 px-2.5 py-0.5 text-xs font-semibold text-q-level">
                  {libelleArticle(data.equippedTitle, data.customShopItems)}
                </p>
              ) : null}
              <p className="text-sm text-muted-foreground">
                {data.username ? `@${data.username}` : "Quizzly"}
              </p>
              <p className="mt-1 flex items-center gap-2 text-sm font-semibold">
                <IconeLigue league={ligue} />
                {nomLigue(ligue)}
              </p>
            </div>
          </div>

          <BarreNiveau
            niveau={data.niveau}
            xpDansPalier={data.xpDansPalier}
            xpPalier={data.xpPalier}
          />

          <ul className="grid grid-cols-2 gap-3">
            <li className="surface-card flex flex-col gap-1">
              <span className="text-xs text-muted-foreground">XP totale</span>
              <span className="text-lg font-medium">{data.xp}</span>
            </li>
            <li className="surface-card flex flex-col gap-1">
              <span className="text-xs text-muted-foreground">
                Série en cours
              </span>
              <span className="text-lg font-medium">{data.streakCount}</span>
            </li>
            <li className="surface-card flex flex-col gap-1">
              <span className="text-xs text-muted-foreground">
                Série record
              </span>
              <span className="text-lg font-medium">{data.streakBest}</span>
            </li>
            <li className="surface-card flex items-center gap-2">
              <IconeClasse year={annee} />
              <span className="text-sm font-medium">{libelleAnnee(annee)}</span>
            </li>
          </ul>

          <CartePartageDialog />

          <form
            className="surface-card flex flex-col gap-3"
            onSubmit={(evenement) => {
              evenement.preventDefault();
              enregistrer({ displayName: valeurNom });
            }}
          >
            <label className="text-xs font-medium" htmlFor="quizzly-nom">
              Nom affiché
            </label>
            <Input
              className="min-h-11 sm:min-h-9"
              id="quizzly-nom"
              maxLength={40}
              onChange={(evenement) => setNom(evenement.target.value)}
              value={valeurNom}
            />
            <p className="text-xs text-muted-foreground">
              Ce nom est celui du profil Vibe. Blackline l'affiche comme
              indicatif. Le @username ne change pas. La classe et les matières
              se règlent dans les paramètres d'applications.
            </p>
            <Button
              className="min-h-11 w-fit touch-manipulation rounded-full px-4 sm:min-h-9"
              disabled={enCours}
              size="sm"
              type="submit"
              variant="solid"
            >
              Enregistrer le nom
            </Button>
          </form>

          <div className="surface-card flex flex-col gap-3">
            <h2 className="text-sm font-medium">Cadre</h2>
            <div className="flex flex-wrap gap-2">
              <button
                className="chip min-h-11 touch-manipulation sm:min-h-0"
                data-active={data.equippedFrame === null ? "true" : "false"}
                disabled={enCours}
                onClick={() => enregistrer({ equippedFrame: null })}
                type="button"
              >
                Aucun
              </button>
              {data.ownedFrames.map((cadre) => (
                <button
                  className="chip min-h-11 touch-manipulation sm:min-h-0"
                  data-active={data.equippedFrame === cadre ? "true" : "false"}
                  disabled={enCours}
                  key={cadre}
                  onClick={() => enregistrer({ equippedFrame: cadre })}
                  type="button"
                >
                  {libelleArticle(cadre, data.customShopItems) ?? cadre}
                </button>
              ))}
            </div>
          </div>

          <div className="surface-card flex flex-col gap-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-medium">Titre de profil</h2>
              {(data.ownedTitles ?? []).length === 0 ? (
                <Link
                  className="text-xs font-medium text-q-level hover:underline"
                  href="/quizzly/boutique"
                >
                  Découvrir en boutique
                </Link>
              ) : null}
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                className="chip min-h-11 touch-manipulation sm:min-h-0"
                data-active={data.equippedTitle ? "false" : "true"}
                disabled={enCours}
                onClick={() => enregistrer({ equippedTitle: null })}
                type="button"
              >
                Aucun
              </button>
              {(data.ownedTitles ?? []).map((titre) => (
                <button
                  className="chip min-h-11 touch-manipulation sm:min-h-0"
                  data-active={data.equippedTitle === titre ? "true" : "false"}
                  disabled={enCours}
                  key={titre}
                  onClick={() => enregistrer({ equippedTitle: titre })}
                  type="button"
                >
                  {libelleArticle(titre, data.customShopItems) ?? titre}
                </button>
              ))}
            </div>
          </div>

          <div className="surface-card flex flex-col gap-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-medium">Insigne</h2>
              {(data.ownedBadges ?? []).length === 0 ? (
                <Link
                  className="text-xs font-medium text-q-level hover:underline"
                  href="/quizzly/boutique"
                >
                  Découvrir en boutique
                </Link>
              ) : null}
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                className="chip min-h-11 touch-manipulation sm:min-h-0"
                data-active={data.equippedBadge ? "false" : "true"}
                disabled={enCours}
                onClick={() => enregistrer({ equippedBadge: null })}
                type="button"
              >
                Aucun
              </button>
              {(data.ownedBadges ?? []).map((insigne) => (
                <button
                  className="chip inline-flex min-h-11 touch-manipulation items-center gap-1.5 sm:min-h-0"
                  data-active={
                    data.equippedBadge === insigne ? "true" : "false"
                  }
                  disabled={enCours}
                  key={insigne}
                  onClick={() => enregistrer({ equippedBadge: insigne })}
                  type="button"
                >
                  <InsigneQuizzly
                    className="p-0.5"
                    extraItems={data.customShopItems}
                    id={insigne}
                  />
                  <span>
                    {libelleArticle(insigne, data.customShopItems) ?? insigne}
                  </span>
                </button>
              ))}
            </div>
          </div>
          {message ? <p className="text-sm">{message}</p> : null}
          <RgpdQuizzlySection onUpdated={() => void mutate()} />
        </>
      )}
    </section>
  );
}
