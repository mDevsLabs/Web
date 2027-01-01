import {
  AlertCircleIcon as AlertCircle,
  Loader2Icon as Loader2,
  LogOutIcon as LogOut,
  PencilIcon as Pencil,
  SparklesIcon as Sparkles,
  Trash2Icon as Trash2,
  UsersIcon as Users,
} from "@mdevs/icons";
import type React from "react";

type BookGridItem = {
  icon?: string | null;
  id: string;
  items_count?: number | null;
  members_count?: number | null;
  title: string;
};

export function BooksContentGrid({
  books,
  error,
  isLoading,
  isOwnerOf,
  maxBooks,
  onCreate,
  onDelete,
  onEdit,
  onJoinCode,
  onLeave,
  onOpen,
  ownedCount,
  renderIcon,
}: {
  books: BookGridItem[];
  error: string | null;
  isLoading: boolean;
  isOwnerOf: (book: any) => boolean;
  maxBooks: number;
  onCreate: () => void;
  onDelete: (book: any) => void;
  onEdit: (book: any) => void;
  onJoinCode: () => void;
  onLeave: (book: any) => void;
  onOpen: (id: string) => void;
  ownedCount: number;
  renderIcon: React.FC<{ className?: string; icon?: string | null }>;
}) {
  const RenderIcon = renderIcon;
  return (
    <>
      {(error ||
        (!isLoading && ownedCount >= maxBooks && books.length > 0)) && (
        <div className="px-4 pt-3 space-y-2">
          {error && (
            <div className="flex items-center gap-2 text-xs text-red-400 bg-red-950/30 border border-red-900/50 rounded-xl px-3 py-2">
              <AlertCircle className="w-3.5 h-3.5 shrink-0" />
              <span>{error}</span>
            </div>
          )}
          {!isLoading && ownedCount >= maxBooks && books.length > 0 && (
            <div className="flex items-center gap-2 text-xs text-zinc-400 bg-zinc-900/60 border border-zinc-800 rounded-xl px-3 py-2">
              <Users className="w-3.5 h-3.5 shrink-0" />
              <span>
                Limite de {maxBooks} Livres possédés atteinte — vous pouvez
                toujours en rejoindre d'autres.
              </span>
            </div>
          )}
        </div>
      )}

      {isLoading ? (
        <div className="flex items-center justify-center py-20 text-zinc-500">
          <Loader2 className="w-6 h-6 animate-spin" />
        </div>
      ) : books.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-24 px-6 text-center space-y-3">
          <span className="p-4 rounded-full bg-zinc-900 text-zinc-500">
            <Sparkles className="w-8 h-8" />
          </span>
          <p className="text-sm text-zinc-400">
            Créez ou rejoignez votre premier Livre
          </p>
          <p className="text-xs text-zinc-600 max-w-xs">
            Un Livre regroupe vos « Vibe préférées»: créez le vôtre, invitez des
            amis avec un lien, et enrichissez-le ensemble.
          </p>
          <div className="flex items-center gap-2 mt-2">
            <button
              className="py-2 px-5 rounded-full bg-white text-black text-xs font-bold"
              onClick={onCreate}
              style={{ backgroundColor: "var(--vibe-accent, #ffffff)" }}
              type="button"
            >
              Créer un Livre
            </button>
            <button
              className="flex items-center gap-1.5 py-2 px-5 rounded-full border border-zinc-800 text-xs text-zinc-300 hover:text-white hover:border-zinc-600"
              onClick={onJoinCode}
              type="button"
            >
              <Users className="w-3.5 h-3.5" />
              Rejoindre un Livre
            </button>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-4">
          {books.map((b) => {
            const owner = isOwnerOf(b);
            return (
              <div
                className="group relative border border-zinc-800 rounded-3xl p-5 bg-zinc-950/60 hover:bg-zinc-900/70 hover:border-zinc-700 transition-all cursor-pointer"
                key={b.id}
                onClick={() => onOpen(b.id)}
              >
                <div className="flex items-start justify-between">
                  <div className="flex items-center gap-2">
                    <span className="p-2.5 rounded-2xl text-zinc-200 bg-zinc-500/10 border border-zinc-400/20">
                      <RenderIcon className="w-5 h-5" icon={b.icon} />
                    </span>
                    {(b.members_count || 0) > 1 && (
                      <span className="flex items-center gap-1 text-[9px] font-bold px-2 py-0.5 rounded-full bg-zinc-800/80 text-zinc-300 border border-zinc-700">
                        <Users className="w-2.5 h-2.5" />
                        {b.members_count}
                      </span>
                    )}
                    {!owner && (
                      <span className="text-[9px] font-bold px-2 py-0.5 rounded-full bg-zinc-500/10 text-zinc-200 border border-zinc-400/30">
                        Partagé
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                    {owner ? (
                      <>
                        <button
                          className="p-1.5 rounded-full text-zinc-500 hover:text-white hover:bg-zinc-800"
                          onClick={(e) => {
                            e.stopPropagation();
                            onEdit(b);
                          }}
                          title="Renommer le Livre"
                          type="button"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        <button
                          className="p-1.5 rounded-full text-zinc-500 hover:text-red-400 hover:bg-red-950/40"
                          onClick={(e) => {
                            e.stopPropagation();
                            onDelete(b);
                          }}
                          title="Supprimer le Livre"
                          type="button"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </>
                    ) : (
                      <button
                        className="p-1.5 rounded-full text-zinc-500 hover:text-red-400 hover:bg-red-950/40"
                        onClick={(e) => {
                          e.stopPropagation();
                          onLeave(b);
                        }}
                        title="Quitter le Livre"
                        type="button"
                      >
                        <LogOut className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
                <h3 className="mt-3 text-sm font-bold text-white truncate">
                  {b.title}
                </h3>
                <p className="text-xs text-zinc-500 mt-0.5">
                  {b.items_count || 0} Vibe enregistrée
                  {(b.items_count || 0) > 1 ? "s" : ""}
                  {owner ? " · votre Livre" : " · rejoint"}
                </p>
              </div>
            );
          })}
        </div>
      )}
    </>
  );
}
