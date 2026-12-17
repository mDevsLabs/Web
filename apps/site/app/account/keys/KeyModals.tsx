"use client";

import {
  Button,
} from "@mdevs/ui/primitives/button";
import { Checkbox } from "@mdevs/ui/primitives/checkbox";
import { ConfirmDialog } from "@mdevs/ui/primitives/confirm-dialog";
import { Dialog } from "@mdevs/ui/primitives/dialog";
import { Input } from "@mdevs/ui/primitives/input";
import { AnimatePresence, motion } from "motion/react";
import { AlertTriangleIcon as AlertTriangle, CheckIcon as Check, CopyIcon as Copy, EditIcon as Edit, LockIcon as Lock, PlusIcon as Plus, Trash2Icon as Trash2, XIcon as X } from "@mdevs/icons";
import type { FormEvent } from "react";
import type { ApiKeyMetadata, CreatedApiKeyResult } from "@/lib/api-key-types";

type KeyModalsProps = {
  copied: boolean;
  createdSecret: CreatedApiKeyResult | null;
  creating: boolean;
  editIsActive: boolean;
  editLimit: string;
  editing: boolean;
  isCreateOpen: boolean;
  keyToEdit: ApiKeyMetadata | null;
  keyToRevoke: ApiKeyMetadata | null;
  newKeyLimit: string;
  newKeyName: string;
  onConfirmRevoke: () => void;
  onCopySecret: () => void;
  onCreate: (event: FormEvent<HTMLFormElement>) => void;
  onEditSubmit: (event: FormEvent<HTMLFormElement>) => void;
  onDismissCreated: () => void;
  onDismissEdit: () => void;
  onDismissRevoke: () => void;
  revoking: boolean;
  setEditIsActive: (value: boolean) => void;
  setEditLimit: (value: string) => void;
  setIsCreateOpen: (value: boolean) => void;
  setNewKeyLimit: (value: string) => void;
  setNewKeyName: (value: string) => void;
};

