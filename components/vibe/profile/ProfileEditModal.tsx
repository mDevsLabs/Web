import {
  AlertCircleIcon as AlertCircle,
  BadgeCheckIcon as BadgeCheck,
  CameraIcon as Camera,
  Loader2Icon as Loader2,
  UploadIcon as Upload,
  XIcon as X,
} from "@mdevs/icons";
import type React from "react";
import {
  RichTextEditor,
  type RichTextEditorHandle,
} from "@/components/vibe/common/RichTextEditor";
import { TagInput } from "@/components/vibe/common/TagInput";

export interface ProfileEditModalProps {
  avatarInputRef: React.RefObject<HTMLInputElement | null>;
  bannerInputRef: React.RefObject<HTMLInputElement | null>;
  bioEditorRef: React.RefObject<RichTextEditorHandle | null>;
  editBio: string;
  editError: string | null;
  editInterests: string[];
  editLocation: string;
  editName: string;
  editUsername: string;
  editWebsite: string;
  handleSaveProfile: (e: React.FormEvent) => void;
  isEditOpen: boolean;
  isSaving: boolean;
  isUploadingAvatar: boolean;
  isUploadingBanner: boolean;
  setEditInterests: React.Dispatch<React.SetStateAction<string[]>>;
  setEditLocation: React.Dispatch<React.SetStateAction<string>>;
  setEditName: React.Dispatch<React.SetStateAction<string>>;
  setEditUsername: React.Dispatch<React.SetStateAction<string>>;
  setEditWebsite: React.Dispatch<React.SetStateAction<string>>;
  setIsEditOpen: React.Dispatch<React.SetStateAction<boolean>>;
  targetUsername: string;
}

