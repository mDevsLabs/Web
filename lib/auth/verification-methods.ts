import type { AuthOAuthProviderId } from "@/lib/auth/oauth/providers";

/**
 * Types partagés (client-safe) pour l'étape de vérification de connexion et
 * le sélecteur « Autres méthodes de connexion ».
 */

export type VerificationMethodId =
  "email_otp" | "passkey" | "recovery" | "totp";

export type VerificationOAuthOption = {
  id: AuthOAuthProviderId;
  label: string;
  providerEmail: string | null;
};

export type VerificationMethodsPayload = {
  email: string;
  emailMasked: string;
  initialMethod: "email_otp" | "passkey" | "totp";
  methods: {
    emailOtp: { available: true };
    oauth: {
      available: boolean;
      providers: VerificationOAuthOption[];
    };
    passkey: {
      available: boolean;
      count: number;
    };
    recoveryCode: {
      available: boolean;
      remainingCount: number;
    };
    totp: {
      available: boolean;
    };
  };
};
