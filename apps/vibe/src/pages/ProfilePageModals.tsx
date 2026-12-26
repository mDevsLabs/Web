/**
 * ============================================================================
 * VIBE SOCIAL PLATFORM — PROFILE PAGE (src/pages/ProfilePage.tsx)
 * User profile view with file-only Avatar/Banner uploads, Verified Badge & Username edit
 * ============================================================================
 */

import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { CalendarIcon as Calendar, Edit3Icon as Edit3, ArrowLeftIcon as ArrowLeft, XIcon as X, CameraIcon as Camera, LogOutIcon as LogOut, SettingsIcon, UploadIcon as Upload, Loader2Icon as Loader2, BadgeCheckIcon as BadgeCheck, AlertCircleIcon as AlertCircle, Share2Icon as Share2, MoreHorizontalIcon as MoreHorizontal, EyeOffIcon as EyeOff, BanIcon as Ban, UsersIcon as Users, BellIcon as Bell, BellRingIcon as BellRing, BarChart2Icon as BarChart2, CalendarClockIcon as CalendarClock, Link2Icon as Link2, MapPinIcon as MapPin } from "@mdevs/icons";
import type { Profile, Post, ProfileListUser } from '../types/vibe';
import { ApiService } from '../services/api';
import { useAuth } from '../context/AuthContext';
import { NotificationService } from '../services/notificationService';
import { useConfirmDialog } from '../components/common/ConfirmDialog';
import { haptics } from '../services/haptics';
import { PostCard } from '../components/feed/PostCard';
import { ScheduledCalendar } from '../components/feed/ScheduledCalendar';
import { VerifiedBadge } from '../components/common/VerifiedBadge';
import { ProfileAvatar } from '../components/common/ProfileAvatar';
import { RichContent } from '../components/common/RichContent';
import { ProfileShareModal } from '../components/profile/ProfileShareModal';
import { TagInput } from '../components/common/TagInput';
import { RichTextEditor, type RichTextEditorHandle } from '../components/common/RichTextEditor';

