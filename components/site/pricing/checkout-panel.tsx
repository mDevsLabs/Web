"use client";

import {
  ArrowLeftIcon as ArrowLeft,
  ArrowRightIcon as ArrowRight,
  Building2Icon as Building2,
  CheckIcon as Check,
  CheckCircle2Icon as CheckCircle2,
  CreditCardIcon as CreditCard,
  KeyRoundIcon as KeyRound,
  LockIcon as Lock,
  MailIcon as Mail,
  MapPinIcon as MapPin,
  PhoneIcon as Phone,
  ShieldCheckIcon as ShieldCheck,
  UserIcon as User,
} from "@mdevs/icons";
import { Alert } from "@mdevs/ui/primitives/alert";
import { Badge } from "@mdevs/ui/primitives/badge";
import { Button } from "@mdevs/ui/primitives/button";
import { Input } from "@mdevs/ui/primitives/input";
import { Select } from "@mdevs/ui/primitives/select";
import { type FormEvent, useEffect, useState } from "react";
import { HostLink } from "@/components/site/router";
import { getBillingProfile } from "@/lib/site/mai-api";
import {
  BILLING_COUNTRIES,
  type BillingCurrency,
  type BillingProfileInput,
  billingProfileSchema,
  formatTierBillingLabel,
  PAYMENT_METHOD_OPTIONS,
  type PaidPlanSlug,
  PLAN_PRICING_SPECS,
} from "@/lib/site/pricing-checkout";

interface CheckoutPanelProps {
  currentTier: string;
  defaultEmail?: string;
  defaultName?: string;
  defaultPhone?: string;
  isAuthenticated: boolean;
  loginHref: string;
  onSelectPlan: (planId: PaidPlanSlug) => void;
  onSubmitCheckout: (payload: {
    billing: BillingProfileInput;
    code: string;
    paymentMethod: "code";
  }) => Promise<void>;
  selectedPlan: PaidPlanSlug;
  submitting: boolean;
}

const PAID_PLAN_ORDER: readonly PaidPlanSlug[] = ["plus", "pro", "max"];

const COUNTRY_OPTIONS = BILLING_COUNTRIES.map((country) => ({
  label: country,
  value: country,
}));

const CHECKOUT_STEPS = [
  { id: 1, label: "Forfait", shortLabel: "Forfait" },
  { id: 2, label: "Coordonnées", shortLabel: "Contacts" },
  { id: 3, label: "Adresse", shortLabel: "Adresse" },
  { id: 4, label: "Paiement", shortLabel: "Paiement" },
] as const;

type CheckoutStepId = (typeof CHECKOUT_STEPS)[number]["id"];

const contactStepSchema = billingProfileSchema.pick({
  company: true,
  contactEmail: true,
  fullName: true,
  phone: true,
  taxId: true,
});

const addressStepSchema = billingProfileSchema.pick({
  addressLine1: true,
  addressLine2: true,
  city: true,
  country: true,
  postalCode: true,
});