export function KeyModals(props: KeyModalsProps) {
  const {
    copied, createdSecret, creating, editIsActive, editLimit, editing, isCreateOpen,
    keyToEdit, keyToRevoke, newKeyLimit, newKeyName, onConfirmRevoke, onCopySecret,
    onCreate, onDismissCreated, onDismissEdit, onDismissRevoke, onEditSubmit,
    revoking, setEditIsActive, setEditLimit, setIsCreateOpen, setNewKeyLimit, setNewKeyName,
  } = props;
  return (
    <>
      <AnimatePresence>
        {createdSecret && (
          <motion.div initial={{ opacity: 0, scale: 0.95, y: -10 }} animate={{ opacity: 1, scale: 1, y: 0 }} exit={{ opacity: 0, scale: 0.95 }} className="p-6 rounded-3xl bg-gradient-to-br from-amber-500/20 via-amber-400/10 to-orange-500/10 border-2 border-amber-400/50 shadow-xl space-y-4 relative">
            <button onClick={onDismissCreated} className="absolute top-4 right-4 p-1.5 rounded-full text-slate-400 hover:bg-black/5"><X className="w-4 h-4" /></button>
            <div className="flex items-center gap-3"><div className="w-8 h-8 rounded-xl bg-amber-500 text-white flex items-center justify-center font-bold"><Lock className="w-4 h-4" /></div><div><h4 className="font-extrabold text-slate-900 text-base">Clé API générée pour &quot;{createdSecret.name}&quot;</h4><p className="text-xs text-amber-700 font-bold"><AlertTriangle className="inline w-4 h-4 align-middle" /> Sauvegardez cette clé immédiatement. Cette valeur ne sera plus jamais affichée !</p></div></div>
            <div className="flex items-center gap-2 bg-slate-950 p-3.5 rounded-2xl border border-slate-800 shadow-inner"><code className="flex-1 font-mono text-xs sm:text-sm text-emerald-400 break-all select-all tracking-wider">{createdSecret.secretKey}</code><motion.button whileTap={{ scale: 0.9 }} onClick={onCopySecret} className="px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs transition-all flex items-center gap-2 cursor-pointer shadow-md shrink-0"><AnimatePresence mode="wait" initial={false}>{copied ? <motion.span key="check" initial={{ opacity: 0, scale: 0.5 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0 }} className="flex items-center gap-1.5"><Check className="w-4 h-4 stroke-[3]" />Copié !</motion.span> : <motion.span key="copy" initial={{ opacity: 0, scale: 0.5 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0 }} className="flex items-center gap-1.5"><Copy className="w-4 h-4" />Copier le secret</motion.span>}</AnimatePresence></motion.button></div>
          </motion.div>
        )}
      </AnimatePresence>

      <Dialog
        open={isCreateOpen}
        onOpenChange={setIsCreateOpen}
        title="Créer une nouvelle clé API"
        className="!rounded-3xl"
      >
        <form onSubmit={onCreate} className="space-y-4">
          <div className="md-field">
            <label htmlFor="createKeyName">Nom de l&apos;application / Clé</label>
            <Input
              id="createKeyName"
              type="text"
              value={newKeyName}
              onChange={(event) => setNewKeyName(event.target.value)}
              placeholder="Ex: Serveur Backend Prod, Bot Discord..."
              required
              autoFocus
            />
          </div>
          <div className="md-field">
            <label htmlFor="createKeyLimit">Limite max. requêtes (optionnel)</label>
            <Input
              id="createKeyLimit"
              type="number"
              value={newKeyLimit}
              onChange={(event) => setNewKeyLimit(event.target.value)}
              placeholder="Laissez vide pour aucune limite"
            />
          </div>
          <div className="flex justify-end gap-3 pt-2">
            <Button type="button" variant="outline" onClick={() => setIsCreateOpen(false)}>
              Annuler
            </Button>
            <Button type="submit" variant="solid" loading={creating} disabled={creating || !newKeyName.trim()}>
              <Plus className="w-4 h-4" />
              Générer la clé
            </Button>
          </div>
        </form>
      </Dialog>

      <Dialog
        open={Boolean(keyToEdit)}
        onOpenChange={(open) => {
          if (!open) onDismissEdit();
        }}
        title="Configurer la clé API"
        className="!rounded-3xl"
      >
        {keyToEdit && (
          <form onSubmit={onEditSubmit} className="space-y-4">
            <div className="md-field">
              <label htmlFor="editKeyLimit">Limite max. requêtes (optionnel)</label>
              <Input
                id="editKeyLimit"
                type="number"
                value={editLimit}
                onChange={(event) => setEditLimit(event.target.value)}
                placeholder="Laissez vide pour aucune limite"
              />
              <p className="text-xs text-slate-500 mt-1">
                Actuellement: {keyToEdit.usageCount} requêtes effectuées.
              </p>
            </div>
            <Checkbox
              id="isActiveCheck"
              label="Clé API active"
              checked={editIsActive}
              onCheckedChange={(checked) => setEditIsActive(checked === true)}
            />
            <div className="flex justify-end gap-3 pt-2">
              <Button type="button" variant="outline" onClick={onDismissEdit}>
                Annuler
              </Button>
              <Button type="submit" variant="solid" loading={editing} disabled={editing}>
                <Edit className="w-4 h-4" />
                Enregistrer
              </Button>
            </div>
          </form>
        )}
      </Dialog>

      <ConfirmDialog
        open={Boolean(keyToRevoke)}
        onOpenChange={(open) => {
          if (!open && !revoking) onDismissRevoke();
        }}
        title={keyToRevoke ? `Révoquer la clé API "${keyToRevoke.name}" ?` : "Révoquer la clé API ?"}
        description={
          keyToRevoke
            ? `Cette action est définitive. Toutes les applications utilisant le préfixe ${keyToRevoke.keyRef} perdront immédiatement l'accès à l'API.`
            : ""
        }
        tone="destructive"
        confirmLabel="Confirmer la révocation"
        cancelLabel="Annuler"
        loading={revoking}
        onConfirm={onConfirmRevoke}
      />
    </>
  );
}
