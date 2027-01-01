import type { Metadata } from "next";
import { GlobalSearchClient } from "@/components/chat/global-search-client";

export const metadata: Metadata = {
  description:
    "Recherchez dans vos discussions, vos Skills, vos serveurs MCP, vos modèles d'agents, vos modèles, vos images, vos audios et vos statistiques.",
  title: "Recherche globale | mAI",
};

// Page de recherche globale : le point d'entrée unique pour trouver quelque chose
// dans le compte, quel que soit le domaine.
//
// Elle prend le relais du bouton « Rechercher » de la barre latérale, qui
// n'ouvrait qu'une modale limitée aux conversations, messages, projets et
// fichiers. La modale reste en place pour ⌘K et la commande `/search` : c'est
// l'accès rapide depuis une conversation, la page est la recherche exhaustive.
//
// Aucune source n'est réservée à un forfait : les plugins et MCP sont ouverts à
// tous les comptes. Le client n'a donc plus besoin du tier côté serveur.
export default function SearchPage() {
  return <GlobalSearchClient />;
}
