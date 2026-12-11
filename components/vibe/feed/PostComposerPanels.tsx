import {
  BarChart2Icon as BarChart2,
  CalendarClockIcon as CalendarClock,
  CheckIcon as Check,
  LockIcon as Lock,
  UsersIcon as Users,
  XIcon as X,
} from "@mdevs/icons";
import type React from "react";
import { ProfileAvatar } from "@/components/vibe/common/ProfileAvatar";
import {
  type CollabCandidate,
  formatScheduleLabel,
  type SelectedCoAuthor,
  type UploadedMedia,
} from "./postComposerUtils";

export interface PostComposerPanelsProps {
  canSchedule: boolean;
  carouselMode: boolean;
  collabQuery: string;
  collabResults: CollabCandidate[];
  collabSearching: boolean;
  collabSelected: SelectedCoAuthor | null;
  dragIndex: number | null;
  handleCaptionChange: (index: number, caption: string) => void;
  handleMediaDrop: (targetIndex: number) => void;
  handleRemoveMedia: (index: number) => void;
  isEditing: boolean;
  isScheduleValid: boolean;
  mediaList: UploadedMedia[];
  minScheduleTime: string;
  pollDuration: number;
  pollOptions: string[];
  pollQuestion: string;
  scheduledAt: string;
  setCarouselMode: React.Dispatch<React.SetStateAction<boolean>>;
  setCollabQuery: React.Dispatch<React.SetStateAction<string>>;
  setCollabSelected: React.Dispatch<
    React.SetStateAction<SelectedCoAuthor | null>
  >;
  setDragIndex: React.Dispatch<React.SetStateAction<number | null>>;
  setPollDuration: React.Dispatch<React.SetStateAction<number>>;
  setPollOptions: React.Dispatch<React.SetStateAction<string[]>>;
  setPollQuestion: React.Dispatch<React.SetStateAction<string>>;
  setScheduledAt: React.Dispatch<React.SetStateAction<string>>;
  setShowCollab: React.Dispatch<React.SetStateAction<boolean>>;
  setShowPoll: React.Dispatch<React.SetStateAction<boolean>>;
  showCollab: boolean;
  showPoll: boolean;
  showSchedule: boolean;
}

