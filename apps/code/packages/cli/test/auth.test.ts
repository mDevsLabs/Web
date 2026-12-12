import { describe, expect, test } from "bun:test"
import { renderHelp } from "./fixture/help"

describe.concurrent("commandes auth mAI", () => {
  test("enregistre uniquement les sous-commandes de session mAI et exclut tout fournisseur tiers", async () => {
    const [auth, list, login, register, logout, whoami, usage] = await Promise.all([
      renderHelp(["auth", "--help"]),
      renderHelp(["auth", "list", "--help"]),
      renderHelp(["auth", "login", "--help"]),
      renderHelp(["auth", "register", "--help"]),
      renderHelp(["auth", "logout", "--help"]),
      renderHelp(["auth", "whoami", "--help"]),
      renderHelp(["auth", "usage", "--help"]),
    ])

    expect(auth.exitCode).toBe(0)
    expect(auth.stdout).toContain("list")
    expect(auth.stdout).toContain("login")
    expect(auth.stdout).toContain("register")
    expect(auth.stdout).toContain("logout")
    expect(auth.stdout).toContain("whoami")
    expect(auth.stdout).toContain("usage")
    expect(auth.stdout).not.toContain("export")
    expect(auth.stdout).not.toContain("import")
    expect(auth.stdout).not.toContain("switch")
    expect(auth.stdout).not.toMatch(/^\s+connect\s/m)
    expect(auth.stdout).toContain("Gérer le compte et la session mAI")

    expect(list.stdout).toContain("mai auth list [flags]")
    expect(login.stdout).toContain("mai auth login [flags]")
    expect(login.stdout).toContain("--identifier")
    expect(register.stdout).toContain("mai auth register [flags]")
    expect(register.stdout).toContain("--email")
    expect(register.stdout).toContain("--username")
    expect(logout.stdout).toContain("mai auth logout [flags]")
    expect(whoami.stdout).toContain("mai auth whoami [flags]")
    expect(usage.stdout).toContain("mai auth usage [flags]")
  })
})
