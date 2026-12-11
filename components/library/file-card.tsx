import {
  CheckSquareIcon,
  CopyIcon,
  DownloadIcon,
  Edit2Icon,
  EyeIcon,
  MoreHorizontalIcon,
  PinIcon,
  SparklesIcon,
  SquareIcon,
  Trash2Icon,
} from "@mdevs/icons";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  CATEGORY_ICONS,
  type CloudFile,
  formatBytes,
  formatDate,
  getFileCategory,
} from "./library-types";

export function FileCard({
  currentModelSupportsFiles,
  file,
  isPinned,
  isSelected,
  onAskAI,
  onCopyLink,
  onDelete,
  onOpenPreview,
  onRename,
  onSelect,
  onTogglePin,
}: {
  currentModelSupportsFiles: boolean;
  file: CloudFile;
  isPinned: boolean;
  isSelected: boolean;
  onAskAI: (file: CloudFile) => void;
  onCopyLink: (url: string) => void;
  onDelete: (file: CloudFile) => void;
  onOpenPreview: (file: CloudFile) => void;
  onRename: (file: CloudFile) => void;
  onSelect: (id: string) => void;
  onTogglePin: (id: string) => void;
}) {
  const isImage = file.mime_type.startsWith("image/");
  const category = getFileCategory(file.mime_type, file.original_name);
  const CategoryIcon = CATEGORY_ICONS[category];

  return (
    <figure
      className={`surface-card group relative mb-4 break-inside-avoid transition-all ${
        isSelected
          ? "border-primary ring-1 ring-primary"
          : "hover:shadow-sm"
      }`}
      data-flush="true"
      data-interactive="true"
    >
      {/* Vignette + nom du fichier unifiés sur un seul bouton tabulable */}
      <button
        aria-label={`Ouvrir l'aperçu de ${file.original_name}`}
        className="group/open block w-full cursor-pointer text-left"
        onClick={() => onOpenPreview(file)}
        type="button"
      >
        {isImage ? (
          <img
            alt={file.original_name}
            className="max-h-56 w-full bg-muted/30 object-cover"
            loading="lazy"
            src={file.url}
          />
        ) : (
          <div className="flex aspect-[4/3] w-full flex-col items-center justify-center gap-2 bg-muted/30 text-muted-foreground">
            <CategoryIcon className="size-8" />
            <span className="px-3 text-[10px] font-mono uppercase tracking-wider">
              {file.original_name.split(".").pop() || "fichier"}
            </span>
          </div>
        )}
        <span className="block truncate px-3 pt-3 text-xs font-medium text-foreground group-hover/open:underline">
          {file.original_name}
        </span>
      </button>

      <figcaption className="flex items-center gap-1.5 px-3 pb-3 pt-0.5 text-[11px] text-muted-foreground">
        {formatBytes(file.size_bytes)}
        <span aria-hidden="true">·</span>
        {formatDate(file.uploaded_at)}
        {isPinned && (
          <span className="ml-auto flex items-center gap-0.5 text-warning">
            <PinIcon className="size-3 fill-warning" />
            Favori
          </span>
        )}
      </figcaption>

      {/* Sélection (révélée au survol ou focus dans la carte, ou si sélection active) */}
      <button
        aria-label={
          isSelected
            ? `Désélectionner ${file.original_name}`
            : `Sélectionner ${file.original_name}`
        }
        aria-pressed={isSelected}
        className={`absolute left-0.5 top-0.5 z-10 flex size-11 cursor-pointer items-center justify-center transition-opacity ${
          isSelected
            ? "opacity-100"
            : "pointer-events-none opacity-0 group-hover:pointer-events-auto group-hover:opacity-100 group-focus-within:pointer-events-auto group-focus-within:opacity-100 focus-visible:pointer-events-auto focus-visible:opacity-100"
        }`}
        onClick={() => onSelect(file.id)}
        type="button"
      >
        <span className="flex size-7 items-center justify-center rounded-md bg-background/85 shadow-xs backdrop-blur-sm">
          {isSelected ? (
            <CheckSquareIcon className="size-4 text-primary" />
          ) : (
            <SquareIcon className="size-4 text-muted-foreground" />
          )}
        </span>
      </button>

      {/* Actions rapides au survol ou au focus dans la carte */}
      <div className="absolute right-0.5 top-0.5 z-10 flex items-center opacity-100 transition-opacity sm:pointer-events-none sm:opacity-0 sm:group-hover:pointer-events-auto sm:group-hover:opacity-100 sm:group-focus-within:pointer-events-auto sm:group-focus-within:opacity-100">
        <button
          aria-label={
            isPinned
              ? `Retirer ${file.original_name} des favoris`
              : `Ajouter ${file.original_name} aux favoris`
          }
          aria-pressed={isPinned}
          className={`flex size-11 cursor-pointer items-center justify-center transition-colors ${
            isPinned
              ? "text-warning"
              : "text-muted-foreground hover:text-foreground"
          }`}
          onClick={() => onTogglePin(file.id)}
          type="button"
        >
          <span className="flex size-7 items-center justify-center rounded-md bg-background/85 shadow-xs backdrop-blur-sm">
            <PinIcon className={`size-4 ${isPinned ? "fill-warning" : ""}`} />
          </span>
        </button>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button
              aria-label={`Actions pour ${file.original_name}`}
              className="flex size-11 cursor-pointer items-center justify-center text-muted-foreground transition-colors hover:text-foreground"
              type="button"
            >
              <span className="flex size-7 items-center justify-center rounded-md bg-background/85 shadow-xs backdrop-blur-sm">
                <MoreHorizontalIcon className="size-4" />
              </span>
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-52">
            <DropdownMenuItem
              className="cursor-pointer gap-2"
              onClick={() => onOpenPreview(file)}
            >
              <EyeIcon className="size-4" />
              Aperçu
            </DropdownMenuItem>
            <DropdownMenuItem
              className="cursor-pointer gap-2"
              disabled={!currentModelSupportsFiles}
              onClick={() => onAskAI(file)}
            >
              <SparklesIcon className="size-4" />
              Analyser avec l'IA
            </DropdownMenuItem>
            <DropdownMenuItem
              className="cursor-pointer gap-2"
              onClick={() => onRename(file)}
            >
              <Edit2Icon className="size-4" />
              Renommer
            </DropdownMenuItem>
            <DropdownMenuItem
              className="cursor-pointer gap-2"
              onClick={() => onCopyLink(file.url)}
            >
              <CopyIcon className="size-4" />
              Copier le lien
            </DropdownMenuItem>
            <DropdownMenuItem asChild className="cursor-pointer gap-2">
              <a href={file.url} rel="noopener noreferrer" target="_blank">
                <DownloadIcon className="size-4" />
                Télécharger
              </a>
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              className="cursor-pointer gap-2 text-destructive focus:text-destructive"
              onClick={() => onDelete(file)}
            >
              <Trash2Icon className="size-4" />
              Supprimer
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </figure>
  );
}
