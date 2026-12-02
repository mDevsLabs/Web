"use client";

import {
  FileTextIcon,
  GraduationCapIcon,
  HeartIcon,
  LightbulbIcon,
  MessageSquareIcon,
  MoreHorizontalIcon,
  PaperclipIcon,
  PinIcon,
  PlusIcon,
  SendIcon,
  SparklesIcon,
  XIcon,
} from "@mdevs/icons";
import { Badge, Button, Input, Spinner, Textarea } from "@mdevs/ui";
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
import { Quizzy } from "@/components/quizzly/quizzy";
import { useResumeQuizzly } from "@/components/quizzly/shell";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  formatUserFacingAiError,
  MAI_SERVER_DIFFICULTIES_MESSAGE,
} from "@/lib/ai/server-error-message";
import { extractApiErrorMessage } from "@/lib/api/client-error";
import { apiEndpoints } from "@/lib/client/api-endpoints";
import {
  COACH_ATTACHMENTS_MAX,
  COACH_IMAGE_CONTENT_TYPES,
  COACH_IMAGES_NON_SUPPORTEES,
  type CoachAttachment,
  type CoachIntent,
} from "@/lib/quizzly/coach";
import {
  COACH_CONVERSATIONS_URL,
  COACH_DONNEES_URL,
  ENTETE_CONVERSATION_COACH,
} from "@/lib/quizzly/coach-paths";
import {
  markdownConversation,
  markdownMessage,
  nomFichierCoach,
  partagerTexte,
  telechargerMarkdown,
} from "@/lib/quizzly/coach-share";
import { playClickSound, playCorrectSound } from "@/lib/quizzly/sound-effects";
import { cn, fetcher } from "@/lib/utils";

type Intention = CoachIntent;

type Erreur = {
  givenOptions: string[];
  question: string;
  questionId: string;
  quizId: string;
  quizTitle: string;
  subjectLabel: string;
};

type CoachDonnees = {
  effectiveModelId?: string;
  misses: Erreur[];
  modelId: string | null;
};

type ConversationListe = {
  id: string;
  intent: string;
  pinned: boolean;
  title: string;
  updatedAt: string;
};

type MessageFil = {
  attachments?: CoachAttachment[];
  createdAt: string;
  id: string;
  pinned: boolean;
  role: "assistant" | "user";
  text: string;
};

const TYPES_IMAGES_ACCEPTES = new Set<string>(COACH_IMAGE_CONTENT_TYPES);

type Fil = {
  conversation: ConversationListe;
  messages: MessageFil[];
};

const MESSAGES_MAX = 80;

