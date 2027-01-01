import "server-only";

/**
 * Façade publique du module 2FA TOTP.
 * Conserve la surface d'import historique `@/lib/auth/totp` tout en
 * répartissant les responsabilités dans `lib/auth/totp/*`.
 */

export {
  buildTotpOtpauthUrl,
  formatTotpSecret,
  generateTotpCode,
  generateTotpSecret,
  getTotpStep,
  TOTP_DEFAULT_WINDOW,
  TOTP_DIGITS,
  TOTP_PERIOD_SECONDS,
  type TotpStepMatch,
  verifyTotpCode,
  verifyTotpCodeWithStep,
} from "./totp/core";
export {
  BACKUP_CODE_ALPHABET,
  BACKUP_CODE_COUNT,
  BACKUP_CODE_GROUP_SIZE,
  BACKUP_CODE_LENGTH,
  BACKUP_CODE_MAX_INPUT_LENGTH,
  formatBackupCode,
  generateRawBackupCode,
  generateRecoveryCodes,
  hashTotpBackupCode,
  normalizeBackupCode,
  verifyTotpBackupCodeHash,
} from "./totp/recovery-codes";
export {
  decryptTotpSecret,
  decryptTotpSecretInfo,
  disableUserTotp,
  encryptTotpSecret,
  enrollUserTotp,
  getUserTotpStatus,
  isTotpVaultConfigured,
  isUserTotpEnabled,
  regenerateUserBackupCodes,
  type TotpVerificationFailureReason,
  type UserTotpStatus,
  type VerifyUserTotpDetailedResult,
  verifyUserBackupCode,
  verifyUserTotp,
  verifyUserTotpDetailed,
  verifyUserTotpOrBackupCode,
} from "./totp/store";
