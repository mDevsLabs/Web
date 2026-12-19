import AgentsClient from "./agents-client";

// La route reste `/agents` : elle fait partie des signets et des liens
// enregistrés. La fonctionnalité s'appelle « Modèles d'Agents » dans l'interface.
//
// Aucun contrôle de forfait ici : les modèles d'agents sont ouverts à tous les forfaits et
// bornés par quota (`getTierAgentLimit`, appliqué par POST /api/agents). La page
// n'a donc rien à décider — `proxy.ts` écarte les visiteurs sans session, et le
// client affiche la limite que l'API lui renvoie.

export const metadata = {
  title: "Modèles d'Agents — Instructions, modèle et outils | mAI",
};

export default async function AgentsPage() {
  return <AgentsClient />;
}
