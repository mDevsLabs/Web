import { ArrowLeftIcon as ArrowLeft } from "@mdevs/icons";
import type { Metadata } from "next";
import Link from "@/components/site/router";

export const metadata: Metadata = {
  description:
    "Conditions générales d'utilisation de la plateforme mAI et de ses services.",
  title: "Conditions d'utilisation",
};

export default function TermsPage() {
  return (
    <div className="max-w-3xl mx-auto px-4 py-8 relative z-10">
      <Link
        className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-white/40 backdrop-blur-md border border-white/60 shadow-sm text-sm font-medium text-slate-700 hover:text-slate-900 hover:bg-white/60 transition-all duration-300 mb-8"
        href="/"
      >
        <ArrowLeft className="w-4 h-4" />
        Retour à l&apos;accueil
      </Link>

      <article className="bg-white/60 backdrop-blur-xl border border-white/60 rounded-3xl p-6 sm:p-10 shadow-sm">
        <h1 className="text-3xl sm:text-4xl font-black tracking-tight text-slate-900 mb-3">
          Conditions d&apos;utilisation
        </h1>
        <p className="text-sm text-slate-500 mb-8">
          Dernière mise à jour : 15 décembre 2026
        </p>

        <p className="text-slate-700 leading-relaxed mb-8">
          Ces conditions expliquent les règles d&apos;utilisation de mAI, un
          service édité par mDevsLabs. En utilisant mAI, vous acceptez ces
          conditions.
        </p>

        <div className="space-y-8 text-slate-700">
          <section className="space-y-2">
            <h2 className="text-lg font-bold text-slate-900">
              1. Utilisation du service
            </h2>
            <p className="leading-relaxed">
              mAI permet d&apos;utiliser des modèles d&apos;intelligence
              artificielle et les applications associées. Le service est fourni
              tel quel, avec des limites qui dépendent du forfait choisi.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="text-lg font-bold text-slate-900">
              2. Votre compte
            </h2>
            <p className="leading-relaxed">
              Vous devez fournir des informations exactes et garder votre mot de
              passe confidentiel. Vous êtes responsable de l&apos;activité
              réalisée avec votre compte. Prévenez-nous sans attendre en cas
              d&apos;utilisation non autorisée.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="text-lg font-bold text-slate-900">
              3. Usages interdits
            </h2>
            <p className="leading-relaxed">Il est interdit de :</p>
            <ul className="list-disc list-inside space-y-1.5 pl-2">
              <li>contourner les limites ou les mesures de sécurité ;</li>
              <li>revendre ou partager votre accès sans autorisation ;</li>
              <li>
                perturber le service ou tenter d&apos;accéder à des informations
                qui ne vous appartiennent pas ;
              </li>
              <li>
                créer ou diffuser des contenus illégaux, dangereux ou portant
                atteinte aux droits d&apos;autrui.
              </li>
            </ul>
          </section>

          <section className="space-y-2">
            <h2 className="text-lg font-bold text-slate-900">4. Contenus</h2>
            <p className="leading-relaxed">
              Vous conservez vos droits sur les contenus que vous envoyez et sur
              les résultats que vous obtenez, dans le respect de la loi.
              mDevsLabs conserve ses droits sur le service, son nom et ses
              éléments visuels.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="text-lg font-bold text-slate-900">
              5. Disponibilité
            </h2>
            <p className="leading-relaxed">
              Nous faisons notre possible pour maintenir le service disponible.
              Des interruptions peuvent survenir pour une maintenance, une mise
              à jour ou une panne. Nous ne garantissons pas une disponibilité
              permanente.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="text-lg font-bold text-slate-900">6. Résiliation</h2>
            <p className="leading-relaxed">
              Vous pouvez arrêter d&apos;utiliser mAI à tout moment. Nous
              pouvons suspendre ou fermer un compte en cas de manquement à ces
              conditions ou de risque pour le service.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="text-lg font-bold text-slate-900">
              7. Mode May, proactivité et résiliation d&apos;abonnement
            </h2>
            <p className="leading-relaxed">
              May est réservée aux forfaits payants Plus, Pro et Max (y compris
              sur mAI Desktop) et consomme le quota hebdomadaire global mAI. Les
              actions proactives de May respectent vos permissions par catégorie
              et exigent toujours une approbation explicite pour toute
              suppression, paiement, envoi externe ou changement de permissions
              ou de sécurité. En cas de passage au forfait Free, May est gelée
              immédiatement ; vous disposez de 30 jours pour exporter votre fil
              ou vous réabonner avant suppression définitive des données May et
              des souvenirs d&apos;origine May. L&apos;ordinateur de May repose
              sur des environnements cloud isolés (1 Go temporaire par compte,
              conservation maximale 7 jours des fichiers et du journal,
              navigation publique sans compte ni contournement anti-bot, aucune
              installation logicielle ni fichier exécutable) ; en cas de passage
              au forfait Free, l&apos;espace personnel est supprimé
              immédiatement.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="text-lg font-bold text-slate-900">
              8. Modifications
            </h2>
            <p className="leading-relaxed">
              Nous pouvons modifier ces conditions pour tenir compte de
              l&apos;évolution du service ou de la loi. La date en haut de page
              indique la dernière version. En cas de changement important, nous
              vous informerons.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="text-lg font-bold text-slate-900">8. Contact</h2>
            <p className="leading-relaxed">
              Pour toute question, utilisez la page{" "}
              <Link
                className="font-semibold text-zinc-800 hover:underline"
                href="/support"
              >
                Assistance
              </Link>
              .
            </p>
          </section>
        </div>
      </article>
    </div>
  );
}
