/**
 * Garde d'origine des mutations Quizzly.
 *
 * Le cookie de session suffit à identifier le compte, pas à prouver que
 * l'appel vient de l'interface : une page tierce pourrait sinon débiter
 * des gemmes. Même garde d'origine que le reste de l'hôte mAI.
 */

export { origineConfiance } from "@/lib/security/origine-confiance";
