"use client";

import { XIcon } from "@mdevs/icons";
import { Button } from "@mdevs/ui/primitives";
import { useEffect, useMemo, useState } from "react";
import {
  type CarteProfil,
  dessinerCarteProfil,
  formaterPrecision,
  tronquerTexte,
} from "@/components/quizzly/carte-partage";
import { useStatistiquesQuizzly } from "@/components/quizzly/statistiques";
import { succesPourCarte } from "@/lib/quizzly/achievements";
import { libelleSemaine } from "@/lib/quizzly/statistics";

function telecharger(blob: Blob): void {
  const lien = document.createElement("a");
  const url = URL.createObjectURL(blob);
  lien.href = url;
  lien.download = "quizzly-profil.png";
  lien.click();
  URL.revokeObjectURL(url);
}

export function CartePartageDialog() {
  const [ouvert, setOuvert] = useState(false);
  const [blob, setBlob] = useState<Blob | null>(null);
  const [apercu, setApercu] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [enCours, setEnCours] = useState(false);
  const { data, error, isLoading } = useStatistiquesQuizzly(ouvert);

  const carte = useMemo<CarteProfil | null>(() => {
    if (!data) {
      return null;
    }
    const { resume, statistiques, succes } = data;
    const records = statistiques.records;
    return {
      avatarUrl: resume.avatarUrl,
      customShopItems: resume.customShopItems,
      displayName: resume.displayName,
      equippedBadge: resume.equippedBadge ?? null,
      equippedTitle: resume.equippedTitle ?? null,
      league: resume.league as CarteProfil["league"],
      niveau: resume.niveau,
      records: [
        {
          label: "Meilleur score",
          valeur: records.meilleurQuiz
            ? `${records.meilleurQuiz.score}/${records.meilleurQuiz.total}`
            : "—",
        },
        {
          label: "Meilleure semaine",
          valeur: records.meilleureSemaine
            ? `${records.meilleureSemaine.bonnesReponses} · ${libelleSemaine(records.meilleureSemaine.semaine)}`
            : "—",
        },
      ],
      schoolYear: resume.schoolYear,
      stats: {
        bonnesReponses: statistiques.kpis.bonnesReponses,
        niveau: resume.niveau,
        precision: statistiques.kpis.precision,
        quizReussis: statistiques.kpis.quizReussis,
        quizTentes: statistiques.kpis.quizTentes,
        serieRecord: statistiques.records.serieRecord,
      },
      streakBest: resume.streakBest,
      streakCount: resume.streakCount,
      succes: succesPourCarte(succes).map((entree) => ({
        debloque: entree.debloque,
        titre: tronquerTexte(entree.titre, 24),
      })),
      username: resume.username,
      xp: resume.xp,
    };
  }, [data]);

  useEffect(() => {
    if (!ouvert || !carte) {
      return;
    }
    let annule = false;
    setEnCours(true);
    setMessage(null);
    dessinerCarteProfil(carte)
      .then((resultat) => {
        if (annule) {
          return;
        }
        if (!resultat) {
          setMessage("La carte n'a pas pu être générée.");
          return;
        }
        setBlob(resultat);
        setApercu((ancien) => {
          if (ancien) {
            URL.revokeObjectURL(ancien);
          }
          return URL.createObjectURL(resultat);
        });
      })
      .catch(() => {
        if (!annule) {
          setMessage("La carte n'a pas pu être générée.");
        }
      })
      .finally(() => {
        if (!annule) {
          setEnCours(false);
        }
      });
    return () => {
      annule = true;
    };
  }, [carte, ouvert]);

  useEffect(
    () => () => {
      setApercu((ancien) => {
        if (ancien) {
          URL.revokeObjectURL(ancien);
        }
        return null;
      });
    },
    []
  );

  async function partager() {
    if (!blob) {
      return;
    }
    const fichier = new File([blob], "quizzly-profil.png", {
      type: "image/png",
    });
    if (navigator.canShare?.({ files: [fichier] })) {
      try {
        await navigator.share({
          files: [fichier],
          title: "Mon profil Quizzly",
        });
        return;
      } catch (erreur) {
        if (erreur instanceof DOMException && erreur.name === "AbortError") {
          return;
        }
      }
    }
    telecharger(blob);
    setMessage("Image téléchargée.");
  }

  return (
    <>
      <Button
        className="min-h-11 w-fit touch-manipulation rounded-full px-4 sm:min-h-9"
        onClick={() => setOuvert(true)}
        size="sm"
        type="button"
        variant="soft"
      >
        Créer la carte de partage
      </Button>
      {ouvert ? (
        <div
          aria-label="Carte de partage Quizzly"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
          role="dialog"
        >
          <div className="surface-card flex max-h-[92vh] w-full max-w-lg flex-col gap-3 overflow-y-auto">
            <div className="flex items-center justify-between gap-3">
              <h2 className="text-sm font-semibold">Carte de partage</h2>
              <Button
                aria-label="Fermer"
                onClick={() => setOuvert(false)}
                size="sm"
                type="button"
                variant="ghost"
              >
                <XIcon className="size-4" />
              </Button>
            </div>
            {isLoading || enCours ? (
              <p className="py-10 text-center text-sm text-muted-foreground">
                Génération de la carte…
              </p>
            ) : error || !carte ? (
              <p className="py-10 text-center text-sm text-destructive">
                La carte n'a pas pu être préparée.
              </p>
            ) : apercu ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                alt={`Carte de partage de ${carte.displayName}`}
                className="mx-auto w-full rounded-2xl border border-border/60"
                src={apercu}
              />
            ) : null}
            <div className="flex flex-wrap items-center gap-2">
              <Button
                disabled={!blob || enCours}
                onClick={() => {
                  if (blob) {
                    telecharger(blob);
                    setMessage("Image téléchargée.");
                  }
                }}
                size="sm"
                type="button"
                variant="solid"
              >
                Télécharger
              </Button>
              <Button
                disabled={!blob || enCours}
                onClick={() => void partager()}
                size="sm"
                type="button"
                variant="soft"
              >
                Partager
              </Button>
              <span className="text-xs text-muted-foreground">
                {formaterPrecision(carte?.stats.precision ?? 0)} de précision
              </span>
            </div>
            {message ? (
              <p className="text-xs text-muted-foreground">{message}</p>
            ) : null}
          </div>
        </div>
      ) : null}
    </>
  );
}
