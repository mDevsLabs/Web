import { io } from "next/cache";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { RouteSkeleton } from "@/components/common/route-skeleton";
import { getMaiUser } from "@/lib/auth/session";
import {
  getAgentsByUserId,
  getScheduledMessagesByUserId,
} from "@/lib/db/queries";
import { PlanningClient } from "./planning-client";

export const metadata = {
  description:
    "Programmez l'envoi automatique de messages à l'IA avec vos modèles d'agents et outils préférés.",
  title: "Planification | mAI",
};

async function PlanningContent() {
  await io();
  const user = await getMaiUser();
  if (!user) {
    redirect("/login");
  }

  const userId = user.id || user.email;
  const [initialSchedules, userAgents] = await Promise.all([
    getScheduledMessagesByUserId({ userId }),
    getAgentsByUserId({ userId }),
  ]);

  return (
    <PlanningClient
      initialAgents={userAgents}
      initialSchedules={initialSchedules}
      userId={userId}
    />
  );
}

export default function PlanningPage() {
  return (
    <Suspense fallback={<RouteSkeleton cards={2} />}>
      <PlanningContent />
    </Suspense>
  );
}
