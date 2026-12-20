"use client";

import { Volume2Icon } from "@mdevs/icons";
import { VoiceSettingsPanel } from "@/components/voice/voice-settings-panel";

/**
 * Onglet « Voix » des Paramètres globaux (`/settings?tab=voice`).
 * Partage exactement le même panneau et les mêmes préférences locales que
 * May et l'overlay d'appel vocal temps réel.
 */
export function VoiceTab() {
  return (
    <div className="flex max-w-4xl flex-col gap-6 py-6" id="voice-settings">
      <div className="surface-card flex flex-col gap-5">
        <div className="flex items-start gap-3">
          <div className="rounded-xl bg-primary/10 p-2 text-primary ring-1 ring-primary/20">
            <Volume2Icon className="size-5" />
          </div>
          <div>
            <h2 className="text-lg font-semibold text-foreground">
              Voix & Appel en temps réel
            </h2>
            <p className="text-xs text-muted-foreground">
              Configurez la voix, la vitesse, le moteur local 0 € (WebGPU / WASM
              / Système) et la sensibilité d'interruption pour mAI et May.
            </p>
          </div>
        </div>

        <VoiceSettingsPanel />
      </div>
    </div>
  );
}
