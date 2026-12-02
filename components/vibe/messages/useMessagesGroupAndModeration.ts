import type React from "react";
import { ApiService } from "@/lib/vibe/services/api";
import { haptics } from "@/lib/vibe/services/haptics";
import { NotificationService } from "@/lib/vibe/services/notificationService";
import type { DirectMessage } from "@/lib/vibe/types/vibe";

export interface GroupSelectableUser {
  avatar_url?: string;
  display_name?: string;
  id: string | number;
  username: string;
}

export interface GroupInfoSnapshot {
  is_admin: boolean;
  members: Array<{
    avatar_url?: string;
    display_name?: string;
    joined_at?: string;
    role: string;
    user_id: string | number;
    username: string;
  }>;
}

export interface UseMessagesGroupAndModerationParams {
  activePartner: {
    avatar_url?: string;
    display_name?: string;
    id: string | number;
    username: string;
  } | null;
  activePartnerBlocked: boolean;
  activePartnerId: string | number | null;
  addMembersSelected: GroupSelectableUser[];
  confirm: (opts: {
    confirmLabel?: string;
    message: string;
    title: string;
    tone?: "danger" | "default";
  }) => Promise<boolean>;
  fetchConversations: () => Promise<void>;
  fetchMessages: (partnerId: string | number) => void;
  groupId: string | null;
  groupMembers: GroupInfoSnapshot["members"];
  groupName: string;
  groupNameDraft: string;
  groupSaving: boolean;
  groupSelected: GroupSelectableUser[];
  isCreatingGroup: boolean;
  isModerating: boolean;
  setActiveGroupInfo: React.Dispatch<
    React.SetStateAction<GroupInfoSnapshot | null>
  >;
  setActivePartner: React.Dispatch<
    React.SetStateAction<{
      avatar_url?: string;
      display_name?: string;
      id: string | number;
      username: string;
    } | null>
  >;
  setActivePartnerId: React.Dispatch<
    React.SetStateAction<string | number | null>
  >;
  setAddMembersOpen: React.Dispatch<React.SetStateAction<boolean>>;
  setAddMembersSelected: React.Dispatch<
    React.SetStateAction<GroupSelectableUser[]>
  >;
  setConvMenuOpen: React.Dispatch<React.SetStateAction<boolean>>;
  setErrorMessage: React.Dispatch<React.SetStateAction<string | null>>;
  setGroupAvatarUploading: React.Dispatch<React.SetStateAction<boolean>>;
  setGroupInfoOpen: React.Dispatch<React.SetStateAction<boolean>>;
  setGroupModalOpen: React.Dispatch<React.SetStateAction<boolean>>;
  setGroupName: React.Dispatch<React.SetStateAction<string>>;
  setGroupSaving: React.Dispatch<React.SetStateAction<boolean>>;
  setGroupSelected: React.Dispatch<React.SetStateAction<GroupSelectableUser[]>>;
  setIsCreatingGroup: React.Dispatch<React.SetStateAction<boolean>>;
  setIsModerating: React.Dispatch<React.SetStateAction<boolean>>;
  setMessages: React.Dispatch<React.SetStateAction<DirectMessage[]>>;
  setRenameModalOpen: React.Dispatch<React.SetStateAction<boolean>>;
  setReportModalOpen: React.Dispatch<React.SetStateAction<boolean>>;
}

