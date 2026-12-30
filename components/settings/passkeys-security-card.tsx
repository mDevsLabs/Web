"use client";

import {
  AlertTriangleIcon,
  CheckIcon,
  FingerprintPatternIcon,
  KeyRoundIcon,
  LaptopIcon,
  Loader2Icon,
  PencilIcon,
  PlusIcon,
  Trash2Icon,
} from "@mdevs/icons";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import useSWR from "swr";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { PasswordInput } from "@/components/ui/password-input";
import { Switch } from "@/components/ui/switch";
import { extractApiErrorMessage } from "@/lib/api/client-error";
import {
  createPasskeyCredential,
  describePasskeyClientError,
  isPasskeySupported,
  type SerializedRegistrationOptions,
  suggestPasskeyName,
} from "@/lib/auth/passkey/client";

export type PasskeyItem = {
  backedUp: boolean;
  createdAt: string;
  deviceType: "multiDevice" | "singleDevice";
  id: string;
  lastUsedAt: string | null;
  name: string;
  transports: string[];
};

export type PasskeysStatusResponse = {
  enabled: boolean;
  hasPassword: boolean;
  maxPasskeys: number;
  passkeys: PasskeyItem[];
  updatedAt: string | null;
};

export const PASSKEYS_STATUS_SWR_KEY = "/api/auth/passkeys/status";

async function fetchPasskeysStatus(
  url: string
): Promise<PasskeysStatusResponse> {
  const res = await fetch(url, { credentials: "same-origin" });
  if (!res.ok) {
    throw new Error("Impossible de charger l'état des clés d'accès.");
  }
  return res.json();
}