export function PricingCheckoutPanel({
  currentTier,
  defaultEmail = "",
  defaultName = "",
  defaultPhone = "",
  isAuthenticated,
  loginHref,
  onSelectPlan,
  onSubmitCheckout,
  selectedPlan,
  submitting,
}: CheckoutPanelProps) {
  const [step, setStep] = useState<CheckoutStepId>(1);
  const [maxReachedStep, setMaxReachedStep] = useState<CheckoutStepId>(1);
  const [currency, setCurrency] = useState<BillingCurrency>("EUR");
  const [fullName, setFullName] = useState(defaultName);
  const [contactEmail, setContactEmail] = useState(defaultEmail);
  const [phone, setPhone] = useState(defaultPhone);
  const [company, setCompany] = useState("");
  const [taxId, setTaxId] = useState("");
  const [addressLine1, setAddressLine1] = useState("");
  const [addressLine2, setAddressLine2] = useState("");
  const [postalCode, setPostalCode] = useState("");
  const [city, setCity] = useState("");
  const [country, setCountry] = useState("France");
  const [accessCode, setAccessCode] = useState("");
  const [formError, setFormError] = useState("");
  const [successMessage, setSuccessMessage] = useState("");
  const [prefilledFromDb, setPrefilledFromDb] = useState(false);

  // Pré-remplissage depuis le compte authentifié et la table `subscription_billing_profiles`
  useEffect(() => {
    setContactEmail((prev) => prev || defaultEmail);
    setFullName((prev) => prev || defaultName);
    setPhone((prev) => prev || defaultPhone);
  }, [defaultEmail, defaultName, defaultPhone]);

  useEffect(() => {
    if (!isAuthenticated) return;
    let cancelled = false;
    getBillingProfile()
      .then((res) => {
        if (cancelled || !res.billingProfile) return;
        const p = res.billingProfile;
        setFullName((prev) => prev || p.fullName || defaultName);
        setContactEmail((prev) => prev || p.contactEmail || defaultEmail);
        setPhone((prev) => prev || p.phone || defaultPhone);
        setCompany((prev) => prev || p.company || "");
        setTaxId((prev) => prev || p.taxId || "");
        setAddressLine1((prev) => prev || p.addressLine1 || "");
        setAddressLine2((prev) => prev || p.addressLine2 || "");
        setPostalCode((prev) => prev || p.postalCode || "");
        setCity((prev) => prev || p.city || "");
        if (p.country) setCountry(p.country);
        if (p.currency === "EUR" || p.currency === "USD") {
          setCurrency(p.currency);
        }
        setPrefilledFromDb(true);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [defaultEmail, defaultName, defaultPhone, isAuthenticated]);

  const selectedSpec = PLAN_PRICING_SPECS[selectedPlan];
  const priceMain =
    currency === "USD" ? selectedSpec.usdLabel : selectedSpec.eurLabel;
  const priceAlt =
    currency === "USD" ? selectedSpec.eurLabel : selectedSpec.usdLabel;

  const validateCurrentStep = (current: CheckoutStepId): boolean => {
    setFormError("");
    if (current === 2) {
      const parsed = contactStepSchema.safeParse({
        company,
        contactEmail,
        fullName,
        phone,
        taxId,
      });
      if (!parsed.success) {
        setFormError(
          parsed.error.issues[0]?.message ||
            "Vérifiez vos coordonnées de facturation."
        );
        return false;
      }
    } else if (current === 3) {
      const parsed = addressStepSchema.safeParse({
        addressLine1,
        addressLine2,
        city,
        country,
        postalCode,
      });
      if (!parsed.success) {
        setFormError(
          parsed.error.issues[0]?.message ||
            "Vérifiez votre adresse de facturation."
        );
        return false;
      }
    }
    return true;
  };

  const goToStep = (target: CheckoutStepId) => {
    setFormError("");
    if (target < step) {
      setStep(target);
      return;
    }
    if (target === step) return;
    // Valider séquentiellement chaque étape franchie vers l'avant
    for (let s = step; s < target; s += 1) {
      if (!validateCurrentStep(s as CheckoutStepId)) {
        setStep(s as CheckoutStepId);
        return;
      }
    }
    setStep(target);
    setMaxReachedStep((prev) => (target > prev ? target : prev));
  };

  const handleNextStep = () => {
    if (step >= 4) return;
    if (!validateCurrentStep(step)) return;
    const next = (step + 1) as CheckoutStepId;
    setStep(next);
    setMaxReachedStep((prev) => (next > prev ? next : prev));
  };

  const handlePreviousStep = () => {
    if (step <= 1) return;
    setFormError("");
    setStep((step - 1) as CheckoutStepId);
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (step < 4) {
      handleNextStep();
      return;
    }

    setFormError("");
    setSuccessMessage("");

    if (!isAuthenticated) {
      setFormError("Connectez-vous à votre compte mAI avant de finaliser.");
      return;
    }

    const parsed = billingProfileSchema.safeParse({
      addressLine1,
      addressLine2,
      city,
      company,
      contactEmail,
      country,
      currency,
      fullName,
      phone,
      postalCode,
      taxId,
    });

    if (!parsed.success) {
      const firstPath = String(parsed.error.issues[0]?.path?.[0] ?? "");
      if (
        ["fullName", "contactEmail", "phone", "company", "taxId"].includes(
          firstPath
        )
      ) {
        setStep(2);
      } else if (
        [
          "addressLine1",
          "addressLine2",
          "postalCode",
          "city",
          "country",
        ].includes(firstPath)
      ) {
        setStep(3);
      }
      setFormError(
        parsed.error.issues[0]?.message ||
          "Vérifiez vos coordonnées et votre adresse de facturation."
      );
      return;
    }

    const cleanCode = accessCode.trim().toUpperCase();
    if (!cleanCode) {
      setFormError("Saisissez votre code d'activation pour finaliser.");
      return;
    }

    try {
      await onSubmitCheckout({
        billing: parsed.data,
        code: cleanCode,
        paymentMethod: "code",
      });
      setAccessCode("");
      setSuccessMessage(
        `Commande confirmée ! Vos coordonnées ont été enregistrées et un e-mail récapitulatif vient d'être envoyé à ${parsed.data.contactEmail}.`
      );
    } catch (err) {
      setFormError(
        err instanceof Error
          ? err.message
          : "Impossible de valider ce code pour le moment."
      );
    }
  };

  return (
    <section
      aria-labelledby="checkout-payment-heading"
      className="scroll-mt-24 rounded-3xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 p-6 md:p-8 shadow-xs"
      id="checkout-payment"
    >
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-6 border-b border-zinc-200 dark:border-zinc-800">
        <div className="space-y-1">
          <h1
            className="text-2xl sm:text-3xl font-black tracking-tight text-zinc-950 dark:text-white"
            id="checkout-payment-heading"
          >
            Finaliser votre abonnement {selectedSpec.name}
          </h1>
          <p className="text-sm text-zinc-600 dark:text-zinc-400">
            Étape {step} sur {CHECKOUT_STEPS.length} —{" "}
            {CHECKOUT_STEPS[step - 1].label}
          </p>
        </div>

        {/* Sélecteur de devise EUR / USD */}
        <fieldset
          aria-label="Devise d'affichage"
          className="m-0 inline-flex min-w-0 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-100 dark:bg-zinc-900 p-1 self-start md:self-auto"
        >
          {(["EUR", "USD"] as const).map((cur) => (
            <button
              className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                currency === cur
                  ? "bg-zinc-950 text-white dark:bg-white dark:text-zinc-950 shadow-xs"
                  : "text-zinc-600 dark:text-zinc-400 hover:text-zinc-950 dark:hover:text-white"
              }`}
              key={cur}
              onClick={() => setCurrency(cur)}
              type="button"
            >
              {cur === "EUR" ? "EUR (€)" : "USD ($)"}
            </button>
          ))}
        </fieldset>
      </div>

      {/* Barre de progression en 4 étapes */}
      <nav aria-label="Étapes de paiement" className="mt-6">
        <ol className="grid grid-cols-2 sm:grid-cols-4 gap-2">
          {CHECKOUT_STEPS.map((item) => {
            const isActive = step === item.id;
            const isCompleted = step > item.id;
            const canJump = item.id <= maxReachedStep || item.id < step;

            return (
              <li key={item.id}>
                <button
                  aria-current={isActive ? "step" : undefined}
                  className={`flex w-full items-center gap-2.5 rounded-2xl border px-3.5 py-2.5 text-left text-xs font-semibold transition-colors ${
                    isActive
                      ? "border-zinc-950 bg-zinc-950 text-white dark:border-white dark:bg-white dark:text-zinc-950"
                      : isCompleted
                        ? "border-zinc-300 bg-zinc-100 text-zinc-900 hover:border-zinc-400 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
                        : "border-zinc-200 bg-zinc-50/70 text-zinc-500 dark:border-zinc-800 dark:bg-zinc-900/40 dark:text-zinc-400"
                  } ${canJump ? "cursor-pointer" : "cursor-default"}`}
                  disabled={!canJump && !isActive}
                  onClick={() => {
                    if (canJump) goToStep(item.id);
                  }}
                  type="button"
                >
                  <span
                    className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[11px] font-bold ${
                      isActive
                        ? "bg-white/20 text-white dark:bg-zinc-950/15 dark:text-zinc-950"
                        : isCompleted
                          ? "bg-zinc-950 text-white dark:bg-white dark:text-zinc-950"
                          : "bg-zinc-200 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300"
                    }`}
                  >
                    {isCompleted ? (
                      <Check aria-hidden="true" className="h-3.5 w-3.5" />
                    ) : (
                      item.id
                    )}
                  </span>
                  <span className="truncate">{item.label}</span>
                </button>
              </li>
            );
          })}
        </ol>
      </nav>

      <form
        className="mt-6 grid grid-cols-1 lg:grid-cols-12 gap-8"
        noValidate
        onSubmit={handleSubmit}
      >
        {/* Colonne gauche : Étape active */}
        <div className="lg:col-span-7 space-y-6">
          {/* Étape 1 : Choix du forfait */}
          {step === 1 && (
            <div className="rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/50 dark:bg-zinc-900/30 p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-xs font-bold uppercase tracking-wider text-zinc-800 dark:text-zinc-200">
                  1. Choisissez votre forfait
                </h2>
                {prefilledFromDb && (
                  <span className="text-[11px] text-zinc-500">
                    Coordonnées pré-remplies depuis votre profil
                  </span>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                {PAID_PLAN_ORDER.map((planId) => {
                  const spec = PLAN_PRICING_SPECS[planId];
                  const isSelected = selectedPlan === planId;
                  const amount =
                    currency === "USD" ? spec.usdLabel : spec.eurLabel;
                  const altAmount =
                    currency === "USD" ? spec.eurLabel : spec.usdLabel;
                  return (
                    <button
                      className={`text-left p-4 rounded-2xl border transition-all cursor-pointer ${
                        isSelected
                          ? "border-zinc-950 dark:border-white bg-zinc-950 text-white dark:bg-white dark:text-zinc-950 shadow-xs"
                          : "border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 text-zinc-900 dark:text-zinc-100 hover:border-zinc-400"
                      }`}
                      key={planId}
                      onClick={() => onSelectPlan(planId)}
                      type="button"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-sm font-black">{spec.name}</span>
                        {currentTier.toLowerCase() === planId && (
                          <span
                            className={`text-[10px] font-bold px-1.5 py-0.5 rounded-full ${
                              isSelected
                                ? "bg-white/20 text-white dark:bg-zinc-900/20 dark:text-zinc-950"
                                : "bg-zinc-200 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-300"
                            }`}
                          >
                            Actuel
                          </span>
                        )}
                      </div>
                      <div className="mt-1.5 text-lg font-black">
                        {amount}{" "}
                        <span className="text-[11px] font-medium opacity-75">
                          / mois
                        </span>
                      </div>
                      <div className="text-[11px] opacity-70">
                        ou {altAmount} / mois
                      </div>
                    </button>
                  );
                })}
              </div>

              <p className="text-xs text-zinc-600 dark:text-zinc-400">
                Vous pourrez modifier le forfait à tout moment avant la
                validation finale.
              </p>
            </div>
          )}

          {/* Étape 2 : Coordonnées de facturation */}
          {step === 2 && (
            <div className="rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/50 dark:bg-zinc-900/30 p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-xs font-bold uppercase tracking-wider text-zinc-800 dark:text-zinc-200 flex items-center gap-2">
                  <User className="w-4 h-4" />
                  2. Nom et contacts de facturation
                </h2>
                {prefilledFromDb && (
                  <span className="text-[11px] text-zinc-500">
                    Pré-rempli depuis votre profil
                  </span>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="sm:col-span-2">
                  <label
                    className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1.5"
                    htmlFor="billing-full-name"
                  >
                    Nom complet / Titulaire *
                  </label>
                  <Input
                    autoComplete="name"
                    disabled={submitting}
                    id="billing-full-name"
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="Prénom Nom"
                    required
                    value={fullName}
                  />
                </div>

                <div>
                  <label
                    className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1.5 flex items-center gap-1.5"
                    htmlFor="billing-contact-email"
                  >
                    <Mail className="w-3.5 h-3.5 text-zinc-500" />
                    E-mail de facturation *
                  </label>
                  <Input
                    autoComplete="email"
                    disabled={submitting}
                    id="billing-contact-email"
                    onChange={(e) => setContactEmail(e.target.value)}
                    placeholder="vous@exemple.com"
                    required
                    type="email"
                    value={contactEmail}
                  />
                </div>

                <div>
                  <label
                    className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1.5 flex items-center gap-1.5"
                    htmlFor="billing-phone"
                  >
                    <Phone className="w-3.5 h-3.5 text-zinc-500" />
                    Téléphone de contact *
                  </label>
                  <Input
                    autoComplete="tel"
                    disabled={submitting}
                    id="billing-phone"
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="+33 6 12 34 56 78"
                    required
                    type="tel"
                    value={phone}
                  />
                </div>

                <div>
                  <label
                    className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1.5 flex items-center gap-1.5"
                    htmlFor="billing-company"
                  >
                    <Building2 className="w-3.5 h-3.5 text-zinc-500" />
                    Entreprise / Organisation (optionnel)
                  </label>
                  <Input
                    autoComplete="organization"
                    disabled={submitting}
                    id="billing-company"
                    onChange={(e) => setCompany(e.target.value)}
                    placeholder="mDevsLabs SAS"
                    value={company}
                  />
                </div>

                <div>
                  <label
                    className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1.5"
                    htmlFor="billing-tax-id"
                  >
                    N° TVA / SIRET (optionnel)
                  </label>
                  <Input
                    disabled={submitting}
                    id="billing-tax-id"
                    onChange={(e) => setTaxId(e.target.value)}
                    placeholder="FR00 123456789"
                    value={taxId}
                  />
                </div>
              </div>
            </div>
          )}

          {/* Étape 3 : Adresse de facturation */}
          {step === 3 && (
            <div className="rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/50 dark:bg-zinc-900/30 p-5 space-y-4">
              <h2 className="text-xs font-bold uppercase tracking-wider text-zinc-800 dark:text-zinc-200 flex items-center gap-2">
                <MapPin className="w-4 h-4" />
                3. Adresse de facturation
              </h2>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="sm:col-span-2">
                  <label
                    className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1.5"
                    htmlFor="billing-address-1"
                  >
                    Adresse (numéro et voie) *
                  </label>
                  <Input
                    autoComplete="address-line1"
                    disabled={submitting}
                    id="billing-address-1"
                    onChange={(e) => setAddressLine1(e.target.value)}
                    placeholder="12 rue de la République"
                    required
                    value={addressLine1}
                  />
                </div>

                <div className="sm:col-span-2">
                  <label
                    className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1.5"
                    htmlFor="billing-address-2"
                  >
                    Complément d&apos;adresse (optionnel)
                  </label>
                  <Input
                    autoComplete="address-line2"
                    disabled={submitting}
                    id="billing-address-2"
                    onChange={(e) => setAddressLine2(e.target.value)}
                    placeholder="Bâtiment B, Appartement 4"
                    value={addressLine2}
                  />
                </div>

                <div>
                  <label
                    className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1.5"
                    htmlFor="billing-postal-code"
                  >
                    Code postal *
                  </label>
                  <Input
                    autoComplete="postal-code"
                    disabled={submitting}
                    id="billing-postal-code"
                    onChange={(e) => setPostalCode(e.target.value)}
                    placeholder="75001"
                    required
                    value={postalCode}
                  />
                </div>

                <div>
                  <label
                    className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1.5"
                    htmlFor="billing-city"
                  >
                    Ville *
                  </label>
                  <Input
                    autoComplete="address-level2"
                    disabled={submitting}
                    id="billing-city"
                    onChange={(e) => setCity(e.target.value)}
                    placeholder="Paris"
                    required
                    value={city}
                  />
                </div>

                <div className="sm:col-span-2">
                  <label
                    className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1.5"
                    htmlFor="billing-country"
                  >
                    Pays ou région *
                  </label>
                  <Select
                    disabled={submitting}
                    id="billing-country"
                    onChange={(e) => setCountry(e.target.value)}
                    options={COUNTRY_OPTIONS}
                    value={country}
                  />
                </div>
              </div>
            </div>
          )}

          {/* Étape 4 : Vérification et paiement par code */}
          {step === 4 && (
            <div className="space-y-4">
              <div className="rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/50 dark:bg-zinc-900/30 p-5 space-y-3 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold uppercase tracking-wider text-zinc-800 dark:text-zinc-200">
                    Vérification des coordonnées
                  </span>
                  <div className="flex items-center gap-3">
                    <button
                      className="font-semibold text-zinc-700 dark:text-zinc-300 underline underline-offset-2 hover:text-zinc-950 dark:hover:text-white"
                      onClick={() => setStep(2)}
                      type="button"
                    >
                      Modifier contacts
                    </button>
                    <button
                      className="font-semibold text-zinc-700 dark:text-zinc-300 underline underline-offset-2 hover:text-zinc-950 dark:hover:text-white"
                      onClick={() => setStep(3)}
                      type="button"
                    >
                      Modifier adresse
                    </button>
                  </div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1 text-zinc-700 dark:text-zinc-300">
                  <div>
                    <p className="font-semibold text-zinc-950 dark:text-white">
                      {fullName.trim()}
                    </p>
                    <p>{contactEmail.trim()}</p>
                    <p>{phone.trim()}</p>
                    {company.trim() && <p>{company.trim()}</p>}
                  </div>
                  <div>
                    <p>{addressLine1.trim()}</p>
                    {addressLine2.trim() && <p>{addressLine2.trim()}</p>}
                    <p>
                      {postalCode.trim()} {city.trim()}
                    </p>
                    <p>{country}</p>
                  </div>
                </div>
              </div>

              <div className="rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/50 dark:bg-zinc-900/30 p-5 space-y-4">
                <h2 className="text-xs font-bold uppercase tracking-wider text-zinc-800 dark:text-zinc-200 flex items-center gap-2">
                  <CreditCard className="w-4 h-4" />
                  4. Moyen de paiement
                </h2>

                {PAYMENT_METHOD_OPTIONS.map((option) => (
                  <div
                    className="rounded-2xl border-2 border-zinc-950 dark:border-white bg-white dark:bg-zinc-950 p-4 space-y-3.5"
                    key={option.id}
                  >
                    <label className="flex items-start gap-3 cursor-pointer">
                      <input
                        checked
                        className="mt-1 h-4 w-4 accent-zinc-950 dark:accent-white"
                        name="paymentMethod"
                        readOnly
                        type="radio"
                        value={option.id}
                      />
                      <div className="flex-1 space-y-1">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-sm font-black text-zinc-950 dark:text-white flex items-center gap-2">
                            <KeyRound className="w-4 h-4" />
                            {option.label}
                          </span>
                          <Badge tone="neutral">Sélectionné</Badge>
                        </div>
                        <p className="text-xs text-zinc-600 dark:text-zinc-400">
                          {option.description}
                        </p>
                      </div>
                    </label>

                    <div className="pt-1">
                      <label
                        className="block text-xs font-bold uppercase tracking-wider text-zinc-700 dark:text-zinc-300 mb-1.5"
                        htmlFor="checkout-payment-code"
                      >
                        Code d&apos;activation *
                      </label>
                      <Input
                        autoComplete="off"
                        className="font-mono uppercase tracking-wider"
                        disabled={submitting}
                        id="checkout-payment-code"
                        onChange={(e) =>
                          setAccessCode(e.target.value.toUpperCase())
                        }
                        placeholder="MAI-XXXX-XXXX"
                        value={accessCode}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {formError && (
            <Alert live tone="danger">
              {formError}
            </Alert>
          )}

          {successMessage && (
            <Alert live tone="success">
              <span className="flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>{successMessage}</span>
              </span>
            </Alert>
          )}

          {/* Boutons de navigation entre étapes */}
          <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
            {step > 1 ? (
              <Button
                disabled={submitting}
                onClick={handlePreviousStep}
                size="md"
                type="button"
                variant="outline"
              >
                <ArrowLeft className="w-4 h-4" />
                Étape précédente
              </Button>
            ) : (
              <span />
            )}

            {step < 4 ? (
              <Button
                onClick={handleNextStep}
                size="lg"
                type="button"
                variant="solid"
              >
                Continuer
                <ArrowRight className="w-4 h-4" />
              </Button>
            ) : isAuthenticated ? (
              <Button
                className="font-black"
                loading={submitting}
                size="lg"
                type="submit"
                variant="solid"
              >
                <ShieldCheck className="w-4 h-4" />
                {submitting
                  ? "Activation et enregistrement…"
                  : `Activer mAI ${selectedSpec.name} avec ce code`}
              </Button>
            ) : (
              <HostLink
                className="inline-flex items-center justify-center gap-2 rounded-xl bg-zinc-950 text-white dark:bg-white dark:text-zinc-950 px-5 py-3 text-sm font-black transition-opacity hover:opacity-90"
                href={loginHref}
              >
                <Lock className="w-4 h-4" />
                Se connecter pour finaliser le paiement
              </HostLink>
            )}
          </div>
        </div>

        {/* Colonne droite : Récapitulatif de commande */}
        <aside className="lg:col-span-5">
          <div className="lg:sticky lg:top-24 rounded-3xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 p-6 space-y-5">
            <div className="flex items-center justify-between pb-4 border-b border-zinc-200 dark:border-zinc-800">
              <div>
                <p className="text-xs font-bold uppercase tracking-wider text-zinc-500">
                  Récapitulatif
                </p>
                <h3 className="text-lg font-black text-zinc-950 dark:text-white">
                  Abonnement mAI {selectedSpec.name}
                </h3>
              </div>
              <Badge tone="neutral">Mensuel</Badge>
            </div>

            <div className="space-y-3 text-sm">
              <div className="flex items-baseline justify-between gap-2">
                <span className="text-zinc-600 dark:text-zinc-400">
                  Tarif mensuel
                </span>
                <div className="text-right">
                  <span className="text-xl font-black text-zinc-950 dark:text-white">
                    {priceMain}
                  </span>{" "}
                  <span className="text-xs text-zinc-500">
                    {selectedSpec.periodLabel}
                  </span>
                  <div className="text-xs text-zinc-500">
                    Équivalent : {priceAlt} {selectedSpec.periodLabel}
                  </div>
                </div>
              </div>

              <div className="flex items-center justify-between text-xs text-zinc-600 dark:text-zinc-400">
                <span>Période</span>
                <span className="font-semibold text-zinc-900 dark:text-zinc-100">
                  Mensuelle (sans engagement)
                </span>
              </div>

              <div className="flex items-center justify-between text-xs text-zinc-600 dark:text-zinc-400">
                <span>Moyen de paiement</span>
                <span className="font-semibold text-zinc-900 dark:text-zinc-100">
                  Code d&apos;activation
                </span>
              </div>

              <div className="flex items-start justify-between gap-3 text-xs text-zinc-600 dark:text-zinc-400 pt-2 border-t border-zinc-200 dark:border-zinc-800">
                <span>Facturé à</span>
                <div className="text-right text-zinc-900 dark:text-zinc-100 font-medium">
                  <div>{fullName.trim() || "—"}</div>
                  <div className="text-zinc-500">
                    {addressLine1.trim()
                      ? `${addressLine1.trim()}, ${postalCode.trim()} ${city.trim()} (${country})`
                      : "Adresse à compléter"}
                  </div>
                </div>
              </div>
            </div>

            <div className="rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 p-4 space-y-1.5">
              <div className="flex items-baseline justify-between">
                <span className="text-xs font-bold uppercase tracking-wider text-zinc-500">
                  Total du forfait
                </span>
                <span className="text-lg font-black text-zinc-950 dark:text-white">
                  {priceMain} / mois
                </span>
              </div>
              <p className="text-[11px] text-zinc-500">
                Règlement immédiat via votre code («{" "}
                {formatTierBillingLabel(selectedSpec.name, currency)} »). Aucun
                prélèvement bancaire.
              </p>
            </div>

            <p className="text-[11px] text-zinc-500 leading-relaxed flex items-center gap-1.5">
              <Lock className="w-3.5 h-3.5 shrink-0" />
              <span>
                Vos informations sont enregistrées dans votre espace facturation
                et confirmées par e-mail.
              </span>
            </p>
          </div>
        </aside>
      </form>
    </section>
  );
}
