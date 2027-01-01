import {
  AlertCircleIcon as AlertCircle,
  BookHeartIcon as BookHeart,
  CopyIcon as Copy,
  Loader2Icon as Loader2,
  PinIcon as Pin,
  PinOffIcon as PinOff,
  UserPlusIcon as UserPlus,
} from "@mdevs/icons";
import type React from "react";
import { buildBookJoinLink } from "@/components/vibe/common/bookCode";
import { htmlToPlainText } from "@/components/vibe/common/RichContent";
import { PostCard } from "@/components/vibe/feed/PostCard";
import { ApiService } from "@/lib/vibe/services/api";
import { haptics } from "@/lib/vibe/services/haptics";
import { NotificationService } from "@/lib/vibe/services/notificationService";
import type {
  VibeBook,
  VibeBookMember,
  VibeBookPost,
} from "@/lib/vibe/types/vibe";
import { BookDetailHeader, BookShareModal } from "./BooksPageModals";

/**
 * Vue détaillée d'un Livre collaboratif : en-tête, Vibes épinglées/normales,
 * discussion de groupe et modale de partage.
 */
export function BooksDetailView({
  book,
  bookId,
  confirmDialog,
  copyText,
  error,
  handleDeleteBook,
  handleKickBookMember,
  handleLeaveBook,
  handleRegenerateCode,
  handleRemoveFromBook,
  handleSendBookTo,
  handleTogglePinBookPost,
  handleTransferOwnership,
  isJoining,
  isLeaving,
  isLoadingPosts,
  isOwnerOf,
  isRegenerating,
  isSaving,
  isSendingBook,
  members,
  navigate,
  openEdit,
  pinningId,
  posts,
  RenderBookIcon,
  sendGroups,
  sendQuery,
  sendResults,
  setBook,
  setPosts,
  setSendQuery,
  setShareOpen,
  setShareTab,
  shareOpen,
  shareTab,
}: {
  book: VibeBook | null;
  bookId: string;
  confirmDialog: React.ReactNode;
  copyText: (text: string, label: string) => void;
  error: string | null;
  handleDeleteBook: (b: VibeBook) => void;
  handleKickBookMember: (member: VibeBookMember) => void;
  handleLeaveBook: (b: VibeBook, fromDetail?: boolean) => void;
  handleRegenerateCode: () => void;
  handleRemoveFromBook: (postId: string) => void;
  handleSendBookTo: (target: {
    kind: "user" | "group";
    id: string | number;
    label: string;
  }) => void;
  handleTogglePinBookPost: (post: VibeBookPost) => void;
  handleTransferOwnership: (member: VibeBookMember) => void;
  isJoining: boolean;
  isLeaving: boolean;
  isLoadingPosts: boolean;
  isOwnerOf: (b?: VibeBook | null) => boolean;
  isRegenerating: boolean;
  isSaving: boolean;
  isSendingBook: boolean;
  members: VibeBookMember[];
  navigate: (to: string) => void;
  openEdit: (b: VibeBook) => void;
  pinningId: string | null;
  posts: VibeBookPost[];
  RenderBookIcon: React.ComponentType<{
    icon?: string | null;
    className?: string;
  }>;
  sendGroups: Array<{ id: string; name: string; avatar_url?: string }>;
  sendQuery: string;
  sendResults: Array<{
    id: string | number;
    username: string;
    display_name?: string;
    avatar_url?: string;
  }>;
  setBook: React.Dispatch<React.SetStateAction<VibeBook | null>>;
  setPosts: React.Dispatch<React.SetStateAction<VibeBookPost[]>>;
  setSendQuery: (value: string) => void;
  setShareOpen: (open: boolean) => void;
  setShareTab: (tab: "invite" | "send") => void;
  shareOpen: boolean;
  shareTab: "invite" | "send";
}) {
  const shareLink = book?.join_code ? buildBookJoinLink(book.join_code) : "";
  const owner = isOwnerOf(book);
  // Lecteur d'un Livre public (non-membre): lecture seule (pas d'invitation, de sortie ni d'épinglage)
  const memberOf = book ? book.is_member !== false : true;
  const pinnedPosts = posts.filter((p) => Boolean(p.is_pinned));
  const regularPosts = posts.filter((p) => !p.is_pinned);

  const renderBookPostRow = (p: VibeBookPost) => (
    <div key={p.id}>
      <div className="flex items-center gap-1.5 px-4 pt-2.5 text-[10px] text-zinc-600">
        {p.added_by_username && (
          <>
            <UserPlus className="w-3 h-3" />
            <span>
              Ajouté par{" "}
              <button
                className="text-zinc-400 hover:text-white hover:underline"
                onClick={() => navigate(`/@${p.added_by_username}`)}
              >
                @{p.added_by_username}
              </button>
            </span>
          </>
        )}
        <span className="ml-auto flex items-center gap-1.5">
          {memberOf && (
            <button
              className={`p-1 rounded-full transition-colors ${p.is_pinned ? "text-amber-400 hover:text-amber-300" : "text-zinc-600 hover:text-white"}`}
              disabled={pinningId === p.id}
              onClick={() => handleTogglePinBookPost(p)}
              title={
                p.is_pinned
                  ? "Désépingler"
                  : "Épingler en haut du Livre (max 3)"
              }
            >
              {pinningId === p.id ? (
                <Loader2 className="w-3 h-3 animate-spin" />
              ) : p.is_pinned ? (
                <PinOff className="w-3 h-3" />
              ) : (
                <Pin className="w-3 h-3" />
              )}
            </button>
          )}
          <button
            className="p-1 rounded-full text-zinc-600 hover:text-white transition-colors"
            onClick={() =>
              copyText(
                htmlToPlainText(String(p.content || "")) +
                  (p.added_by_username ? `\n— @${p.added_by_username}` : ""),
                "Texte de la Vibe"
              )
            }
            title="Copier le texte de la Vibe (avec attribution)"
          >
            <Copy className="w-3 h-3" />
          </button>
        </span>
      </div>
      <PostCard
        onPostDeleted={(id) =>
          setPosts((list) => list.filter((x) => String(x.id) !== String(id)))
        }
        onRemoveFromBook={
          memberOf ? (id) => handleRemoveFromBook(id) : undefined
        }
        post={p}
      />
    </div>
  );

  // Discussion du Livre: ouvre la conversation du Livre dans Messages
  // (créée automatiquement à la création/adhésion, mécanismes de groupe).
  const openBookDiscussion = async () => {
    let convId = book?.conversation_id || null;
    if (!convId && bookId) {
      // Le champ peut manquer (page chargée avant la création): nouvelle tentative
      try {
        const res = await ApiService.getBookPosts(bookId);
        if (res.book) setBook(res.book);
        convId = res.book?.conversation_id || null;
      } catch {}
    }
    if (!convId) {
      NotificationService.showInAppToast(
        "Discussion",
        "Discussion en préparation — rechargez la page.",
        "info"
      );
      return;
    }
    navigate(`/messages?conv=group:${convId}`);
  };

  return (
    <div
      className="flex-1 border-r border-zinc-800 min-h-dvh bg-black pb-16 md:pb-0"
      data-app-update-blocked={
        isRegenerating || isSaving || isJoining || isLeaving || isSendingBook
      }
    >
      <div className="flex min-h-dvh">
        <div className="flex-1 min-w-0">
          <BookDetailHeader
            book={book}
            copyText={copyText}
            handleDeleteBook={handleDeleteBook}
            handleLeaveBook={handleLeaveBook}
            haptics={haptics}
            isLeaving={isLeaving}
            memberOf={memberOf}
            members={members}
            navigate={navigate}
            openBookDiscussion={openBookDiscussion}
            openEdit={openEdit}
            owner={owner}
            posts={posts}
            RenderBookIcon={RenderBookIcon}
            setShareOpen={setShareOpen}
          />

          {error && (
            <div className="px-4 pt-3">
              <div className="flex items-center gap-2 text-xs text-red-400 bg-red-950/30 border border-red-900/50 rounded-xl px-3 py-2">
                <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                <span>{error}</span>
              </div>
            </div>
          )}

          {isLoadingPosts ? (
            <div className="flex items-center justify-center py-20 text-zinc-500">
              <Loader2 className="w-6 h-6 animate-spin" />
            </div>
          ) : posts.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-24 px-6 text-center space-y-3">
              <span className="p-4 rounded-full bg-zinc-900 text-zinc-500">
                <BookHeart className="w-8 h-8" />
              </span>
              <p className="text-sm text-zinc-400">
                Ce Livre est vide pour l'instant.
              </p>
              <p className="text-xs text-zinc-600 max-w-xs">
                Enregistrez vos Vibe préférées avec le bouton « Livre» sous une
                publication — chaque membre peut enrichir le Livre.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-zinc-800">
              {pinnedPosts.length > 0 && (
                <div className="px-4 pt-3 pb-0.5 flex items-center gap-1.5 text-[10px] uppercase tracking-wide text-amber-400 font-bold">
                  <Pin className="w-3 h-3" /> Épinglés
                </div>
              )}
              {pinnedPosts.map(renderBookPostRow)}
              {pinnedPosts.length > 0 && regularPosts.length > 0 && (
                <div className="px-4 pt-3 pb-0.5 text-[10px] uppercase tracking-wide text-zinc-600 font-bold">
                  Toutes les Vibes
                </div>
              )}
              {regularPosts.map(renderBookPostRow)}
            </div>
          )}
        </div>
      </div>

      {/* ─── Modale de partage / invitation ─── */}
      <BookShareModal
        book={book}
        copyText={copyText}
        handleKickBookMember={handleKickBookMember}
        handleRegenerateCode={handleRegenerateCode}
        handleSendBookTo={handleSendBookTo}
        handleTransferOwnership={handleTransferOwnership}
        isRegenerating={isRegenerating}
        isSendingBook={isSendingBook}
        members={members}
        navigate={navigate}
        owner={owner}
        sendGroups={sendGroups}
        sendQuery={sendQuery}
        sendResults={sendResults}
        setSendQuery={setSendQuery}
        setShareOpen={setShareOpen}
        setShareTab={setShareTab}
        shareLink={shareLink}
        shareOpen={shareOpen}
        shareTab={shareTab}
      />
      {confirmDialog}
    </div>
  );
}
