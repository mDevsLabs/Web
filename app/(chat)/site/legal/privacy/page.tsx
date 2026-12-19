import { ArrowLeftIcon as ArrowLeft } from "@mdevs/icons";
import type { Metadata } from "next";
import Link from "@/components/site/router";

export const metadata: Metadata = {
  description:
    "Politique de confidentialité de mAI : données utilisées, conservation, cookies et droits des utilisateurs.",
  title: "Confidentialité",
};

export default function PrivacyPage() {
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
          Politique de confidentialité
        </h1>
        <p className="text-sm text-slate-500 mb-8">
          Dernière mise à jour : 15 décembre 2026
        </p>

        <p className="text-slate-700 leading-relaxed mb-8">
          Cette politique explique quelles informations mAI utilise, pourquoi et
          comment vous pouvez exercer vos droits. mAI est édité par mDevsLabs.
        </p>

        <div className="space-y-8 text-slate-700">
          <section className="space-y-2">
            <h2 className="text-lg font-bold text-slate-900">
              1. Informations nécessaires
            </h2>
            <p className="leading-relaxed">
              Pour créer un compte et utiliser le service, nous utilisons votre
              adresse e-mail, votre nom d&apos;utilisateur, votre mot de passe
              et votre forfait. Nous utilisons aussi les informations
              nécessaires au fonctionnement du service, comme vos échanges avec
              les modèles et l&apos;usage de votre forfait.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="text-lg font-bold text-slate-900">
              2. Utilisation des informations
            </h2>
            <p className="leading-relaxed">
              Ces informations servent à fournir le service, gérer votre compte,
              appliquer les limites de votre forfait, répondre à vos demandes
              d&apos;assistance et améliorer la sécurité.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="text-lg font-bold text-slate-900">3. Cookies</h2>
            <p className="leading-relaxed">
              Nous utilisons uniquement les cookies nécessaires au
              fonctionnement du site et à votre connexion. Ils ne servent pas à
              la publicité.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="text-lg font-bold text-slate-900">
              4. Durée de conservation
            </h2>
            <p className="leading-relaxed">
              Nous conservons vos informations pendant la durée nécessaire au
              service et au respect de nos obligations. Vous pouvez demander la
              suppression de votre compte.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="text-lg font-bold text-slate-900">5. Vos droits</h2>
            <p className="leading-relaxed">
              Vous pouvez demander à consulter, corriger ou supprimer vos
              informations, et vous opposer à leur utilisation. Pour exercer ces
              droits, contactez-nous depuis la page{" "}
              <Link
                className="font-semibold text-zinc-800 hover:underline"
                href="/support"
              >
                Assistance
              </Link>
              .
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="text-lg font-bold text-slate-900">
              6. Données spécifiques au mode May
            </h2>
            <p className="leading-relaxed">
              Lorsque vous utilisez <strong>May</strong> (forfaits Plus, Pro et
              Max), votre fil unique reste strictement privé et isolé des
              conversations Chat, Agent et Plan. La mémoire partagée est
              visible, modifiable et supprimable dans vos paramètres (le mode
              Plan reste en lecture seule). Les centres d&apos;intérêt déduits
              affichent leur message source exact et peuvent être supprimés
              définitivement sans jamais être redéduits depuis cette source ;
              aucune catégorie sensible (santé, politique, religion, orientation
              sexuelle, finances personnelles, localisation précise) n&apos;est
              déduite. Les notifications push May sont strictement réservées aux
              alertes urgentes et ne transportent jamais le contenu de vos
              messages. En cas de retour au forfait Free, May est gelée avec
              lecture et export disponibles pendant un délai de grâce de 30
              jours avant suppression complète des données May et des souvenirs
              d&apos;origine May. Vous pouvez exporter ou réinitialiser May à
              tout moment indépendamment de votre compte mAI. Concernant
              l&apos;ordinateur de May, chaque utilisateur dispose d&apos;un
              environnement de travail isolé dans le cloud : l&apos;espace de
              travail personnel (plafonné à 1 Go, non réservé), les fichiers
              temporaires et le journal en lecture seule expirent après 7 jours,
              la navigation est strictement publique (aucun compte connecté ni
              cookie persistant), et l&apos;espace personnel est supprimé
              immédiatement en cas de retour au forfait Free.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="text-lg font-bold text-slate-900">7. Contact</h2>
            <p className="leading-relaxed">
              Pour toute question sur cette politique, utilisez la page{" "}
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
