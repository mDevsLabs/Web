import type { Metadata } from "next";
import { ExamensQuizzly } from "@/components/quizzly/examens";

export const metadata: Metadata = {
  title: "Examens & Rattrapage — Quizzly",
};

export default function ExamensPage() {
  return <ExamensQuizzly />;
}
