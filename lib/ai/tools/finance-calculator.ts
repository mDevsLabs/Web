import { tool } from "ai";
import { z } from "zod";

/**
 * Outil IA déterministe de calculs financiers et commerciaux :
 * - TVA (HT ↔ TTC),
 * - marges commerciales & taux de marque,
 * - intérêts composés avec versements mensuels,
 * - tableau d'amortissement de prêt (mensualité, coût total),
 * - répartition budgétaire.
 */

function roundCents(value: number): number {
  return Math.round(value * 100) / 100;
}

export const financeCalculatorSchema = z.object({
  amount: z
    .number()
    .finite()
    .min(0)
    .max(1_000_000_000_000)
    .optional()
    .describe("Montant principal (HT/TTC, capital initial ou prix de vente)."),
  annualRatePercent: z
    .number()
    .finite()
    .min(0)
    .max(200)
    .optional()
    .describe("Taux d'intérêt annuel en % (ex. 3.5)."),
  budgetItems: z
    .array(
      z.object({
        amount: z.number().finite().min(0),
        label: z.string().trim().min(1).max(80),
      })
    )
    .max(50)
    .optional()
    .describe("Postes de dépenses pour `budget_split`."),
  costPrice: z
    .number()
    .finite()
    .min(0)
    .max(1_000_000_000_000)
    .optional()
    .describe("Prix d'achat / coût unitaire (pour `margin`)."),
  direction: z
    .enum(["ht_to_ttc", "ttc_to_ht"])
    .optional()
    .describe("Sens du calcul TVA (défaut : `ht_to_ttc`)."),
  durationMonths: z
    .number()
    .int()
    .min(1)
    .max(600)
    .optional()
    .describe("Durée du prêt en mois (pour `loan_amortization`)."),
  monthlyContribution: z
    .number()
    .finite()
    .min(0)
    .max(1_000_000_000)
    .optional()
    .describe("Versement mensuel récurrent (pour `compound_interest`)."),
  operation: z
    .enum([
      "vat",
      "margin",
      "compound_interest",
      "loan_amortization",
      "budget_split",
    ])
    .describe("Type de calcul financier à réaliser."),
  vatRatePercent: z
    .number()
    .finite()
    .min(0)
    .max(100)
    .optional()
    .describe("Taux de TVA en % (défaut : 20)."),
  years: z
    .number()
    .int()
    .min(1)
    .max(100)
    .optional()
    .describe("Horizon en années (pour `compound_interest`)."),
});

export type FinanceCalculatorInput = z.infer<typeof financeCalculatorSchema>;