export function useMessagesGroupAndModeration({
  activePartner,
  activePartnerBlocked,
  activePartnerId,
  addMembersSelected,
  confirm,
  fetchConversations,
  fetchMessages,
  groupId,
  groupMembers,
  groupName,
  groupNameDraft,
  groupSaving,
  groupSelected,
  isCreatingGroup,
  isModerating,
  setActiveGroupInfo,
  setActivePartner,
  setActivePartnerId,
  setAddMembersOpen,
  setAddMembersSelected,
  setConvMenuOpen,
  setErrorMessage,
  setGroupAvatarUploading,
  setGroupInfoOpen,
  setGroupModalOpen,
  setGroupName,
  setGroupSaving,
  setGroupSelected,
  setIsCreatingGroup,
  setIsModerating,
  setMessages,
  setRenameModalOpen,
  setReportModalOpen,
}: UseMessagesGroupAndModerationParams) {
  const handleCreateGroup = async () => {
    if (groupSelected.length === 0 || isCreatingGroup) return;
    setIsCreatingGroup(true);
    setErrorMessage(null);
    try {
      const res = await ApiService.createGroup(
        groupName.trim() || "Nouveau groupe",
        groupSelected.map((u) => u.id)
      );
      setGroupModalOpen(false);
      setGroupName("");
      setGroupSelected([]);
      haptics.success();
      await fetchConversations();
      // Ouvre directement la nouvelle conversation de groupe
      setActivePartnerId(`group:${res.conversation_id}`);
      setActivePartner({
        id: `group:${res.conversation_id}`,
        username: res.name,
      });
      fetchMessages(`group:${res.conversation_id}`);
    } catch (err: any) {
      setErrorMessage(err.message || "Erreur lors de la création du groupe.");
    } finally {
      setIsCreatingGroup(false);
    }
  };

  const handleAddMembers = async () => {
    if (!groupId || addMembersSelected.length === 0) return;
    setIsCreatingGroup(true);
    try {
      await ApiService.addGroupMembers(
        groupId,
        addMembersSelected.map((u) => u.id)
      );
      setAddMembersOpen(false);
      setAddMembersSelected([]);
      haptics.success();
      fetchConversations();
      if (activePartnerId) fetchMessages(activePartnerId);
      if (groupId) {
        ApiService.getGroup(groupId)
          .then((res) => res?.group && setActiveGroupInfo(res.group))
          .catch(() => {});
      }
    } catch (err: any) {
      setErrorMessage(err.message || "Erreur lors de l'ajout des membres.");
    } finally {
      setIsCreatingGroup(false);
    }
  };

  const handleRemoveMember = async (memberUserId: string) => {
    if (!groupId) return;
    const ok = await confirm({
      confirmLabel: "Retirer",
      message: "Cette personne n'aura plus accès à la conversation de groupe.",
      title: "Retirer ce membre ?",
      tone: "danger",
    });
    if (!ok) return;
    try {
      await ApiService.removeGroupMember(groupId, memberUserId);
      haptics.light();
      fetchConversations();
      if (activePartnerId) fetchMessages(activePartnerId);
      if (groupId) {
        ApiService.getGroup(groupId)
          .then((res) => res?.group && setActiveGroupInfo(res.group))
          .catch(() => {});
      }
    } catch (err: any) {
      setErrorMessage(err.message || "Erreur lors du retrait du membre.");
    }
  };

  const handleRenameConversation = async (value: string) => {
    if (!activePartnerId || isModerating) return;
    setIsModerating(true);
    try {
      await ApiService.renameConversation(activePartnerId, value);
      setRenameModalOpen(false);
      setConvMenuOpen(false);
      fetchConversations();
    } catch (err: any) {
      setErrorMessage(err.message || "Erreur lors du renommage.");
    } finally {
      setIsModerating(false);
    }
  };

  const handleReportConversation = async (reason: string) => {
    if (!activePartnerId || isModerating) return;
    setIsModerating(true);
    try {
      await ApiService.reportConversation(activePartnerId, reason);
      setReportModalOpen(false);
      setConvMenuOpen(false);
      setErrorMessage(null);
      NotificationService.showInAppToast(
        "Signalement transmis",
        "Merci de nous aider à garder Vibe sûr.",
        "success"
      );
    } catch (err: any) {
      setErrorMessage(err.message || "Erreur lors du signalement.");
    } finally {
      setIsModerating(false);
    }
  };

  const handleBlockPartner = async () => {
    if (!activePartnerId || isModerating) return;
    setIsModerating(true);
    try {
      if (activePartnerBlocked) {
        await ApiService.unblockUser(activePartnerId);
      } else {
        const ok = await confirm({
          confirmLabel: "Bloquer",
          message: "Cette personne ne pourra plus vous envoyer de messages.",
          title: `Bloquer @${activePartner?.username} ?`,
          tone: "danger",
        });
        if (!ok) {
          setIsModerating(false);
          return;
        }
        await ApiService.blockUser(activePartnerId);
      }
      setConvMenuOpen(false);
      fetchConversations();
    } catch (err: any) {
      setErrorMessage(err.message || "Erreur lors du blocage.");
    } finally {
      setIsModerating(false);
    }
  };

  const handleDeleteConversation = async () => {
    if (!activePartnerId || isModerating) return;
    const ok = await confirm({
      confirmLabel: "Supprimer",
      message:
        "Cette conversation et tous ses messages seront supprimés définitivement.",
      title: "Supprimer la conversation ?",
      tone: "danger",
    });
    if (!ok) return;
    setIsModerating(true);
    try {
      await ApiService.deleteConversation(activePartnerId);
      setActivePartnerId(null);
      setActivePartner(null);
      setMessages([]);
      setConvMenuOpen(false);
      fetchConversations();
    } catch (err: any) {
      setErrorMessage(err.message || "Erreur lors de la suppression.");
    } finally {
      setIsModerating(false);
    }
  };

  /** Marque manuellement la conversation comme non lue (menu conversation). */
  const handleMarkUnread = async () => {
    if (!activePartnerId) return;
    setConvMenuOpen(false);
    try {
      await ApiService.markConversationUnread(activePartnerId);
      haptics.success();
      fetchConversations();
    } catch (err: any) {
      setErrorMessage(err?.message || "Marquage impossible.");
    }
  };

  // ── Gestion du groupe : photo, nom, administration, suppression ──
  const handleGroupAvatarSelected = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file || !groupId) return;
    if (!file.type.startsWith("image/")) {
      setErrorMessage("Choisissez un fichier image pour la photo du groupe.");
      return;
    }
    setGroupAvatarUploading(true);
    try {
      const up = await ApiService.uploadFile(file);
      if (up?.url) {
        await ApiService.updateGroup(groupId, { avatar_url: up.url });
        haptics.success();
        fetchConversations();
        const res = await ApiService.getGroup(groupId);
        if (res?.group) setActiveGroupInfo(res.group);
      }
    } catch (err: any) {
      setErrorMessage(
        err.message || "Impossible de changer la photo du groupe."
      );
    } finally {
      setGroupAvatarUploading(false);
    }
  };

  const handleSaveGroupName = async () => {
    if (!groupId || !groupNameDraft.trim() || groupSaving) return;
    setGroupSaving(true);
    try {
      await ApiService.updateGroup(groupId, { name: groupNameDraft.trim() });
      haptics.success();
      fetchConversations();
      setGroupInfoOpen(false);
    } catch (err: any) {
      setErrorMessage(err.message || "Impossible de renommer le groupe.");
    } finally {
      setGroupSaving(false);
    }
  };

  const handleTransferAdmin = async (targetUserId: string | number) => {
    if (!groupId) return;
    const target = groupMembers.find(
      (mm) => String(mm.user_id) === String(targetUserId)
    );
    const ok = await confirm({
      confirmLabel: "Nommer admin",
      message: `@${target?.username || "ce membre"} deviendra administrateur du groupe. Vous deviendrez simple membre.`,
      title: "Nommer ce membre administrateur ?",
    });
    if (!ok) return;
    try {
      await ApiService.transferGroupAdmin(groupId, targetUserId);
      haptics.success();
      const res = await ApiService.getGroup(groupId);
      if (res?.group) setActiveGroupInfo(res.group);
      fetchConversations();
    } catch (err: any) {
      setErrorMessage(err.message || "Transfert impossible.");
    }
  };

  const handleDeleteGroup = async () => {
    if (!groupId) return;
    const ok = await confirm({
      confirmLabel: "Supprimer",
      message:
        "Le groupe et tous ses messages seront définitivement supprimés. Cette action est irréversible.",
      title: "Supprimer ce groupe ?",
      tone: "danger",
    });
    if (!ok) return;
    try {
      await ApiService.deleteGroup(groupId);
      setGroupInfoOpen(false);
      setConvMenuOpen(false);
      setActivePartnerId(null);
      setActivePartner(null);
      setMessages([]);
      fetchConversations();
    } catch (err: any) {
      setErrorMessage(err.message || "Suppression du groupe impossible.");
    }
  };

  return {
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
  };
}
