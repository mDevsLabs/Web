// Couverture des décisions de sécurité de connexion partagées par les deux
// runtimes : politique OTP administrateur, validation d'IP, géolocalisation
// sûre et décision d'alerte « nouvelle connexion ».
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  classifyClientIp,
  isPrivateOrLoopbackIp,
  lookupIpLocation,
  resolveConnectionLocation,
  shouldAlertNewLogin,
} from "@/auth-login-security";
import {
  readRequireLoginVerification,
  shouldRequireLoginVerification,
} from "@/auth-login-verification-policy";

describe("politique require_login_verification", () => {
  it("exige le code pour true", () => {
    expect(shouldRequireLoginVerification(true)).toBe(true);
    expect(
      shouldRequireLoginVerification({ require_login_verification: true })
    ).toBe(true);
  });

  it("autorise la connexion directe seulement pour false explicite", () => {
    expect(shouldRequireLoginVerification(false)).toBe(false);
    expect(
      shouldRequireLoginVerification({ require_login_verification: false })
    ).toBe(false);
    expect(shouldRequireLoginVerification("false")).toBe(false);
  });

  it("retombe sur le défaut sûr pour NULL, absence et valeur illisible", () => {
    expect(shouldRequireLoginVerification(null)).toBe(true);
    expect(shouldRequireLoginVerification(undefined)).toBe(true);
    expect(shouldRequireLoginVerification({})).toBe(true);
    expect(
      shouldRequireLoginVerification({ require_login_verification: null })
    ).toBe(true);
    expect(shouldRequireLoginVerification("peut-être")).toBe(true);
    expect(shouldRequireLoginVerification(0)).toBe(false);
    expect(readRequireLoginVerification(null)).toBeNull();
  });
});

describe("validation de l'IP cliente", () => {
  it("rejette une valeur d'en-tête malveillante", () => {
    expect(classifyClientIp("1.2.3.4/../../admin").ip).toBe("Inconnue");
    expect(classifyClientIp("1.2.3.4?x=1").ip).toBe("Inconnue");
    expect(classifyClientIp("999.1.1.1").ip).toBe("Inconnue");
    expect(classifyClientIp("").ip).toBe("Inconnue");
  });

  it("stocke Local pour loopback et plages privées, sans 8.8.8.8", () => {
    expect(classifyClientIp("127.0.0.1")).toEqual({
      geolocatable: false,
      ip: "Local",
    });
    expect(classifyClientIp("::1").ip).toBe("Local");
    expect(classifyClientIp("10.1.2.3").ip).toBe("Local");
    expect(classifyClientIp("192.168.1.10").ip).toBe("Local");
    expect(classifyClientIp("172.16.4.4").ip).toBe("Local");
    // Aucune substitution silencieuse par une adresse publique.
    expect(classifyClientIp("127.0.0.1").ip).not.toBe("8.8.8.8");
  });

  it("accepte une IP publique valide et retire le port", () => {
    expect(classifyClientIp("198.51.100.4")).toEqual({
      geolocatable: true,
      ip: "198.51.100.4",
    });
    expect(classifyClientIp("198.51.100.4:8080").ip).toBe("198.51.100.4");
    expect(isPrivateOrLoopbackIp("198.51.100.4")).toBe(false);
  });
});

describe("géolocalisation sûre", () => {
  const fetchMock = vi.fn();

  beforeEach(() => {
    vi.stubGlobal("fetch", fetchMock);
    fetchMock.mockReset();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    delete process.env.MAI_GEOIP_LOOKUP_URL;
  });

  it("ne fait AUCUN appel réseau pour 127.0.0.1", async () => {
    process.env.MAI_GEOIP_LOOKUP_URL = "https://geo.example/{ip}";
    const result = await resolveConnectionLocation("127.0.0.1");
    expect(result).toEqual({ country: null, ip: "Local", location: "Local" });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("ne fait aucun appel quand aucun fournisseur n'est configuré", async () => {
    delete process.env.MAI_GEOIP_LOOKUP_URL;
    await expect(lookupIpLocation("198.51.100.4")).resolves.toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("refuse un fournisseur non HTTPS", async () => {
    process.env.MAI_GEOIP_LOOKUP_URL = "http://geo.example/{ip}";
    await expect(lookupIpLocation("198.51.100.4")).resolves.toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("encode l'IP dans l'URL et lit la réponse", async () => {
    process.env.MAI_GEOIP_LOOKUP_URL = "https://geo.example/{ip}?format=json";
    fetchMock.mockResolvedValue({
      json: async () => ({ city: "Paris", country: "France" }),
      ok: true,
    });
    const result = await lookupIpLocation("198.51.100.4");
    expect(result).toEqual({
      city: "Paris",
      country: "France",
      location: "Paris, France",
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][0]).toBe(
      "https://geo.example/198.51.100.4?format=json"
    );
  });

  it("renvoie null sans inventer de lieu en cas d'échec", async () => {
    process.env.MAI_GEOIP_LOOKUP_URL = "https://geo.example/{ip}";
    fetchMock.mockResolvedValue({ ok: false });
    await expect(lookupIpLocation("198.51.100.4")).resolves.toBeNull();
  });
});

describe("alerte nouvelle connexion", () => {
  const known = [{ device_name: "macOS · Chrome", location: "Paris, France" }];

  it("alerte à la première connexion", () => {
    expect(
      shouldAlertNewLogin({
        country: null,
        deviceName: "macOS · Chrome",
        pastDevices: [],
      })
    ).toBe(true);
  });

  it("alerte depuis un appareil inconnu", () => {
    expect(
      shouldAlertNewLogin({
        country: "France",
        deviceName: "Windows 10/11 · Firefox",
        pastDevices: known,
      })
    ).toBe(true);
  });

  it("n'alerte PAS en boucle quand la géolocalisation est indisponible", () => {
    // C'était le défaut : « Lieu inconnu » ne correspondait à aucun pays connu,
    // donc un e-mail partait à CHAQUE connexion sur le même appareil.
    expect(
      shouldAlertNewLogin({
        country: null,
        deviceName: "macOS · Chrome",
        pastDevices: known,
      })
    ).toBe(false);
  });

  it("alerte seulement pour un pays réellement nouveau", () => {
    expect(
      shouldAlertNewLogin({
        country: "France",
        deviceName: "macOS · Chrome",
        pastDevices: known,
      })
    ).toBe(false);
    expect(
      shouldAlertNewLogin({
        country: "Allemagne",
        deviceName: "macOS · Chrome",
        pastDevices: known,
      })
    ).toBe(true);
  });
});
