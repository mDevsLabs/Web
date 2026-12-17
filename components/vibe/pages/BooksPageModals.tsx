import {
  AlertCircleIcon as AlertCircle,
  ArrowLeftIcon as ArrowLeft,
  CheckIcon as Check,
  CopyIcon as Copy,
  KeyRoundIcon as KeyRound,
  Link2Icon as Link2,
  Loader2Icon as Loader2,
  LogOutIcon as LogOut,
  MessageSquareIcon as MessageSquare,
  PencilIcon as Pencil,
  RefreshCwIcon as RefreshCw,
  SendIcon as Send,
  Share2Icon as Share2,
  Trash2Icon as Trash2,
  UsersIcon as Users,
  XIcon as X,
} from "@mdevs/icons";
import { extractBookCode } from "@/components/vibe/common/bookCode";
import { BOOK_ICON_OPTIONS } from "@/components/vibe/common/bookIcons";
import { ProfileAvatar } from "@/components/vibe/common/ProfileAvatar";
import { haptics } from "@/lib/vibe/services/haptics";

export function BookShareModal(props: any) {
  const {
    book,
    copyText,
    handleKickBookMember,
    handleRegenerateCode,
    handleSendBookTo,
    handleTransferOwnership,
    isRegenerating,
    isSendingBook,
    members,
    navigate,
    owner,
    sendGroups,
    sendQuery,
    sendResults,
    setSendQuery,
    setShareOpen,
    setShareTab,
    shareLink,
    shareOpen,
    shareTab,
  } = props;
  return (
    <>
      {shareOpen && book && (
        <div
          className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-black/80 backdrop-blur-md animate-fadeIn"
          onClick={() => setShareOpen(false)}
        >
          <div
            className="w-full max-w-md bg-zinc-950 border border-zinc-800 rounded-3xl p-5 space-y-4 animate-scaleUp"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-white flex items-center gap-2">
                <Share2 className="w-4 h-4" />
                Inviter dans ce Livre
              </h3>
              <button
                className="text-zinc-500 hover:text-white"
                onClick={() => setShareOpen(false)}
                title="Fermer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Onglets: inviter (lien/code) / envoyer par message */}
            <div className="flex items-center gap-1 p-1 rounded-2xl bg-zinc-900 border border-zinc-800">
              <button
                className={`flex-1 py-1.5 rounded-xl text-[11px] font-bold transition-colors ${shareTab === "invite" ? "bg-white text-black" : "text-zinc-400 hover:text-white"}`}
                onClick={() => setShareTab("invite")}
              >
                Inviter
              </button>
              <button
                className={`flex-1 py-1.5 rounded-xl text-[11px] font-bold transition-colors ${shareTab === "send" ? "bg-white text-black" : "text-zinc-400 hover:text-white"}`}
                onClick={() => setShareTab("send")}
              >
                Envoyer en message
              </button>
            </div>

            {shareTab === "send" && (
              <div className="space-y-3">
                <input
                  className="w-full bg-zinc-900 border border-zinc-800 rounded-xl px-3 py-2 text-xs text-white focus-visible:ring-2 focus-visible:ring-zinc-400/60"
                  onChange={(e) => setSendQuery(e.target.value)}
                  placeholder="Rechercher un compte..."
                  value={sendQuery}
                />
                {sendResults.length > 0 && (
                  <div className="max-h-32 overflow-y-auto divide-y divide-zinc-900 rounded-xl border border-zinc-800">
                    {sendResults.map((u: any) => (
                      <button
                        className="w-full flex items-center gap-2.5 px-3 py-2 hover:bg-zinc-900/60 text-left disabled:opacity-40"
                        disabled={isSendingBook}
                        key={String(u.id)}
                        onClick={() =>
                          handleSendBookTo({
                            id: u.id,
                            kind: "user",
                            label: `@${u.username}`,
                          })
                        }
                      >
                        <ProfileAvatar
                          alt={u.username}
                          fallbackName={u.username}
                          size="xs"
                          src={u.avatar_url}
                        />
                        <span className="text-xs text-zinc-200 truncate">
                          @{u.username}
                        </span>
                        <Send className="w-3.5 h-3.5 text-zinc-500 ml-auto shrink-0" />
                      </button>
                    ))}
                  </div>
                )}
                {sendGroups.length > 0 && (
                  <div>
                    <p className="text-[10px] uppercase tracking-wide text-zinc-500 font-semibold mb-1.5">
                      Groupes
                    </p>
                    <div className="max-h-32 overflow-y-auto divide-y divide-zinc-900 rounded-xl border border-zinc-800">
                      {sendGroups.map((g: any) => (
                        <button
                          className="w-full flex items-center gap-2.5 px-3 py-2 hover:bg-zinc-900/60 text-left disabled:opacity-40"
                          disabled={isSendingBook}
                          key={g.id}
                          onClick={() =>
                            handleSendBookTo({
                              id: g.id,
                              kind: "group",
                              label: g.name,
                            })
                          }
                        >
                          <ProfileAvatar
                            alt={g.name}
                            fallbackName={g.name}
                            size="xs"
                            src={g.avatar_url}
                          />
                          <span className="text-xs text-zinc-200 truncate">
                            {g.name}
                          </span>
                          <Send className="w-3.5 h-3.5 text-zinc-500 ml-auto shrink-0" />
                        </button>
                      ))}
                    </div>
                  </div>
                )}
                <p className="text-[10px] text-zinc-600 text-center">
                  Un message avec le titre du Livre et son lien d'invitation
                  sera envoyé.
                </p>
              </div>
            )}

            {shareTab === "invite" && (
              <>
                {/* Membres */}
                <div>
                  <p className="text-[10px] uppercase tracking-wide text-zinc-500 font-semibold mb-1.5">
                    Membres ({members.length})
                  </p>
                  <div className="max-h-40 overflow-y-auto divide-y divide-zinc-900 rounded-xl border border-zinc-800">
                    {members.map((m: any) => (
                      <div
                        className="w-full flex items-center gap-2.5 px-3 py-2 text-left"
                        key={String(m.user_id)}
                      >
                        <ProfileAvatar
                          alt={m.username}
                          fallbackName={m.username}
                          size="xs"
                          src={m.avatar_url}
                        />
                        <button
                          className="text-xs text-zinc-200 truncate hover:underline"
                          onClick={() => {
                            setShareOpen(false);
                            navigate(`/@${m.username}`);
                          }}
                        >
                          @{m.username}
                        </button>
                        <span
                          className={`ml-auto shrink-0 text-[9px] font-bold px-2 py-0.5 rounded-full ${
                            m.role === "owner"
                              ? "bg-amber-500/15 text-amber-400"
                              : "bg-zinc-800 text-zinc-400"
                          }`}
                        >
                          {m.role === "owner" ? "Créateur" : "Membre"}
                        </span>
                        {owner && m.role !== "owner" && (
                          <span className="flex items-center gap-1.5 shrink-0">
                            <button
                              className="text-[10px] font-semibold text-zinc-400 hover:underline"
                              onClick={() => handleTransferOwnership(m)}
                              title="Transférer la propriété du Livre"
                            >
                              Transférer
                            </button>
                            <button
                              className="text-zinc-500 hover:text-red-400"
                              onClick={() => handleKickBookMember(m)}
                              title="Exclure du Livre"
                            >
                              <X className="w-3 h-3" />
                            </button>
                          </span>
                        )}
                      </div>
                    ))}
                  </div>
                </div>

                {/* Lien d'invitation */}
                <div>
                  <p className="text-[10px] uppercase tracking-wide text-zinc-500 font-semibold mb-1.5">
                    Lien d'invitation
                  </p>
                  <div className="flex items-center gap-2">
                    <input
                      className="flex-1 min-w-0 bg-zinc-900 border border-zinc-800 rounded-xl px-3 py-2 text-[11px] text-zinc-300 focus-visible:ring-2 focus-visible:ring-zinc-400/60"
                      onFocus={(e) => e.target.select()}
                      readOnly
                      value={shareLink || "Code indisponible"}
                    />
                    <button
                      className="p-2 rounded-xl border border-zinc-800 text-zinc-400 hover:text-white disabled:opacity-40 shrink-0"
                      disabled={!shareLink}
                      onClick={() =>
                        shareLink && copyText(shareLink, "Lien d'invitation")
                      }
                      title="Copier le lien"
                    >
                      <Copy className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                {/* Code d'invitation */}
                <div>
                  <p className="text-[10px] uppercase tracking-wide text-zinc-500 font-semibold mb-1.5">
                    Code d'invitation
                  </p>
                  <div className="flex items-center gap-2">
                    <span className="flex-1 min-w-0 py-2 rounded-xl bg-zinc-900 border border-zinc-800 font-mono text-sm tracking-[0.3em] text-white text-center select-all">
                      {book.join_code || "—"}
                    </span>
                    <button
                      className="p-2 rounded-xl border border-zinc-800 text-zinc-400 hover:text-white disabled:opacity-40 shrink-0"
                      disabled={!book.join_code}
                      onClick={() =>
                        book.join_code &&
                        copyText(book.join_code, "Code d'invitation")
                      }
                      title="Copier le code"
                    >
                      <Copy className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                {owner && (
                  <button
                    className="w-full flex items-center justify-center gap-2 py-2 rounded-xl border border-zinc-800 text-[11px] text-zinc-400 hover:text-white disabled:opacity-40"
                    disabled={isRegenerating}
                    onClick={handleRegenerateCode}
                  >
                    {isRegenerating ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <RefreshCw className="w-3.5 h-3.5" />
                    )}
                    Régénérer le code (invalide l'ancien lien)
                  </button>
                )}

                <p className="text-[10px] text-zinc-600 text-center">
                  Tout le monde peut inviter en partageant ce lien ou ce code.
                </p>
              </>
            )}
          </div>
        </div>
      )}
    </>
  );
}

