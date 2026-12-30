"use client";

import { Loader2Icon, UsersIcon } from "@mdevs/icons";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { extractApiErrorMessage } from "@/lib/api/client-error";

/**
 * Extrait un code d'invitation qu'il soit saisi brut ou collé sous forme
 * d'URL `/projects/join/<code>`.
 */
function extractInviteCode(raw: string): string {
  const trimmed = raw.trim();
  const match = /\/projects\/join\/([A-Za-z0-9_-]+)/.exec(trimmed);
  return match?.[1] ?? trimmed;
}

export function JoinProjectDialog({
  onJoined,
  onOpenChange,
  open,
}: {
  onJoined?: () => void;
  onOpenChange: (open: boolean) => void;
  open: boolean;
}) {
  const router = useRouter();
  const [rawInput, setRawInput] = useState("");
  const [joining, setJoining] = useState(false);

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    const code = extractInviteCode(rawInput);
    if (code.length < 8) {
      toast.error("Code ou lien d'invitation invalide.");
      return;
    }
    setJoining(true);
    try {
      const res = await fetch("/api/projects/join", {
        body: JSON.stringify({ code }),
        headers: { "Content-Type": "application/json" },
        method: "POST",
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(
          extractApiErrorMessage(data) || "Impossible de rejoindre ce projet."
        );
        return;
      }
      toast.success(
        data.alreadyMember
          ? "Vous faites déjà partie de ce projet."
          : "Vous avez rejoint le projet !"
      );
      setRawInput("");
      onOpenChange(false);
      onJoined?.();
      if (data.projectId) {
        router.push(`/projects/${data.projectId}`);
      }
    } finally {
      setJoining(false);
    }
  };

  return (
    <Dialog onOpenChange={onOpenChange} open={open}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <UsersIcon className="size-4 text-primary" />
            Rejoindre un projet partagé
          </DialogTitle>
          <DialogDescription>
            Collez le lien ou saisissez le code d&apos;invitation reçu pour
            accéder à l&apos;espace de travail.
          </DialogDescription>
        </DialogHeader>
        <form className="grid gap-4" onSubmit={(e) => void handleSubmit(e)}>
          <div className="grid gap-2">
            <Label htmlFor="join-project-code">Code ou lien</Label>
            <Input
              autoFocus
              id="join-project-code"
              onChange={(e) => setRawInput(e.target.value)}
              placeholder="Coller le code ou https://…/projects/join/…"
              value={rawInput}
            />
          </div>
          <DialogFooter>
            <Button
              onClick={() => onOpenChange(false)}
              type="button"
              variant="outline"
            >
              Annuler
            </Button>
            <Button disabled={joining} type="submit">
              {joining ? (
                <Loader2Icon className="mr-1.5 size-4 animate-spin" />
              ) : null}
              Rejoindre
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
