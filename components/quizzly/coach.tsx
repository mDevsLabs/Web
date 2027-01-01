"use client";

import { Button } from "@mdevs/ui/primitives";
import { useRouter } from "next/navigation";
import {
  type ChangeEvent,
  type ClipboardEvent,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import { toast } from "sonner";
import useSWR from "swr";
import { useModelCapabilities } from "@/components/chat/input/use-model-capabilities";
import { ModelSelectorCompact } from "@/components/chat/model-selector-compact";
import { MayAvatar } from "@/components/may/may-avatar";
import {
  CoachComposerForm,
  CoachMissesPanel,
} from "@/components/quizzly/coach-composer";
import { CoachHistorySidebar } from "@/components/quizzly/coach-history-sidebar";
import { CoachMessageList } from "@/components/quizzly/coach-message-list";
import {
  type CoachDonnees,
  type ConversationListe,
  type Fil,
  type Intention,
  MESSAGES_MAX,
  type MessageFil,
  TYPES_IMAGES_ACCEPTES,
} from "@/components/quizzly/coach-parts";
import { useResumeQuizzly } from "@/components/quizzly/shell";
import { chatModels, DEFAULT_CHAT_MODEL } from "@/lib/ai/models";
import {
  formatUserFacingAiError,
  MAI_SERVER_DIFFICULTIES_MESSAGE,
} from "@/lib/ai/server-error-message";
import { extractApiErrorMessage } from "@/lib/api/client-error";
import { apiEndpoints } from "@/lib/client/api-endpoints";
import {
  COACH_ATTACHMENTS_MAX,
  COACH_IMAGES_NON_SUPPORTEES,
  type CoachAttachment,
} from "@/lib/quizzly/coach";
import {
  COACH_CONVERSATIONS_URL,
  COACH_DONNEES_URL,
  ENTETE_CONVERSATION_COACH,
} from "@/lib/quizzly/coach-paths";
import { partagerTexte } from "@/lib/quizzly/coach-share";
import { playClickSound, playCorrectSound } from "@/lib/quizzly/sound-effects";
import { fetcher } from "@/lib/utils";

/**
 * Interface principale du coach Quizzly : coordonne les données SWR, le
 * streaming SSE et l'upload d'images avec les sous-composants `coach-*.tsx`.
 */
export function CoachQuizzly({
  conversationId,
  questionId,
  quizId,
  sheetId,
  sheetSubject: _sheetSubject,
  sheetTitle,
}: {
  conversationId: string | null;
  questionId: string | null;
  quizId: string | null;
  sheetId?: string | null;
  sheetSubject?: string | null;
  sheetTitle?: string | null;
}) {
  const router = useRouter();
  const resume = useResumeQuizzly();
  const donnees = useSWR<CoachDonnees>(COACH_DONNEES_URL, fetcher);
  const liste = useSWR<{ conversations: ConversationListe[] }>(
    COACH_CONVERSATIONS_URL,
    fetcher
  );
  const fil = useSWR<Fil>(
    conversationId ? `${COACH_CONVERSATIONS_URL}/${conversationId}` : null,
    fetcher
  );
  const [historiqueOuvert, setHistoriqueOuvert] = useState(false);
  const [montrerErreurs, setMontrerErreurs] = useState(
    Boolean(quizId && questionId)
  );
  const [brouillon, setBrouillon] = useState("");
  const [piecesJointes, setPiecesJointes] = useState<CoachAttachment[]>([]);
  const [envoiFichier, setEnvoiFichier] = useState(false);
  const [courant, setCourant] = useState<string | null>(null);
  const [epilogue, setEpilogue] = useState<{
    conversationId: string;
    text: string;
  } | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [enCours, setEnCours] = useState(false);
  const [modeleEnCours, setModeleEnCours] = useState(false);
  const [renommage, setRenommage] = useState<{
    id: string;
    kind: "conversation" | "message";
    text: string;
  } | null>(null);
  const abandon = useRef<AbortController | null>(null);
  const bas = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  const modeleSelectionne = resume.data?.modelId ?? donnees.data?.modelId ?? "";
  const modeleEffectif =
    modeleSelectionne || donnees.data?.effectiveModelId || DEFAULT_CHAT_MODEL;
  const { currentCapabilities, hasStrictCaps } =
    useModelCapabilities(modeleEffectif);
  const supporteImages = Boolean(
    currentCapabilities?.image || currentCapabilities?.vision
  );

  // Retirer les pièces jointes en attente si l'élève bascule vers un modèle sans vision.
  useEffect(() => {
    if (!hasStrictCaps || supporteImages || piecesJointes.length === 0) {
      return;
    }
    setPiecesJointes([]);
    setMessage(COACH_IMAGES_NON_SUPPORTEES);
    toast.error(COACH_IMAGES_NON_SUPPORTEES);
  }, [hasStrictCaps, piecesJointes.length, supporteImages]);

  // Effacer l'épilogue dès que le message persisté est présent dans le fil SWR.
  useEffect(() => {
    if (!epilogue) {
      return;
    }
    if (
      conversationId &&
      epilogue.conversationId &&
      epilogue.conversationId !== conversationId
    ) {
      setEpilogue(null);
      return;
    }
    const messagesFil = fil.data?.messages ?? [];
    const dernier = messagesFil.at(-1);
    if (
      dernier?.role === "assistant" &&
      dernier.text.trim() === epilogue.text.trim()
    ) {
      setEpilogue(null);
    }
  }, [conversationId, epilogue, fil.data?.messages]);

  const televerserImages = useCallback(
    async (fichiers: File[]) => {
      if (fichiers.length === 0) {
        return;
      }
      if (hasStrictCaps && !supporteImages) {
        setMessage(COACH_IMAGES_NON_SUPPORTEES);
        toast.error(COACH_IMAGES_NON_SUPPORTEES);
        return;
      }
      const placesRestantes = COACH_ATTACHMENTS_MAX - piecesJointes.length;
      if (placesRestantes <= 0) {
        toast.error(
          `Maximum ${COACH_ATTACHMENTS_MAX} images par message pour May.`
        );
        return;
      }
      const candidats = fichiers.slice(0, placesRestantes);
      if (fichiers.length > placesRestantes) {
        toast.info(
          `Seules ${placesRestantes} image(s) supplémentaire(s) peuvent être ajoutées.`
        );
      }
      const valides = candidats.filter((fichier) =>
        TYPES_IMAGES_ACCEPTES.has(fichier.type)
      );
      if (valides.length < candidats.length) {
        toast.error(
          "Seules les images PNG, JPEG, WebP et GIF sont acceptées par May."
        );
      }
      if (valides.length === 0) {
        return;
      }
      setMessage(null);
      setEnvoiFichier(true);
      try {
        const ajoutes: CoachAttachment[] = [];
        for (const fichier of valides) {
          const formData = new FormData();
          formData.append("file", fichier);
          const reponse = await fetch(apiEndpoints.fileUpload(), {
            body: formData,
            method: "POST",
          });
          const payload = (await reponse.json().catch(() => null)) as {
            contentType?: string;
            library?: { reason?: string; saved?: boolean };
            pathname?: string;
            url?: string;
          } | null;
          if (!reponse.ok || !payload?.url) {
            toast.error(
              extractApiErrorMessage(payload) ||
                "Échec de l'importation de l'image."
            );
            continue;
          }
          if (
            payload.library?.saved === false &&
            payload.library?.reason === "quota_exceeded"
          ) {
            toast.info(
              "Image importée, mais votre quota Bibliothèque est plein (non enregistrée dans la Bibliothèque)."
            );
          }
          const mime = TYPES_IMAGES_ACCEPTES.has(payload.contentType ?? "")
            ? (payload.contentType as CoachAttachment["contentType"])
            : (fichier.type as CoachAttachment["contentType"]);
          ajoutes.push({
            contentType: mime,
            name: fichier.name || "image",
            pathname: payload.pathname,
            size: fichier.size,
            url: payload.url,
          });
        }
        if (ajoutes.length > 0) {
          setPiecesJointes((actuelles) =>
            [...actuelles, ...ajoutes].slice(0, COACH_ATTACHMENTS_MAX)
          );
        }
      } catch {
        toast.error("Impossible d'importer l'image, réessaie.");
      } finally {
        setEnvoiFichier(false);
      }
    },
    [hasStrictCaps, piecesJointes.length, supporteImages]
  );

  const handleFileChange = useCallback(
    async (event: ChangeEvent<HTMLInputElement>) => {
      const fichiers = Array.from(event.target.files ?? []);
      try {
        await televerserImages(fichiers);
      } finally {
        if (fileInputRef.current) {
          fileInputRef.current.value = "";
        }
      }
    },
    [televerserImages]
  );

  const handlePaste = useCallback(
    (event: ClipboardEvent<HTMLTextAreaElement>) => {
      const items = event.clipboardData?.items;
      if (!items) {
        return;
      }
      const images = Array.from(items).filter((item) =>
        item.type.startsWith("image/")
      );
      if (images.length === 0) {
        return;
      }
      event.preventDefault();
      if (hasStrictCaps && !supporteImages) {
        setMessage(COACH_IMAGES_NON_SUPPORTEES);
        toast.error(COACH_IMAGES_NON_SUPPORTEES);
        return;
      }
      const fichiers = images
        .map((item) => item.getAsFile())
        .filter((fichier): fichier is File => fichier !== null);
      void televerserImages(fichiers);
    },
    [hasStrictCaps, supporteImages, televerserImages]
  );

  const demander = useCallback(
    async (params: {
      attachments?: CoachAttachment[];
      conversationId?: string;
      intent?: Intention;
      questionId?: string;
      quizId?: string;
      sheetId?: string;
      sheetTitle?: string;
      text?: string;
    }) => {
      playClickSound();
      abandon.current?.abort();
      const controle = new AbortController();
      abandon.current = controle;
      setMessage(null);
      setEnCours(true);
      setCourant("");
      setEpilogue(null);
      try {
        const corpsRequete = {
          ...params,
          attachments:
            params.attachments && params.attachments.length > 0
              ? params.attachments
              : undefined,
          sheetId: params.sheetId ?? sheetId ?? undefined,
          sheetTitle: params.sheetTitle ?? sheetTitle ?? undefined,
        };
        const reponse = await fetch(COACH_DONNEES_URL, {
          body: JSON.stringify(corpsRequete),
          headers: { "Content-Type": "application/json" },
          method: "POST",
          signal: controle.signal,
        });
        if (!reponse.ok) {
          const corps = (await reponse.json().catch(() => null)) as {
            code?: string;
            error?: string;
            message?: string;
          } | null;
          throw new Error(
            formatUserFacingAiError({
              code: corps?.code,
              error: corps?.error,
              message: corps?.message,
              status: reponse.status,
            })
          );
        }
        const identifiant = reponse.headers.get(ENTETE_CONVERSATION_COACH);
        const reader = reponse.body?.getReader();
        if (!reader) {
          throw new Error(MAI_SERVER_DIFFICULTIES_MESSAGE);
        }
        const decoder = new TextDecoder();
        let accum = "";
        while (true) {
          const { done, value } = await reader.read();
          if (done || controle.signal.aborted) {
            break;
          }
          accum += decoder.decode(value, { stream: true });
          setCourant(accum);
        }
        if (controle.signal.aborted) {
          setCourant(null);
          return;
        }
        accum += decoder.decode();
        const texte = accum.trim();
        if (!texte) {
          throw new Error(MAI_SERVER_DIFFICULTIES_MESSAGE);
        }
        setCourant(null);
        setEpilogue({
          conversationId: identifiant ?? params.conversationId ?? "",
          text: texte,
        });
        playCorrectSound();
        if (identifiant && identifiant !== params.conversationId) {
          router.replace(
            `/quizzly/coach?conversation=${encodeURIComponent(identifiant)}`,
            { scroll: false }
          );
        }
        await Promise.all([liste.mutate(), fil.mutate()]);
        window.setTimeout(() => {
          void fil.mutate();
          void liste.mutate();
        }, 400);
      } catch (raison) {
        if (
          (raison instanceof DOMException && raison.name === "AbortError") ||
          controle.signal.aborted
        ) {
          setCourant(null);
          return;
        }
        setCourant(null);
        setMessage(formatUserFacingAiError(raison));
      } finally {
        if (abandon.current === controle) {
          setEnCours(false);
        }
      }
    },
    [fil, liste, router, sheetId, sheetTitle]
  );

  useEffect(
    () => () => {
      abandon.current?.abort();
    },
    []
  );

  // biome-ignore lint/correctness/useExhaustiveDependencies: défilement automatique vers le bas à chaque nouveau message ou transition d'étape.
  useEffect(() => {
    bas.current?.scrollIntoView({ behavior: "smooth" });
  }, [courant, epilogue, fil.data?.messages]);

  async function choisirModele(modelId: string | null) {
    setModeleEnCours(true);
    setMessage(null);
    try {
      const reponse = await fetch("/api/quizzly/profil", {
        body: JSON.stringify({ modelId }),
        headers: { "Content-Type": "application/json" },
        method: "PUT",
      });
      const charge = (await reponse.json().catch(() => null)) as {
        message?: string;
      } | null;
      if (!reponse.ok) {
        throw new Error(charge?.message || "Changement de modèle refusé.");
      }
      await resume.mutate();
      await donnees.mutate();
      toast.success("Modèle mis à jour.");
    } catch (raison) {
      setMessage(
        raison instanceof Error
          ? raison.message
          : "Changement de modèle refusé."
      );
    } finally {
      setModeleEnCours(false);
    }
  }

  async function patchConversation(
    id: string,
    corps: { pinned?: boolean; title?: string }
  ) {
    setMessage(null);
    const reponse = await fetch(`${COACH_CONVERSATIONS_URL}/${id}`, {
      body: JSON.stringify(corps),
      headers: { "Content-Type": "application/json" },
      method: "PATCH",
    });
    const charge = (await reponse.json().catch(() => null)) as {
      message?: string;
    } | null;
    if (!reponse.ok) {
      setMessage(charge?.message || "Enregistrement refusé.");
      return;
    }
    setRenommage(null);
    await liste.mutate();
    if (conversationId === id) {
      await fil.mutate();
    }
  }

  async function patchMessage(id: string, corps: { text: string }) {
    if (!conversationId) {
      return;
    }
    setMessage(null);
    const reponse = await fetch(
      `${COACH_CONVERSATIONS_URL}/${conversationId}/messages/${id}`,
      {
        body: JSON.stringify(corps),
        headers: { "Content-Type": "application/json" },
        method: "PATCH",
      }
    );
    const charge = (await reponse.json().catch(() => null)) as {
      message?: string;
    } | null;
    if (!reponse.ok) {
      setMessage(charge?.message || "Enregistrement refusé.");
      return;
    }
    setRenommage(null);
    await fil.mutate();
  }

  async function partager(titre: string, texte: string) {
    try {
      const resultat = await partagerTexte(titre, texte);
      if (resultat === "copie") {
        toast.success("Texte copié !");
      }
    } catch {
      setMessage("Le partage a échoué.");
    }
  }

  async function copierTexte(texte: string) {
    try {
      await navigator.clipboard.writeText(texte);
      toast.success("Message copié !");
    } catch {
      setMessage("Impossible de copier dans le presse-papier.");
    }
  }

  if (donnees.isLoading || liste.isLoading) {
    return (
      <div className="flex flex-col items-center justify-center gap-3 p-12 text-muted-foreground">
        <MayAvatar
          alt="May"
          mood="coucou"
          state="breathing"
          variant="onboarding"
        />
        <p className="text-sm">Chargement de May…</p>
      </div>
    );
  }

  if (donnees.error || !donnees.data) {
    return (
      <p className="p-8 text-center text-sm text-destructive">
        May n'a pas pu être chargée.
      </p>
    );
  }

  const conversations = liste.data?.conversations ?? [];
  const messages = fil.data?.messages ?? [];
  const titreActif =
    fil.data?.conversation.title ??
    conversations.find((entree) => entree.id === conversationId)?.title ??
    "Nouvelle conversation";
  const epingles = messages.filter((entree) => entree.pinned);
  const complet = messages.length >= MESSAGES_MAX;
  const dernierMessage = messages.at(-1);
  const epilogueDejaDansFil = Boolean(
    epilogue &&
      dernierMessage?.role === "assistant" &&
      dernierMessage.text.trim() === epilogue.text.trim()
  );
  const epilogueVisible =
    epilogue &&
    !epilogueDejaDansFil &&
    (epilogue.conversationId === conversationId ||
      (!conversationId && epilogue.conversationId.length > 0))
      ? epilogue.text
      : null;
  const affiches: MessageFil[] = epilogueVisible
    ? [
        ...messages,
        {
          attachments: [],
          createdAt: "",
          id: "epilogue",
          pinned: false,
          role: "assistant" as const,
          text: epilogueVisible,
        },
      ]
    : messages;

  return (
    <section className="flex h-full min-h-0 flex-col bg-background text-foreground md:flex-row">
      <CoachHistorySidebar
        conversationId={conversationId}
        conversations={conversations}
        historiqueOuvert={historiqueOuvert}
        onNewConversation={() => {
          setMontrerErreurs(false);
          setMessage(null);
          setEpilogue(null);
          setPiecesJointes([]);
          router.replace("/quizzly/coach", { scroll: false });
        }}
        onPatchConversation={patchConversation}
        onSelectConversation={(id) => {
          setHistoriqueOuvert(false);
          setMontrerErreurs(false);
          setEpilogue(null);
          router.replace(
            `/quizzly/coach?conversation=${encodeURIComponent(id)}`,
            {
              scroll: false,
            }
          );
        }}
        onSetMessage={setMessage}
        onSetRenommage={setRenommage}
        onShare={partager}
        renommage={renommage}
      />

      <div className="flex min-h-0 min-w-0 flex-1 flex-col bg-background text-foreground">
        <header className="flex flex-wrap items-center justify-between gap-3 border-b border-border bg-card px-5 py-3">
          <div className="flex items-center gap-2">
            <Button
              className="min-h-10 rounded-xl px-2.5 text-xs font-medium text-foreground md:hidden"
              onClick={() => setHistoriqueOuvert((valeur) => !valeur)}
              size="sm"
              type="button"
              variant="outline"
            >
              Historique
            </Button>
            <h1 className="truncate text-base font-medium text-foreground">
              {titreActif}
            </h1>
          </div>
          <div className="w-full sm:w-64">
            <ModelSelectorCompact
              allowEmpty={Boolean(modeleSelectionne)}
              disabled={modeleEnCours}
              emptyLabel="Revenir au modèle du compte"
              fallbackModels={chatModels}
              fallbackToFirst
              onEmptySelect={() => {
                void choisirModele("");
              }}
              onModelChange={(modelId) => {
                void choisirModele(modelId);
              }}
              selectedModelId={modeleEffectif}
              variant="block"
            />
          </div>
        </header>

        <CoachMessageList
          affiches={affiches}
          basRef={bas}
          courant={courant}
          demander={demander}
          epingles={epingles}
          onCopyText={copierTexte}
          onPatchMessage={patchMessage}
          onSetMontrerErreurs={setMontrerErreurs}
          onSetRenommage={setRenommage}
          onShare={partager}
          renommage={renommage}
          sheetId={sheetId}
          sheetTitle={sheetTitle}
        />

        {montrerErreurs ? (
          <CoachMissesPanel
            enCours={enCours}
            misses={donnees.data.misses}
            onClose={() => setMontrerErreurs(false)}
            onExplain={(targetQuizId, targetQuestionId) => {
              setMontrerErreurs(false);
              void demander({
                intent: "explain",
                questionId: targetQuestionId,
                quizId: targetQuizId,
              });
            }}
          />
        ) : null}

        <CoachComposerForm
          brouillon={brouillon}
          complet={complet}
          courant={courant}
          enCours={enCours}
          envoiFichier={envoiFichier}
          fileInputRef={fileInputRef}
          hasStrictCaps={hasStrictCaps}
          message={message}
          onFileChange={handleFileChange}
          onPaste={handlePaste}
          onRemoveAttachment={(idx) =>
            setPiecesJointes((actuelles) =>
              actuelles.filter((_, index) => index !== idx)
            )
          }
          onSetBrouillon={setBrouillon}
          onSetMessage={setMessage}
          onStop={() => {
            abandon.current?.abort();
            setCourant(null);
            setEnCours(false);
          }}
          onSubmit={() => {
            const text = brouillon.trim();
            if (
              (!text && piecesJointes.length === 0) ||
              enCours ||
              complet ||
              envoiFichier
            ) {
              return;
            }
            if (piecesJointes.length > 0 && hasStrictCaps && !supporteImages) {
              setMessage(COACH_IMAGES_NON_SUPPORTEES);
              toast.error(COACH_IMAGES_NON_SUPPORTEES);
              return;
            }
            const attachees = [...piecesJointes];
            setBrouillon("");
            setPiecesJointes([]);
            void demander({
              attachments: attachees.length > 0 ? attachees : undefined,
              conversationId: conversationId ?? undefined,
              intent: conversationId ? undefined : "chat",
              text: text || undefined,
            });
          }}
          piecesJointes={piecesJointes}
          supporteImages={supporteImages}
          textareaRef={textareaRef}
        />
      </div>
    </section>
  );
}
