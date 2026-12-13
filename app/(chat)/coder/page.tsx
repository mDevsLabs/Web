import { readFile } from "node:fs/promises";
import path from "node:path";
import type { Metadata } from "next";
import { CoderExperienceView } from "@/components/coder/coder-experience-view";

export const metadata: Metadata = {
  description:
    "mAI Code et mAI CLI : agent de code autonome et terminal unifiés sur votre compte mAI unique (OTP/2FA) et votre quota hebdomadaire.",
  title: "mAI Code & CLI | mAI",
};

async function readCodeVersion(): Promise<string> {
  try {
    const raw = await readFile(
      path.join(process.cwd(), "apps/code/package.json"),
      "utf8"
    );
    const parsed = JSON.parse(raw) as { version?: unknown };
    return typeof parsed.version === "string" && parsed.version.trim()
      ? parsed.version.trim()
      : "0.0.0";
  } catch {
    return "0.0.0";
  }
}

export default async function CoderPage() {
  const codeVersion = await readCodeVersion();
  return <CoderExperienceView codeVersion={codeVersion} />;
}
