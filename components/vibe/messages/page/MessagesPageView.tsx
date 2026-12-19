import { MessageCircleIcon as MessageCircle } from "@mdevs/icons";
import {
  computeMessageGroupPosition,
  formatCenteredTimestamp,
  shouldShowCenteredTimestamp,
} from "@/components/common/message-bubble";
import { htmlToPlainText } from "@/components/vibe/common/RichContent";
import {
  ConversationHeader,
  ConversationList,
  MessageComposer,
  MessageItem,
} from "@/components/vibe/messages";
import {
  ActiveConversationModals,
  GroupModalsOverlay,
} from "@/components/vibe/messages/MessagesModals";
import { CHAT_BACKGROUND_THEMES } from "@/lib/vibe/context/ThemeContext";
import type { MessagesPageState } from "./useMessagesPage";

/**
 * Rendu de la messagerie. Aucun état ici : tout vient du modèle.
 */
export function MessagesPageView({ page }: { page: MessagesPageState }) {
  const {
    user,
    messageCharLimit,
    mediaLimitLabel,
    messageBubbleTheme,
    setMessageBubbleTheme,
    chatBackgroundTheme,
    setChatBackgroundTheme,
    messageBubbleShape,
    setMessageBubbleShape,
    conversations,
    activePartnerId,
    setActivePartnerId,
    activePartner,
    messages,
    isLoadingOlder,
    messagePlain,
    attachedMediaList,
    setAttachedMediaList,
    isUploading,
    isLoading,
    isSending,
    justSent,
    lastSentText,
    animationsEnabled,
    errorMessage,
    plusMenuOpen,
    setPlusMenuOpen,
    editingMessage,
    setEditingMessage,
    infoModalMessage,
    setInfoModalMessage,
    themeModalOpen,
    setThemeModalOpen,
    actionMenuFor,
    setActionMenuFor,
    replyTo,
    setReplyTo,
    forwardingMessage,
    setForwardingMessage,
    isGeneratingSuggestion,
    customPresetOpen,
    setCustomPresetOpen,
    customPresetText,
    setCustomPresetText,
    convMenuOpen,
    setConvMenuOpen,
    renameModalOpen,
    setRenameModalOpen,
    reportModalOpen,
    setReportModalOpen,
    isModerating,
    translations,
    translatingIds,
    translateLang,
    translatePickerFor,
    setTranslatePickerFor,
    highlightedMessageId,
    groupInfoOpen,
    setGroupInfoOpen,
    groupNameDraft,
    setGroupNameDraft,
    groupSaving,
    groupAvatarUploading,
    groupAvatarInputRef,
    mentionQuery,
    setMentionQuery,
    toolQuery,
    setToolQuery,
    bookPickerOpen,
    setBookPickerOpen,
    bookPickerQuery,
    setBookPickerQuery,
    bookPickerLoading,
    attachedPost,
    setAttachedPost,
    pinnedMessages,
    pinsCollapsed,
    setPinsCollapsed,
    showSchedule,
    setShowSchedule,
    scheduledAt,
    setScheduledAt,
    convSearchOpen,
    setConvSearchOpen,
    convSearchQuery,
    setConvSearchQuery,
    convSearchApiResults,
    convSearchIndex,
    setConvSearchIndex,
    firstUnreadId,
    showJumpToUnread,
    setShowJumpToUnread,
    threadRef,
    messageRefs,
    groupModalOpen,
    setGroupModalOpen,
    groupName,
    setGroupName,
    groupSelected,
    setGroupSelected,
    isCreatingGroup,
    addMembersOpen,
    setAddMembersOpen,
    addMembersSelected,
    setAddMembersSelected,
    activeGroupInfo,
    activeConv,
    isGroupConv,
    groupId,
    isBookConv,
    bookId,
    hasUrgentMention,
    dmDraftKeys,
    activePartnerBlocked,
    searchQuery,
    setSearchQuery,
    searchResults,
    setSearchResults,
    isSearchingUsers,
    setIsSearchingUsers,
    messagesEndRef,
    fileInputRef,
    richInputRef,
    partnerTyping,
    isListening,
    isSupported,
    startListening,
    stopListening,
    currentTimestamp,
    handleThreadScroll,
    scrollToMessage,
    handleSelectConversation,
    confirmDialog,
    groupIsAdmin,
    groupMembers,
    existingGroupMemberIds,
    handleToolbarCommand,
    handleInsertLink,
    handleAddMembers,
    handleBlockPartner,
    handleCreateGroup,
    handleDeleteConversation,
    handleDeleteGroup,
    handleGroupAvatarSelected,
    handleMarkUnread,
    handleRemoveMember,
    handleRenameConversation,
    handleReportConversation,
    handleSaveGroupName,
    handleTransferAdmin,
    handleCopyMessage,
    handleCopyMessageLink,
    handleDeleteMessage,
    handleForwardTo,
    handleHideMessage,
    handleTogglePin,
    handleToggleReaction,
    handleTranslateMessage,
    handleSearchUsers,
    handleStartConversationWith,
    handleAttachFiles,
    notifyTyping,
    handleRichInputChange,
    handleSendMessage,
    mentionSuggestions,
    handleInsertMention,
    openBookPostPicker,
    filteredBookPickerPosts,
    handleGenerateSuggestion,
    formatTime,
  } = page;

  return (
    <div
      className="vibe-chat-page flex-1 flex min-h-screen border-r pb-16 md:pb-0 select-none"
      data-app-update-blocked={
        isGeneratingSuggestion ||
        isSending ||
        isUploading ||
        groupSaving ||
        groupAvatarUploading ||
        isCreatingGroup
      }
    >
      {/* Colonne gauche : liste des conversations */}
      <ConversationList
        activePartnerId={activePartnerId}
        conversations={conversations}
        dmDraftKeys={dmDraftKeys}
        formatTime={formatTime}
        isLoading={isLoading}
        isSearchingUsers={isSearchingUsers}
        onClearSearch={() => {
          setSearchQuery("");
          setSearchResults([]);
          setIsSearchingUsers(false);
        }}
        onOpenConvMenu={(conv) => {
          handleSelectConversation(conv);
          setConvMenuOpen(true);
        }}
        onOpenGroupModal={() => setGroupModalOpen(true)}
        onSearchUsers={handleSearchUsers}
        onSelectConversation={handleSelectConversation}
        onStartConversationWith={handleStartConversationWith}
        searchQuery={searchQuery}
        searchResults={searchResults}
      />

      {/* Colonne droite : discussion active */}
      <div
        className={`vibe-chat-main flex-1 flex flex-col ${
          activePartnerId ? "flex" : "hidden md:flex"
        }`}
      >
        {activePartner ? (
          <>
            <ConversationHeader
              activeConv={activeConv}
              activePartner={activePartner}
              activePartnerBlocked={activePartnerBlocked}
              bookId={bookId}
              convMenuOpen={convMenuOpen}
              convSearchOpen={convSearchOpen}
              convSearchQuery={convSearchQuery}
              errorMessage={errorMessage}
              groupIsAdmin={groupIsAdmin}
              groupMembers={groupMembers}
              isBookConv={isBookConv}
              isGroupConv={isGroupConv}
              isModerating={isModerating}
              onBack={() => setActivePartnerId(null)}
              onBlockPartner={handleBlockPartner}
              onChangeSearchQuery={(q) => {
                setConvSearchQuery(q);
                setConvSearchIndex(0);
              }}
              onCloseConvMenu={() => setConvMenuOpen(false)}
              onCloseSearch={() => {
                setConvSearchOpen(false);
                setConvSearchQuery("");
              }}
              onDeleteConversation={handleDeleteConversation}
              onMarkUnread={handleMarkUnread}
              onOpenAddMembers={() => setAddMembersOpen(true)}
              onOpenGroupInfo={() => {
                setGroupNameDraft(
                  activeConv?.partner_display_name ||
                    activeConv?.partner_username ||
                    ""
                );
                setGroupInfoOpen(true);
                setConvMenuOpen(false);
              }}
              onOpenRenameModal={() => setRenameModalOpen(true)}
              onOpenReportModal={() => setReportModalOpen(true)}
              onOpenSearch={() => setConvSearchOpen(true)}
              onOpenThemeModal={() => setThemeModalOpen(true)}
              onRemoveMember={(userId) => handleRemoveMember(userId)}
              onScrollToMessage={(id) => {
                setPinsCollapsed(true);
                scrollToMessage(id);
              }}
              onSearchKeyDown={(e) => {
                if (e.key === "Escape") {
                  setConvSearchOpen(false);
                  setConvSearchQuery("");
                }
                if (e.key === "ArrowDown") {
                  e.preventDefault();
                  setConvSearchIndex((i) => i + 1);
                }
                if (e.key === "ArrowUp") {
                  e.preventDefault();
                  setConvSearchIndex((i) => Math.max(0, i - 1));
                }
              }}
              onToggleConvMenu={() => setConvMenuOpen(!convMenuOpen)}
              onTogglePinsCollapsed={() => setPinsCollapsed(!pinsCollapsed)}
              onTransferAdmin={(userId) => handleTransferAdmin(userId)}
              partnerTyping={partnerTyping}
              pinnedMessages={pinnedMessages}
              pinsCollapsed={pinsCollapsed}
            />

            {/* Fil de messages */}
            <div
              className="vibe-chat-thread relative flex-1 p-4 space-y-0.5 overflow-y-auto"
              onScroll={handleThreadScroll}
              ref={threadRef}
              style={{
                background:
                  chatBackgroundTheme === "default"
                    ? undefined
                    : CHAT_BACKGROUND_THEMES[chatBackgroundTheme]?.style,
                maxHeight: "calc(100dvh - 140px - var(--vibe-kb-offset, 0px))",
              }}
            >
              {(() => {
                const q = convSearchOpen ? convSearchQuery.trim() : "";
                if (!q) return null;
                const local = messages.filter((m) => m.content.includes(q));
                const combined = [...local, ...convSearchApiResults];
                if (combined.length === 0) {
                  return (
                    <p className="text-center text-[11px] text-zinc-500 py-2">
                      Aucun message contenant « {q} »
                    </p>
                  );
                }
                const active =
                  combined[Math.min(convSearchIndex, combined.length - 1)];
                return (
                  <div className="sticky top-0 z-10 flex items-center gap-2 px-3 py-1.5 rounded-full bg-zinc-900 text-white text-[11px] shadow-lg w-fit mx-auto">
                    <span>
                      {Math.min(convSearchIndex + 1, combined.length)}/
                      {combined.length} résultat(s)
                    </span>
                    <button
                      className="px-1 font-bold"
                      onClick={() => {
                        const next = Math.max(0, convSearchIndex - 1);
                        setConvSearchIndex(next);
                        scrollToMessage(String(combined[next]?.id));
                      }}
                      title="Résultat précédent (↑)"
                      type="button"
                    >
                      ↑
                    </button>
                    <button
                      className="px-1 font-bold"
                      onClick={() => {
                        const next = Math.min(
                          combined.length - 1,
                          convSearchIndex + 1
                        );
                        setConvSearchIndex(next);
                        scrollToMessage(String(combined[next]?.id));
                      }}
                      title="Résultat suivant (↓)"
                      type="button"
                    >
                      ↓
                    </button>
                    {active && (
                      <button
                        className="underline underline-offset-2"
                        onClick={() => scrollToMessage(String(active.id))}
                        type="button"
                      >
                        Voir
                      </button>
                    )}
                  </div>
                );
              })()}

              {isLoadingOlder && (
                <p className="text-center text-[11px] text-zinc-500 py-2">
                  Chargement de l&apos;historique…
                </p>
              )}

              {(() => {
                const groupable = messages.map((msg) => ({
                  authorKey: String(msg.sender_id ?? msg.sender_username ?? ""),
                  createdAt: msg.created_at,
                }));
                return messages.map((m, index) => {
                  const prevMessage = index > 0 ? messages[index - 1] : null;
                  const showTimestamp = shouldShowCenteredTimestamp(
                    prevMessage?.created_at,
                    m.created_at
                  );
                  const groupPosition = computeMessageGroupPosition(
                    groupable,
                    index
                  );
                  return (
                    <div key={m.id}>
                      {showTimestamp && (
                        <div className="flex justify-center pt-3 pb-2">
                          <span className="text-[11px] font-medium text-zinc-500">
                            {formatCenteredTimestamp(
                              m.created_at,
                              currentTimestamp
                            )}
                          </span>
                        </div>
                      )}
                      <MessageItem
                        actionMenuFor={actionMenuFor}
                        animationsEnabled={animationsEnabled}
                        convSearchOpen={convSearchOpen}
                        convSearchQuery={convSearchQuery}
                        currentTimestamp={currentTimestamp}
                        currentUser={user}
                        firstUnreadId={firstUnreadId}
                        formatTime={formatTime}
                        groupPosition={groupPosition}
                        highlightedMessageId={highlightedMessageId}
                        isGroupConv={isGroupConv}
                        message={m}
                        messageBubbleShape={messageBubbleShape}
                        messageBubbleTheme={messageBubbleTheme}
                        onCloseActionMenu={() => setActionMenuFor(null)}
                        onCopyMessage={handleCopyMessage}
                        onCopyMessageLink={handleCopyMessageLink}
                        onDeleteMessage={handleDeleteMessage}
                        onEditMessage={(msg) => {
                          setEditingMessage(msg);
                          setActionMenuFor(null);
                          requestAnimationFrame(() => {
                            richInputRef.current?.setHTML(msg.content);
                            richInputRef.current?.focus();
                          });
                        }}
                        onForward={(msg) => {
                          setForwardingMessage(msg);
                          setActionMenuFor(null);
                        }}
                        onHideMessage={handleHideMessage}
                        onOpenInfoModal={(msg) => {
                          setInfoModalMessage(msg);
                          setActionMenuFor(null);
                        }}
                        onReplyTo={(msg) => {
                          setReplyTo(msg);
                          setActionMenuFor(null);
                        }}
                        onSetRef={(id, el) => {
                          if (el) messageRefs.current.set(id, el);
                          else messageRefs.current.delete(id);
                        }}
                        onToggleActionMenu={(id) => {
                          setTranslatePickerFor(null);
                          setActionMenuFor(actionMenuFor === id ? null : id);
                        }}
                        onTogglePin={handleTogglePin}
                        onToggleReaction={handleToggleReaction}
                        onToggleTranslatePicker={(id) =>
                          setTranslatePickerFor(
                            translatePickerFor === id ? null : id
                          )
                        }
                        onTranslateMessage={handleTranslateMessage}
                        pinnedMessages={pinnedMessages}
                        translateLang={translateLang}
                        translatePickerFor={translatePickerFor}
                        translatingIds={translatingIds}
                        translations={translations}
                      />
                    </div>
                  );
                });
              })()}
              <div ref={messagesEndRef} />

              {/* Bouton flottant « ↓ N non lus » */}
              {showJumpToUnread && firstUnreadId && (
                <button
                  className="sticky bottom-3 ml-auto flex items-center gap-1 px-3 py-1.5 rounded-full bg-zinc-900 text-white text-[11px] font-bold shadow-xl hover:bg-zinc-800 transition-colors w-fit"
                  onClick={() => {
                    scrollToMessage(firstUnreadId);
                    setTimeout(() => setShowJumpToUnread(false), 3000);
                  }}
                  type="button"
                >
                  ↓ Non lus
                </button>
              )}
            </div>

            {/* Composeur de message */}
            <MessageComposer
              activePartnerBlocked={activePartnerBlocked}
              animationsEnabled={animationsEnabled}
              attachedMediaList={attachedMediaList}
              attachedPost={attachedPost}
              bookPickerLoading={bookPickerLoading}
              bookPickerOpen={bookPickerOpen}
              bookPickerQuery={bookPickerQuery}
              customPresetOpen={customPresetOpen}
              customPresetText={customPresetText}
              editingMessage={editingMessage}
              fileInputRef={fileInputRef}
              filteredBookPickerPosts={filteredBookPickerPosts}
              hasUrgentMention={hasUrgentMention}
              isBookConv={isBookConv}
              isGeneratingSuggestion={isGeneratingSuggestion}
              isGroupConv={isGroupConv}
              isListening={isListening}
              isSending={isSending}
              isSupported={isSupported}
              isUploading={isUploading}
              justSent={justSent}
              lastSentText={lastSentText}
              mediaLimitLabel={mediaLimitLabel}
              mentionQuery={mentionQuery}
              mentionSuggestions={mentionSuggestions}
              messageCharLimit={messageCharLimit}
              messagePlain={messagePlain}
              onAttachFiles={handleAttachFiles}
              onCancelAttachedPost={() => setAttachedPost(null)}
              onCancelEditing={() => {
                setEditingMessage(null);
                richInputRef.current?.clear();
              }}
              onCancelReply={() => setReplyTo(null)}
              onChangeBookPickerQuery={(q) => setBookPickerQuery(q)}
              onChangeCustomPresetText={(t) => setCustomPresetText(t)}
              onChangeScheduledAt={(val) => setScheduledAt(val)}
              onClearSchedule={() => {
                setScheduledAt("");
                setShowSchedule(false);
              }}
              onCloseBookPicker={() => setBookPickerOpen(false)}
              onCloseCustomPreset={() => setCustomPresetOpen(false)}
              onCloseMentionQuery={() => setMentionQuery(null)}
              onClosePlusMenu={() => setPlusMenuOpen(false)}
              onCloseToolQuery={() => setToolQuery(null)}
              onGenerateSuggestion={handleGenerateSuggestion}
              onInsertLink={handleInsertLink}
              onInsertMention={handleInsertMention}
              onOpenBookPostPicker={openBookPostPicker}
              onRemoveAttachedMedia={(idx) =>
                setAttachedMediaList((prev) => prev.filter((_, i) => i !== idx))
              }
              onRichInputChange={handleRichInputChange}
              onSelectBookPost={(p) => {
                setAttachedPost({
                  avatar_url: p.avatar_url || null,
                  excerpt: htmlToPlainText(p.content || "").slice(0, 120),
                  id: p.id,
                  username: p.username || "vibe",
                });
                setBookPickerOpen(false);
                setBookPickerQuery("");
              }}
              onSendMessage={handleSendMessage}
              onStartListening={startListening}
              onStopListening={stopListening}
              onTogglePlusMenu={() => setPlusMenuOpen((prev) => !prev)}
              onToggleSchedule={() => setShowSchedule(!showSchedule)}
              onToolbarCommand={handleToolbarCommand}
              onUserInput={notifyTyping}
              plusMenuOpen={plusMenuOpen}
              replyTo={replyTo}
              richInputRef={richInputRef}
              scheduledAt={scheduledAt}
              showSchedule={showSchedule}
              toolQuery={toolQuery}
            />

            <ActiveConversationModals
              activeConv={activeConv}
              activeGroupInfo={activeGroupInfo}
              activePartner={activePartner}
              chatBackgroundTheme={chatBackgroundTheme}
              conversations={conversations}
              currentUserId={user?.id}
              forwardingMessage={forwardingMessage}
              groupAvatarInputRef={groupAvatarInputRef}
              groupAvatarUploading={groupAvatarUploading}
              groupId={groupId}
              groupInfoOpen={groupInfoOpen}
              groupIsAdmin={groupIsAdmin}
              groupMembers={groupMembers}
              groupNameDraft={groupNameDraft}
              groupSaving={groupSaving}
              handleDeleteGroup={handleDeleteGroup}
              handleForwardTo={handleForwardTo}
              handleGroupAvatarSelected={handleGroupAvatarSelected}
              handleRemoveMember={handleRemoveMember}
              handleRenameConversation={handleRenameConversation}
              handleReportConversation={handleReportConversation}
              handleSaveGroupName={handleSaveGroupName}
              handleTransferAdmin={handleTransferAdmin}
              infoModalMessage={infoModalMessage}
              isGroupConv={isGroupConv}
              isModerating={isModerating}
              messageBubbleShape={messageBubbleShape}
              messageBubbleTheme={messageBubbleTheme}
              renameModalOpen={renameModalOpen}
              reportModalOpen={reportModalOpen}
              setChatBackgroundTheme={setChatBackgroundTheme}
              setForwardingMessage={setForwardingMessage}
              setGroupInfoOpen={setGroupInfoOpen}
              setGroupNameDraft={setGroupNameDraft}
              setInfoModalMessage={setInfoModalMessage}
              setMessageBubbleShape={setMessageBubbleShape}
              setMessageBubbleTheme={setMessageBubbleTheme}
              setRenameModalOpen={setRenameModalOpen}
              setReportModalOpen={setReportModalOpen}
              setThemeModalOpen={setThemeModalOpen}
              themeModalOpen={themeModalOpen}
            />
          </>
        ) : (
          <div className="flex-1 flex flex-col items-center justify-center p-8 text-center text-zinc-500 space-y-3">
            <MessageCircle className="w-12 h-12 text-zinc-300 vibe-dark:text-zinc-800" />
            <h3 className="text-sm font-bold text-black vibe-dark:text-white">
              Sélectionnez une conversation
            </h3>
            <p className="text-xs text-zinc-500 vibe-dark:text-zinc-400 max-w-sm">
              Communiquez en direct avec les autres membres de la communauté
              Vibe.
            </p>
          </div>
        )}
      </div>

      <GroupModalsOverlay
        addMembersOpen={addMembersOpen}
        addMembersSelected={addMembersSelected}
        existingGroupMemberIds={existingGroupMemberIds}
        groupModalOpen={groupModalOpen}
        groupName={groupName}
        groupSelected={groupSelected}
        handleAddMembers={handleAddMembers}
        handleCreateGroup={handleCreateGroup}
        isCreatingGroup={isCreatingGroup}
        setAddMembersOpen={setAddMembersOpen}
        setAddMembersSelected={setAddMembersSelected}
        setGroupModalOpen={setGroupModalOpen}
        setGroupName={setGroupName}
        setGroupSelected={setGroupSelected}
      />
      {confirmDialog}
    </div>
  );
}
