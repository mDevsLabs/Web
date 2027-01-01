"use client";

import {
  AlertTriangleIcon,
  CheckIcon,
  ExternalLinkIcon,
  Loader2Icon,
  PencilIcon,
  PlusIcon,
  StarIcon,
  UnlinkIcon,
} from "@mdevs/icons";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

export type ConnectedAccountItem = {
  accountEmail?: string | null;
  accountLabel?: string | null;
  authKind?: string;
  displayAlias?: string | null;
  id: string;
  isPrimary: boolean;
  needsReconnect?: boolean;
};

/**
 * Liste partagée de gestion multi-comptes pour tous les plugins (connecteurs
 * officiels, jetons personnels et plugins OAuth personnalisés) :
 * - affichage du compte principal et des comptes secondaires ;
 * - renommage en ligne (alias personnalisé ex. « Pro », « Perso ») ;
 * - définition du compte principal utilisé par défaut par l'IA ;
 * - déconnexion unitaire et ajout d'un compte supplémentaire.
 */
export function ConnectedAccountsList({
  accounts,
  addButtonLabel = "Ajouter un compte",
  busyId,
  canAdd = true,
  onAdd,
  onDisconnect,
  onRename,
  onSetPrimary,
  providerLabel,
}: {
  accounts: ConnectedAccountItem[];
  addButtonLabel?: string;
  busyId?: string | null;
  canAdd?: boolean;
  onAdd?: (alias: string) => void;
  onDisconnect: (accountId: string) => Promise<void> | void;
  onRename: (accountId: string, displayAlias: string) => Promise<void> | void;
  onSetPrimary: (accountId: string) => Promise<void> | void;
  providerLabel: string;
}) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [aliasDraft, setAliasDraft] = useState("");
  const [addingAlias, setAddingAlias] = useState("");
  const [showAddForm, setShowAddForm] = useState(false);

  const startEdit = (item: ConnectedAccountItem) => {
    setEditingId(item.id);
    setAliasDraft(item.displayAlias ?? item.accountLabel ?? "");
  };

  const commitEdit = async (accountId: string) => {
    await onRename(accountId, aliasDraft.trim());
    setEditingId(null);
    setAliasDraft("");
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs font-semibold text-foreground">
          Comptes {providerLabel} connectés ({accounts.length})
        </p>
        {canAdd && onAdd ? (
          <Button
            onClick={() => setShowAddForm((prev) => !prev)}
            size="sm"
            type="button"
            variant="outline"
          >
            <PlusIcon className="size-3.5" />
            {addButtonLabel}
          </Button>
        ) : null}
      </div>

      {showAddForm && onAdd ? (
        <form
          className="flex flex-col gap-2 rounded-xl border border-border/60 bg-muted/20 p-3 sm:flex-row sm:items-center"
          onSubmit={(event) => {
            event.preventDefault();
            onAdd(addingAlias.trim());
            setAddingAlias("");
            setShowAddForm(false);
          }}
        >
          <Input
            className="h-8 flex-1 text-xs"
            maxLength={48}
            onChange={(event) => setAddingAlias(event.target.value)}
            placeholder="Nom du compte (ex. Pro, Perso, Équipe) — optionnel"
            value={addingAlias}
          />
          <div className="flex gap-1.5">
            <Button size="sm" type="submit">
              <ExternalLinkIcon className="size-3.5" />
              Continuer
            </Button>
            <Button
              onClick={() => setShowAddForm(false)}
              size="sm"
              type="button"
              variant="ghost"
            >
              Annuler
            </Button>
          </div>
        </form>
      ) : null}

      <ul className="space-y-2">
        {accounts.map((account) => {
          const isBusy = busyId === account.id;
          const displayName =
            account.displayAlias ||
            account.accountLabel ||
            account.accountEmail ||
            `Compte ${providerLabel}`;
          return (
            <li
              className={cn(
                "flex flex-col gap-2 rounded-xl border bg-muted/15 p-3 text-xs sm:flex-row sm:items-center sm:justify-between",
                account.isPrimary ? "border-foreground/25" : "border-border/50"
              )}
              key={account.id}
            >
              <div className="min-w-0 flex-1 space-y-1">
                {editingId === account.id ? (
                  <form
                    className="flex flex-wrap items-center gap-1.5"
                    onSubmit={(event) => {
                      event.preventDefault();
                      void commitEdit(account.id);
                    }}
                  >
                    <Input
                      autoFocus
                      className="h-7 max-w-xs text-xs"
                      maxLength={48}
                      onChange={(event) => setAliasDraft(event.target.value)}
                      placeholder="Nom personnalisé"
                      value={aliasDraft}
                    />
                    <Button disabled={isBusy} size="sm" type="submit">
                      {isBusy ? (
                        <Loader2Icon className="size-3 animate-spin" />
                      ) : (
                        <CheckIcon className="size-3" />
                      )}
                      OK
                    </Button>
                    <Button
                      onClick={() => setEditingId(null)}
                      size="sm"
                      type="button"
                      variant="ghost"
                    >
                      Annuler
                    </Button>
                  </form>
                ) : (
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="truncate font-semibold text-foreground">
                      {displayName}
                    </span>
                    {account.isPrimary ? (
                      <span className="inline-flex items-center gap-1 rounded-full bg-success/10 px-2 py-0.5 text-[10px] font-semibold text-success">
                        <StarIcon className="size-2.5" />
                        Principal
                      </span>
                    ) : null}
                    {account.needsReconnect ? (
                      <span className="inline-flex items-center gap-1 rounded-full bg-warning/10 px-2 py-0.5 text-[10px] font-semibold text-warning">
                        <AlertTriangleIcon className="size-2.5" />
                        Reconnexion
                      </span>
                    ) : null}
                  </div>
                )}
                {account.accountEmail ||
                (account.accountLabel &&
                  account.accountLabel !== account.displayAlias) ? (
                  <p className="truncate text-[11px] text-muted-foreground">
                    {[
                      account.accountLabel === displayName
                        ? null
                        : account.accountLabel,
                      account.accountEmail === displayName
                        ? null
                        : account.accountEmail,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </p>
                ) : null}
              </div>

              <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                <Button
                  disabled={isBusy}
                  onClick={() => startEdit(account)}
                  size="sm"
                  title="Nommer ce compte"
                  type="button"
                  variant="ghost"
                >
                  <PencilIcon className="size-3.5" />
                  Nommer
                </Button>
                {account.isPrimary ? null : (
                  <Button
                    disabled={isBusy}
                    onClick={() => void onSetPrimary(account.id)}
                    size="sm"
                    type="button"
                    variant="outline"
                  >
                    Par défaut
                  </Button>
                )}
                <Button
                  disabled={isBusy}
                  onClick={() => void onDisconnect(account.id)}
                  size="sm"
                  title="Déconnecter ce compte"
                  type="button"
                  variant="ghost"
                >
                  {isBusy ? (
                    <Loader2Icon className="size-3.5 animate-spin" />
                  ) : (
                    <UnlinkIcon className="size-3.5 text-destructive" />
                  )}
                </Button>
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
