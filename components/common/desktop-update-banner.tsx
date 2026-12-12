"use client";

import { DownloadIcon, XIcon } from "@mdevs/icons";
import { useEffect, useState } from "react";
import { toast } from "sonner";

type MiseAJourWeb = { pending?: boolean };
type MiseAJourBureau = { version?: string } | null;

/**
 * Rend visibles les deux mises à jour du bureau :
 * - le build Web déjà téléchargé, que le Main applique quand la page est sûre ;
 * - une version de l'application, proposée dans la fenêtre À propos.
 *
 * Le composant ne décide de rien : il affiche l'état du Main et lui renvoie
 * l'action choisie.
 */
export function DesktopUpdateBanner() {
  const [webEnAttente, setWebEnAttente] = useState(false);
  const [versionBureau, setVersionBureau] = useState<string | null>(null);
  const [bureauMasque, setBureauMasque] = useState(false);
  const [application, setApplication] = useState(false);

  useEffect(() => {
    const bridge = window.maiDesktop;
    if (!bridge?.isElectron) {
      return;
    }
    let actif = true;
    const desabonnerWeb = bridge.onWebUpdate?.((payload?: MiseAJourWeb) => {
      if (actif) {
        setWebEnAttente(Boolean(payload?.pending));
      }
    });
    const desabonnerBureau = bridge.onUpdateAvailable?.(
      (payload?: MiseAJourBureau) => {
        if (actif && payload?.version) {
          setVersionBureau(payload.version);
        }
      }
    );
    const chargement = bridge.getUpdateState?.();
    if (chargement) {
      void chargement
        .then((state) => {
          if (!actif) {
            return;
          }
          setWebEnAttente(Boolean(state?.webPending));
          if (state?.appUpdate?.version) {
            setVersionBureau(state.appUpdate.version);
          }
        })
        .catch(() => {});
    }
    return () => {
      actif = false;
      desabonnerWeb?.();
      desabonnerBureau?.();
    };
  }, []);

  async function appliquerWeb() {
    setApplication(true);
    try {
      const resultat = await window.maiDesktop?.applyWebUpdate?.();
      if (!resultat?.success) {
        toast.error(
          resultat?.error ?? "La mise à jour n'a pas pu être appliquée."
        );
      }
    } catch {
      toast.error("La mise à jour n'a pas pu être appliquée.");
    } finally {
      setApplication(false);
    }
  }

  const afficherBureau = Boolean(versionBureau) && !bureauMasque;
  if (!(webEnAttente || afficherBureau)) {
    return null;
  }

  return (
    <div className="border-b border-border/60 bg-muted/30 px-4 py-2 text-xs">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        {webEnAttente ? (
          <div className="flex flex-1 items-center gap-2">
            <DownloadIcon className="size-3.5 text-muted-foreground" />
            <span className="text-muted-foreground">
              Une mise à jour de mAI est prête ; elle s'installera dès que la
              page sera au repos.
            </span>
            <button
              className="chip"
              disabled={application}
              onClick={() => void appliquerWeb()}
              type="button"
            >
              Appliquer maintenant
            </button>
          </div>
        ) : null}
        {afficherBureau ? (
          <div className="flex flex-1 items-center gap-2">
            <span className="text-muted-foreground">
              mAI {versionBureau} est disponible.
            </span>
            <button
              className="chip"
              onClick={() => void window.maiDesktop?.openAbout?.()}
              type="button"
            >
              Voir
            </button>
            <button
              aria-label="Masquer cette mise à jour"
              className="chip"
              onClick={() => setBureauMasque(true)}
              type="button"
            >
              <XIcon className="size-3.5" />
            </button>
          </div>
        ) : null}
      </div>
    </div>
  );
}