export function runFinanceCalculator(input: FinanceCalculatorInput) {
  switch (input.operation) {
    case "vat": {
      if (input.amount === undefined) {
        return {
          error: "Le paramètre `amount` est requis pour le calcul TVA.",
        };
      }
      const rate = input.vatRatePercent ?? 20;
      const factor = 1 + rate / 100;
      const direction = input.direction ?? "ht_to_ttc";
      const ht =
        direction === "ht_to_ttc"
          ? roundCents(input.amount)
          : roundCents(input.amount / factor);
      const ttc =
        direction === "ht_to_ttc"
          ? roundCents(input.amount * factor)
          : roundCents(input.amount);
      const vatAmount = roundCents(ttc - ht);
      return {
        direction,
        ht,
        operation: "vat" as const,
        ttc,
        vatAmount,
        vatRatePercent: rate,
      };
    }

    case "margin": {
      if (input.costPrice === undefined || input.amount === undefined) {
        return {
          error:
            "Les paramètres `costPrice` (coût) et `amount` (prix de vente) sont requis.",
        };
      }
      const sellingPrice = roundCents(input.amount);
      const costPrice = roundCents(input.costPrice);
      const grossMargin = roundCents(sellingPrice - costPrice);
      const marginRatePercent =
        sellingPrice > 0 ? roundCents((grossMargin / sellingPrice) * 100) : 0;
      const markupRatePercent =
        costPrice > 0 ? roundCents((grossMargin / costPrice) * 100) : 0;
      const multiplier =
        costPrice > 0
          ? Math.round((sellingPrice / costPrice) * 1000) / 1000
          : 0;
      return {
        costPrice,
        grossMargin,
        marginRatePercent,
        markupRatePercent,
        multiplier,
        operation: "margin" as const,
        sellingPrice,
      };
    }

    case "compound_interest": {
      if (
        input.amount === undefined ||
        input.annualRatePercent === undefined ||
        input.years === undefined
      ) {
        return {
          error:
            "Les paramètres `amount`, `annualRatePercent` et `years` sont requis.",
        };
      }
      const monthlyRate = input.annualRatePercent / 100 / 12;
      const monthly = input.monthlyContribution ?? 0;
      let balance = input.amount;
      let totalInvested = input.amount;
      const yearlyBreakdown: Array<{
        balance: number;
        interestEarned: number;
        totalInvested: number;
        year: number;
      }> = [];

      for (let year = 1; year <= input.years; year += 1) {
        for (let m = 0; m < 12; m += 1) {
          balance = balance * (1 + monthlyRate) + monthly;
          totalInvested += monthly;
        }
        yearlyBreakdown.push({
          balance: roundCents(balance),
          interestEarned: roundCents(balance - totalInvested),
          totalInvested: roundCents(totalInvested),
          year,
        });
      }

      return {
        annualRatePercent: input.annualRatePercent,
        finalBalance: roundCents(balance),
        initialPrincipal: roundCents(input.amount),
        monthlyContribution: roundCents(monthly),
        operation: "compound_interest" as const,
        totalInterestEarned: roundCents(balance - totalInvested),
        totalInvested: roundCents(totalInvested),
        yearlyBreakdown: yearlyBreakdown.slice(0, 50),
        years: input.years,
      };
    }

    case "loan_amortization": {
      if (
        input.amount === undefined ||
        input.annualRatePercent === undefined ||
        input.durationMonths === undefined
      ) {
        return {
          error:
            "Les paramètres `amount`, `annualRatePercent` et `durationMonths` sont requis.",
        };
      }
      const principal = input.amount;
      const n = input.durationMonths;
      const r = input.annualRatePercent / 100 / 12;
      const monthlyPayment =
        r === 0
          ? principal / n
          : (principal * (r * (1 + r) ** n)) / ((1 + r) ** n - 1);

      let remaining = principal;
      let totalInterest = 0;
      const firstRows: Array<{
        interest: number;
        month: number;
        payment: number;
        principalPaid: number;
        remainingBalance: number;
      }> = [];

      for (let month = 1; month <= n; month += 1) {
        const interest = remaining * r;
        const principalPaid = Math.min(remaining, monthlyPayment - interest);
        remaining = Math.max(0, remaining - principalPaid);
        totalInterest += interest;
        if (month <= 12 || month === n) {
          firstRows.push({
            interest: roundCents(interest),
            month,
            payment: roundCents(interest + principalPaid),
            principalPaid: roundCents(principalPaid),
            remainingBalance: roundCents(remaining),
          });
        }
      }

      return {
        annualRatePercent: input.annualRatePercent,
        durationMonths: n,
        monthlyPayment: roundCents(monthlyPayment),
        operation: "loan_amortization" as const,
        principal: roundCents(principal),
        schedulePreview: firstRows,
        totalCost: roundCents(principal + totalInterest),
        totalInterest: roundCents(totalInterest),
      };
    }

    case "budget_split": {
      const income = input.amount ?? 0;
      const items = input.budgetItems ?? [];
      if (items.length === 0) {
        return { error: "Fournissez au moins un poste dans `budgetItems`." };
      }
      const totalExpenses = roundCents(
        items.reduce((acc, item) => acc + item.amount, 0)
      );
      const denominator = income > 0 ? income : totalExpenses || 1;
      return {
        income: roundCents(income),
        items: items.map((item) => ({
          amount: roundCents(item.amount),
          label: item.label,
          percent: roundCents((item.amount / denominator) * 100),
        })),
        operation: "budget_split" as const,
        remaining: income > 0 ? roundCents(income - totalExpenses) : null,
        totalExpenses,
      };
    }
  }
}

export const financeCalculator = tool({
  description:
    "Calculatrice financière déterministe : TVA (HT ↔ TTC), marges et taux de marque, intérêts composés avec épargne mensuelle, amortissement de prêt et répartition budgétaire.",
  execute: async (input) => runFinanceCalculator(input),
  inputSchema: financeCalculatorSchema,
});
