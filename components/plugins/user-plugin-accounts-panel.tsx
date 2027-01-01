"use client";

import { useState } from "react";
import { toast } from "sonner";
import useSWR from "swr";
import {
  type ConnectedAccountItem,
  ConnectedAccountsList,
} from "@/components/plugins/connected-accounts-list";
import { fetcher } from "@/lib/utils";

/**
 * Bloc multi-comptes OAuth pour un plugin personnel (`UserPlugin`).
 * Permet de relier, nommer, choisir le compte principal et déconnecter
 * individuellement chaque compte OAuth attaché au plugin.
 */
export function UserPluginAccountsPanel({
  pkceEnabled,
  pluginId,
  pluginName,
}: {
  pkceEnabled: boolean;
  pluginId: string;
  pluginName: string;
}) {
  const [busyId, setBusyId] = useState<string | null>(null);
  const { data, mutate } = useSWR<{ accounts: ConnectedAccountItem[] }>(
    `/api/user-plugins/${pluginId}/accounts`,
    fetcher
  );
  const accounts = data?.accounts ?? [];

  const connectAnother = (alias: string) => {
    const params = new URLSearchParams();
    if (pkceEnabled) params.set("pkce", "1");
    params.set("mode", "add");
    if (alias.trim()) params.set("alias", alias.trim().slice(0, 48));
    window.location.href = `/api/user-plugins/${pluginId}/connect?${params.toString()}`;
  };

  const handleRename = async (accountId: string, displayAlias: string) => {
    setBusyId(accountId);
    try {
      const res = await fetch(`/api/user-plugins/${pluginId}/accounts`, {
        body: JSON.stringify({
          accountId,
          displayAlias: displayAlias || null,
        }),
        headers: { "Content-Type": "application/json" },
        method: "PATCH",
      });
      if (!res.ok) {
        toast.error("Impossible de renommer ce compte.");
        return;
      }
      await mutate();
      toast.success("Nom du compte mis à jour.");
    } finally {
      setBusyId(null);
    }
  };

  const handleSetPrimary = async (accountId: string) => {
    setBusyId(accountId);
    try {
      const res = await fetch(`/api/user-plugins/${pluginId}/accounts`, {
        body: JSON.stringify({ accountId, makePrimary: true }),
        headers: { "Content-Type": "application/json" },
        method: "PATCH",
      });
      if (!res.ok) {
        toast.error("Impossible de définir le compte par défaut.");
        return;
      }
      await mutate();
      toast.success("Compte principal mis à jour.");
    } finally {
      setBusyId(null);
    }
  };

  const handleDisconnect = async (accountId: string) => {
    setBusyId(accountId);
    try {
      const res = await fetch(`/api/user-plugins/${pluginId}/accounts`, {
        body: JSON.stringify({ accountId }),
        headers: { "Content-Type": "application/json" },
        method: "DELETE",
      });
      if (!res.ok) {
        toast.error("Impossible de déconnecter ce compte.");
        return;
      }
      await mutate();
      toast.success("Compte déconnecté.");
    } finally {
      setBusyId(null);
    }
  };

  if (accounts.length === 0) {
    return null;
  }

  return (
    <div className="rounded-2xl border border-border/50 bg-muted/20 p-4">
      <ConnectedAccountsList
        accounts={accounts}
        addButtonLabel="Ajouter un compte"
        busyId={busyId}
        canAdd
        onAdd={connectAnother}
        onDisconnect={handleDisconnect}
        onRename={handleRename}
        onSetPrimary={handleSetPrimary}
        providerLabel={pluginName}
      />
    </div>
  );
}
