-- Migration 0127 : profils de facturation et traçabilité du paiement par code.
-- Idempotente : sûre à rejouer sur une base déjà migrée.

--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "subscription_billing_profiles" (
  "id" serial PRIMARY KEY NOT NULL,
  "user_id" text NOT NULL UNIQUE,
  "full_name" text NOT NULL,
  "contact_email" text NOT NULL,
  "phone" text,
  "company" text,
  "tax_id" text,
  "address_line_1" text NOT NULL,
  "address_line_2" text,
  "postal_code" text NOT NULL,
  "city" text NOT NULL,
  "country" text DEFAULT 'France' NOT NULL,
  "currency" text DEFAULT 'EUR' NOT NULL,
  "payment_method" text DEFAULT 'code' NOT NULL,
  "last_plan" text,
  "last_price_label" text,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
