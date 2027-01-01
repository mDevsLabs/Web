import React from "react";
import {
  AlertCircleIcon as AlertCircle,
  CheckIcon as Check,
  CopyIcon as Copy,
  KeyRoundIcon as KeyRound,
  Link2Icon as Link2,
  Loader2Icon as Loader2,
  RefreshCwIcon as RefreshCw,
  SendIcon as Send,
  Share2Icon as Share2,
  UsersIcon as Users,
  XIcon as X,
} from "@mdevs/icons";
import { BOOK_ICON_OPTIONS, getBookIcon } from "../components/common/bookIcons";
import { extractBookCode } from "../components/common/bookCode";
import { haptics } from "../services/haptics";
import { ProfileAvatar } from "../components/common/ProfileAvatar";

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
        {/* ─── Modale de partage / invitation ─── */}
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
                <button onClick={() => setShareOpen(false)} className="text-zinc-500 hover:text-white" title="Fermer">
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Onglets: inviter (lien/code) / envoyer par message */}
              <div className="flex items-center gap-1 p-1 rounded-2xl bg-zinc-900 border border-zinc-800">
                <button
                  onClick={() => setShareTab('invite')}
                  className={`flex-1 py-1.5 rounded-xl text-[11px] font-bold transition-colors ${shareTab === 'invite'? 'bg-white text-black': 'text-zinc-400 hover:text-white'}`}
                >
                  Inviter
                </button>
                <button
                  onClick={() => setShareTab('send')}
                  className={`flex-1 py-1.5 rounded-xl text-[11px] font-bold transition-colors ${shareTab === 'send'? 'bg-white text-black': 'text-zinc-400 hover:text-white'}`}
                >
                  Envoyer en message
                </button>
              </div>

              {shareTab === 'send' && (
                <div className="space-y-3">
                  <input
                    value={sendQuery}
                    onChange={(e) => setSendQuery(e.target.value)}
                    placeholder="Rechercher un compte..."
                    className="w-full bg-zinc-900 border border-zinc-800 rounded-xl px-3 py-2 text-xs text-white focus:outline-none"
                  />
                  {sendResults.length > 0 && (
                    <div className="max-h-32 overflow-y-auto divide-y divide-zinc-900 rounded-xl border border-zinc-800">
                      {sendResults.map((u: any) => (
                        <button
                          key={String(u.id)}
                          onClick={() => handleSendBookTo({ kind: 'user', id: u.id, label: `@${u.username}` })}
                          disabled={isSendingBook}
                          className="w-full flex items-center gap-2.5 px-3 py-2 hover:bg-zinc-900/60 text-left disabled:opacity-40"
                        >
                          <ProfileAvatar src={u.avatar_url} fallbackName={u.username} size="xs" alt={u.username} />
                          <span className="text-xs text-zinc-200 truncate">@{u.username}</span>
                          <Send className="w-3.5 h-3.5 text-zinc-500 ml-auto shrink-0" />
                        </button>
                      ))}
                    </div>
                  )}
                  {sendGroups.length > 0 && (
                    <div>
                      <p className="text-[10px] uppercase tracking-wide text-zinc-500 font-semibold mb-1.5">Groupes</p>
                      <div className="max-h-32 overflow-y-auto divide-y divide-zinc-900 rounded-xl border border-zinc-800">
                        {sendGroups.map((g: any) => (
                          <button
                            key={g.id}
                            onClick={() => handleSendBookTo({ kind: 'group', id: g.id, label: g.name })}
                            disabled={isSendingBook}
                            className="w-full flex items-center gap-2.5 px-3 py-2 hover:bg-zinc-900/60 text-left disabled:opacity-40"
                          >
                            <ProfileAvatar src={g.avatar_url} fallbackName={g.name} size="xs" alt={g.name} />
                            <span className="text-xs text-zinc-200 truncate">{g.name}</span>
                            <Send className="w-3.5 h-3.5 text-zinc-500 ml-auto shrink-0" />
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                  <p className="text-[10px] text-zinc-600 text-center">
                    Un message avec le titre du Livre et son lien d'invitation sera envoyé.
                  </p>
                </div>
              )}

              {shareTab === 'invite' && (
                <>

              {/* Membres */}
              <div>
                <p className="text-[10px] uppercase tracking-wide text-zinc-500 font-semibold mb-1.5">
                  Membres ({members.length})
                </p>
                <div className="max-h-40 overflow-y-auto divide-y divide-zinc-900 rounded-xl border border-zinc-800">
                  {members.map((m: any) => (
                    <div
                      key={String(m.user_id)}
                      className="w-full flex items-center gap-2.5 px-3 py-2 text-left"
                    >
                      <ProfileAvatar src={m.avatar_url} fallbackName={m.username} size="xs" alt={m.username} />
                      <button
                        onClick={() => {
                          setShareOpen(false);
                          navigate(`/@${m.username}`);
                        }}
                        className="text-xs text-zinc-200 truncate hover:underline"
                      >
                        @{m.username}
                      </button>
                      <span
                        className={`ml-auto shrink-0 text-[9px] font-bold px-2 py-0.5 rounded-full ${
                          m.role === 'owner'
? 'bg-amber-500/15 text-amber-400'
: 'bg-zinc-800 text-zinc-400'
                        }`}
                      >
                        {m.role === 'owner'? 'Créateur': 'Membre'}
                      </span>
                      {owner && m.role!== 'owner' && (
                        <span className="flex items-center gap-1.5 shrink-0">
                          <button
                            onClick={() => handleTransferOwnership(m)}
                            className="text-[10px] font-semibold text-zinc-400 hover:underline"
                            title="Transférer la propriété du Livre"
                          >
                            Transférer
                          </button>
                          <button
                            onClick={() => handleKickBookMember(m)}
                            className="text-zinc-500 hover:text-red-400"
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
                    readOnly
                    value={shareLink || 'Code indisponible'}
                    onFocus={(e) => e.target.select()}
                    className="flex-1 min-w-0 bg-zinc-900 border border-zinc-800 rounded-xl px-3 py-2 text-[11px] text-zinc-300 focus:outline-none"
                  />
                  <button
                    onClick={() => shareLink && copyText(shareLink, "Lien d'invitation")}
                    disabled={!shareLink}
                    className="p-2 rounded-xl border border-zinc-800 text-zinc-400 hover:text-white disabled:opacity-40 shrink-0"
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
                    {book.join_code || '—'}
                  </span>
                  <button
                    onClick={() => book.join_code && copyText(book.join_code, "Code d'invitation")}
                    disabled={!book.join_code}
                    className="p-2 rounded-xl border border-zinc-800 text-zinc-400 hover:text-white disabled:opacity-40 shrink-0"
                    title="Copier le code"
                  >
                    <Copy className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              {owner && (
                <button
                  onClick={handleRegenerateCode}
                  disabled={isRegenerating}
                  className="w-full flex items-center justify-center gap-2 py-2 rounded-xl border border-zinc-800 text-[11px] text-zinc-400 hover:text-white disabled:opacity-40"
                >
                  {isRegenerating? <Loader2 className="w-3.5 h-3.5 animate-spin" />: <RefreshCw className="w-3.5 h-3.5" />}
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
              <h3 className="text-sm font-bold text-white">{editingBook? 'Renommer le Livre': 'Nouveau Livre'}</h3>
              <button onClick={() => setShowCreate(false)} className="text-zinc-500 hover:text-white" title="Fermer">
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
              type="text"
              value={formTitle}
              onChange={(e) => setFormTitle(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') handleSave();
              }}
              autoFocus
              maxLength={60}
              placeholder="Titre du Livre (ex. Inspirations)"
              className="w-full bg-zinc-900 border border-zinc-800 rounded-xl px-3 py-2.5 text-xs text-white placeholder-zinc-600 focus:outline-none focus:border-zinc-500"
            />
            <div>
              <p className="text-[10px] uppercase tracking-wide text-zinc-500 font-semibold mb-1.5">Icône du Livre</p>
              <div className="grid grid-cols-8 gap-1.5">
                {BOOK_ICON_OPTIONS.map((opt) => (
                  <button
                    key={opt.name}
                    type="button"
                    onClick={() => {
                      haptics.light();
                      setFormIcon(opt.name);
                    }}
                    title={opt.name}
                    className={`p-1.5 rounded-lg flex items-center justify-center transition-colors ${
                      formIcon === opt.name
? 'bg-zinc-500/20 text-zinc-200 border border-zinc-400/50'
: 'text-zinc-400 hover:text-white hover:bg-zinc-800 border border-transparent'
                    }`}
                  >
                    <opt.Component className="w-4 h-4" />
                  </button>
                ))}
              </div>
            </div>
            <label className="flex items-start gap-2.5 p-2.5 rounded-xl bg-zinc-900/60 border border-zinc-800 cursor-pointer">
              <input
                type="checkbox"
                checked={formIsPublic}
                onChange={(e) => setFormIsPublic(e.target.checked)}
                className="mt-0.5 w-4 h-4 accent-white cursor-pointer"
              />
              <span>
                <span className="block text-xs font-bold text-white">Livre public</span>
                <span className="block text-[11px] text-zinc-500 mt-0.5">
                  Toute personne peut consulter ce Livre en lecture seule et le mentionner (@livre). Le code d'invitation reste privé.
                </span>
              </span>
            </label>
            <div className="flex items-center gap-2 pt-1">
              <button
                onClick={handleSave}
                disabled={!formTitle.trim() || isSaving}
                style={{ backgroundColor: 'var(--vibe-accent, #ffffff)' }}
                className="flex-1 py-2.5 rounded-xl bg-white text-black text-xs font-bold disabled:opacity-40 flex items-center justify-center gap-2"
              >
                {isSaving? <Loader2 className="w-4 h-4 animate-spin" />: <Check className="w-4 h-4" />}
                {editingBook? 'Enregistrer': 'Créer le Livre'}
              </button>
              <button
                onClick={() => setShowCreate(false)}
                className="px-4 py-2.5 rounded-xl border border-zinc-800 text-xs text-zinc-400 hover:text-white"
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
                {joinMode === 'link'? <Link2 className="w-4 h-4" />: <KeyRound className="w-4 h-4" />}
                {joinMode === 'link'? 'Rejoindre par lien': 'Rejoindre par code'}
              </h3>
              <button onClick={closeJoin} className="text-zinc-500 hover:text-white" title="Fermer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-[11px] text-zinc-500">
              {joinMode === 'link'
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
              type="text"
              value={joinValue}
              onChange={(e) =>
                setJoinValue(joinMode === 'code'? e.target.value.toUpperCase(): e.target.value)
              }
              onKeyDown={(e) => {
                if (e.key === 'Enter') handleJoinSubmit();
              }}
              autoFocus
              maxLength={joinMode === 'code'? 12: 300}
              placeholder={joinMode === 'code'? 'AB3DEFG7': 'https://…/books/join/AB3DEFG7'}
              className={`w-full bg-zinc-900 border border-zinc-800 rounded-xl px-3 py-2.5 text-xs text-white placeholder-zinc-600 focus:outline-none focus:border-zinc-500 ${
                joinMode === 'code'? 'font-mono tracking-[0.25em] text-center uppercase': ''
              }`}
            />
            <div className="flex items-center gap-2 pt-1">
              <button
                onClick={handleJoinSubmit}
                disabled={!extractBookCode(joinValue) || isJoining}
                style={{ backgroundColor: 'var(--vibe-accent, #ffffff)' }}
                className="flex-1 py-2.5 rounded-xl bg-white text-black text-xs font-bold disabled:opacity-40 flex items-center justify-center gap-2"
              >
                {isJoining? <Loader2 className="w-4 h-4 animate-spin" />: <Users className="w-4 h-4" />}
                Rejoindre le Livre
              </button>
              <button
                onClick={closeJoin}
                className="px-4 py-2.5 rounded-xl border border-zinc-800 text-xs text-zinc-400 hover:text-white"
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
