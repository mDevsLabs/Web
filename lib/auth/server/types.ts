export type AuthActionResult =
  | {
      success: true;
      challengeToken?: string;
      email?: string;
      loginVerifyToken?: string;
      status?: string;
      token?: string;
      totpChallengeToken?: string;
      tier?: string;
    }
  | { success: false; error: string; code?: string };