export function ProfileEditModal(props: ProfileEditModalProps) {
  const {
    avatarInputRef,
    bannerInputRef,
    bioEditorRef,
    editBio,
    editError,
    editInterests,
    editLocation,
    editName,
    editUsername,
    editWebsite,
    handleSaveProfile,
    isEditOpen,
    isSaving,
    isUploadingAvatar,
    isUploadingBanner,
    setEditInterests,
    setEditLocation,
    setEditName,
    setEditUsername,
    setEditWebsite,
    setIsEditOpen,
    targetUsername,
  } = props;
  return (
    <>
      {/* Edit Profile & Avatar Modal (File Uploads Only, No URL input) */}
      {isEditOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-md animate-fadeIn">
          {/* Panneau limité à la hauteur de l'écran : l'en-tête (croix de sortie)
        et les boutons d'action restent toujours visibles, les champs
        défilent au centre */}
          <div className="w-full max-w-lg max-h-[92dvh] bg-zinc-950 border border-zinc-800 rounded-3xl shadow-2xl animate-scaleUp flex flex-col overflow-hidden">
            <div className="flex items-center justify-between px-6 py-4 border-b border-zinc-800 shrink-0">
              <h3 className="font-bold text-base text-white">
                Modifier le profil
              </h3>
              <button
                className="p-1 rounded-full text-zinc-400 hover:text-white"
                onClick={() => setIsEditOpen(false)}
                title="Fermer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form
              className="flex flex-col min-h-0 flex-1"
              onSubmit={handleSaveProfile}
            >
              <div className="px-6 py-4 space-y-4 overflow-y-auto flex-1 min-h-0">
                {editError && (
                  <div className="p-3 rounded-2xl bg-red-950/40 border border-red-800/80 text-red-300 text-xs flex items-center gap-2">
                    <AlertCircle className="w-4 h-4 text-red-400 shrink-0" />
                    <span>{editError}</span>
                  </div>
                )}

                {/* Username Input */}
                <div className="space-y-1">
                  <div className="flex items-center justify-between">
                    <label
                      className="text-xs font-mono uppercase text-zinc-400"
                      htmlFor="profile-username"
                    >
                      Nom d’utilisateur (@pseudo)
                    </label>
                    <span className="text-[10px] font-mono text-zinc-500">
                      {editUsername.length}/30
                    </span>
                  </div>
                  <input
                    className="w-full p-2.5 rounded-xl bg-zinc-900 border border-zinc-800 text-sm text-white font-mono focus-visible:ring-2 focus-visible:ring-zinc-400/60 focus:border-zinc-500"
                    id="profile-username"
                    maxLength={30}
                    onChange={(e) =>
                      setEditUsername(
                        e.target.value
                          .toLowerCase()
                          .replace(/[^a-zA-Z0-9_]/g, "")
                      )
                    }
                    type="text"
                    value={editUsername}
                  />
                  <p className="text-[10px] text-zinc-500">
                    2 à 30 caractères : lettres minuscules, chiffres et _. Lien
                    public :{" "}
                    <span className="font-mono text-zinc-300">
                      /vibe/@{editUsername || targetUsername}
                    </span>
                  </p>
                </div>

                {/* Display Name */}
                <div className="space-y-1">
                  <label className="text-xs font-mono uppercase text-zinc-400">
                    Nom d’affichage
                  </label>
                  <input
                    className="w-full p-2.5 rounded-xl bg-zinc-900 border border-zinc-800 text-sm text-white focus-visible:ring-2 focus-visible:ring-zinc-400/60 focus:border-zinc-500"
                    onChange={(e) => setEditName(e.target.value)}
                    type="text"
                    value={editName}
                  />
                </div>

                {/* Bio — éditeur riche compact (gras, liens, surlignage, formules…) */}
                <div className="space-y-1">
                  <label className="text-xs font-mono uppercase text-zinc-400">
                    Biographie
                  </label>
                  <div className="rounded-xl bg-zinc-900 border border-zinc-800 p-2.5">
                    <RichTextEditor
                      compact
                      initialHTML={editBio}
                      placeholder="Parlez de vous…"
                      ref={bioEditorRef}
                    />
                  </div>
                </div>

                {/* Interests — tags (max 5, 30 caractères chacun) */}
                <div className="space-y-1">
                  <label
                    className="text-xs font-mono uppercase text-zinc-400"
                    htmlFor="profile-interests"
                  >
                    Centres d’intérêt
                  </label>
                  <TagInput
                    id="profile-interests"
                    onChange={setEditInterests}
                    value={editInterests}
                  />
                </div>

                {/* Site web & localisation */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label className="text-xs font-mono uppercase text-zinc-400">
                      Site web
                    </label>
                    <input
                      className="w-full p-2.5 rounded-xl bg-zinc-900 border border-zinc-800 text-sm text-white focus-visible:ring-2 focus-visible:ring-zinc-400/60 focus:border-zinc-500"
                      maxLength={255}
                      onChange={(e) => setEditWebsite(e.target.value)}
                      placeholder="https://mon-site.fr"
                      type="text"
                      value={editWebsite}
                    />
                    <p className="text-[10px] text-zinc-500">
                      Le https:// est ajouté automatiquement si absent.
                    </p>
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-mono uppercase text-zinc-400">
                      Localisation
                    </label>
                    <input
                      className="w-full p-2.5 rounded-xl bg-zinc-900 border border-zinc-800 text-sm text-white focus-visible:ring-2 focus-visible:ring-zinc-400/60 focus:border-zinc-500"
                      maxLength={100}
                      onChange={(e) => setEditLocation(e.target.value)}
                      placeholder="Paris, France"
                      type="text"
                      value={editLocation}
                    />
                  </div>
                </div>

                {/* Verified Badge Info — réservé aux abonnements payants */}
                <div className="p-3 rounded-2xl bg-zinc-900/60 border border-zinc-800 flex items-center gap-2">
                  <BadgeCheck className="w-4 h-4 text-[#1D9BF0] shrink-0" />
                  <div>
                    <span className="text-xs font-bold text-white">
                      Coche bleue
                    </span>
                    <p className="text-[11px] text-zinc-500">
                      Disponible automatiquement avec les abonnements Plus, Pro
                      et Max.
                    </p>
                  </div>
                </div>

                {/* File-Only Uploads for Avatar and Banner */}
                <div className="grid grid-cols-2 gap-3 pt-1">
                  <button
                    className="p-3 rounded-2xl bg-zinc-900 border border-zinc-800 hover:border-zinc-600 transition-colors flex flex-col items-center justify-center gap-1.5 text-center"
                    disabled={isUploadingAvatar}
                    onClick={() => avatarInputRef.current?.click()}
                    type="button"
                  >
                    {isUploadingAvatar ? (
                      <Loader2 className="w-5 h-5 animate-spin text-white" />
                    ) : (
                      <Camera className="w-5 h-5 text-white" />
                    )}
                    <span className="text-xs font-bold text-white">
                      Changer photo
                    </span>
                    <span className="text-[10px] text-zinc-500">
                      Importer fichier image
                    </span>
                  </button>

                  <button
                    className="p-3 rounded-2xl bg-zinc-900 border border-zinc-800 hover:border-zinc-600 transition-colors flex flex-col items-center justify-center gap-1.5 text-center"
                    disabled={isUploadingBanner}
                    onClick={() => bannerInputRef.current?.click()}
                    type="button"
                  >
                    {isUploadingBanner ? (
                      <Loader2 className="w-5 h-5 animate-spin text-white" />
                    ) : (
                      <Upload className="w-5 h-5 text-white" />
                    )}
                    <span className="text-xs font-bold text-white">
                      Changer bannière
                    </span>
                    <span className="text-[10px] text-zinc-500">
                      Importer fichier image
                    </span>
                  </button>
                </div>
              </div>

              <div className="flex justify-end gap-2 px-6 py-4 border-t border-zinc-800 shrink-0">
                <button
                  className="py-2 px-5 rounded-full bg-zinc-900 text-zinc-300 text-xs font-semibold hover:bg-zinc-800"
                  onClick={() => setIsEditOpen(false)}
                  type="button"
                >
                  Annuler
                </button>
                <button
                  className="py-2 px-6 rounded-full bg-white text-black text-xs font-bold hover:bg-zinc-200 disabled:opacity-40"
                  disabled={isSaving}
                  type="submit"
                >
                  {isSaving ? "Enregistrement..." : "Enregistrer"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </>
  );
}
