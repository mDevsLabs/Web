import type React from "react";
import type {
  ChatBackgroundTheme,
  MessageBubbleShape,
  MessageBubbleTheme,
} from "@/lib/vibe/context/ThemeContext";
import type { DirectMessage, DMConversation } from "@/lib/vibe/types/vibe";
import {
  MessageInfoModal,
  RenameConversationModal,
  ReportConversationModal,
} from "./ConversationModals";
import { ForwardModal } from "./ForwardModal";
import { GroupManagementModal } from "./GroupManagementModal";
import { AddMembersModal, CreateGroupModal } from "./GroupModals";
import { ThemeModal } from "./ThemeModal";
import type {
  GroupInfoSnapshot,
  GroupSelectableUser,
} from "./useMessagesGroupAndModeration";

export interface ActiveConversationModalsProps {
  activeConv: DMConversation | null;
  activeGroupInfo: GroupInfoSnapshot | null;
  activePartner: { username?: string; display_name?: string } | null;
  chatBackgroundTheme: ChatBackgroundTheme;
  conversations: DMConversation[];
  currentUserId?: string | number;
  forwardingMessage: DirectMessage | null;
  groupAvatarInputRef: React.RefObject<HTMLInputElement | null>;
  groupAvatarUploading: boolean;
  groupId: string | null;
  groupInfoOpen: boolean;
  groupIsAdmin: boolean;
  groupMembers: GroupInfoSnapshot["members"];
  groupNameDraft: string;
  groupSaving: boolean;
  handleDeleteGroup: () => void;
  handleForwardTo: (conv: DMConversation) => void;
  handleGroupAvatarSelected: (e: React.ChangeEvent<HTMLInputElement>) => void;
  handleRemoveMember: (userId: string) => void;
  handleRenameConversation: (value: string) => void;
  handleReportConversation: (reason: string) => void;
  handleSaveGroupName: () => void;
  handleTransferAdmin: (userId: string | number) => void;
  infoModalMessage: DirectMessage | null;
  isGroupConv: boolean;
  isModerating: boolean;
  messageBubbleShape: MessageBubbleShape;
  messageBubbleTheme: MessageBubbleTheme;
  renameModalOpen: boolean;
  reportModalOpen: boolean;
  setChatBackgroundTheme: (bg: ChatBackgroundTheme) => void;
  setForwardingMessage: React.Dispatch<
    React.SetStateAction<DirectMessage | null>
  >;
  setGroupInfoOpen: React.Dispatch<React.SetStateAction<boolean>>;
  setGroupNameDraft: React.Dispatch<React.SetStateAction<string>>;
  setInfoModalMessage: React.Dispatch<
    React.SetStateAction<DirectMessage | null>
  >;
  setMessageBubbleShape: (shape: MessageBubbleShape) => void;
  setMessageBubbleTheme: (theme: MessageBubbleTheme) => void;
  setRenameModalOpen: React.Dispatch<React.SetStateAction<boolean>>;
  setReportModalOpen: React.Dispatch<React.SetStateAction<boolean>>;
  setThemeModalOpen: React.Dispatch<React.SetStateAction<boolean>>;
  themeModalOpen: boolean;
}

