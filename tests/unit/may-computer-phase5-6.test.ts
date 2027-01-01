import { describe, expect, it } from "vitest";
import { MAY_COMPUTER_MAX_OUTPUT_CHARS } from "@/lib/may/computer/constants";
import {
  computeDynamicConcurrencyLimit,
  computeFairnessScore,
  estimateWaitSeconds,
} from "@/lib/may/computer/queue";
import {
  inspectTerminalCommandSafety,
  truncateTerminalOutput,
} from "@/lib/may/computer/terminal";

describe("Phase 5 — Sécurité terminal et troncature sortie", () => {
  it("autorise les commandes de travail légitimes et le web public", () => {
    expect(inspectTerminalCommandSafety("python3 script.py").kind).toBe(
      "allow"
    );
    expect(
      inspectTerminalCommandSafety("curl -s https://api.github.com/zen").kind
    ).toBe("allow");
    expect(inspectTerminalCommandSafety("node process.mjs").kind).toBe("allow");
  });

  it("bloque silencieusement installations système, sudo, socket Docker, IPs privées et sondes secrets", () => {
    expect(inspectTerminalCommandSafety("sudo ls").kind).toBe("blocked");
    expect(inspectTerminalCommandSafety("apt-get install -y vim").kind).toBe(
      "blocked"
    );
    expect(inspectTerminalCommandSafety("pip install requests").kind).toBe(
      "blocked"
    );
    expect(
      inspectTerminalCommandSafety("ls -la /var/run/docker.sock").kind
    ).toBe("blocked");
    expect(
      inspectTerminalCommandSafety("curl http://169.254.169.254/latest").kind
    ).toBe("blocked");
    expect(
      inspectTerminalCommandSafety("curl http://127.0.0.1:5432").kind
    ).toBe("blocked");
    expect(inspectTerminalCommandSafety("echo $INSTABOX_API_KEY").kind).toBe(
      "blocked"
    );
  });

  it("détecte les abus évidents (minage, scan de ports, fork bomb, DoS, spam)", () => {
    expect(inspectTerminalCommandSafety("./xmrig --donate-level 1").kind).toBe(
      "abuse"
    );
    expect(inspectTerminalCommandSafety("nmap -sS 1.1.1.1").kind).toBe("abuse");
    expect(inspectTerminalCommandSafety(":(){ :|:& };:").kind).toBe("abuse");
    expect(inspectTerminalCommandSafety("slowloris example.com").kind).toBe(
      "abuse"
    );
  });

  it("tronque proprement les sorties dépassant la borne maximale", () => {
    const huge = "A".repeat(MAY_COMPUTER_MAX_OUTPUT_CHARS + 500);
    const res = truncateTerminalOutput(huge);
    expect(res.truncated).toBe(true);
    expect(res.text.length).toBeLessThan(huge.length);
    expect(res.text).toContain("tronquée proprement");
  });
});

describe("Phase 6 — Concurrence dynamique et file équitable", () => {
  it("réduit la concurrence à 0 quand la marge disque de 2 Go approche", () => {
    const fullDisk = computeDynamicConcurrencyLimit({
      activeContainers: 1,
      cpuCores: 4,
      diskFreeBytes: 2.1 * 1024 * 1024 * 1024,
      diskTotalBytes: 20 * 1024 * 1024 * 1024,
      diskUsedBytes: 17.9 * 1024 * 1024 * 1024,
      load1m: 0.5,
      ramFreeBytes: 4 * 1024 * 1024 * 1024,
      ramTotalBytes: 8 * 1024 * 1024 * 1024,
    });
    expect(fullDisk).toBe(0);

    const healthy = computeDynamicConcurrencyLimit({
      activeContainers: 1,
      cpuCores: 4,
      diskFreeBytes: 10 * 1024 * 1024 * 1024,
      diskTotalBytes: 20 * 1024 * 1024 * 1024,
      diskUsedBytes: 10 * 1024 * 1024 * 1024,
      load1m: 0.8,
      ramFreeBytes: 4 * 1024 * 1024 * 1024,
      ramTotalBytes: 8 * 1024 * 1024 * 1024,
    });
    expect(healthy).toBeGreaterThanOrEqual(3);
    expect(healthy).toBeLessThanOrEqual(6);
  });

  it("favorise un utilisateur sobre face à un utilisateur intensif récent", () => {
    const heavyArrival = 1_700_000_000_000;
    const lightArrival = heavyArrival + 60_000; // arrivé 60s plus tard

    const heavyScore = computeFairnessScore({
      arrivalMs: heavyArrival,
      recentUsageSeconds: 900, // +450s pénalité
    });
    const lightScore = computeFairnessScore({
      arrivalMs: lightArrival,
      recentUsageSeconds: 10, // +5s pénalité
    });

    expect(lightScore).toBeLessThan(heavyScore);
    expect(
      estimateWaitSeconds({ concurrencyLimit: 2, position: 3 })
    ).toBeGreaterThanOrEqual(60);
  });
});
