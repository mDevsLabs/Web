/**
 * ============================================================================
 * VIBE SOCIAL PLATFORM — BOOKS PAGE (src/pages/BooksPage.tsx)
 * « Livres»: collections de Vibe préférées (max 5 possédés par compte),
 * COLLABORATIVES. Liste (possédés + rejoints), vue d'un Livre (Vibe partagées
 * + membres + attribution), création, édition, suppression (créateur),
 * jointure par lien/code, partage, sortie (membres).
 * ============================================================================
 */

import {
  BookHeartIcon as BookHeart,
  ChevronDownIcon as ChevronDown,
  KeyRoundIcon as KeyRound,
  Link2Icon as Link2,
  PlusIcon as Plus,
  UsersIcon as Users,
} from "@mdevs/icons";
import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  buildBookJoinLink,
  extractBookCode,
  isValidBookCode,
} from "@/components/vibe/common/bookCode";
import { getBookIcon } from "@/components/vibe/common/bookIcons";
import { useConfirmDialog } from "@/components/vibe/common/ConfirmDialog";
import { BooksContentGrid } from "@/components/vibe/pages/BooksContentGrid";
import {
  DEFAULT_IDLE_DELAY_MS,
  useIdle,
  usePageVisible,
} from "@/hooks/use-idle";
import { useAuth } from "@/lib/vibe/context/AuthContext";
import { useRealtimeConnected } from "@/lib/vibe/hooks/useRealtimeConnected";
import { ApiService } from "@/lib/vibe/services/api";
import { haptics } from "@/lib/vibe/services/haptics";
import { NotificationService } from "@/lib/vibe/services/notificationService";
import type {
  VibeBook,
  VibeBookMember,
  VibeBookPost,
} from "@/lib/vibe/types/vibe";
import { useNavigate, useParams } from "../router";

import { BooksDetailView } from "./BooksDetailView";
import { BooksCreateJoinModals } from "./BooksPageModals";

function RenderBookIcon({
  icon,
  className,
}: {
  icon?: string | null;
  className?: string;
}) {
  const IconComponent = getBookIcon(icon || "BookHeart");
  return React.createElement(IconComponent, { className });
}

const isOwnerOf = (b?: VibeBook | null) => b?.is_owner !== false;