export function BooksCreateJoinModals(props: any) {
  const {
    closeJoin,
    confirmDialog,
    editingBook,
    error,
    formIcon,
    formIsPublic,
    formTitle,
    handleJoinSubmit,
    handleSave,
    isJoining,
    isSaving,
    joinError,
    joinMode,
    joinValue,
    setFormIcon,
    setFormIsPublic,
    setFormTitle,
    setJoinValue,
    setShowCreate,
    showCreate,
  } = props;
  return (
    <>
      {/* Modale de création / édition de Livre */}
      {showCreate && (
        <div
          className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-black/80 backdrop-blur-md animate-fadeIn"
          onClick={() => setShowCreate(false)}
        >
          <div
            className="w-full max-w-md bg-zinc-950 border border-zinc-800 rounded-3xl p-5 space-y-3 animate-scaleUp"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-white">
                {editingBook ? "Renommer le Livre" : "Nouveau Livre"}
              </h3>
              <button
                className="text-zinc-500 hover:text-white"
                onClick={() => setShowCreate(false)}
                title="Fermer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            {error && (
              <div className="flex items-center gap-2 text-xs text-red-400 bg-red-950/30 border border-red-900/50 rounded-xl px-3 py-2">
                <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                <span>{error}</span>
              </div>
            )}
            <input
              autoFocus
              className="w-full bg-zinc-900 border border-zinc-800 rounded-xl px-3 py-2.5 text-xs text-white placeholder-zinc-600 focus-visible:ring-2 focus-visible:ring-zinc-400/60 focus:border-zinc-500"
              maxLength={60}
              onChange={(e) => setFormTitle(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") handleSave();
              }}
              placeholder="Titre du Livre (ex. Inspirations)"
              type="text"
              value={formTitle}
            />
            <div>
              <p className="text-[10px] uppercase tracking-wide text-zinc-500 font-semibold mb-1.5">
                Icône du Livre
              </p>
              <div className="grid grid-cols-8 gap-1.5">
                {BOOK_ICON_OPTIONS.map((opt) => (
                  <button
                    className={`p-1.5 rounded-lg flex items-center justify-center transition-colors ${
                      formIcon === opt.name
                        ? "bg-zinc-500/20 text-zinc-200 border border-zinc-400/50"
                        : "text-zinc-400 hover:text-white hover:bg-zinc-800 border border-transparent"
                    }`}
                    key={opt.name}
                    onClick={() => {
                      haptics.light();
                      setFormIcon(opt.name);
                    }}
                    title={opt.name}
                    type="button"
                  >
                    <opt.Component className="w-4 h-4" />
                  </button>
                ))}
              </div>
            </div>
            <label className="flex items-start gap-2.5 p-2.5 rounded-xl bg-zinc-900/60 border border-zinc-800 cursor-pointer">
              <input
                checked={formIsPublic}
                className="mt-0.5 w-4 h-4 accent-white cursor-pointer"
                onChange={(e) => setFormIsPublic(e.target.checked)}
                type="checkbox"
              />
              <span>
                <span className="block text-xs font-bold text-white">
                  Livre public
                </span>
                <span className="block text-[11px] text-zinc-500 mt-0.5">
                  Toute personne peut consulter ce Livre en lecture seule et le
                  mentionner (@livre). Le code d'invitation reste privé.
                </span>
              </span>
            </label>
            <div className="flex items-center gap-2 pt-1">
              <button
                className="flex-1 py-2.5 rounded-xl bg-white text-black text-xs font-bold disabled:opacity-40 flex items-center justify-center gap-2"
                disabled={!formTitle.trim() || isSaving}
                onClick={handleSave}
                style={{ backgroundColor: "var(--vibe-accent, #ffffff)" }}
              >
                {isSaving ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Check className="w-4 h-4" />
                )}
                {editingBook ? "Enregistrer" : "Créer le Livre"}
              </button>
              <button
                className="px-4 py-2.5 rounded-xl border border-zinc-800 text-xs text-zinc-400 hover:text-white"
                onClick={() => setShowCreate(false)}
              >
                Annuler
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modale de jointure (par lien / par code) */}
      {joinMode && (
        <div
          className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-black/80 backdrop-blur-md animate-fadeIn"
          onClick={closeJoin}
        >
          <div
            className="w-full max-w-md bg-zinc-950 border border-zinc-800 rounded-3xl p-5 space-y-3 animate-scaleUp"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-white flex items-center gap-2">
                {joinMode === "link" ? (
                  <Link2 className="w-4 h-4" />
                ) : (
                  <KeyRound className="w-4 h-4" />
                )}
                {joinMode === "link"
                  ? "Rejoindre par lien"
                  : "Rejoindre par code"}
              </h3>
              <button
                className="text-zinc-500 hover:text-white"
                onClick={closeJoin}
                title="Fermer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-[11px] text-zinc-500">
              {joinMode === "link"
                ? "Collez le lien d'invitation reçu (ex. https://…/books/join/AB3DEFG7)."
                : "Saisissez le code d'invitation à 8 caractères (sans I, L, O, 0 ni 1)."}
            </p>
            {joinError && (
              <div className="flex items-center gap-2 text-xs text-red-400 bg-red-950/30 border border-red-900/50 rounded-xl px-3 py-2">
                <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                <span>{joinError}</span>
              </div>
            )}
            <input
              autoFocus
              className={`w-full bg-zinc-900 border border-zinc-800 rounded-xl px-3 py-2.5 text-xs text-white placeholder-zinc-600 focus-visible:ring-2 focus-visible:ring-zinc-400/60 focus:border-zinc-500 ${
                joinMode === "code"
                  ? "font-mono tracking-[0.25em] text-center uppercase"
                  : ""
              }`}
              maxLength={joinMode === "code" ? 12 : 300}
              onChange={(e) =>
                setJoinValue(
                  joinMode === "code"
                    ? e.target.value.toUpperCase()
                    : e.target.value
                )
              }
              onKeyDown={(e) => {
                if (e.key === "Enter") handleJoinSubmit();
              }}
              placeholder={
                joinMode === "code"
                  ? "AB3DEFG7"
                  : "https://…/books/join/AB3DEFG7"
              }
              type="text"
              value={joinValue}
            />
            <div className="flex items-center gap-2 pt-1">
              <button
                className="flex-1 py-2.5 rounded-xl bg-white text-black text-xs font-bold disabled:opacity-40 flex items-center justify-center gap-2"
                disabled={!extractBookCode(joinValue) || isJoining}
                onClick={handleJoinSubmit}
                style={{ backgroundColor: "var(--vibe-accent, #ffffff)" }}
              >
                {isJoining ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Users className="w-4 h-4" />
                )}
                Rejoindre le Livre
              </button>
              <button
                className="px-4 py-2.5 rounded-xl border border-zinc-800 text-xs text-zinc-400 hover:text-white"
                onClick={closeJoin}
              >
                Annuler
              </button>
            </div>
          </div>
        </div>
      )}
      {confirmDialog}
    </>
  );
}

