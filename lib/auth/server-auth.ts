import "server-only";

export {
  completeTotpLoginSession,
  loginUser,
  verifyLoginUser,
  verifyUserPasswordById,
} from "./server/login";
export { downgradeUserToFree, redeemUpgradeCodeForUser } from "./server/plans";
export {
  confirmUserEmailChange,
  getUserAvatarUrl,
  setUserAvatar,
  updateUserProfile,
} from "./server/profile";
export {
  registerUser,
  resendVerificationCodeUser,
  verifyRegisterUser,
} from "./server/register";
export {
  MAI_SESSION_AUDIENCES,
  MAI_SESSION_ISSUER,
  parseUserAgent,
  recordConnectedDevice,
  SESSION_TOKEN_LIFETIME,
  signUserToken,
} from "./server/session";
export type { AuthActionResult } from "./server/types";