export const BooksPage: React.FC<{
  hydration?: import("@/lib/vibe/types/vibe").VibeHydrationSeed<unknown>;
}> = ({ hydration }) => {
  const navigate = useNavigate();
  const { user } = useAuth();
  const { bookId } = useParams<{ bookId?: string }>();

  const [books, setBooks] = useState<VibeBook[]>([]);
  const [maxBooks, setMaxBooks] = useState(5);
  const [ownedCount, setOwnedCount] = useState(0);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Menu « Plus» (créer / rejoindre)
  const [menuOpen, setMenuOpen] = useState(false);
  const [joinSubmenuOpen, setJoinSubmenuOpen] = useState(false);

  // Création / édition
  const [showCreate, setShowCreate] = useState(false);
  const [editingBook, setEditingBook] = useState<VibeBook | null>(null);
  const [formTitle, setFormTitle] = useState("");
  const [formIcon, setFormIcon] = useState("BookHeart");
  const [formIsPublic, setFormIsPublic] = useState(false);
  const [isSaving, setIsSaving] = useState(false);

  // Jointure par lien / code
  const [joinMode, setJoinMode] = useState<"link" | "code" | null>(null);
  const [joinValue, setJoinValue] = useState("");
  const [isJoining, setIsJoining] = useState(false);
  const [joinError, setJoinError] = useState<string | null>(null);

  // Vue d'un Livre
  const [book, setBook] = useState<VibeBook | null>(null);
  const [posts, setPosts] = useState<VibeBookPost[]>([]);
  const [members, setMembers] = useState<VibeBookMember[]>([]);
  const [isLoadingPosts, setIsLoadingPosts] = useState(false);

  // Partage / sortie / régénération
  const [shareOpen, setShareOpen] = useState(false);
  const [isRegenerating, setIsRegenerating] = useState(false);
  const [isLeaving, setIsLeaving] = useState(false);
  // Épingles et envoi par message
  const [pinningId, setPinningId] = useState<string | null>(null);
  const [shareTab, setShareTab] = useState<"invite" | "send">("invite");
  const [sendQuery, setSendQuery] = useState("");
  const [sendResults, setSendResults] = useState<
    Array<{
      id: string | number;
      username: string;
      display_name?: string;
      avatar_url?: string;
    }>
  >([]);
  const [sendGroups, setSendGroups] = useState<
    Array<{ id: string; name: string; avatar_url?: string }>
  >([]);
  const [isSendingBook, setIsSendingBook] = useState(false);
  const sendDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const { confirm, confirmDialog } = useConfirmDialog();

  // Graine serveur (liste de premier écran) — consommée une fois, seulement
  // si l'on ouvre la liste (pas le détail d'un Livre).
  const booksSeedConsumedRef = useRef(false);
  const fetchBooks = useCallback(
    (silent = false) => {
      if (!silent) {
        setIsLoading(true);
        setError(null);
      }
      const seedOk =
        !booksSeedConsumedRef.current &&
        !bookId &&
        hydration?.data &&
        (hydration.as === null
          ? !user
          : !user || String(hydration.as) === String(user.id ?? ""));
      if (seedOk) {
        booksSeedConsumedRef.current = true;
        const res = hydration!.data as {
          books?: VibeBook[];
          maxBooks?: number;
          ownedCount?: number;
        };
        const list = res.books || [];
        setBooks(list);
        setMaxBooks(res.maxBooks || 5);
        setOwnedCount(
          res.ownedCount ?? list.filter((b) => b.is_owner !== false).length
        );
        ApiService.seedCache("/v1/books", res);
        if (!silent) {
          setIsLoading(false);
        }
        return;
      }
      ApiService.getBooks()
        .then((res) => {
          const list = res.books || [];
          setBooks(list);
          setMaxBooks(res.maxBooks || 5);
          setOwnedCount(
            res.ownedCount ?? list.filter((b) => b.is_owner !== false).length
          );
        })
        .catch((err: any) => {
          if (!silent)
            setError(err?.message || "Impossible de charger vos Livres.");
        })
        .finally(() => {
          if (!silent) setIsLoading(false);
        });
    },
    [bookId, hydration, user]
  );

  const fetchBookDetail = useCallback(
    (silent = false) => {
      if (!bookId) return;
      ApiService.getBookPosts(bookId)
        .then((res) => {
          setBook(res.book || null);
          setPosts(res.posts || []);
          setMembers(res.members || []);
        })
        .catch((err: any) => {
          if (!silent) setError(err?.message || "Livre introuvable.");
        })
        .finally(() => {
          if (!silent) setIsLoadingPosts(false);
        });
    },
    [bookId]
  );

  useEffect(() => {
    if (!bookId) fetchBooks();
  }, [bookId, fetchBooks]);

  useEffect(() => {
    if (!bookId) return;
    setIsLoadingPosts(true);
    fetchBookDetail();
  }, [bookId, fetchBookDetail]);

  const isVisible = usePageVisible();
  const isIdle = useIdle(DEFAULT_IDLE_DELAY_MS);
  const isRealtimeConnected = useRealtimeConnected();
  const canPoll = isVisible && !isIdle && !isRealtimeConnected;
  const wasActiveRef = useRef(isVisible && !isIdle);

  const refreshBooks = useCallback(() => {
    if (document.hidden) return;
    if (bookId) fetchBookDetail(true);
    else fetchBooks(true);
  }, [bookId, fetchBooks, fetchBookDetail]);

  useEffect(() => {
    const active = isVisible && !isIdle;
    if (!wasActiveRef.current && active) {
      refreshBooks();
    }
    wasActiveRef.current = active;
  }, [isVisible, isIdle, refreshBooks]);

  // Synchronisation collaborative: refresh silencieux 120 s (coupé si SSE
  // connecté, onglet masqué ou utilisateur inactif > 10 min) + au retour.
  useEffect(() => {
    if (!canPoll) return;
    const timer = setInterval(refreshBooks, 120_000);
    return () => {
      clearInterval(timer);
    };
  }, [canPoll, refreshBooks]);

  const closeMenu = () => {
    setMenuOpen(false);
    setJoinSubmenuOpen(false);
  };

  const openCreate = () => {
    haptics.light();
    closeMenu();
    setEditingBook(null);
    setFormTitle("");
    setFormIcon("BookHeart");
    setFormIsPublic(false);
    setShowCreate(true);
  };

  const openEdit = (b: VibeBook) => {
    haptics.light();
    setEditingBook(b);
    setFormTitle(b.title);
    setFormIcon(b.icon || "BookHeart");
    setFormIsPublic(Boolean(b.is_public));
    setShowCreate(true);
  };

  const openJoin = (mode: "link" | "code") => {
    haptics.light();
    closeMenu();
    setJoinMode(mode);
    setJoinValue("");
    setJoinError(null);
  };

  const closeJoin = () => {
    setJoinMode(null);
    setJoinValue("");
    setJoinError(null);
  };

  const handleSave = async () => {
    if (!formTitle.trim() || isSaving) return;
    setIsSaving(true);
    setError(null);
    try {
      if (editingBook) {
        const res = await ApiService.updateBook(editingBook.id, {
          icon: formIcon,
          is_public: formIsPublic,
          title: formTitle.trim(),
        });
        setBooks((list) =>
          list.map((b) => (b.id === editingBook.id ? { ...b, ...res.book } : b))
        );
        setBook((b) =>
          b && b.id === editingBook.id ? { ...b, ...res.book } : b
        );
        haptics.success();
        NotificationService.showInAppToast(
          "Livre modifié",
          `« ${res.book.title}» a été mis à jour.`,
          "success"
        );
      } else {
        const res = await ApiService.createBook(
          formTitle.trim(),
          formIcon,
          formIsPublic
        );
        setBooks((list) => [...list, res.book]);
        setOwnedCount((n) => n + 1);
        haptics.success();
        NotificationService.showInAppToast(
          "Livre créé",
          `« ${res.book.title}» est prêt. Partagez son code pour collaborer!`,
          "success"
        );
      }
      setShowCreate(false);
    } catch (err: any) {
      haptics.error();
      setError(err?.message || "La sauvegarde du Livre a échoué.");
    } finally {
      setIsSaving(false);
    }
  };

  const handleJoinSubmit = async () => {
    if (isJoining) return;
    const code = extractBookCode(joinValue);
    if (!isValidBookCode(code)) {
      setJoinError(
        joinMode === "link"
          ? "Ce lien d'invitation est invalide."
          : "Ce code d'invitation est invalide."
      );
      return;
    }
    setIsJoining(true);
    setJoinError(null);
    try {
      const res = await ApiService.joinBook(code);
      if (!res.book?.id) throw new Error("Réponse inattendue du serveur.");
      haptics.success();
      NotificationService.showInAppToast(
        res.already_member ? "Déjà membre" : "Livre rejoint",
        res.already_member
          ? `Vous êtes déjà membre du Livre « ${res.book.title}».`
          : `Bienvenue dans le Livre « ${res.book.title}»!`,
        "success"
      );
      closeJoin();
      navigate(`/books/${res.book.id}`);
    } catch (err: any) {
      haptics.error();
      setJoinError(err?.message || "Impossible de rejoindre ce Livre.");
    } finally {
      setIsJoining(false);
    }
  };

  const handleDeleteBook = async (b: VibeBook) => {
    haptics.warning();
    const ok = await confirm({
      confirmLabel: "Supprimer",
      message:
        "Les Vibe enregistrées ne seront pas supprimées, mais les membres perdront l'accès.",
      title: `Supprimer « ${b.title}»?`,
      tone: "danger",
    });
    if (!ok) return;
    try {
      await ApiService.deleteBook(b.id);
      setBooks((list) => list.filter((x) => x.id !== b.id));
      setOwnedCount((n) => Math.max(0, n - 1));
      haptics.medium();
      NotificationService.showInAppToast(
        "Livre supprimé",
        `« ${b.title}» a été supprimé.`,
        "info"
      );
      // Depuis la vue d'un Livre: retour à la liste (pas de page fantôme)
      if (bookId) navigate("/books");
    } catch (err: any) {
      haptics.error();
      NotificationService.showInAppToast(
        "Erreur",
        err?.message || "La suppression a échoué.",
        "error"
      );
    }
  };

  const handleLeaveBook = async (b: VibeBook, fromDetail = false) => {
    if (isLeaving) return;
    haptics.warning();
    const ok = await confirm({
      confirmLabel: "Quitter",
      message: "Vous n'aurez plus accès à son contenu.",
      title: `Quitter « ${b.title}»?`,
    });
    if (!ok) return;
    setIsLeaving(true);
    try {
      await ApiService.leaveBook(b.id);
      haptics.medium();
      NotificationService.showInAppToast(
        "Livre quitté",
        `Vous avez quitté « ${b.title}».`,
        "info"
      );
      if (fromDetail) navigate("/books");
      else setBooks((list) => list.filter((x) => x.id !== b.id));
    } catch (err: any) {
      haptics.error();
      NotificationService.showInAppToast(
        "Erreur",
        err?.message || "Impossible de quitter le Livre.",
        "error"
      );
    } finally {
      setIsLeaving(false);
    }
  };

  const handleRegenerateCode = async () => {
    if (!book || isRegenerating) return;
    const ok = await confirm({
      confirmLabel: "Régénérer",
      message: "L'ancien lien de partage ne fonctionnera plus.",
      title: "Régénérer le code d'invitation?",
      tone: "danger",
    });
    if (!ok) return;
    setIsRegenerating(true);
    try {
      const res = await ApiService.regenerateBookCode(book.id);
      setBook((b) => (b ? { ...b, join_code: res.join_code } : b));
      haptics.success();
      NotificationService.showInAppToast(
        "Nouveau code",
        "Le code a été régénéré. L'ancien lien est désormais invalide.",
        "success"
      );
    } catch (err: any) {
      haptics.error();
      NotificationService.showInAppToast(
        "Erreur",
        err?.message || "La régénération a échoué.",
        "error"
      );
    } finally {
      setIsRegenerating(false);
    }
  };

  const handleRemoveFromBook = async (postId: string) => {
    if (!bookId || !book) return;
    haptics.medium();
    // Optimiste
    const prev = posts;
    setPosts((list) => list.filter((p) => p.id !== postId));
    try {
      await ApiService.toggleBookItem(bookId, postId);
      NotificationService.showInAppToast(
        "Retiré",
        `Cette Vibe a été retirée du Livre « ${book.title}».`,
        "info"
      );
    } catch {
      setPosts(prev);
      haptics.error();
      NotificationService.showInAppToast(
        "Erreur",
        "Le retrait a échoué.",
        "error"
      );
    }
  };

  const copyText = async (text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      NotificationService.showInAppToast(
        "Copié",
        `${label} copié dans le presse-papiers.`,
        "success"
      );
    } catch {
      NotificationService.showInAppToast("À copier manuellement", text, "info");
    }
  };

  // ── Envoi par message: groupes du compte + recherche (debounce) ──
  useEffect(() => {
    if (!shareOpen) return;
    setShareTab("invite");
    setSendQuery("");
    setSendResults([]);
    ApiService.getConversations()
      .then((res) => {
        const groups = (res.conversations || [])
          .filter((cv) => cv.is_group && !cv.is_book)
          .map((cv) => ({
            avatar_url: cv.partner_avatar_url,
            id: String(cv.partner_id),
            name: cv.partner_display_name || cv.partner_username || "Groupe",
          }));
        setSendGroups(groups);
      })
      .catch(() => {});
  }, [shareOpen]);

  useEffect(() => {
    if (!shareOpen || shareTab !== "send") return;
    if (sendDebounceRef.current) clearTimeout(sendDebounceRef.current);
    const q = sendQuery.trim();
    if (!q) {
      setSendResults([]);
      return;
    }
    sendDebounceRef.current = setTimeout(() => {
      ApiService.searchUsers(q)
        .then((res) => setSendResults((res.users || []).slice(0, 8)))
        .catch(() => setSendResults([]));
    }, 300);
    return () => {
      if (sendDebounceRef.current) clearTimeout(sendDebounceRef.current);
    };
  }, [sendQuery, shareTab, shareOpen]);

  /** Épingle / désépingle une Vibe dans le Livre (max 3). */
  const handleTogglePinBookPost = async (post: VibeBookPost) => {
    if (!bookId || pinningId) return;
    setPinningId(post.id);
    try {
      await ApiService.pinBookPost(bookId, post.id, !post.is_pinned);
      haptics.success();
      fetchBookDetail(true);
    } catch (err: any) {
      haptics.error();
      NotificationService.showInAppToast(
        "Erreur",
        err?.message || "L'épinglage a échoué.",
        "error"
      );
    } finally {
      setPinningId(null);
    }
  };

  /** Exclut un membre du Livre (créateur uniquement). */
  const handleKickBookMember = async (member: VibeBookMember) => {
    if (!book) return;
    const ok = await confirm({
      confirmLabel: "Exclure",
      message: `@${member.username} n'aura plus accès au Livre « ${book.title}».`,
      title: "Exclure ce membre?",
      tone: "danger",
    });
    if (!ok) return;
    try {
      await ApiService.kickBookMember(book.id, member.user_id);
      setMembers((list) =>
        list.filter((m) => String(m.user_id) !== String(member.user_id))
      );
      haptics.success();
      NotificationService.showInAppToast(
        "Membre exclu",
        `@${member.username} n'a plus accès au Livre.`,
        "success"
      );
    } catch (err: any) {
      haptics.error();
      NotificationService.showInAppToast(
        "Erreur",
        err?.message || "L'exclusion a échoué.",
        "error"
      );
    }
  };

  /** Transfère la propriété du Livre à un membre (créateur uniquement). */
  const handleTransferOwnership = async (member: VibeBookMember) => {
    if (!book) return;
    const ok = await confirm({
      confirmLabel: "Transférer",
      message: `@${member.username} deviendra créateur du Livre « ${book.title}» et vous deviendrez simple membre.`,
      title: "Transférer la propriété?",
      tone: "danger",
    });
    if (!ok) return;
    try {
      await ApiService.transferBookOwnership(book.id, member.user_id);
      haptics.success();
      NotificationService.showInAppToast(
        "Propriété transférée",
        `@${member.username} est désormais créateur du Livre.`,
        "success"
      );
      fetchBookDetail(true);
      fetchBooks(true);
    } catch (err: any) {
      haptics.error();
      NotificationService.showInAppToast(
        "Erreur",
        err?.message || "Le transfert a échoué.",
        "error"
      );
    }
  };

  /** Envoie le Livre (titre + lien d'invitation) en message privé. */
  const handleSendBookTo = async (target: {
    kind: "user" | "group";
    id: string | number;
    label: string;
  }) => {
    if (!book || isSendingBook) return;
    if (!book.join_code) {
      NotificationService.showInAppToast(
        "Erreur",
        "Ce Livre n'a pas de lien d'invitation.",
        "error"
      );
      return;
    }
    setIsSendingBook(true);
    const message = ` Livre « ${book.title}»\n${buildBookJoinLink(book.join_code)}`;
    try {
      if (target.kind === "group") {
        await ApiService.sendMessage(
          undefined as unknown as number,
          message,
          undefined,
          undefined,
          String(target.id)
        );
      } else {
        await ApiService.sendMessage(target.id, message);
      }
      haptics.success();
      NotificationService.showInAppToast(
        "Envoyé",
        `L'invitation a été envoyée à ${target.label}.`,
        "success"
      );
      setShareOpen(false);
    } catch (err: any) {
      haptics.error();
      NotificationService.showInAppToast(
        "Erreur",
        err?.message || "L'envoi a échoué.",
        "error"
      );
    } finally {
      setIsSendingBook(false);
    }
  };

  // ─────────────── Vue d'un Livre ───────────────
  if (bookId) {
    return (
      <BooksDetailView
        book={book}
        bookId={bookId}
        confirmDialog={confirmDialog}
        copyText={copyText}
        error={error}
        handleDeleteBook={handleDeleteBook}
        handleKickBookMember={handleKickBookMember}
        handleLeaveBook={handleLeaveBook}
        handleRegenerateCode={handleRegenerateCode}
        handleRemoveFromBook={handleRemoveFromBook}
        handleSendBookTo={handleSendBookTo}
        handleTogglePinBookPost={handleTogglePinBookPost}
        handleTransferOwnership={handleTransferOwnership}
        isJoining={isJoining}
        isLeaving={isLeaving}
        isLoadingPosts={isLoadingPosts}
        isOwnerOf={isOwnerOf}
        isRegenerating={isRegenerating}
        isSaving={isSaving}
        isSendingBook={isSendingBook}
        members={members}
        navigate={navigate}
        openEdit={openEdit}
        pinningId={pinningId}
        posts={posts}
        RenderBookIcon={RenderBookIcon}
        sendGroups={sendGroups}
        sendQuery={sendQuery}
        sendResults={sendResults}
        setBook={setBook}
        setPosts={setPosts}
        setSendQuery={setSendQuery}
        setShareOpen={setShareOpen}
        setShareTab={setShareTab}
        shareOpen={shareOpen}
        shareTab={shareTab}
      />
    );
  }

  // ─────────────── Liste des Livres ───────────────
  return (
    <div
      className="flex-1 border-r border-zinc-800 min-h-dvh bg-black pb-16 md:pb-0"
      data-app-update-blocked={
        isRegenerating || isSaving || isJoining || isLeaving || isSendingBook
      }
    >
      <header className="sticky top-0 z-10 backdrop-blur-md bg-black/70 border-b border-zinc-800 p-4 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <span className="p-2 rounded-xl text-zinc-200 bg-zinc-500/10 border border-zinc-400/30">
            <BookHeart className="w-4 h-4" />
          </span>
          <div>
            <h1 className="text-lg font-bold text-white">Livres</h1>
            <p className="text-xs text-zinc-500">
              Collections de Vibe, seul ou à plusieurs
            </p>
          </div>
        </div>

        {/* Bouton Plus: créer ou rejoindre un Livre */}
        <div className="relative">
          <button
            className="flex items-center gap-1.5 py-2 px-4 rounded-full bg-white text-black text-xs font-bold transition-all"
            onClick={() => {
              haptics.light();
              setMenuOpen((v) => !v);
              setJoinSubmenuOpen(false);
            }}
            style={{ backgroundColor: "var(--vibe-accent, #ffffff)" }}
            title="Créer ou rejoindre un Livre"
          >
            <Plus className="w-3.5 h-3.5" />
            Livre
            <ChevronDown
              className={`w-3 h-3 transition-transform ${menuOpen ? "rotate-180" : ""}`}
            />
          </button>

          {menuOpen && (
            <>
              <div className="fixed inset-0 z-40" onClick={closeMenu} />
              <div className="absolute right-0 top-full mt-2 z-50 w-64 rounded-3xl vibe-menu p-2 shadow-2xl animate-fadeIn space-y-1">
                <button
                  className="w-full flex items-start gap-3 px-3 py-2.5 rounded-2xl text-xs transition-colors text-left hover:bg-zinc-900/60 vibe-dark:hover:bg-white/5 disabled:opacity-40"
                  disabled={ownedCount >= maxBooks}
                  onClick={openCreate}
                  title={
                    ownedCount >= maxBooks
                      ? `Limite de ${maxBooks} Livres possédés atteinte`
                      : "Créer un Livre"
                  }
                >
                  <span className="p-2 rounded-xl bg-zinc-900 vibe-dark:bg-zinc-900 border border-zinc-200 vibe-dark:border-zinc-800 shrink-0">
                    <Plus className="w-4 h-4" />
                  </span>
                  <span>
                    <span className="block font-semibold text-zinc-900 vibe-dark:text-white">
                      Créer un livre
                    </span>
                    <span className="block text-[10px] text-zinc-500">
                      {ownedCount >= maxBooks
                        ? `Limite de ${maxBooks} Livres possédés atteinte`
                        : "Un nouveau Livre prêt à être partagé"}
                    </span>
                  </span>
                </button>

                <div className="border-t border-zinc-200 vibe-dark:border-zinc-800 my-1" />

                <button
                  className="w-full flex items-start gap-3 px-3 py-2.5 rounded-2xl text-xs transition-colors text-left hover:bg-zinc-900/60 vibe-dark:hover:bg-white/5"
                  onClick={() => setJoinSubmenuOpen((v) => !v)}
                >
                  <span className="p-2 rounded-xl bg-zinc-900 vibe-dark:bg-zinc-900 border border-zinc-200 vibe-dark:border-zinc-800 shrink-0">
                    <Users className="w-4 h-4" />
                  </span>
                  <span className="flex-1">
                    <span className="block font-semibold text-zinc-900 vibe-dark:text-white">
                      Rejoindre un livre
                    </span>
                    <span className="block text-[10px] text-zinc-500">
                      Avec un lien d'invitation ou un code
                    </span>
                  </span>
                  <ChevronDown
                    className={`w-3.5 h-3.5 mt-2 text-zinc-500 transition-transform ${joinSubmenuOpen ? "rotate-180" : ""}`}
                  />
                </button>

                {joinSubmenuOpen && (
                  <div className="pl-3 space-y-1 animate-fadeIn">
                    <button
                      className="w-full flex items-center gap-2.5 px-3 py-2 rounded-2xl text-xs transition-colors text-left hover:bg-zinc-900/60 vibe-dark:hover:bg-white/5"
                      onClick={() => openJoin("link")}
                    >
                      <Link2 className="w-3.5 h-3.5 shrink-0 text-zinc-200" />
                      <span className="text-zinc-900 vibe-dark:text-white">
                        Par lien
                      </span>
                    </button>
                    <button
                      className="w-full flex items-center gap-2.5 px-3 py-2 rounded-2xl text-xs transition-colors text-left hover:bg-zinc-900/60 vibe-dark:hover:bg-white/5"
                      onClick={() => openJoin("code")}
                    >
                      <KeyRound className="w-3.5 h-3.5 shrink-0 text-zinc-200" />
                      <span className="text-zinc-900 vibe-dark:text-white">
                        Par code
                      </span>
                    </button>
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      </header>

      <BooksContentGrid
        books={books}
        error={error}
        isLoading={isLoading}
        isOwnerOf={isOwnerOf}
        maxBooks={maxBooks}
        onCreate={openCreate}
        onDelete={handleDeleteBook}
        onEdit={openEdit}
        onJoinCode={() => openJoin("code")}
        onLeave={handleLeaveBook}
        onOpen={(id) => navigate(`/books/${id}`)}
        ownedCount={ownedCount}
        renderIcon={RenderBookIcon}
      />

      <BooksCreateJoinModals
        closeJoin={closeJoin}
        confirmDialog={confirmDialog}
        editingBook={editingBook}
        error={error}
        formIcon={formIcon}
        formIsPublic={formIsPublic}
        formTitle={formTitle}
        handleJoinSubmit={handleJoinSubmit}
        handleSave={handleSave}
        isJoining={isJoining}
        isSaving={isSaving}
        joinError={joinError}
        joinMode={joinMode}
        joinValue={joinValue}
        setFormIcon={setFormIcon}
        setFormIsPublic={setFormIsPublic}
        setFormTitle={setFormTitle}
        setJoinValue={setJoinValue}
        setShowCreate={setShowCreate}
        showCreate={showCreate}
      />
    </div>
  );
};
