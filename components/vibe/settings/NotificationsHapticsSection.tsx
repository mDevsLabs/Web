/**
 * ============================================================================
 * VIBE — NOTIFICATIONS & RETOUR HAPTIQUE (components/vibe/settings/NotificationsHapticsSection.tsx)
 * Section Paramètres: retour haptique et animations.
 *
 * LES NOTIFICATIONS ONT QUITTÉ CETTE PAGE
 *
 * Les préférences de notification Vibe (e-mail, push, j'aime, partages,
 * réponses, messages privés) sont désormais réglées dans l'onglet
 * « Notifications» des paramètres mAI, qui regroupe les trois
 * applications. Les laisser ici créerait DEUX endroits pour la même
 * décision, et le dernier enregistré gagnerait — donc laPreference
 * affichée ne serait pas celle qui compte.
 *
 * Ce qui RESTE ici est ce qui relève de l'APPAREIL et non du compte:
 * le retour haptique et les animations. Un réglage d'appareil ne se
 * synchronise pas entre deux machines.
 * ============================================================================
 */

import { SmartphoneIcon as Smartphone } from "@mdevs/icons";
import { Button } from "@mdevs/ui/primitives/button";
import { Switch } from "@mdevs/ui/primitives/switch";
import type React from "react";
import { useState } from "react";
import { InstallAppHint } from "@/components/vibe/common/InstallAppHint";
import { setAnimationsEnabled } from "@/lib/vibe/services/animationPrefs";
import { haptics } from "@/lib/vibe/services/haptics";
import { NotificationService } from "@/lib/vibe/services/notificationService";

/** Encart indiquant l'état réel de la permission notifications de l'appareil */
export const DevicePermissionHint: React.FC = () => {
  const [state, setState] = useState<
    ReturnType<typeof NotificationService.getPermissionState>
  >(() => NotificationService.getPermissionState());

  if (state === "granted" || state === "unsupported") return null;

  return (
    <div className="p-3 rounded-2xl bg-zinc-900/60 border border-zinc-800 flex items-center justify-between gap-3">
      <p className="text-[11px] text-zinc-400">
        {state === "denied"
          ? "Les notifications sont bloquées pour ce site. Modifiez les réglages de votre navigateur pour les réactiver."
          : "Les notifications ne sont pas encore autorisées."}
      </p>
      {state === "default" && (
        <Button
          className="shrink-0 py-1.5 px-3 rounded-full bg-white text-black text-[11px] font-bold hover:bg-zinc-200"
          onClick={async () => {
            const res = await NotificationService.requestPermission();
            setState(res);
          }}
          size="sm"
        >
          Autoriser
        </Button>
      )}
    </div>
  );
};

export interface NotificationsHapticsSectionProps {
  animationsEnabled: boolean;
  hapticsEnabled: boolean;
  hapticsSupported: boolean;
  setAnimationsEnabledState: (val: boolean) => void;
  setHapticsEnabled: (val: boolean) => void;
}

export const NotificationsHapticsSection: React.FC<
  NotificationsHapticsSectionProps
> = ({
  animationsEnabled,
  setAnimationsEnabledState,
  hapticsEnabled,
  setHapticsEnabled,
  hapticsSupported,
}) => {
  return (
    <div className="p-5 sm:p-6 rounded-3xl bg-zinc-950 border border-zinc-800 space-y-4">
      <div className="flex items-center gap-2 text-white font-bold text-sm">
        <Smartphone className="w-4 h-4 text-white" />
        <span>Retour haptique & animations</span>
      </div>

      <div className="space-y-3 text-xs">
        <p className="text-zinc-500 text-[11px]">
          Les notifications Vibe se règlent dans{" "}
          <span className="text-white font-semibold">
            Paramètres mAI → Notifications
          </span>
          , avec celles de mAI. Le retour haptique et les animations restent
          ici.
        </p>

        <DevicePermissionHint />

        <InstallAppHint />

        {/* Section Retour Haptique & Vibrations Tactiles */}
        <div className="pt-3 border-t border-zinc-900 space-y-3">
          <div className="space-y-1">
            <Switch
              checked={animationsEnabled}
              label="Animations & effets visuels"
              onCheckedChange={(val) => {
                setAnimationsEnabledState(val);
                setAnimationsEnabled(val);
              }}
            />
            <p className="text-zinc-500 text-[11px] pl-11">
              Explosion de likes, particules, transitions de navigation et
              effets de ressort. Désactivé automatiquement si « Réduire les
              animations » est activé sur votre système.
            </p>
          </div>

          <div className="space-y-1">
            <Switch
              checked={hapticsEnabled}
              disabled={!hapticsSupported}
              label="Vibrations & retour haptique mobile"
              onCheckedChange={(val) => {
                setHapticsEnabled(val);
                haptics.setEnabled(val);
                if (val) haptics.like();
              }}
            />
            <p className="text-zinc-500 text-[11px] pl-11">
              {hapticsSupported
                ? "Sensations tactiles lors des likes (battement de cœur), publications, signets et navigation"
                : "Retour haptique non disponible."}
            </p>
          </div>

          {hapticsEnabled && hapticsSupported && (
            <div className="flex flex-wrap gap-2 pt-1">
              <Button
                className="px-3 py-1.5 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-rose-500 vibe-dark:text-rose-400 text-xs font-medium transition-all active:scale-95 flex items-center gap-1.5"
                onClick={() => haptics.like()}
                size="sm"
                variant="outline"
              >
                Tester le like (battement de cœur)
              </Button>
              <Button
                className="px-3 py-1.5 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-zinc-400 vibe-dark:text-zinc-400 text-xs font-medium transition-all active:scale-95 flex items-center gap-1.5"
                onClick={() => haptics.selection()}
                size="sm"
                variant="outline"
              >
                Tester la Sélection
              </Button>
              <Button
                className="px-3 py-1.5 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-emerald-600 vibe-dark:text-emerald-400 text-xs font-medium transition-all active:scale-95 flex items-center gap-1.5"
                onClick={() => haptics.success()}
                size="sm"
                variant="outline"
              >
                Tester le Succès
              </Button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