export function ActiveConversationModals({
  activeConv,
  activeGroupInfo,
  activePartner,
  chatBackgroundTheme,
  conversations,
  currentUserId,
  forwardingMessage,
  groupAvatarInputRef,
  groupAvatarUploading,
  groupId,
  groupInfoOpen,
  groupIsAdmin,
  groupMembers,
  groupNameDraft,
  groupSaving,
  handleDeleteGroup,
  handleForwardTo,
  handleGroupAvatarSelected,
  handleRemoveMember,
  handleRenameConversation,
  handleReportConversation,
  handleSaveGroupName,
  handleTransferAdmin,
  infoModalMessage,
  isGroupConv,
  isModerating,
  messageBubbleShape,
  messageBubbleTheme,
  renameModalOpen,
  reportModalOpen,
  setChatBackgroundTheme,
  setForwardingMessage,
  setGroupInfoOpen,
  setGroupNameDraft,
  setInfoModalMessage,
  setMessageBubbleShape,
  setMessageBubbleTheme,
  setRenameModalOpen,
  setReportModalOpen,
  setThemeModalOpen,
  themeModalOpen,
}: ActiveConversationModalsProps) {
  return (
    <>
      {/* Modale de renommage de conversation */}
      <RenameConversationModal
        busy={isModerating}
        fallbackName={activePartner?.display_name || activePartner?.username}
        initialValue={activeConv?.custom_name || ""}
        onClose={() => setRenameModalOpen(false)}
        onSave={handleRenameConversation}
        open={renameModalOpen}
      />

      {/* Modale de signalement */}
      <ReportConversationModal
        busy={isModerating}
        onClose={() => setReportModalOpen(false)}
        onSubmit={handleReportConversation}
        open={reportModalOpen}
        username={activePartner?.username}
      />

      {/* Modale d'informations et de gestion du groupe */}
      <GroupManagementModal
        activeConv={activeConv}
        activeGroupInfo={activeGroupInfo}
        currentUserId={currentUserId}
        groupAvatarInputRef={groupAvatarInputRef}
        groupAvatarUploading={groupAvatarUploading}
        groupId={groupId}
        groupIsAdmin={groupIsAdmin}
        groupMembers={groupMembers}
        groupNameDraft={groupNameDraft}
        groupSaving={groupSaving}
        onAvatarSelected={handleGroupAvatarSelected}
        onChangeGroupNameDraft={(val) => setGroupNameDraft(val)}
        onClose={() => setGroupInfoOpen(false)}
        onDeleteGroup={handleDeleteGroup}
        onRemoveMember={(userId) => handleRemoveMember(userId)}
        onSaveGroupName={handleSaveGroupName}
        onTransferAdmin={(userId) => handleTransferAdmin(userId)}
        open={groupInfoOpen && isGroupConv && Boolean(groupId)}
      />

      {/* Modale de transfert */}
      <ForwardModal
        conversations={conversations}
        message={forwardingMessage}
        onClose={() => setForwardingMessage(null)}
        onForwardTo={handleForwardTo}
      />

      {/* Modale d'informations sur le message */}
      <MessageInfoModal
        message={infoModalMessage}
        onClose={() => setInfoModalMessage(null)}
      />

      {/* Modale de personnalisation du thème de discussion */}
      <ThemeModal
        chatBackgroundTheme={chatBackgroundTheme}
        messageBubbleShape={messageBubbleShape}
        messageBubbleTheme={messageBubbleTheme}
        onChangeChatBackgroundTheme={(bgId) => setChatBackgroundTheme(bgId)}
        onChangeMessageBubbleShape={(shape) => setMessageBubbleShape(shape)}
        onChangeMessageBubbleTheme={(themeId) => setMessageBubbleTheme(themeId)}
        onClose={() => setThemeModalOpen(false)}
        open={themeModalOpen}
      />
    </>
  );
}

export interface GroupModalsOverlayProps {
  addMembersOpen: boolean;
  addMembersSelected: GroupSelectableUser[];
  existingGroupMemberIds: Set<string>;
  groupModalOpen: boolean;
  groupName: string;
  groupSelected: GroupSelectableUser[];
  handleAddMembers: () => void;
  handleCreateGroup: () => void;
  isCreatingGroup: boolean;
  setAddMembersOpen: React.Dispatch<React.SetStateAction<boolean>>;
  setAddMembersSelected: React.Dispatch<
    React.SetStateAction<GroupSelectableUser[]>
  >;
  setGroupModalOpen: React.Dispatch<React.SetStateAction<boolean>>;
  setGroupName: React.Dispatch<React.SetStateAction<string>>;
  setGroupSelected: React.Dispatch<React.SetStateAction<GroupSelectableUser[]>>;
}

export function GroupModalsOverlay({
  addMembersOpen,
  addMembersSelected,
  existingGroupMemberIds,
  groupModalOpen,
  groupName,
  groupSelected,
  handleAddMembers,
  handleCreateGroup,
  isCreatingGroup,
  setAddMembersOpen,
  setAddMembersSelected,
  setGroupModalOpen,
  setGroupName,
  setGroupSelected,
}: GroupModalsOverlayProps) {
  return (
    <>
      {/* Modale : créer un groupe */}
      <CreateGroupModal
        busy={isCreatingGroup}
        name={groupName}
        onClose={() => setGroupModalOpen(false)}
        onCreate={handleCreateGroup}
        onNameChange={setGroupName}
        onToggleUser={(u) =>
          setGroupSelected((prev) =>
            prev.some((s) => String(s.id) === String(u.id))
              ? prev.filter((s) => String(s.id) !== String(u.id))
              : [...prev, u]
          )
        }
        open={groupModalOpen}
        selected={groupSelected}
      />

      {/* Modale : ajouter des membres au groupe (admin) */}
      <AddMembersModal
        busy={isCreatingGroup}
        existingMemberIds={existingGroupMemberIds}
        onAdd={handleAddMembers}
        onClose={() => setAddMembersOpen(false)}
        onToggleUser={(u) =>
          setAddMembersSelected((prev) =>
            prev.some((s) => String(s.id) === String(u.id))
              ? prev.filter((s) => String(s.id) !== String(u.id))
              : [...prev, u]
          )
        }
        open={addMembersOpen}
        selected={addMembersSelected}
      />
    </>
  );
}
