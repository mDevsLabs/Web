/**
 * Mise en forme du fichier texte téléchargeable contenant les codes de
 * récupération 2FA. Module pur utilisable côté client comme en test unitaire.
 */

export const RECOVERY_CODES_FILENAME = "mai-codes-recuperation-2fa.txt";

export function buildRecoveryCodesFileContent(params: {
  accountLabel?: string;
  codes: string[];
  generatedAt?: Date;
}): string {
  const date = params.generatedAt ?? new Date();
  const formattedDate = date.toISOString();
  const accountLine = params.accountLabel?.trim()
    ? `Compte : ${params.accountLabel.trim()}\n`
    : "";

  const lines = params.codes.map(
    (code, index) => `${String(index + 1).padStart(2, "0")}. ${code}`
  );

  return [
    "mAI — Codes de récupération 2FA (TOTP)",
    "========================================",
    `${accountLine}Générés le : ${formattedDate}`,
    `Nombre de codes : ${params.codes.length}`,
    "",
    "IMPORTANT :",
    "- Chaque code est à usage unique (40 caractères, tirets et casse ignorés).",
    "- Conservez ce fichier dans un gestionnaire de mots de passe ou un lieu sûr.",
    "- Ces codes ne sont pas stockés en clair et ne pourront plus être réaffichés.",
    "",
    ...lines,
    "",
  ].join("\n");
}
