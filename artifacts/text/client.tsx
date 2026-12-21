import { DownloadIcon, FileTextIcon } from "@mdevs/icons";
import { toast } from "sonner";
import { Artifact } from "@/components/chat/create-artifact";
import { DiffView } from "@/components/chat/diffview";
import { DocumentSkeleton } from "@/components/chat/document-skeleton";
import {
  ClockRewind,
  CopyIcon,
  MessageIcon,
  PenIcon,
  RedoIcon,
  UndoIcon,
} from "@/components/chat/icons";
import { Editor } from "@/components/chat/text-editor";
import type { Suggestion } from "@/lib/db/schema";
import { getSuggestions } from "../actions";

type TextArtifactMetadata = {
  suggestions: Suggestion[];
};

export const textArtifact = new Artifact<"text", TextArtifactMetadata>({
  actions: [
    {
      description: "Voir les modifications",
      icon: <ClockRewind size={18} />,
      isDisabled: ({ currentVersionIndex }) => {
        if (currentVersionIndex === 0) {
          return true;
        }

        return false;
      },
      onClick: ({ handleVersionChange }) => {
        handleVersionChange("toggle");
      },
    },
    {
      description: "Voir la version précédente",
      icon: <UndoIcon size={18} />,
      isDisabled: ({ currentVersionIndex }) => {
        if (currentVersionIndex === 0) {
          return true;
        }

        return false;
      },
      onClick: ({ handleVersionChange }) => {
        handleVersionChange("prev");
      },
    },
    {
      description: "Voir la version suivante",
      icon: <RedoIcon size={18} />,
      isDisabled: ({ isCurrentVersion }) => {
        if (isCurrentVersion) {
          return true;
        }

        return false;
      },
      onClick: ({ handleVersionChange }) => {
        handleVersionChange("next");
      },
    },
    {
      description: "Copier dans le presse-papiers",
      icon: <CopyIcon size={18} />,
      onClick: ({ content }) => {
        navigator.clipboard.writeText(content);
        toast.success("Copié dans le presse-papiers !");
      },
    },
    {
      description: "Exporter en Markdown (.md)",
      icon: <DownloadIcon className="size-4" />,
      onClick: ({ content, documentId, title }) => {
        if (documentId && documentId !== "init") {
          window.open(
            `/api/document/export?id=${encodeURIComponent(documentId)}&format=md`,
            "_blank",
            "noopener,noreferrer"
          );
          return;
        }
        const blob = new Blob([content], {
          type: "text/markdown;charset=utf-8",
        });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = `${(title || "rapport").replace(/[^a-z0-9-_]+/gi, "-").toLowerCase()}.md`;
        a.click();
        URL.revokeObjectURL(url);
        toast.success("Export Markdown téléchargé.");
      },
    },
    {
      description: "Exporter en PDF",
      icon: <FileTextIcon className="size-4" />,
      isDisabled: ({ documentId }) => !documentId || documentId === "init",
      onClick: ({ documentId }) => {
        if (!documentId || documentId === "init") {
          toast.info("Enregistrez d'abord le document pour l'exporter en PDF.");
          return;
        }
        window.open(
          `/api/document/export?id=${encodeURIComponent(documentId)}&format=pdf`,
          "_blank",
          "noopener,noreferrer"
        );
      },
    },
  ],
  content: ({
    mode,
    status,
    content,
    isCurrentVersion,
    currentVersionIndex,
    onSaveContent,
    getDocumentContentById,
    isLoading,
    metadata,
  }) => {
    if (isLoading) {
      return <DocumentSkeleton artifactKind="text" />;
    }

    if (mode === "diff") {
      const selectedContent = getDocumentContentById(currentVersionIndex);
      const prevContent =
        currentVersionIndex > 0
          ? getDocumentContentById(currentVersionIndex - 1)
          : selectedContent;

      return (
        <div className="flex flex-row px-4 py-8 md:px-16 md:py-12 lg:px-20">
          <DiffView newContent={selectedContent} oldContent={prevContent} />
        </div>
      );
    }

    return (
      <div className="flex flex-row px-4 py-8 md:px-16 md:py-12 lg:px-20">
        <Editor
          content={content}
          currentVersionIndex={currentVersionIndex}
          isCurrentVersion={isCurrentVersion}
          onSaveContent={onSaveContent}
          status={status}
          suggestions={isCurrentVersion && metadata ? metadata.suggestions : []}
        />

        {metadata?.suggestions && metadata.suggestions.length > 0 ? (
          <div className="h-dvh w-12 shrink-0 md:hidden" />
        ) : null}
      </div>
    );
  },
  description:
    "Utile pour le contenu textuel, comme la rédaction d'essais et d'e-mails.",
  initialize: async ({ documentId, setMetadata }) => {
    const suggestions = await getSuggestions({ documentId });

    setMetadata({
      suggestions,
    });
  },
  kind: "text",
  onStreamPart: ({ streamPart, setMetadata, setArtifact }) => {
    if (streamPart.type === "data-suggestion") {
      setMetadata((metadata) => ({
        suggestions: [...metadata.suggestions, streamPart.data],
      }));
    }

    if (streamPart.type === "data-textDelta") {
      setArtifact((draftArtifact) => ({
        ...draftArtifact,
        content: draftArtifact.content + streamPart.data,
        isVisible: true,
        status: "streaming",
      }));
    }
  },
  toolbar: [
    {
      description: "Ajouter une touche finale",
      icon: <PenIcon />,
      onClick: ({ sendMessage }) => {
        sendMessage({
          parts: [
            {
              text: "Ajoute une touche finale, vérifie la grammaire, ajoute des titres de section pour mieux structurer et assure-toi que tout se lit aisément.",
              type: "text",
            },
          ],
          role: "user",
        });
      },
    },
    {
      description: "Demander des suggestions",
      icon: <MessageIcon />,
      onClick: ({ sendMessage }) => {
        sendMessage({
          parts: [
            {
              text: "Propose des suggestions qui pourraient améliorer ce texte.",
              type: "text",
            },
          ],
          role: "user",
        });
      },
    },
  ],
});
