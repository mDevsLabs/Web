"use client";

import dynamic from "next/dynamic";
import { useEffect, useState } from "react";
import { useEffetsQuizzly } from "@/lib/quizzly/use-effets-quizzly";

const Confetti = dynamic(() => import("react-confetti"), { ssr: false });

export function ConfettisBonneReponse({ actif }: { actif: boolean }) {
  const effetsActifs = useEffetsQuizzly();
  return actif && effetsActifs ? <Celebration /> : null;
}

function Celebration() {
  const [taille, setTaille] = useState({ hauteur: 0, largeur: 0 });
  const [couleur, setCouleur] = useState("");

  useEffect(() => {
    const mesurer = () => {
      setTaille({
        hauteur: window.innerHeight,
        largeur: window.innerWidth,
      });
      setCouleur(
        getComputedStyle(document.documentElement)
          .getPropertyValue("--success")
          .trim()
      );
    };
    mesurer();
    window.addEventListener("resize", mesurer);
    return () => window.removeEventListener("resize", mesurer);
  }, []);

  if (taille.largeur === 0 || !couleur) {
    return null;
  }

  return (
    <Confetti
      colors={[couleur]}
      gravity={0.28}
      height={taille.hauteur}
      numberOfPieces={90}
      recycle={false}
      style={{ pointerEvents: "none", position: "fixed" }}
      tweenDuration={2500}
      width={taille.largeur}
    />
  );
}