function MenuActions({
  epingle,
  onEpingler,
  onExporter,
  onPartager,
  onRenommer,
}: {
  epingle: boolean;
  onEpingler: () => void;
  onExporter: () => void;
  onPartager: () => void;
  onRenommer: () => void;
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        aria-label="Actions de la conversation"
        className="rounded-lg p-1 text-muted-foreground hover:bg-q-level/10 hover:text-foreground transition-colors"
        type="button"
      >
        <MoreHorizontalIcon className="size-4" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuItem onSelect={onRenommer}>Renommer</DropdownMenuItem>
        <DropdownMenuItem onSelect={onEpingler}>
          {epingle ? "Désépingler" : "Épingler"}
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={onExporter}>Exporter</DropdownMenuItem>
        <DropdownMenuItem onSelect={onPartager}>Partager</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function MenuMessageEleve({
  onCopier,
  onModifier,
}: {
  onCopier: () => void;
  onModifier: () => void;
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        aria-label="Actions du message"
        className="self-end rounded-lg p-1 text-muted-foreground hover:bg-q-level/10 hover:text-foreground transition-colors"
        type="button"
      >
        <MoreHorizontalIcon className="size-3.5" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuItem onSelect={onCopier}>Copier</DropdownMenuItem>
        <DropdownMenuItem onSelect={onModifier}>Modifier</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function MenuMessageIa({
  onCopier,
  onExporter,
  onModifier,
  onPartager,
}: {
  onCopier: () => void;
  onExporter: () => void;
  onModifier: () => void;
  onPartager: () => void;
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        aria-label="Actions du message"
        className="self-start rounded-lg p-1 text-muted-foreground hover:bg-q-level/10 hover:text-foreground transition-colors"
        type="button"
      >
        <MoreHorizontalIcon className="size-3.5" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start">
        <DropdownMenuItem onSelect={onCopier}>Copier</DropdownMenuItem>
        <DropdownMenuItem onSelect={onPartager}>Partager</DropdownMenuItem>
        <DropdownMenuItem onSelect={onModifier}>Modifier</DropdownMenuItem>
        <DropdownMenuItem onSelect={onExporter}>Exporter</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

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

  const modeleSelectionne = resume.data?.modelId ?? donnees.data?.modelId ?? "";
  const modeleEffectif =
    modeleSelectionne || donnees.data?.effectiveModelId || "";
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

  // Effacer l'épilogue dès que le message persisté est présent dans le fil SWR
  // ou si l'élève change de conversation : empêche tout doublon d'affichage.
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
          `Maximum ${COACH_ATTACHMENTS_MAX} images par message pour le Coach.`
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
          "Seules les images PNG, JPEG, WebP et GIF sont acceptées par le Coach."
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
          const errMessage = formatUserFacingAiError({
            code: corps?.code,
            error: corps?.error,
            message: corps?.message,
            status: reponse.status,
          });
          throw new Error(errMessage);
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
        if (raison instanceof DOMException && raison.name === "AbortError") {
          return;
        }
        if (controle.signal.aborted) {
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
      <div className="flex flex-col items-center justify-center p-12 gap-3 text-muted-foreground">
        <SparklesIcon className="size-8 text-q-level animate-spin" />
        <p className="text-sm">Chargement du coach…</p>
      </div>
    );
  }

  if (donnees.error || !donnees.data) {
    return (
      <p className="p-8 text-sm text-destructive text-center">
        Le coach n'a pas pu être chargé.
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
    <section className="flex h-full min-h-0 flex-col bg-white text-slate-900 md:flex-row">
      {/* Volet Historique gauche */}
      <aside
        className={cn(
          "flex max-h-72 shrink-0 flex-col gap-3 overflow-auto border-b border-slate-200 bg-white p-4 md:max-h-none md:w-72 md:border-r md:border-b-0",
          historiqueOuvert ? "flex" : "hidden md:flex"
        )}
      >
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-base font-medium text-slate-900">Historique</h2>
          <Button
            className="rounded-xl bg-q-level px-3 text-xs font-medium text-white hover:opacity-90"
            onClick={() => {
              playClickSound();
              setMontrerErreurs(false);
              setMessage(null);
              setEpilogue(null);
              setPiecesJointes([]);
              router.replace("/quizzly/coach", { scroll: false });
            }}
            size="sm"
            type="button"
            variant="solid"
          >
            <PlusIcon className="size-3.5" />
            Nouveau
          </Button>
        </div>

        {conversations.length === 0 ? (
          <p className="py-4 text-center text-xs text-slate-500">
            Les conversations apparaîtront ici.
          </p>
        ) : (
          <ul className="flex flex-col gap-1.5">
            {conversations.map((conversation) => {
              const actif = conversation.id === conversationId;
              const edition =
                renommage?.kind === "conversation" &&
                renommage.id === conversation.id;
              return (
                <li
                  className={cn(
                    "group flex items-center gap-2 rounded-2xl border px-3 py-2 text-sm transition-all",
                    actif
                      ? "border-q-level/60 bg-q-level/10 font-semibold text-slate-900 shadow-xs"
                      : "border-transparent text-slate-600 hover:bg-slate-50 hover:text-slate-900"
                  )}
                  key={conversation.id}
                >
                  <MessageSquareIcon
                    className={cn(
                      "size-4 shrink-0",
                      actif ? "text-q-level" : "text-slate-400"
                    )}
                  />
                  {edition ? (
                    <form
                      className="flex min-w-0 flex-1 flex-col gap-1"
                      onSubmit={(evenement) => {
                        evenement.preventDefault();
                        void patchConversation(conversation.id, {
                          title: renommage.text,
                        });
                      }}
                    >
                      <Input
                        className="h-8 bg-white text-xs text-slate-900"
                        maxLength={80}
                        onChange={(evenement) =>
                          setRenommage({
                            id: conversation.id,
                            kind: "conversation",
                            text: evenement.target.value,
                          })
                        }
                        value={renommage.text}
                      />
                      <Button
                        className="h-7 rounded-lg bg-q-level px-2 text-xs font-medium text-white"
                        size="sm"
                        type="submit"
                        variant="solid"
                      >
                        Enregistrer
                      </Button>
                    </form>
                  ) : (
                    <button
                      className="min-w-0 flex-1 truncate text-left text-xs"
                      onClick={() => {
                        playClickSound();
                        setHistoriqueOuvert(false);
                        setMontrerErreurs(false);
                        setEpilogue(null);
                        router.replace(
                          `/quizzly/coach?conversation=${encodeURIComponent(conversation.id)}`,
                          { scroll: false }
                        );
                      }}
                      type="button"
                    >
                      {conversation.pinned ? (
                        <PinIcon className="mr-1 inline size-3 text-amber-500" />
                      ) : null}
                      {conversation.title}
                    </button>
                  )}
                  <MenuActions
                    epingle={conversation.pinned}
                    onEpingler={() => {
                      void patchConversation(conversation.id, {
                        pinned: !conversation.pinned,
                      });
                    }}
                    onExporter={() => {
                      void (async () => {
                        const charge = (await fetcher(
                          `${COACH_CONVERSATIONS_URL}/${conversation.id}`
                        )) as Fil;
                        telechargerMarkdown(
                          nomFichierCoach(charge.conversation.title),
                          markdownConversation(
                            charge.conversation.title,
                            charge.messages
                          )
                        );
                      })().catch(() => {
                        setMessage("L'export a échoué.");
                      });
                    }}
                    onPartager={() => {
                      void (async () => {
                        const charge = (await fetcher(
                          `${COACH_CONVERSATIONS_URL}/${conversation.id}`
                        )) as Fil;
                        await partager(
                          charge.conversation.title,
                          markdownConversation(
                            charge.conversation.title,
                            charge.messages
                          )
                        );
                      })();
                    }}
                    onRenommer={() =>
                      setRenommage({
                        id: conversation.id,
                        kind: "conversation",
                        text: conversation.title,
                      })
                    }
                  />
                </li>
              );
            })}
          </ul>
        )}
      </aside>

      {/* Zone de discussion principale — fond blanc pur pour les GIF Quizzy */}
      <div className="flex min-h-0 min-w-0 flex-1 flex-col bg-white text-slate-900">
        {/* En-tête */}
        <header className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-white px-5 py-3">
          <div className="flex items-center gap-2">
            <Button
              className="min-h-10 rounded-xl px-2.5 text-xs font-medium text-slate-700 md:hidden"
              onClick={() => setHistoriqueOuvert((valeur) => !valeur)}
              size="sm"
              type="button"
              variant="outline"
            >
              Historique
            </Button>
            <h1 className="truncate text-base font-medium text-slate-900">
              {titreActif}
            </h1>
          </div>
          <div className="w-full sm:w-64">
            <ModelSelectorCompact
              allowEmpty
              disabled={modeleEnCours}
              emptyLabel="Modèle du compte"
              fallbackToFirst={false}
              onModelChange={(modelId) => {
                void choisirModele(modelId);
              }}
              selectedModelId={modeleSelectionne}
              variant="block"
            />
          </div>
        </header>

        {/* Corps des messages ou Écran d'accueil du Coach */}
        <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-auto bg-white p-4 sm:p-6">
          {epingles.length > 0 ? (
            <div className="flex flex-col gap-1 rounded-2xl border border-amber-500/25 bg-amber-50/70 px-4 py-2.5 text-xs">
              {epingles.map((entree) => (
                <p
                  className="truncate font-medium text-slate-900"
                  key={entree.id}
                >
                  <PinIcon className="mr-1.5 inline size-3 text-amber-500" />
                  {entree.text}
                </p>
              ))}
            </div>
          ) : null}

          {/* État d'accueil si conversation vide */}
          {affiches.length === 0 && courant === null ? (
            <div className="my-auto flex flex-col items-center justify-center bg-white py-6 text-center">
              {/* Mascotte Quizzy animée sans ombre carrée */}
              <div className="relative mb-3 flex items-center justify-center bg-white">
                <Quizzy
                  className="size-36 sm:size-40"
                  pose="cheer"
                  taille="score"
                />
              </div>

              <h2 className="text-xl font-semibold text-slate-900">
                Écris une question, ou choisis une action.
              </h2>
              <p className="mt-1 max-w-sm text-xs text-slate-500">
                Je connais ta classe, ta ligue, tes fiches et tes derniers quiz
                pour t'aider à progresser chaque jour !
              </p>

              {sheetTitle && (
                <Badge
                  className="mt-3 inline-flex items-center gap-1.5 border border-q-level/30 bg-q-level/10 px-3 py-1 text-xs font-medium text-q-level"
                  tone="accent"
                >
                  <GraduationCapIcon className="size-3.5" />
                  <span>Fiche active : {sheetTitle}</span>
                </Badge>
              )}

              {/* Boutons d'actions rapides */}
              <div className="mt-6 flex max-w-lg flex-wrap justify-center gap-2.5">
                <button
                  className="flex min-h-11 items-center gap-2 rounded-2xl border border-slate-200 bg-white px-4 py-2.5 text-xs font-medium text-slate-800 transition-colors hover:border-q-level/60 hover:bg-blue-50/60 active:scale-95"
                  onClick={() => {
                    setMontrerErreurs(true);
                  }}
                  type="button"
                >
                  <LightbulbIcon className="size-4 text-amber-500" />
                  <span>Expliquer mon erreur</span>
                </button>

                <button
                  className="flex min-h-11 items-center gap-2 rounded-2xl border border-slate-200 bg-white px-4 py-2.5 text-xs font-medium text-slate-800 transition-colors hover:border-q-level/60 hover:bg-blue-50/60 active:scale-95"
                  onClick={() => {
                    setMontrerErreurs(false);
                    void demander({ intent: "summary" });
                  }}
                  type="button"
                >
                  <FileTextIcon className="size-4 text-q-level" />
                  <span>Résumer mes apprentissages</span>
                </button>

                <button
                  className="flex min-h-11 items-center gap-2 rounded-2xl border border-slate-200 bg-white px-4 py-2.5 text-xs font-medium text-slate-800 transition-colors hover:border-q-level/60 hover:bg-blue-50/60 active:scale-95"
                  onClick={() => {
                    setMontrerErreurs(false);
                    void demander({ intent: "encourage" });
                  }}
                  type="button"
                >
                  <HeartIcon className="size-4 fill-rose-500 text-rose-500" />
                  <span>M'encourager</span>
                </button>

                {sheetTitle && (
                  <button
                    className="flex min-h-11 items-center gap-2 rounded-2xl border border-q-level/40 bg-q-level/10 px-4 py-2.5 text-xs font-medium text-q-level transition-colors hover:bg-q-level/20 active:scale-95"
                    onClick={() => {
                      setMontrerErreurs(false);
                      void demander({
                        intent: "chat",
                        sheetId: sheetId ?? undefined,
                        sheetTitle: sheetTitle ?? undefined,
                        text: `Peux-tu m'expliquer en détail les points essentiels de la fiche de révision "${sheetTitle}" et me poser 2 questions d'entraînement ?`,
                      });
                    }}
                    type="button"
                  >
                    <GraduationCapIcon className="size-4" />
                    <span>Réviser cette fiche</span>
                  </button>
                )}
              </div>
            </div>
          ) : null}

          {/* Liste des bulles de messages */}
          {affiches.map((bulle) => {
            const edition =
              renommage?.kind === "message" && renommage.id === bulle.id;
            const imagesBulle = bulle.attachments ?? [];
            return (
              <div
                className={cn(
                  "flex",
                  bulle.role === "user" ? "justify-end" : "justify-start"
                )}
                key={bulle.id}
              >
                <div
                  className={cn(
                    "flex max-w-[85%] flex-col gap-2 rounded-3xl p-4 text-sm shadow-xs",
                    bulle.role === "user"
                      ? "rounded-br-sm bg-q-level text-white"
                      : "rounded-bl-sm border border-slate-200 bg-white text-slate-900"
                  )}
                >
                  {imagesBulle.length > 0 ? (
                    <div className="flex flex-wrap gap-2">
                      {imagesBulle.map((piece) => (
                        <a
                          className="block overflow-hidden rounded-xl border border-white/25 bg-white/10"
                          href={piece.url}
                          key={`${bulle.id}-${piece.url}`}
                          rel="noreferrer"
                          target="_blank"
                        >
                          <img
                            alt={piece.name}
                            className="max-h-48 max-w-56 object-cover"
                            src={piece.url}
                          />
                        </a>
                      ))}
                    </div>
                  ) : null}
                  {edition ? (
                    <form
                      className="flex flex-col gap-2"
                      onSubmit={(evenement) => {
                        evenement.preventDefault();
                        void patchMessage(bulle.id, { text: renommage.text });
                      }}
                    >
                      <textarea
                        className="field-input min-h-20 bg-white text-xs text-slate-900"
                        maxLength={bulle.role === "user" ? 2000 : 8000}
                        onChange={(evenement) =>
                          setRenommage({
                            id: bulle.id,
                            kind: "message",
                            text: evenement.target.value,
                          })
                        }
                        value={renommage.text}
                      />
                      <button
                        className="rounded-xl bg-white px-3 py-1 text-xs font-bold text-slate-900"
                        type="submit"
                      >
                        Enregistrer
                      </button>
                    </form>
                  ) : (
                    <p className="whitespace-pre-wrap leading-relaxed">
                      {bulle.text}
                    </p>
                  )}
                  {bulle.id === "epilogue" ? null : bulle.role === "user" ? (
                    <MenuMessageEleve
                      onCopier={() => {
                        void copierTexte(bulle.text);
                      }}
                      onModifier={() =>
                        setRenommage({
                          id: bulle.id,
                          kind: "message",
                          text: bulle.text,
                        })
                      }
                    />
                  ) : (
                    <MenuMessageIa
                      onCopier={() => {
                        void copierTexte(bulle.text);
                      }}
                      onExporter={() => {
                        telechargerMarkdown(
                          nomFichierCoach("coach"),
                          markdownMessage(bulle)
                        );
                      }}
                      onModifier={() =>
                        setRenommage({
                          id: bulle.id,
                          kind: "message",
                          text: bulle.text,
                        })
                      }
                      onPartager={() => {
                        void partager("Coach", bulle.text);
                      }}
                    />
                  )}
                </div>
              </div>
            );
          })}

          {courant === null ? null : (
            <div className="flex justify-start">
              <div className="max-w-[85%] whitespace-pre-wrap rounded-3xl rounded-bl-sm border border-slate-200 bg-white p-4 text-sm text-slate-900 shadow-xs">
                {courant.trim() ? (
                  courant
                ) : (
                  <span className="flex items-center gap-2.5 text-slate-500">
                    <Quizzy className="size-10" pose="think" taille="compact" />
                    <span>Le coach réfléchit…</span>
                  </span>
                )}
              </div>
            </div>
          )}
          <div ref={bas} />
        </div>

        {/* Sélecteur d'erreurs si mode explain activé */}
        {montrerErreurs ? (
          <div className="border-t border-slate-200 bg-slate-50/70 p-4">
            <div className="mb-2 flex items-center justify-between">
              <span className="text-xs font-bold text-slate-900">
                Choisis une question à analyser :
              </span>
              <button
                className="text-xs text-slate-500 hover:text-slate-900"
                onClick={() => setMontrerErreurs(false)}
                type="button"
              >
                Fermer
              </button>
            </div>
            {donnees.data.misses.length === 0 ? (
              <p className="text-xs text-slate-500">
                Fais un quiz pour que je puisse analyser tes erreurs.
              </p>
            ) : (
              <ul className="flex max-h-40 flex-col gap-2 overflow-auto">
                {donnees.data.misses.map((erreur) => (
                  <li key={`${erreur.quizId}:${erreur.questionId}`}>
                    <button
                      className="flex w-full flex-col gap-1 rounded-2xl border border-slate-200 bg-white p-2.5 text-left transition-all hover:border-q-level/60 hover:bg-blue-50/50"
                      disabled={enCours}
                      onClick={() => {
                        setMontrerErreurs(false);
                        void demander({
                          intent: "explain",
                          questionId: erreur.questionId,
                          quizId: erreur.quizId,
                        });
                      }}
                      type="button"
                    >
                      <span className="text-[10px] font-bold text-q-level">
                        {[erreur.subjectLabel, erreur.quizTitle]
                          .filter(Boolean)
                          .join(" · ")}
                      </span>
                      <span className="text-xs font-medium text-slate-900">
                        {erreur.question}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        ) : null}

        {/* Barre de saisie inférieure avec support pièces jointes images */}
        <form
          className="border-t border-slate-200 bg-white p-3 sm:p-4"
          onSubmit={(evenement) => {
            evenement.preventDefault();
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
        >
          <input
            accept={COACH_IMAGE_CONTENT_TYPES.join(",")}
            className="hidden"
            multiple
            onChange={(event) => {
              void handleFileChange(event);
            }}
            ref={fileInputRef}
            type="file"
          />

          {piecesJointes.length > 0 ? (
            <div className="mb-2 flex flex-wrap gap-2">
              {piecesJointes.map((piece, idx) => (
                <div
                  className="group relative overflow-hidden rounded-xl border border-slate-200 bg-slate-50"
                  key={`${piece.url}-${idx}`}
                >
                  <img
                    alt={piece.name}
                    className="size-16 object-cover"
                    src={piece.url}
                  />
                  <button
                    aria-label={`Retirer ${piece.name}`}
                    className="absolute top-1 right-1 flex size-5 items-center justify-center rounded-full bg-slate-900/75 text-white transition-opacity hover:bg-slate-900"
                    onClick={() =>
                      setPiecesJointes((actuelles) =>
                        actuelles.filter((_, index) => index !== idx)
                      )
                    }
                    type="button"
                  >
                    <XIcon className="size-3" />
                  </button>
                </div>
              ))}
            </div>
          ) : null}

          <div className="flex items-center gap-2 rounded-2xl border border-slate-200 bg-white px-3 py-1.5 focus-within:border-q-level focus-within:ring-2 focus-within:ring-q-level/15">
            <button
              aria-label="Joindre une image"
              className={cn(
                "shrink-0 min-h-10 min-w-10 flex items-center justify-center rounded-lg p-1.5 transition-colors sm:min-h-8 sm:min-w-8",
                hasStrictCaps && !supporteImages
                  ? "text-slate-300 hover:text-destructive"
                  : "text-slate-500 hover:text-q-level"
              )}
              disabled={enCours || complet || envoiFichier}
              onClick={() => {
                if (hasStrictCaps && !supporteImages) {
                  setMessage(COACH_IMAGES_NON_SUPPORTEES);
                  toast.error(COACH_IMAGES_NON_SUPPORTEES);
                  return;
                }
                fileInputRef.current?.click();
              }}
              title={
                hasStrictCaps && !supporteImages
                  ? COACH_IMAGES_NON_SUPPORTEES
                  : "Joindre une image"
              }
              type="button"
            >
              {envoiFichier ? (
                <Spinner label="Chargement de l'image" />
              ) : (
                <PaperclipIcon className="size-4" />
              )}
            </button>

            <Textarea
              className="max-h-28 min-h-9 flex-1 resize-none border-0 bg-transparent py-2 text-sm text-slate-900 shadow-none placeholder:text-slate-400 focus:ring-0 focus:outline-none"
              disabled={enCours || complet}
              id="quizzly-coach-saisie"
              maxLength={2000}
              onChange={(evenement) => setBrouillon(evenement.target.value)}
              onKeyDown={(evenement) => {
                if (evenement.key === "Enter" && !evenement.shiftKey) {
                  evenement.preventDefault();
                  evenement.currentTarget.form?.requestSubmit();
                }
              }}
              onPaste={handlePaste}
              placeholder="Écris au Coach"
              rows={1}
              value={brouillon}
            />

            <Button
              className={cn(
                "flex min-h-10 shrink-0 items-center gap-1.5 rounded-xl px-4 text-xs font-medium sm:min-h-8",
                (brouillon.trim().length > 0 || piecesJointes.length > 0) &&
                  !enCours &&
                  !complet &&
                  !envoiFichier
                  ? "cursor-pointer bg-q-level text-white hover:opacity-90"
                  : "cursor-not-allowed bg-slate-100 text-slate-400"
              )}
              disabled={
                enCours ||
                complet ||
                envoiFichier ||
                (brouillon.trim().length === 0 && piecesJointes.length === 0)
              }
              size="sm"
              type="submit"
              variant="solid"
            >
              <SendIcon className="size-3.5" />
              <span>Envoyer</span>
            </Button>
          </div>

          {hasStrictCaps && !supporteImages ? (
            <p className="mt-1.5 text-center text-[11px] text-slate-500">
              {COACH_IMAGES_NON_SUPPORTEES}
            </p>
          ) : null}
          {complet ? (
            <p className="mt-2 text-center text-xs text-slate-500">
              Cette conversation est complète. Ouvre-en une nouvelle.
            </p>
          ) : null}
          {message ? (
            <p className="mt-2 text-center text-xs text-destructive">
              {message}
            </p>
          ) : null}
        </form>
      </div>
    </section>
  );
}