export function BookDetailHeader(props: any) {
  const {
    book,
    copyText,
    handleDeleteBook,
    handleLeaveBook,
    isLeaving,
    memberOf,
    members,
    navigate,
    openBookDiscussion,
    openEdit,
    owner,
    posts,
    RenderBookIcon,
    setShareOpen,
    haptics,
  } = props;
  return (
    <header className="sticky top-0 z-10 backdrop-blur-md bg-black/70 border-b border-zinc-800">
      <div className="p-4 flex items-center gap-3">
        <button
          className="p-2 -m-2 rounded-full text-zinc-400 hover:text-white"
          onClick={() => navigate("/books")}
          title="Retour aux Livres"
        >
          <ArrowLeft className="w-5 h-5" />
        </button>
        {book && (
          <span className="p-2 rounded-xl text-zinc-200 bg-zinc-500/10 border border-zinc-400/30">
            <RenderBookIcon className="w-4 h-4" icon={book.icon} />
          </span>
        )}
        <div className="min-w-0 flex-1">
          <h1 className="text-lg font-bold text-white truncate">
            {book?.title || "Livre"}
          </h1>
          <p className="text-xs text-zinc-500">
            {posts.length} Vibe enregistrée{posts.length > 1 ? "s" : ""}
            {members.length > 0 &&
              ` · ${members.length} membre${members.length > 1 ? "s" : ""}`}
            {!owner &&
              (book?.is_public && !memberOf
                ? " · Livre public"
                : " · Livre partagé")}
          </p>
        </div>
        <div className="flex items-center gap-1">
          {book?.is_public && !memberOf && (
            <span className="px-2.5 py-1 rounded-full text-[10px] font-bold uppercase tracking-wide text-zinc-200 bg-zinc-500/10 border border-zinc-400/30 mr-1">
              Livre public
            </span>
          )}
          <button
            className="p-2 rounded-full text-zinc-400 hover:text-white hover:bg-zinc-900"
            onClick={() => book && copyText(book.title, "Titre du Livre")}
            title="Copier le titre du Livre"
          >
            <Copy className="w-4 h-4" />
          </button>
          {memberOf && (
            <button
              className="p-2 rounded-full text-zinc-400 hover:text-white hover:bg-zinc-900"
              onClick={() => {
                haptics.light();
                setShareOpen(true);
              }}
              title="Inviter — partager le lien ou le code"
            >
              <Share2 className="w-4 h-4" />
            </button>
          )}
          {memberOf && (
            <button
              className="p-2 rounded-full text-zinc-400 hover:text-white hover:bg-zinc-900"
              onClick={() => {
                haptics.light();
                openBookDiscussion();
              }}
              title="Ouvrir la discussion dans Messages"
            >
              <MessageSquare className="w-4 h-4" />
            </button>
          )}
          {owner ? (
            <>
              <button
                className="p-2 rounded-full text-zinc-400 hover:text-white hover:bg-zinc-900"
                onClick={() => book && openEdit(book)}
                title="Renommer le Livre"
              >
                <Pencil className="w-4 h-4" />
              </button>
              <button
                className="p-2 rounded-full text-zinc-400 hover:text-red-400 hover:bg-red-950/40"
                onClick={() => book && handleDeleteBook(book)}
                title="Supprimer le Livre"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            </>
          ) : memberOf ? (
            <button
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-full border border-zinc-800 text-[11px] text-zinc-400 hover:text-red-400 hover:border-red-900/60 transition-colors disabled:opacity-40"
              disabled={isLeaving}
              onClick={() => book && handleLeaveBook(book, true)}
              title="Quitter le Livre"
            >
              {isLeaving ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <LogOut className="w-3.5 h-3.5" />
              )}
              Quitter
            </button>
          ) : null}
        </div>
      </div>

      {/* Membres ayant rejoint le Livre */}
      {members.length > 0 && (
        <div className="px-4 pb-3 -mt-1 flex items-center gap-2">
          <div className="flex -space-x-2">
            {members.slice(0, 5).map((m: any) => (
              <ProfileAvatar
                alt={m.username}
                className="ring-2 ring-black"
                fallbackName={m.username}
                key={String(m.user_id)}
                onClick={() => navigate(`/@${m.username}`)}
                size="xs"
                src={m.avatar_url}
              />
            ))}
          </div>
          {members.length > 5 && (
            <span className="text-[10px] text-zinc-500 font-mono">
              +{members.length - 5}
            </span>
          )}
          <span className="text-[10px] text-zinc-600">
            Tout le monde peut inviter via le bouton Partager
          </span>
        </div>
      )}
    </header>
  );
}
