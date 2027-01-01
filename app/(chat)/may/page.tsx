import { Suspense } from "react";
import { MayShell } from "@/components/may/may-shell";

export const metadata = {
  description:
    "May — Votre assistante personnelle et compagne conversationnelle dans un fil unique infini.",
  title: "May · mAI",
};

export default function MayPage() {
  return (
    <Suspense
      fallback={
        <div className="flex h-[100dvh] w-full items-center justify-center text-xs text-muted-foreground">
          Chargement de May…
        </div>
      }
    >
      <MayShell />
    </Suspense>
  );
}
