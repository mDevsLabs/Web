import "katex/dist/katex.min.css";
import { io } from "next/cache";
import { redirect } from "next/navigation";
import { type ReactNode, Suspense } from "react";
import { QuizzlyShell } from "@/components/quizzly/shell";
import { requireUser } from "@/lib/auth/require-user";
import { EconomyProvider } from "@/lib/resources/economy";

export const instant = false;

export const metadata = {
  description: "Révisez le collège et le lycée, un quiz à la fois.",
  title: "Quizzly | mAI",
};

async function QuizzlyGate({ children }: { children: ReactNode }) {
  // Déclare l'entrée dynamique avant `requireUser()` (qui lit `cookies()` puis
  // `Date.now()` pour valider la session) afin d'éviter l'erreur de prérendu
  // Next.js 16 `blocking-prerender-current-time`.
  await io();
  const session = await requireUser();
  if (!session) {
    redirect("/site?connexion=1&redirectUrl=/quizzly");
  }
  return (
    <EconomyProvider>
      <QuizzlyShell>{children}</QuizzlyShell>
    </EconomyProvider>
  );
}

export default function QuizzlyLayout({ children }: { children: ReactNode }) {
  return (
    <Suspense fallback={null}>
      <QuizzlyGate>{children}</QuizzlyGate>
    </Suspense>
  );
}