function formatDateFr(iso: string): string {
  try {
    return new Intl.DateTimeFormat("fr-FR", {
      day: "numeric",
      month: "short",
      year: "numeric",
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

type DialogState =
  | { mode: "toggle"; nextEnabled: boolean }
  | { mode: "add" }
  | { mode: "rename"; passkey: PasskeyItem }
  | { mode: "delete"; passkey: PasskeyItem }
  | null;

/**
 * Carte de gestion des clés d'accès (Passkeys / WebAuthn) dans
 * Paramètres → Mon Profil.
 *
 * - Activation / désactivation, ajout et suppression protégés par vérification
 *   du mot de passe actuel.
 * - Multi-clés nommées (jusqu'à 10) avec renommage et suivi de dernière
 *   utilisation.
 * - Pour un compte OAuth sans mot de passe local, invite l'utilisateur à en
 *   définir un dans la section « Sécurité & Mot de passe ».
 */
export function PasskeysSecurityCard() {
  const { data, error, isLoading, mutate } = useSWR<PasskeysStatusResponse>(
    PASSKEYS_STATUS_SWR_KEY,
    fetchPasskeysStatus,
    { revalidateOnFocus: false }
  );

  const [browserSupported, setBrowserSupported] = useState(true);
  const [dialog, setDialog] = useState<DialogState>(null);
  const [password, setPassword] = useState("");
  const [keyName, setKeyName] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setBrowserSupported(isPasskeySupported());
  }, []);

  const closeDialog = () => {
    setDialog(null);
    setPassword("");
    setKeyName("");
  };

  const scrollToPasswordSection = () => {
    const section = document.getElementById("profile-security");
    section?.scrollIntoView({ behavior: "smooth", block: "start" });
    window.setTimeout(() => {
      document.getElementById("settings-new-password")?.focus();
    }, 300);
  };

  const openAddDialog = () => {
    setPassword("");
    setKeyName(suggestPasskeyName());
    setDialog({ mode: "add" });
  };

  const openToggleDialog = (nextEnabled: boolean) => {
    setPassword("");
    setDialog({ mode: "toggle", nextEnabled });
  };

  const openRenameDialog = (passkey: PasskeyItem) => {
    setKeyName(passkey.name);
    setDialog({ mode: "rename", passkey });
  };

  const openDeleteDialog = (passkey: PasskeyItem) => {
    setPassword("");
    setDialog({ mode: "delete", passkey });
  };

  const handleToggleSubmit = async (nextEnabled: boolean) => {
    if (!password) {
      toast.error("Veuillez saisir votre mot de passe actuel.");
      return;
    }
    setBusy(true);
    try {
      const res = await fetch("/api/auth/passkeys/toggle", {
        body: JSON.stringify({ enabled: nextEnabled, password }),
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        method: "POST",
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(
          extractApiErrorMessage(json) ||
            "Impossible de modifier le statut des clés d'accès."
        );
        return;
      }
      toast.success(
        nextEnabled
          ? "Système de clés d'accès activé."
          : "Système de clés d'accès désactivé."
      );
      closeDialog();
      await mutate();
    } catch {
      toast.error("Erreur réseau lors de la mise à jour.");
    } finally {
      setBusy(false);
    }
  };

  const handleAddSubmit = async () => {
    const cleanName = keyName.trim();
    if (!cleanName) {
      toast.error("Veuillez donner un nom à votre clé d'accès.");
      return;
    }
    if (!password) {
      toast.error("Veuillez saisir votre mot de passe actuel.");
      return;
    }
    if (!browserSupported) {
      toast.error(
        "Votre navigateur ne prend pas en charge les clés d'accès (WebAuthn)."
      );
      return;
    }

    setBusy(true);
    try {
      const optRes = await fetch("/api/auth/passkeys/register/options", {
        body: JSON.stringify({ name: cleanName, password }),
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        method: "POST",
      });
      const optJson = (await optRes.json().catch(() => ({}))) as {
        challengeId?: string;
        message?: string;
        options?: SerializedRegistrationOptions;
      };
      if (!(optRes.ok && optJson.challengeId && optJson.options)) {
        toast.error(
          extractApiErrorMessage(optJson) ||
            "Impossible de démarrer l'enregistrement de la clé d'accès."
        );
        return;
      }

      const credential = await createPasskeyCredential(optJson.options);

      const verifyRes = await fetch("/api/auth/passkeys/register/verify", {
        body: JSON.stringify({
          challengeId: optJson.challengeId,
          credential,
        }),
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        method: "POST",
      });
      const verifyJson = await verifyRes.json().catch(() => ({}));
      if (!verifyRes.ok) {
        toast.error(
          extractApiErrorMessage(verifyJson) ||
            "Impossible d'enregistrer cette clé d'accès."
        );
        return;
      }

      toast.success(`Clé d'accès « ${cleanName} » enregistrée.`);
      closeDialog();
      await mutate();
    } catch (err) {
      toast.error(describePasskeyClientError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleRenameSubmit = async (passkey: PasskeyItem) => {
    const cleanName = keyName.trim();
    if (!cleanName) {
      toast.error("Veuillez saisir un nom valide.");
      return;
    }
    setBusy(true);
    try {
      const res = await fetch(`/api/auth/passkeys/${passkey.id}`, {
        body: JSON.stringify({ name: cleanName }),
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        method: "PATCH",
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(
          extractApiErrorMessage(json) || "Impossible de renommer cette clé."
        );
        return;
      }
      toast.success("Clé d'accès renommée.");
      closeDialog();
      await mutate();
    } catch {
      toast.error("Erreur réseau lors du renommage.");
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteSubmit = async (passkey: PasskeyItem) => {
    if (!password) {
      toast.error("Veuillez saisir votre mot de passe actuel.");
      return;
    }
    setBusy(true);
    try {
      const res = await fetch(`/api/auth/passkeys/${passkey.id}`, {
        body: JSON.stringify({ password }),
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        method: "DELETE",
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(
          extractApiErrorMessage(json) || "Impossible de supprimer cette clé."
        );
        return;
      }
      toast.success(`Clé d'accès « ${passkey.name} » supprimée.`);
      closeDialog();
      await mutate();
    } catch {
      toast.error("Erreur réseau lors de la suppression.");
    } finally {
      setBusy(false);
    }
  };

  const handleDialogConfirm = async () => {
    if (!dialog) {
      return;
    }
    if (dialog.mode === "toggle") {
      await handleToggleSubmit(dialog.nextEnabled);
    } else if (dialog.mode === "add") {
      await handleAddSubmit();
    } else if (dialog.mode === "rename") {
      await handleRenameSubmit(dialog.passkey);
    } else if (dialog.mode === "delete") {
      await handleDeleteSubmit(dialog.passkey);
    }
  };

  const passkeys = data?.passkeys ?? [];
  const enabled = Boolean(data?.enabled);
  const hasPassword = data?.hasPassword ?? true;
  const maxPasskeys = data?.maxPasskeys ?? 10;
  const canAddMore = passkeys.length < maxPasskeys;

  const dialogCanSubmit = (() => {
    if (!dialog || busy) {
      return false;
    }
    if (dialog.mode === "rename") {
      return keyName.trim().length > 0;
    }
    if (dialog.mode === "add") {
      return keyName.trim().length > 0 && password.length > 0;
    }
    return password.length > 0;
  })();

  return (
    <section
      aria-labelledby="passkeys-security-heading"
      className="surface-card flex flex-col gap-4 scroll-mt-6"
      id="profile-passkeys"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <FingerprintPatternIcon className="size-4 text-foreground" />
          <h3
            className="text-sm font-semibold text-foreground"
            id="passkeys-security-heading"
          >
            Clés d&apos;accès (Passkeys)
          </h3>
        </div>

        <div className="flex items-center gap-3">
          {enabled && passkeys.length > 0 ? (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-success/10 px-2.5 py-0.5 text-xs font-medium text-success">
              <CheckIcon className="size-3.5" />
              Activées ({passkeys.length})
            </span>
          ) : enabled ? (
            <span className="inline-flex items-center rounded-full bg-warning/10 px-2.5 py-0.5 text-xs font-medium text-warning">
              Activées (aucune clé)
            </span>
          ) : (
            <span className="inline-flex items-center rounded-full bg-muted px-2.5 py-0.5 text-xs font-medium text-muted-foreground">
              Désactivées
            </span>
          )}

          {data && hasPassword && (
            <Switch
              aria-label={
                enabled
                  ? "Désactiver les clés d'accès"
                  : "Activer les clés d'accès"
              }
              checked={enabled}
              disabled={busy}
              onCheckedChange={(checked) => openToggleDialog(checked)}
            />
          )}
        </div>
      </div>

      <p className="text-xs leading-relaxed text-muted-foreground">
        Utilisez la biométrie de votre appareil (Touch ID, Face ID, Windows
        Hello) ou une clé de sécurité matérielle pour vérifier votre connexion
        via « Autres méthodes de connexion ». L&apos;activation et la gestion
        des clés exigent la confirmation de votre mot de passe actuel.
      </p>

      {isLoading ? (
        <div className="flex items-center gap-2 text-xs text-muted-foreground">
          <Loader2Icon className="size-4 animate-spin" />
          Chargement des clés d&apos;accès...
        </div>
      ) : error ? (
        <div className="surface-muted flex flex-wrap items-center justify-between gap-2 text-xs text-destructive">
          <span>Impossible de charger vos clés d&apos;accès.</span>
          <button
            className="cursor-pointer font-medium text-foreground underline underline-offset-4"
            onClick={() => void mutate()}
            type="button"
          >
            Réessayer
          </button>
        </div>
      ) : hasPassword ? (
        <>
          {!browserSupported && (
            <div className="surface-muted flex items-start gap-2.5 border border-warning/30 bg-warning/10 text-xs text-foreground">
              <AlertTriangleIcon className="mt-0.5 size-4 shrink-0 text-warning" />
              <p>
                Ce navigateur ou contexte ne prend pas en charge WebAuthn. Vous
                pouvez consulter ou supprimer vos clés existantes, mais vous
                devrez utiliser un navigateur compatible HTTPS pour en
                enregistrer une nouvelle.
              </p>
            </div>
          )}

          {passkeys.length > 0 ? (
            <div className="flex flex-col divide-y divide-border/50">
              {passkeys.map((passkey) => (
                <div
                  className="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-1 last:pb-1"
                  key={passkey.id}
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <div className="flex size-9 shrink-0 items-center justify-center rounded-xl border border-border/60 bg-muted/30">
                      <LaptopIcon className="size-4 text-foreground" />
                    </div>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="truncate text-sm font-medium text-foreground">
                          {passkey.name}
                        </span>
                        <span className="rounded-full bg-muted px-2 py-0.5 text-[10px] font-medium text-muted-foreground">
                          {passkey.deviceType === "multiDevice"
                            ? "Synchronisée"
                            : "Sur cet appareil"}
                        </span>
                      </div>
                      <p className="truncate text-xs text-muted-foreground">
                        Ajoutée le {formatDateFr(passkey.createdAt)}
                        {passkey.lastUsedAt
                          ? ` • Dernière utilisation : ${formatDateFr(passkey.lastUsedAt)}`
                          : " • Jamais utilisée"}
                      </p>
                    </div>
                  </div>

                  <div className="flex shrink-0 items-center gap-1.5">
                    <button
                      aria-label={`Renommer ${passkey.name}`}
                      className="inline-flex cursor-pointer items-center gap-1 rounded-xl border border-border bg-background px-2.5 py-1.5 text-xs font-medium text-foreground transition-colors hover:bg-muted disabled:opacity-50"
                      disabled={busy}
                      onClick={() => openRenameDialog(passkey)}
                      type="button"
                    >
                      <PencilIcon className="size-3.5" />
                      Renommer
                    </button>
                    <button
                      aria-label={`Supprimer ${passkey.name}`}
                      className="inline-flex cursor-pointer items-center gap-1 rounded-xl border border-destructive/40 bg-destructive/10 px-2.5 py-1.5 text-xs font-medium text-destructive transition-colors hover:bg-destructive/15 disabled:opacity-50"
                      disabled={busy}
                      onClick={() => openDeleteDialog(passkey)}
                      type="button"
                    >
                      <Trash2Icon className="size-3.5" />
                      Supprimer
                    </button>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <p className="surface-muted text-xs text-muted-foreground">
              {enabled
                ? "Le système de clés d'accès est activé, mais aucune clé n'est encore enregistrée. Ajoutez une première clé ci-dessous pour pouvoir l'utiliser lors de la connexion."
                : "Aucune clé d'accès enregistrée. Activez le système ou enregistrez directement une première clé avec votre mot de passe."}
            </p>
          )}

          <div className="flex flex-wrap items-center gap-2 pt-1">
            {!enabled && (
              <button
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-border bg-background px-3.5 py-2 text-xs font-medium text-foreground transition-colors hover:bg-muted disabled:opacity-50"
                disabled={busy}
                onClick={() => openToggleDialog(true)}
                type="button"
              >
                <FingerprintPatternIcon className="size-3.5" />
                Activer les clés d&apos;accès
              </button>
            )}

            <button
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-foreground px-4 py-2 text-xs font-medium text-background transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
              disabled={busy || !browserSupported || !canAddMore}
              onClick={openAddDialog}
              title={
                canAddMore
                  ? undefined
                  : `Limite de ${maxPasskeys} clés d'accès atteinte.`
              }
              type="button"
            >
              <PlusIcon className="size-3.5" />
              {enabled
                ? "Ajouter une clé d'accès"
                : "Activer et enregistrer une clé"}
            </button>

            {passkeys.length > 0 && (
              <span className="text-[11px] text-muted-foreground">
                {passkeys.length} / {maxPasskeys} clés
              </span>
            )}
          </div>
        </>
      ) : (
        <div className="surface-muted flex flex-col gap-2.5 border border-warning/30 bg-warning/10 text-xs text-foreground">
          <div className="flex items-start gap-2.5">
            <AlertTriangleIcon className="mt-0.5 size-4 shrink-0 text-warning" />
            <div>
              <p className="font-medium">Mot de passe local requis</p>
              <p className="mt-0.5 text-muted-foreground">
                Votre compte ne possède pas encore de mot de passe local.
                Définissez-en un dans la section{" "}
                <strong className="text-foreground">
                  Sécurité &amp; Mot de passe
                </strong>{" "}
                ci-dessus avant d&apos;activer les clés d&apos;accès.
              </p>
            </div>
          </div>
          <div>
            <button
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-border bg-background px-3 py-1.5 text-xs font-medium text-foreground transition-colors hover:bg-muted"
              onClick={scrollToPasswordSection}
              type="button"
            >
              <KeyRoundIcon className="size-3.5" />
              Définir un mot de passe
            </button>
          </div>
        </div>
      )}

      <AlertDialog
        onOpenChange={(open) => {
          if (!open && !busy) {
            closeDialog();
          }
        }}
        open={dialog !== null}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {dialog?.mode === "toggle"
                ? dialog.nextEnabled
                  ? "Activer les clés d'accès"
                  : "Désactiver les clés d'accès"
                : dialog?.mode === "add"
                  ? "Enregistrer une clé d'accès"
                  : dialog?.mode === "rename"
                    ? "Renommer la clé d'accès"
                    : dialog?.mode === "delete"
                      ? `Supprimer « ${dialog.passkey.name} »`
                      : "Confirmation"}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {dialog?.mode === "toggle"
                ? dialog.nextEnabled
                  ? "Saisissez votre mot de passe actuel pour activer les clés d'accès sur votre compte."
                  : "Saisissez votre mot de passe actuel pour désactiver temporairement les clés d'accès lors de la connexion. Vos clés enregistrées seront conservées."
                : dialog?.mode === "add"
                  ? "Nommez cette clé et confirmez votre mot de passe actuel. Votre appareil vous demandera ensuite une validation biométrique ou PIN."
                  : dialog?.mode === "rename"
                    ? "Choisissez un nom reconnaissable pour identifier facilement cet appareil."
                    : "Cette clé d'accès ne pourra plus être utilisée pour vérifier vos connexions. Saisissez votre mot de passe actuel pour confirmer."}
            </AlertDialogDescription>
          </AlertDialogHeader>

          <div className="my-2 flex flex-col gap-3">
            {(dialog?.mode === "add" || dialog?.mode === "rename") && (
              <div className="flex flex-col gap-2">
                <Label
                  className="text-xs font-medium text-muted-foreground"
                  htmlFor="passkey-name-input"
                >
                  Nom de la clé d&apos;accès
                </Label>
                <Input
                  autoFocus
                  id="passkey-name-input"
                  maxLength={80}
                  onChange={(e) => setKeyName(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && dialogCanSubmit) {
                      e.preventDefault();
                      void handleDialogConfirm();
                    }
                  }}
                  placeholder="Ex. MacBook Pro, iPhone, YubiKey"
                  value={keyName}
                />
              </div>
            )}

            {dialog && dialog.mode !== "rename" && (
              <div className="flex flex-col gap-2">
                <Label
                  className="text-xs font-medium text-muted-foreground"
                  htmlFor="passkey-confirm-password"
                >
                  Mot de passe actuel
                </Label>
                <PasswordInput
                  autoComplete="current-password"
                  autoFocus={dialog.mode !== "add"}
                  id="passkey-confirm-password"
                  onChange={(e) => setPassword(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && dialogCanSubmit) {
                      e.preventDefault();
                      void handleDialogConfirm();
                    }
                  }}
                  placeholder="••••••••••••"
                  value={password}
                />
              </div>
            )}
          </div>

          <AlertDialogFooter>
            <AlertDialogCancel disabled={busy}>Annuler</AlertDialogCancel>
            <AlertDialogAction
              className={
                dialog?.mode === "delete"
                  ? "bg-destructive text-destructive-foreground hover:bg-destructive/90"
                  : undefined
              }
              disabled={!dialogCanSubmit}
              onClick={(e) => {
                e.preventDefault();
                void handleDialogConfirm();
              }}
            >
              {busy
                ? dialog?.mode === "add"
                  ? "Validation appareil..."
                  : "Vérification..."
                : dialog?.mode === "toggle"
                  ? dialog.nextEnabled
                    ? "Activer"
                    : "Désactiver"
                  : dialog?.mode === "add"
                    ? "Continuer"
                    : dialog?.mode === "rename"
                      ? "Enregistrer"
                      : "Supprimer"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
}