export function PostComposerPanels({
  canSchedule,
  carouselMode,
  collabQuery,
  collabResults,
  collabSearching,
  collabSelected,
  dragIndex,
  handleCaptionChange,
  handleMediaDrop,
  handleRemoveMedia,
  isEditing,
  isScheduleValid,
  mediaList,
  minScheduleTime,
  pollDuration,
  pollOptions,
  pollQuestion,
  scheduledAt,
  setCarouselMode,
  setCollabQuery,
  setCollabSelected,
  setDragIndex,
  setPollDuration,
  setPollOptions,
  setPollQuestion,
  setScheduledAt,
  setShowCollab,
  setShowPoll,
  showCollab,
  showPoll,
  showSchedule,
}: PostComposerPanelsProps) {
  return (
    <>
      {/* Multi-Media Previews (images / vidéos, budget de taille par forfait) + légendes */}
      {mediaList.length > 0 && (
        <div className="space-y-2 shrink-0">
          {mediaList.length > 1 && (
            <div className="flex items-center justify-end">
              <button
                className={`text-[11px] font-bold px-2.5 py-1 rounded-full border transition-colors ${
                  carouselMode
                    ? "bg-white text-black border-white"
                    : "border-zinc-700 text-zinc-400 hover:text-white"
                }`}
                onClick={() => setCarouselMode(!carouselMode)}
                title={
                  carouselMode ? "Afficher en grille" : "Afficher en carrousel"
                }
                type="button"
              >
                {carouselMode ? "Grille" : "Carrousel"}
              </button>
            </div>
          )}
          <div
            className={
              carouselMode && mediaList.length > 1
                ? "flex gap-2 overflow-x-auto rounded-2xl pb-1 snap-x"
                : `grid gap-2 rounded-2xl overflow-hidden ${mediaList.length === 1 ? "grid-cols-1" : mediaList.length === 2 ? "grid-cols-2" : "grid-cols-2 sm:grid-cols-3"}`
            }
          >
            {mediaList.map((m, idx) => (
              <div
                className={`relative group rounded-xl overflow-hidden border bg-zinc-950 aspect-video flex items-center justify-center cursor-grab active:cursor-grabbing ${
                  carouselMode && mediaList.length > 1
                    ? "min-w-[75%] snap-center"
                    : ""
                } ${dragIndex === idx ? "border-white opacity-60" : "border-zinc-800"}`}
                draggable
                key={m.url + idx}
                onDragOver={(e) => e.preventDefault()}
                onDragStart={() => setDragIndex(idx)}
                onDrop={() => handleMediaDrop(idx)}
                title="Glisser-déposer pour réordonner"
              >
                {m.media_type === "video" ? (
                  <video
                    className="w-full h-full object-cover"
                    controls
                    src={m.url}
                  />
                ) : (
                  <img
                    alt={m.alt_text || "Média"}
                    className="w-full h-full object-cover"
                    src={m.url}
                  />
                )}
                <span className="absolute bottom-1.5 left-1.5 px-1.5 py-0.5 rounded-md bg-black/80 text-white text-[10px] font-mono">
                  {idx + 1}/{mediaList.length}
                </span>
                <button
                  className="absolute top-1.5 right-1.5 p-1.5 rounded-full bg-black/80 text-white hover:bg-black transition-colors"
                  onClick={() => handleRemoveMedia(idx)}
                  title="Retirer le média"
                  type="button"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>
          {/* Légendes des médias */}
          <div className="space-y-1.5">
            {mediaList.map((m, idx) => (
              <div className="flex items-center gap-2" key={`caption-${idx}`}>
                <span className="text-[10px] font-mono text-zinc-600 w-8 shrink-0">
                  {m.media_type === "video" ? "VIDÉO" : "IMAGE"} {idx + 1}
                </span>
                <input
                  className="flex-1 min-w-0 px-3 py-1.5 rounded-xl bg-zinc-950 border border-zinc-800 text-xs text-white placeholder-zinc-500 focus-visible:ring-2 focus-visible:ring-zinc-400/60 focus:border-zinc-600"
                  maxLength={280}
                  onChange={(e) => handleCaptionChange(idx, e.target.value)}
                  placeholder={"Ajouter une légende…"}
                  type="text"
                  value={m.alt_text || ""}
                />
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Panneau de planification */}
      {showSchedule && (
        <div className="p-3.5 rounded-2xl bg-zinc-950 border border-zinc-800 space-y-2 shrink-0">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-mono uppercase tracking-wider text-zinc-400 flex items-center gap-1.5">
              <CalendarClock className="w-3.5 h-3.5" />
              Planifier la publication
            </span>
            {canSchedule && scheduledAt && isScheduleValid && (
              <span className="text-[11px] text-zinc-400 flex items-center gap-1">
                <Check className="w-3 h-3 text-white" />
                {formatScheduleLabel(scheduledAt)}
              </span>
            )}
          </div>
          {canSchedule ? (
            <input
              className="w-full px-3.5 py-2.5 rounded-xl bg-black border border-zinc-800 text-sm text-white focus-visible:ring-2 focus-visible:ring-zinc-400/60 focus:border-zinc-500"
              min={minScheduleTime}
              onChange={(e) => setScheduledAt(e.target.value)}
              type="datetime-local"
              value={scheduledAt}
            />
          ) : (
            <div className="flex items-center gap-2 text-xs text-zinc-400">
              <Lock className="w-3.5 h-3.5 shrink-0" />
              <span>
                Fonctionnalité réservée aux abonnés{" "}
                <strong className="text-white">Plus · Pro · Max</strong>.
              </span>
            </div>
          )}
        </div>
      )}

      {/* Panneau sondage */}
      {showPoll && !isEditing && (
        <div
          className="p-3.5 rounded-2xl bg-zinc-950 border border-zinc-800 space-y-2.5 shrink-0"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-mono uppercase tracking-wider text-zinc-400 flex items-center gap-1.5">
              <BarChart2 className="w-3.5 h-3.5" />
              Sondage
            </span>
            <button
              className="p-1 rounded-full text-zinc-500 hover:text-white transition-colors"
              onClick={() => setShowPoll(false)}
              title="Retirer le sondage"
              type="button"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
          <input
            className="w-full px-3 py-2 rounded-xl bg-black border border-zinc-800 text-sm text-white placeholder-zinc-500 focus-visible:ring-2 focus-visible:ring-zinc-400/60 focus:border-zinc-500"
            maxLength={120}
            onChange={(e) => setPollQuestion(e.target.value)}
            placeholder="Question (optionnel, 120 car.)"
            type="text"
            value={pollQuestion}
          />
          {pollOptions.map((opt, i) => (
            <div className="flex items-center gap-2" key={i}>
              <input
                className="flex-1 min-w-0 px-3 py-2 rounded-xl bg-black border border-zinc-800 text-sm text-white placeholder-zinc-500 focus-visible:ring-2 focus-visible:ring-zinc-400/60 focus:border-zinc-500"
                maxLength={80}
                onChange={(e) =>
                  setPollOptions((prev) =>
                    prev.map((o, j) => (j === i ? e.target.value : o))
                  )
                }
                placeholder={`Option ${i + 1}`}
                type="text"
                value={opt}
              />
              {pollOptions.length > 2 && (
                <button
                  className="p-1.5 rounded-full text-zinc-500 hover:text-white transition-colors"
                  onClick={() =>
                    setPollOptions((prev) => prev.filter((_, j) => j !== i))
                  }
                  title="Retirer cette option"
                  type="button"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          ))}
          <div className="flex items-center gap-2">
            {pollOptions.length < 4 && (
              <button
                className="text-[11px] font-bold text-zinc-300 hover:text-white transition-colors"
                onClick={() => setPollOptions((prev) => [...prev, ""])}
                type="button"
              >
                + Ajouter une option ({pollOptions.length}/4)
              </button>
            )}
            <select
              className="ml-auto px-2 py-1.5 rounded-xl bg-black border border-zinc-800 text-xs text-white focus-visible:ring-2 focus-visible:ring-zinc-400/60"
              onChange={(e) => setPollDuration(Number(e.target.value))}
              title="Durée du sondage"
              value={pollDuration}
            >
              <option value={1}>1 heure</option>
              <option value={24}>24 heures</option>
              <option value={72}>3 jours</option>
              <option value={168}>7 jours</option>
            </select>
          </div>
        </div>
      )}

      {/* Panneau co-auteur */}
      {showCollab && !isEditing && (
        <div
          className="p-3.5 rounded-2xl bg-zinc-950 border border-zinc-800 space-y-2.5 shrink-0"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-mono uppercase tracking-wider text-zinc-400 flex items-center gap-1.5">
              <Users className="w-3.5 h-3.5" />
              Co-auteur
            </span>
            <button
              className="p-1 rounded-full text-zinc-500 hover:text-white transition-colors"
              onClick={() => {
                setShowCollab(false);
                setCollabSelected(null);
                setCollabQuery("");
              }}
              title="Retirer le co-auteur"
              type="button"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
          {collabSelected ? (
            <div className="flex items-center gap-2.5">
              <ProfileAvatar
                alt={collabSelected.username}
                className="border border-zinc-700"
                fallbackName={collabSelected.username}
                size="sm"
                src={collabSelected.avatar_url}
              />
              <div className="flex-1 min-w-0">
                <p className="text-xs font-bold text-white truncate">
                  @{collabSelected.username}
                </p>
                <p className="text-[10px] text-amber-400">
                  Invitation en attente
                </p>
              </div>
              <button
                className="text-[11px] text-zinc-400 hover:text-white"
                onClick={() => setCollabSelected(null)}
                type="button"
              >
                Retirer
              </button>
            </div>
          ) : (
            <>
              <input
                className="w-full px-3 py-2 rounded-xl bg-black border border-zinc-800 text-sm text-white placeholder-zinc-500 focus-visible:ring-2 focus-visible:ring-zinc-400/60 focus:border-zinc-500"
                onChange={(e) => setCollabQuery(e.target.value)}
                placeholder="Rechercher un utilisateur…"
                type="text"
                value={collabQuery}
              />
              {collabSearching && (
                <p className="text-[11px] text-zinc-500">Recherche…</p>
              )}
              {collabResults.map((u) => (
                <button
                  className="w-full flex items-center gap-2.5 p-1.5 rounded-xl hover:bg-zinc-900 transition-colors text-left"
                  key={u.id}
                  onClick={() =>
                    setCollabSelected({
                      avatar_url: u.avatar_url,
                      display_name: u.display_name,
                      username: u.username,
                    })
                  }
                  type="button"
                >
                  <ProfileAvatar
                    alt={u.username}
                    className="border border-zinc-700"
                    fallbackName={u.username}
                    size="sm"
                    src={u.avatar_url}
                  />
                  <span className="text-xs text-white font-semibold truncate">
                    @{u.username}
                  </span>
                </button>
              ))}
            </>
          )}
        </div>
      )}
    </>
  );
}