export function ProfilePageModals(props: any) {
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
    followersModal,
    followBusyIds,
    followList,
    followListHasMore,
    followListOffset,
    handleSaveProfile,
    handleToggleFollowInList,
    hideVerifiedBadge,
    isEditOpen,
    isLoadingFollowList,
    isSaving,
    isSelf,
    isShareOpen,
    isUploadingAvatar,
    isUploadingBanner,
    isVerified,
    loadFollowList,
    onOpenProfile,
    profile,
    setEditInterests,
    setEditLocation,
    setEditName,
    setEditUsername,
    setEditWebsite,
    setFollowersModal,
    setIsEditOpen,
    setIsShareOpen,
    targetUsername,
    user,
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
              <h3 className="font-bold text-base text-white">Modifier le profil</h3>
              <button
                onClick={() => setIsEditOpen(false)}
                className="p-1 rounded-full text-zinc-400 hover:text-white"
                title="Fermer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveProfile} className="flex flex-col min-h-0 flex-1">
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
                  <label htmlFor="profile-username" className="text-xs font-mono uppercase text-zinc-400">Nom d’utilisateur (@pseudo)</label>
                  <span className="text-[10px] font-mono text-zinc-500">{editUsername.length}/30</span>
                </div>
                <input
                  id="profile-username"
                  type="text"
                  value={editUsername}
                  maxLength={30}
                  onChange={(e) => setEditUsername(e.target.value.toLowerCase().replace(/[^a-zA-Z0-9_]/g, ''))}
                  className="w-full p-2.5 rounded-xl bg-zinc-900 border border-zinc-800 text-sm text-white font-mono focus:outline-none focus:border-zinc-500"
                />
                <p className="text-[10px] text-zinc-500">2 à 30 caractères : lettres minuscules, chiffres et _.</p>
              </div>

              {/* Display Name */}
              <div className="space-y-1">
                <label className="text-xs font-mono uppercase text-zinc-400">Nom d’affichage</label>
                <input
                  type="text"
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  className="w-full p-2.5 rounded-xl bg-zinc-900 border border-zinc-800 text-sm text-white focus:outline-none focus:border-zinc-500"
                />
              </div>

              {/* Bio — éditeur riche compact (gras, liens, surlignage, formules…) */}
              <div className="space-y-1">
                <label className="text-xs font-mono uppercase text-zinc-400">Biographie</label>
                <div className="rounded-xl bg-zinc-900 border border-zinc-800 p-2.5">
                  <RichTextEditor ref={bioEditorRef} initialHTML={editBio} compact placeholder="Parlez de vous…" />
                </div>
              </div>

              {/* Interests — tags (max 5, 30 caractères chacun) */}
              <div className="space-y-1">
                <label htmlFor="profile-interests" className="text-xs font-mono uppercase text-zinc-400">Centres d’intérêt</label>
                <TagInput id="profile-interests" value={editInterests} onChange={setEditInterests} />
              </div>

              {/* Site web & localisation */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="text-xs font-mono uppercase text-zinc-400">Site web</label>
                  <input
                    type="text"
                    value={editWebsite}
                    onChange={(e) => setEditWebsite(e.target.value)}
                    maxLength={255}
                    placeholder="https://mon-site.fr"
                    className="w-full p-2.5 rounded-xl bg-zinc-900 border border-zinc-800 text-sm text-white focus:outline-none focus:border-zinc-500"
                  />
                  <p className="text-[10px] text-zinc-500">Le https:// est ajouté automatiquement si absent.</p>
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-mono uppercase text-zinc-400">Localisation</label>
                  <input
                    type="text"
                    value={editLocation}
                    onChange={(e) => setEditLocation(e.target.value)}
                    maxLength={100}
                    placeholder="Paris, France"
                    className="w-full p-2.5 rounded-xl bg-zinc-900 border border-zinc-800 text-sm text-white focus:outline-none focus:border-zinc-500"
                  />
                </div>
              </div>

              {/* Verified Badge Info — réservé aux abonnements payants */}
              <div className="p-3 rounded-2xl bg-zinc-900/60 border border-zinc-800 flex items-center gap-2">
                <BadgeCheck className="w-4 h-4 text-[#1D9BF0] shrink-0" />
                <div>
                  <span className="text-xs font-bold text-white">Coche bleue</span>
                  <p className="text-[11px] text-zinc-500">
                    Disponible automatiquement avec les abonnements Plus, Pro et Max.
                  </p>
                </div>
              </div>

              {/* File-Only Uploads for Avatar and Banner */}
              <div className="grid grid-cols-2 gap-3 pt-1">
                <button
                  type="button"
                  onClick={() => avatarInputRef.current?.click()}
                  disabled={isUploadingAvatar}
                  className="p-3 rounded-2xl bg-zinc-900 border border-zinc-800 hover:border-zinc-600 transition-colors flex flex-col items-center justify-center gap-1.5 text-center"
                >
                  {isUploadingAvatar ? <Loader2 className="w-5 h-5 animate-spin text-white" /> : <Camera className="w-5 h-5 text-white" />}
                  <span className="text-xs font-bold text-white">Changer photo</span>
                  <span className="text-[10px] text-zinc-500">Importer fichier image</span>
                </button>

                <button
                  type="button"
                  onClick={() => bannerInputRef.current?.click()}
                  disabled={isUploadingBanner}
                  className="p-3 rounded-2xl bg-zinc-900 border border-zinc-800 hover:border-zinc-600 transition-colors flex flex-col items-center justify-center gap-1.5 text-center"
                >
                  {isUploadingBanner ? <Loader2 className="w-5 h-5 animate-spin text-white" /> : <Upload className="w-5 h-5 text-white" />}
                  <span className="text-xs font-bold text-white">Changer bannière</span>
                  <span className="text-[10px] text-zinc-500">Importer fichier image</span>
                </button>
              </div>

              </div>

              <div className="flex justify-end gap-2 px-6 py-4 border-t border-zinc-800 shrink-0">
                <button
                  type="button"
                  onClick={() => setIsEditOpen(false)}
                  className="py-2 px-5 rounded-full bg-zinc-900 text-zinc-300 text-xs font-semibold hover:bg-zinc-800"
                >
                  Annuler
                </button>
                <button
                  type="submit"
                  disabled={isSaving}
                  className="py-2 px-6 rounded-full bg-white text-black text-xs font-bold hover:bg-zinc-200 disabled:opacity-40"
                >
                  {isSaving ? 'Enregistrement...' : 'Enregistrer'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modale abonnés / abonnements (pagination + boutons Suivre) */}
      {followersModal && (
        <div
          className="fixed inset-0 z-[70] flex items-center justify-center p-4 bg-black/80 backdrop-blur-md animate-fadeIn"
          onClick={() => setFollowersModal(null)}
        >
          <div
            className="w-full max-w-sm bg-zinc-950 border border-zinc-800 rounded-3xl p-5 space-y-3 animate-scaleUp"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-white flex items-center gap-2">
                <Users className="w-4 h-4" />
                {followersModal === 'followers' ? 'Abonnés' : 'Abonnements'}
              </h3>
              <button onClick={() => setFollowersModal(null)} className="text-zinc-500 hover:text-white" title="Fermer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="max-h-80 overflow-y-auto divide-y divide-zinc-900 rounded-2xl border border-zinc-800">
              {isLoadingFollowList && followList.length === 0 && (
                <div className="p-6 text-center">
                  <Loader2 className="w-5 h-5 animate-spin text-zinc-500 inline" />
                </div>
              )}
              {!isLoadingFollowList && followList.length === 0 && (
                <p className="p-6 text-center text-xs text-zinc-500">
                  {followersModal === 'followers' ? 'Aucun abonné pour le moment.' : 'Aucun abonnement pour le moment.'}
                </p>
              )}
              {followList.map((u: any) => (
                <div key={String(u.id)} className="flex items-center gap-2.5 px-3 py-2">
                  <ProfileAvatar
                    src={u.avatar_url}
                    fallbackName={u.username}
                    size="sm"
                    alt={u.username}
                    onClick={() => {
                      setFollowersModal(null);
                      onOpenProfile(u.username);
                    }}
                  />
                  <div className="min-w-0 flex-1">
                    <button
                      onClick={() => {
                        setFollowersModal(null);
                        onOpenProfile(u.username);
                      }}
                      className="block max-w-full truncate text-xs font-semibold text-white hover:underline text-left"
                    >
                      {u.display_name || u.username}
                      {u.is_verified && <VerifiedBadge isVerified={true} size="xs" />}
                    </button>
                    <p className="text-[10px] text-zinc-500 truncate">@{u.username}</p>
                  </div>
                  {String(u.id) !== String(user?.id) && (
                    <button
                      onClick={() => handleToggleFollowInList(u)}
                      disabled={followBusyIds.has(String(u.id))}
                      className={`shrink-0 px-3 py-1 rounded-full text-[10px] font-bold transition-colors disabled:opacity-40 ${
                        u.is_following ? 'bg-zinc-900 border border-zinc-700 text-zinc-300' : 'bg-white text-black'
                      }`}
                    >
                      {followBusyIds.has(String(u.id)) ? '…' : u.is_following ? 'Suivi' : 'Suivre'}
                    </button>
                  )}
                </div>
              ))}
              {followListHasMore && (
                <button
                  onClick={() => followersModal && loadFollowList(followersModal, followListOffset)}
                  disabled={isLoadingFollowList}
                  className="w-full py-2.5 text-center text-[11px] font-semibold text-zinc-400 hover:text-white disabled:opacity-40"
                >
                  {isLoadingFollowList ? 'Chargement…' : 'Charger plus'}
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Profile Share Modal (Carte HD, QR Code Amélioré, Liens) */}
      <ProfileShareModal
        isOpen={isShareOpen}
        onClose={() => setIsShareOpen(false)}
        profile={profile}
        targetUsername={targetUsername}
        isVerified={isVerified}
        tier={hideVerifiedBadge ? undefined : isSelf ? user?.tier : profile?.tier}
      />

    </>
  );
}
