"use client";

import {
  CheckIcon,
  CopyIcon,
  LinkIcon,
  Loader2Icon,
  LogOutIcon,
  RefreshCwIcon,
  Trash2Icon,
  UserPlusIcon,
  UsersIcon,
  XIcon,
} from "@mdevs/icons";
import { useState } from "react";
import { toast } from "sonner";
import useSWR from "swr";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { extractApiErrorMessage } from "@/lib/api/client-error";
import {
  PROJECT_ROLE_LABELS,
  type ProjectInviteRole,
  type ProjectRole,
} from "@/lib/projects/permissions";
import { confirmInApp } from "@/lib/ui/app-dialog";
import { fetcher } from "@/lib/utils";

type MemberRow = {
  displayName: string;
  id: string;
  joinedAt: string;
  role: ProjectRole;
  userId: string;
  username: string | null;
};

type MembersResponse = {
  currentUserId: string;
  members: MemberRow[];
  owner: { displayName: string; userId: string; username: string | null };
  role: ProjectRole;
};

type InviteRow = {
  code: string;
  expiresAt: string | null;
  maxUses: number | null;
  role?: ProjectInviteRole;
  useCount: number;
};

export function ProjectShareDialog({
  onChanged,
  onLeftProject,
  onOpenChange,
  open,
  projectId,
  projectName,
  role,
}: {
  onChanged?: () => void;
  onLeftProject?: () => void;
  onOpenChange: (open: boolean) => void;
  open: boolean;
  projectId: string;
  projectName: string;
  role: ProjectRole;
}) {
  const isOwner = role === "owner";
  const {
    data: membersData,
    isLoading: loadingMembers,
    mutate: mutateMembers,
  } = useSWR<MembersResponse>(
    open ? `/api/projects/${projectId}/members` : null,
    fetcher
  );
  const { data: inviteData, mutate: mutateInvite } = useSWR<{
    invite: InviteRow | null;
  }>(open && isOwner ? `/api/projects/${projectId}/invites` : null, fetcher);

  const [identifier, setIdentifier] = useState("");
  const [directRole, setDirectRole] = useState<ProjectInviteRole>("editor");
  const [inviting, setInviting] = useState(false);

  const [inviteRole, setInviteRole] = useState<ProjectInviteRole>("editor");
  const [inviteDays, setInviteDays] = useState<string>("7");
  const [inviteMaxUses, setInviteMaxUses] = useState<string>("");
  const [creatingInvite, setCreatingInvite] = useState(false);
  const [copiedField, setCopiedField] = useState<"code" | "link" | null>(null);
  const [busyMemberId, setBusyMemberId] = useState<string | null>(null);

  const invite = inviteData?.invite ?? null;
  const joinLink = invite
    ? `${typeof window === "undefined" ? "" : window.location.origin}/projects/join/${invite.code}`
    : "";

  const handleCopy = async (text: string, field: "code" | "link") => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedField(field);
      toast.success(field === "link" ? "Lien copié" : "Code copié");
      window.setTimeout(() => setCopiedField(null), 1500);
    } catch {
      toast.error("Impossible de copier dans le presse-papiers.");
    }
  };

  const handleDirectInvite = async (event: React.FormEvent) => {
    event.preventDefault();
    const cleaned = identifier.trim();
    if (!cleaned) {
      toast.error("Indiquez une adresse e-mail ou un @pseudo.");
      return;
    }
    setInviting(true);
    try {
      const res = await fetch(`/api/projects/${projectId}/members`, {
        body: JSON.stringify({ identifier: cleaned, role: directRole }),
        headers: { "Content-Type": "application/json" },
        method: "POST",
      });
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(
          extractApiErrorMessage(payload) || "Impossible d'inviter ce compte."
        );
        return;
      }
      toast.success(
        payload.alreadyMember
          ? `Rôle mis à jour pour ${payload.member?.displayName ?? cleaned}.`
          : `${payload.member?.displayName ?? cleaned} a été ajouté au projet.`
      );
      setIdentifier("");
      await mutateMembers();
      onChanged?.();
    } finally {
      setInviting(false);
    }
  };

  const handleCreateInvite = async (regenerate = false) => {
    setCreatingInvite(true);
    try {
      const expiresInDays =
        inviteDays === "never" ? null : Number.parseInt(inviteDays, 10) || 7;
      const parsedMax = inviteMaxUses.trim()
        ? Number.parseInt(inviteMaxUses.trim(), 10)
        : null;
      const maxUses =
        parsedMax !== null && Number.isFinite(parsedMax) && parsedMax > 0
          ? parsedMax
          : null;

      const res = await fetch(`/api/projects/${projectId}/invites`, {
        body: JSON.stringify({
          expiresInDays,
          maxUses,
          regenerate,
          role: inviteRole,
        }),
        headers: { "Content-Type": "application/json" },
        method: "POST",
      });
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(
          extractApiErrorMessage(payload) ||
            "Impossible de générer l'invitation."
        );
        return;
      }
      await mutateInvite();
      toast.success(
        regenerate
          ? "Nouveau lien d'invitation généré."
          : "Lien d'invitation créé."
      );
    } finally {
      setCreatingInvite(false);
    }
  };

  const handleRevokeInvite = async () => {
    setCreatingInvite(true);
    try {
      const res = await fetch(`/api/projects/${projectId}/invites`, {
        method: "DELETE",
      });
      if (!res.ok) {
        toast.error("Impossible de révoquer le lien d'invitation.");
        return;
      }
      await mutateInvite();
      toast.success("Lien d'invitation révoqué.");
    } finally {
      setCreatingInvite(false);
    }
  };

  const handleChangeMemberRole = async (
    memberUserId: string,
    nextRole: ProjectInviteRole
  ) => {
    setBusyMemberId(memberUserId);
    try {
      const res = await fetch(
        `/api/projects/${projectId}/members/${encodeURIComponent(memberUserId)}`,
        {
          body: JSON.stringify({ role: nextRole }),
          headers: { "Content-Type": "application/json" },
          method: "PATCH",
        }
      );
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(
          extractApiErrorMessage(payload) || "Impossible de modifier ce rôle."
        );
        return;
      }
      toast.success(`Rôle passé à ${PROJECT_ROLE_LABELS[nextRole]}.`);
      await mutateMembers();
      onChanged?.();
    } finally {
      setBusyMemberId(null);
    }
  };

  const handleRemoveMember = async (member: MemberRow) => {
    const ok = await confirmInApp(
      `Retirer ${member.displayName} du projet « ${projectName} » ?`
    );
    if (!ok) {
      return;
    }
    setBusyMemberId(member.userId);
    try {
      const res = await fetch(
        `/api/projects/${projectId}/members/${encodeURIComponent(member.userId)}`,
        { method: "DELETE" }
      );
      if (!res.ok) {
        toast.error("Impossible de retirer ce membre.");
        return;
      }
      toast.success(`${member.displayName} a été retiré du projet.`);
      await mutateMembers();
      onChanged?.();
    } finally {
      setBusyMemberId(null);
    }
  };

  const handleLeave = async () => {
    const ok = await confirmInApp(
      `Quitter le projet partagé « ${projectName} » ? Vous n'aurez plus accès aux pages et fichiers partagés.`
    );
    if (!ok) {
      return;
    }
    setBusyMemberId("me");
    try {
      const res = await fetch(`/api/projects/${projectId}/members/me`, {
        method: "DELETE",
      });
      if (!res.ok) {
        toast.error("Impossible de quitter ce projet.");
        return;
      }
      toast.success(`Vous avez quitté « ${projectName} ».`);
      onOpenChange(false);
      onLeftProject?.();
    } finally {
      setBusyMemberId(null);
    }
  };

  const members = membersData?.members ?? [];

  return (
    <Dialog onOpenChange={onOpenChange} open={open}>
      <DialogContent className="max-h-[88dvh] max-w-xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <UsersIcon className="size-4 text-primary" />
            Partager « {projectName} »
          </DialogTitle>
          <DialogDescription>
            Les <strong>Éditeurs</strong> co-éditent les Pages du projet et
            ajoutent discussions ou fichiers. Les <strong>Lecteurs</strong>{" "}
            consultent l&apos;espace en lecture seule.
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-col gap-5 pt-1">
          {isOwner ? (
            <>
              {/* Invitation directe par e-mail ou @pseudo */}
              <form
                className="surface-muted flex flex-col gap-3"
                onSubmit={(e) => void handleDirectInvite(e)}
              >
                <div className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
                  <UserPlusIcon className="size-3.5" />
                  Inviter un collaborateur
                </div>
                <div className="flex flex-col gap-2 sm:flex-row">
                  <Input
                    aria-label="Adresse e-mail ou @pseudo"
                    className="h-9 flex-1 text-xs"
                    onChange={(e) => setIdentifier(e.target.value)}
                    placeholder="email@exemple.fr ou @pseudo"
                    value={identifier}
                  />
                  <Select
                    onValueChange={(val) =>
                      setDirectRole(val as ProjectInviteRole)
                    }
                    value={directRole}
                  >
                    <SelectTrigger className="h-9 w-full text-xs sm:w-32">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="editor">Éditeur</SelectItem>
                      <SelectItem value="viewer">Lecteur</SelectItem>
                    </SelectContent>
                  </Select>
                  <Button
                    className="h-9 shrink-0"
                    disabled={inviting}
                    size="sm"
                    type="submit"
                  >
                    {inviting ? (
                      <Loader2Icon className="mr-1.5 size-3.5 animate-spin" />
                    ) : null}
                    Inviter
                  </Button>
                </div>
              </form>

              {/* Lien et code d'invitation */}
              <div className="surface-muted flex flex-col gap-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
                    <LinkIcon className="size-3.5" />
                    Lien &amp; code d&apos;invitation
                  </span>
                  {invite ? (
                    <div className="flex items-center gap-1.5">
                      <Button
                        disabled={creatingInvite}
                        onClick={() => void handleCreateInvite(true)}
                        size="sm"
                        type="button"
                        variant="ghost"
                      >
                        <RefreshCwIcon className="mr-1 size-3" />
                        Régénérer
                      </Button>
                      <Button
                        disabled={creatingInvite}
                        onClick={() => void handleRevokeInvite()}
                        size="sm"
                        type="button"
                        variant="outline"
                      >
                        <XIcon className="mr-1 size-3" />
                        Révoquer
                      </Button>
                    </div>
                  ) : null}
                </div>

                <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                  <div>
                    <Label className="text-[11px] text-muted-foreground">
                      Rôle accordé
                    </Label>
                    <Select
                      onValueChange={(val) =>
                        setInviteRole(val as ProjectInviteRole)
                      }
                      value={inviteRole}
                    >
                      <SelectTrigger className="mt-1 h-8 text-xs">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="editor">Éditeur</SelectItem>
                        <SelectItem value="viewer">Lecteur</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  <div>
                    <Label className="text-[11px] text-muted-foreground">
                      Validité
                    </Label>
                    <Select onValueChange={setInviteDays} value={inviteDays}>
                      <SelectTrigger className="mt-1 h-8 text-xs">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="1">24 heures</SelectItem>
                        <SelectItem value="7">7 jours</SelectItem>
                        <SelectItem value="30">30 jours</SelectItem>
                        <SelectItem value="never">Sans expiration</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  <div>
                    <Label className="text-[11px] text-muted-foreground">
                      Limite d&apos;usage
                    </Label>
                    <Input
                      className="mt-1 h-8 text-xs"
                      min={1}
                      onChange={(e) => setInviteMaxUses(e.target.value)}
                      placeholder="Illimité"
                      type="number"
                      value={inviteMaxUses}
                    />
                  </div>
                </div>

                {invite ? (
                  <div className="flex flex-col gap-2.5 pt-1">
                    <div className="flex gap-2">
                      <Input
                        className="h-8 font-mono text-xs"
                        readOnly
                        value={joinLink}
                      />
                      <Button
                        className="h-8 shrink-0"
                        onClick={() => void handleCopy(joinLink, "link")}
                        size="sm"
                        type="button"
                      >
                        {copiedField === "link" ? (
                          <CheckIcon className="mr-1 size-3.5" />
                        ) : (
                          <CopyIcon className="mr-1 size-3.5" />
                        )}
                        Lien
                      </Button>
                    </div>
                    <div className="flex gap-2">
                      <Input
                        className="h-8 font-mono text-xs"
                        readOnly
                        value={invite.code}
                      />
                      <Button
                        className="h-8 shrink-0"
                        onClick={() => void handleCopy(invite.code, "code")}
                        size="sm"
                        type="button"
                        variant="outline"
                      >
                        {copiedField === "code" ? (
                          <CheckIcon className="mr-1 size-3.5" />
                        ) : (
                          <CopyIcon className="mr-1 size-3.5" />
                        )}
                        Code
                      </Button>
                    </div>
                    <p className="text-[11px] text-muted-foreground">
                      Rôle :{" "}
                      <strong>
                        {PROJECT_ROLE_LABELS[invite.role ?? "editor"]}
                      </strong>{" "}
                      ·{" "}
                      {invite.expiresAt
                        ? `Expire le ${new Date(invite.expiresAt).toLocaleDateString("fr-FR")}`
                        : "Sans expiration"}
                      {invite.maxUses
                        ? ` · ${invite.useCount}/${invite.maxUses} utilisations`
                        : ` · ${invite.useCount} utilisation(s)`}
                    </p>
                  </div>
                ) : (
                  <Button
                    className="w-fit"
                    disabled={creatingInvite}
                    onClick={() => void handleCreateInvite(false)}
                    size="sm"
                    type="button"
                    variant="outline"
                  >
                    {creatingInvite ? (
                      <Loader2Icon className="mr-1.5 size-3.5 animate-spin" />
                    ) : (
                      <LinkIcon className="mr-1.5 size-3.5" />
                    )}
                    Créer un lien d&apos;invitation
                  </Button>
                )}
              </div>
            </>
          ) : null}

          {/* Liste des membres */}
          <div className="flex flex-col gap-2">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                Membres ({members.length + 1})
              </h3>
              {isOwner ? null : (
                <Button
                  className="h-7 text-xs text-destructive hover:text-destructive"
                  disabled={busyMemberId === "me"}
                  onClick={() => void handleLeave()}
                  size="sm"
                  type="button"
                  variant="ghost"
                >
                  <LogOutIcon className="mr-1 size-3.5" />
                  Quitter le projet
                </Button>
              )}
            </div>

            {loadingMembers ? (
              <div className="flex items-center gap-2 py-4 text-xs text-muted-foreground">
                <Loader2Icon className="size-3.5 animate-spin" />
                Chargement de l&apos;équipe…
              </div>
            ) : (
              <div className="divide-y divide-border/50 rounded-xl border border-border/60">
                {/* Propriétaire */}
                {membersData?.owner ? (
                  <div className="flex items-center justify-between gap-2 px-3.5 py-2.5">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium text-foreground">
                        {membersData.owner.displayName}
                        {membersData.owner.userId === membersData.currentUserId
                          ? " (vous)"
                          : ""}
                      </p>
                      <p className="text-[11px] text-muted-foreground">
                        Créateur de l&apos;espace
                      </p>
                    </div>
                    <Badge variant="secondary">Propriétaire</Badge>
                  </div>
                ) : null}

                {members.length === 0 ? (
                  <p className="px-3.5 py-3 text-xs text-muted-foreground">
                    Aucun autre collaborateur pour l&apos;instant.
                  </p>
                ) : (
                  members.map((member) => {
                    const isSelf = member.userId === membersData?.currentUserId;
                    const busy = busyMemberId === member.userId;
                    return (
                      <div
                        className="flex items-center justify-between gap-2 px-3.5 py-2.5"
                        key={member.userId}
                      >
                        <div className="min-w-0">
                          <p className="truncate text-sm font-medium text-foreground">
                            {member.displayName}
                            {isSelf ? " (vous)" : ""}
                          </p>
                          <p className="text-[11px] text-muted-foreground">
                            Rejoint le{" "}
                            {new Date(member.joinedAt).toLocaleDateString(
                              "fr-FR"
                            )}
                          </p>
                        </div>
                        <div className="flex shrink-0 items-center gap-1.5">
                          {isOwner ? (
                            <>
                              <Select
                                disabled={busy}
                                onValueChange={(val) =>
                                  void handleChangeMemberRole(
                                    member.userId,
                                    val as ProjectInviteRole
                                  )
                                }
                                value={
                                  member.role === "viewer" ? "viewer" : "editor"
                                }
                              >
                                <SelectTrigger className="h-7 w-28 text-xs">
                                  <SelectValue />
                                </SelectTrigger>
                                <SelectContent>
                                  <SelectItem value="editor">
                                    Éditeur
                                  </SelectItem>
                                  <SelectItem value="viewer">
                                    Lecteur
                                  </SelectItem>
                                </SelectContent>
                              </Select>
                              <Button
                                aria-label={`Retirer ${member.displayName}`}
                                className="size-7 text-destructive hover:text-destructive"
                                disabled={busy}
                                onClick={() => void handleRemoveMember(member)}
                                size="icon"
                                title="Retirer du projet"
                                type="button"
                                variant="ghost"
                              >
                                {busy ? (
                                  <Loader2Icon className="size-3.5 animate-spin" />
                                ) : (
                                  <Trash2Icon className="size-3.5" />
                                )}
                              </Button>
                            </>
                          ) : (
                            <Badge variant="outline">
                              {PROJECT_ROLE_LABELS[member.role]}
                            </Badge>
                          )}
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
