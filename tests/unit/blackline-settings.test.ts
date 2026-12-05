import { describe, expect, it } from "vitest";
import {
  BLACKLINE_SETTINGS_MAX_BYTES,
  isValidBlacklineSettingsBody,
  normalizeBlacklineSettings,
} from "@/lib/blackline/settings";

/**
 * Les réglages du jeu Blackline sont normalisés par le serveur.
 *
 * Le contrat est celui de l'hôte : un réglage ILLISIBLE ne doit jamais
 * équivalent à une valeur fantôme. Il est ignoré, pas persisté, et il ne fait
 * jamais échouer l'enregistrement des AUTRES réglages — c'est le même
 * principe que le thème, le modèle par défaut ou le mode de création.
 */
describe("normalisation des réglages Blackline", () => {
  it("accepte les valeurs connues", () => {
    const resultat = normalizeBlacklineSettings({
      fov: 100,
      quality: "balanced",
      volume: 0.4,
      sensitivity: 1.6,
    });
    expect(resultat.fov).toBe(100);
    expect(resultat.quality).toBe("balanced");
    expect(resultat.volume).toBe(0.4);
    expect(resultat.sensitivity).toBe(1.6);
  });

  it("ignore les réglages tiers supprimés (3ème personne) et les énumérations illisibles", () => {
    const resultat = normalizeBlacklineSettings({
      cameraMode: "third",
      cameraShoulder: "left",
      cameraDistance: 3.5,
      quality: "ultra",
    });
    // Les anciennes clés de vue à la 3ème personne sont ignorées sans bloquer le reste.
    expect("cameraMode" in resultat).toBe(false);
    expect("cameraShoulder" in resultat).toBe(false);
    expect("cameraDistance" in resultat).toBe(false);
    expect(resultat.quality).toBe("ultra");
  });

  it("borne les nombres dans l'intervalle du jeu", () => {
    const resultat = normalizeBlacklineSettings({
      fov: 500,
      sensitivity: 0.01,
      volume: 12,
    });
    expect(resultat.fov).toBe(110);
    expect(resultat.sensitivity).toBe(0.2);
    expect(resultat.volume).toBe(1);
  });

  it("complète les booléens absents par leur valeur par défaut", () => {
    const resultat = normalizeBlacklineSettings({});
    expect(resultat.autoClimb).toBe(true);
    expect(resultat.batterySaver).toBe(false);
    expect(resultat.showFPS).toBe(true);
  });

  it("accepte seulement une couleur de réticule hexadécimale", () => {
    expect(normalizeBlacklineSettings({ crosshair: "#D0E693" }).crosshair).toBe(
      "#d0e693"
    );
    expect(
      normalizeBlacklineSettings({ crosshair: "rouge" }).crosshair
    ).toBeUndefined();
  });

  it("borne la longueur de l'indicatif", () => {
    expect(
      normalizeBlacklineSettings({ callsign: "  OPÉRATEUR  " }).callsign
    ).toBe("OPÉRATEUR");
    expect(
      normalizeBlacklineSettings({ callsign: "x".repeat(100) }).callsign
    ).toHaveLength(18);
  });

  it("ne garde que des tables de touches bien formées", () => {
    const resultat = normalizeBlacklineSettings({
      bindings: {
        forward: ["KeyW", "ArrowUp"],
        view: ["KeyB"],
        jump: ["Space"],
        crouch: ["KeyC", "ControlLeft"],
        melee: "KeyV",
        reload: ["KeyR", "KeyF", "KeyV", "KeyG"],
        sprint: ["KeyR2"],
      },
    });
    const bindings = resultat.bindings as Record<string, string[]>;
    expect(bindings.forward).toEqual(["KeyW", "ArrowUp"]);
    expect(bindings.jump).toEqual(["Space"]);
    expect(bindings.crouch).toEqual(["KeyC", "ControlLeft"]);
    // L'action supprimée de changement de caméra est ignorée.
    expect("view" in bindings).toBe(false);
    // Une action dont la valeur n'est pas un tableau est ignorée.
    expect("melee" in bindings).toBe(false);
    // Une touche que le jeu ne sait pas écouter est ignorée.
    expect("sprint" in bindings).toBe(false);
    // Le nombre de touches par action est borné.
    expect(bindings.reload).toHaveLength(3);
  });

  it("rejette tout ce qui n'est pas un objet", () => {
    expect(normalizeBlacklineSettings(null)).toEqual({});
    expect(normalizeBlacklineSettings(undefined)).toEqual({});
    expect(normalizeBlacklineSettings([])).toEqual({});
    expect(normalizeBlacklineSettings("réglages")).toEqual({});
    expect(normalizeBlacklineSettings(42)).toEqual({});
  });

  it("borne la taille du corps de requête", () => {
    expect(isValidBlacklineSettingsBody({ quality: "ultra" })).toBe(true);
    expect(isValidBlacklineSettingsBody([])).toBe(false);
    expect(isValidBlacklineSettingsBody("x")).toBe(false);
    // Un corps trop volumineux est refusé AVANT l'écriture : sans cela, une
    // clé de plusieurs mégaoctets finirait en base.
    const enorme = { notes: "x".repeat(BLACKLINE_SETTINGS_MAX_BYTES + 1) };
    expect(isValidBlacklineSettingsBody(enorme)).toBe(false);
  });
});
