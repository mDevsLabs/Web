import type { Metadata } from "next";
import { ClasseQuizzly } from "@/components/quizzly/classe";

export const metadata: Metadata = {
  title: "Espace Classe — Quizzly",
};

export default function ClassePage() {
  return <ClasseQuizzly />;
}
