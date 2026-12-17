import type { Metadata } from "next";
import { AmisQuizzly } from "@/components/quizzly/amis";

export const metadata: Metadata = {
  title: "Amis & Défis — Quizzly",
};

export default function AmisPage() {
  return <AmisQuizzly />;
}
