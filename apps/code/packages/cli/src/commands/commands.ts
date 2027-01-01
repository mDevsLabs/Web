import { Argument, Flag, GlobalFlag } from "effect/cli"
import { Schema } from "effect"
import { CliFlag } from "../framework/flag"
import { Spec } from "../framework/spec"
import { inferServerURL, parseServerURL } from "../services/service-urls"
import { Updater } from "../services/updater"

export const PrintLogs = GlobalFlag.Setting("print-logs")({
  flag: Flag.Boolean("print-logs").pipe(
    Flag.withDescription("Afficher les journaux sur stderr (les journaux serveur requièrent --standalone)"),
    Flag.withDefault(false),
  ),
})

export const Standalone = GlobalFlag.Setting("standalone")({
  flag: Flag.Boolean("standalone").pipe(
    Flag.withDescription("Exécuter avec un serveur privé plutôt que le service d’arrière-plan"),
    Flag.withDefault(false),
  ),
})

export const Server = GlobalFlag.Setting("server")({
  flag: Flag.String("server").pipe(
    Flag.withDescription("Se connecter à une URL de serveur plutôt qu’au service d’arrière-plan"),
    Flag.mapTryCatch(inferServerURL, () => "URL de serveur HTTP(S) ou hôte tel que exemple.com attendu"),
    Flag.optional,
  ),
})

const ServerFlags = [Standalone, Server] as const

declare const MAI_CODE_CLI_NAME: string | undefined

const ServerParams = {
  standalone: Standalone.flag,
  server: Server.flag,
}

const serverURLFlag = (description: string) =>
  Flag.String("url").pipe(
    Flag.withDescription(description),
    Flag.mapTryCatch(
      parseServerURL,
      () => "URL de serveur HTTP(S) attendue sans identifiants, paramètres de requête ni fragment",
    ),
    Flag.optional,
  )

const PermissionParams = {
  auto: Flag.Boolean("auto").pipe(
    Flag.withDescription("Approuver automatiquement les permissions qui ne sont pas explicitement refusées"),
    Flag.withDefault(false),
  ),
  yolo: Flag.Boolean("yolo").pipe(Flag.withDefault(false), Flag.withHidden),
  dangerouslySkipPermissions: Flag.Boolean("dangerously-skip-permissions").pipe(
    Flag.withDefault(false),
    Flag.withHidden,
  ),
}

const MaiLoginParams = {
  identifier: Flag.String("identifier").pipe(
    Flag.withAlias("i"),
    Flag.withDescription("Adresse e-mail ou nom d’utilisateur mAI"),
    Flag.optional,
  ),
  code: Flag.String("code").pipe(
    Flag.withDescription(
      "Code OTP/TOTP (déconseillé en argument : visible dans l’historique shell ; préférez la saisie interactive masquée)",
    ),
    Flag.optional,
  ),
}

const MaiRegisterParams = {
  email: Flag.String("email").pipe(Flag.withAlias("e"), Flag.withDescription("Adresse e-mail"), Flag.optional),
  username: Flag.String("username").pipe(
    Flag.withAlias("u"),
    Flag.withDescription("Nom d’utilisateur mAI"),
    Flag.optional,
  ),
  code: Flag.String("code").pipe(
    Flag.withDescription(
      "Code OTP (déconseillé en argument : visible dans l’historique shell ; préférez la saisie interactive masquée)",
    ),
    Flag.optional,
  ),
}

const OutputFormatFlag = Flag.Literals("format", ["default", "json"]).pipe(
  Flag.withDescription("Format de sortie (default ou json)"),
  Flag.withDefault("default"),
)

const Root = Spec.make(typeof MAI_CODE_CLI_NAME === "string" ? MAI_CODE_CLI_NAME : "mai", {
  description: "mAICLI",
  params: {
    ...ServerParams,
    ...PermissionParams,
    directory: Argument.String("directory").pipe(
      Argument.withDescription("Répertoire de travail initial"),
      Argument.optional,
    ),
    continue: Flag.Boolean("continue").pipe(
      Flag.withAlias("c"),
      Flag.withDescription("Poursuivre la dernière session"),
      Flag.withDefault(false),
    ),
    session: Flag.String("session").pipe(
      Flag.withAlias("s"),
      Flag.withDescription("ID de session à reprendre ou créer"),
      Flag.optional,
    ),
    prompt: Flag.String("prompt").pipe(Flag.withAlias("p"), Flag.withDescription("Invite initiale"), Flag.optional),
    agent: Flag.Boolean("agent").pipe(Flag.withDescription("Lancer mAI en mode Agent"), Flag.withDefault(false)),
    plan: Flag.Boolean("plan").pipe(
      Flag.withDescription("Lancer mAI en mode Plan (lecture seule)"),
      Flag.withDefault(false),
    ),
    chat: Flag.Boolean("chat").pipe(Flag.withDescription("Lancer mAI en mode Chat"), Flag.withDefault(false)),
  },
  commands: [
    Spec.make("upgrade", {
      description: "Vérifier ou installer les mises à jour de mAICLI",
      aliases: ["update"],
      params: {
        target: Argument.String("target").pipe(
          Argument.withDescription("Version cible optionnelle"),
          Argument.optional,
        ),
        method: Flag.Literals("method", Updater.methods).pipe(
          Flag.withAlias("m"),
          Flag.withDescription("Méthode d’installation"),
          Flag.optional,
        ),
        check: Flag.Boolean("check").pipe(
          Flag.withDescription("Vérifier uniquement si une mise à jour est disponible"),
          Flag.withDefault(false),
        ),
        yes: Flag.Boolean("yes").pipe(
          Flag.withAlias("y"),
          Flag.withDescription("Confirmer automatiquement la mise à jour sans invite"),
          Flag.withDefault(false),
        ),
        changelog: Flag.Boolean("changelog").pipe(
          Flag.withDescription("Afficher les notes de version de la dernière release"),
          Flag.withDefault(false),
        ),
      },
    }),
    Spec.make("uninstall", {
      description: "Désinstaller mAICLI tout en conservant la configuration et les sessions",
      params: {
        dryRun: Flag.Boolean("dry-run").pipe(
          Flag.withDescription("Afficher ce qui serait supprimé sans appliquer de modification"),
          Flag.withDefault(false),
        ),
        force: Flag.Boolean("force").pipe(
          Flag.withAlias("f"),
          Flag.withDescription("Confirmer sans invite interactive"),
          Flag.withDefault(false),
        ),
      },
    }),
    Spec.make("acp", {
      description: "Démarrer un serveur Agent Client Protocol",
      params: {
        login: Flag.Boolean("login").pipe(
          Flag.withDescription("Lancer la connexion auth au lieu de démarrer le serveur"),
          Flag.withDefault(false),
        ),
      },
    }),
    Spec.make("api", {
      description: "Envoyer une requête au serveur en cours d’exécution",
      globalFlags: ServerFlags,
      params: {
        request: Argument.String("operation | method path").pipe(
          Argument.withDescription("ID d’opération OpenAPI ou méthode HTTP suivie d’un chemin"),
          Argument.variadic({ min: 1, max: 2 }),
        ),
        data: Flag.String("data").pipe(Flag.withAlias("d"), Flag.withDescription("Corps de requête"), Flag.optional),
        header: Flag.String("header").pipe(
          Flag.withAlias("H"),
          Flag.withDescription("En-tête de requête au format nom:valeur"),
          Flag.atMost(100),
        ),
        param: Flag.KeyValuePair("param").pipe(
          Flag.withDescription("Paramètre de chemin ou de requête OpenAPI"),
          Flag.optional,
        ),
      },
    }),
    Spec.make("debug", {
      description: "Outils de débogage et de diagnostic",
      commands: [
        Spec.make("agents", { description: "Lister tous les agents", globalFlags: ServerFlags }),
        Spec.make("config", { description: "Lister les sources de configuration", globalFlags: ServerFlags }),
        Spec.make("heap-dump", {
          description: "Écrire une capture mémoire du serveur et afficher son chemin",
          globalFlags: [Server],
          params: {
            directory: Flag.String("directory").pipe(
              Flag.withDescription("Répertoire où écrire la capture plutôt que le dossier des journaux"),
              Flag.optional,
            ),
          },
        }),
        Spec.make("paths", {
          description: "Afficher les chemins globaux (data, config, cache, state)",
          params: {
            name: Argument.Literals("name", [
              "db",
              "home",
              "data",
              "config",
              "cache",
              "state",
              "tmp",
              "bin",
              "log",
              "repos",
            ]).pipe(
              Argument.withDescription(
                "Afficher uniquement un chemin : db, home, data, config, cache, state, tmp, bin, log, repos",
              ),
              Argument.optional,
            ),
          },
        }),
      ],
    }),
    Spec.make("auth", {
      description: "Gérer le compte et la session mAI",
      globalFlags: ServerFlags,
      commands: [
        Spec.make("list", {
          description: "Afficher l’état de la session mAI active",
          params: {
            format: OutputFormatFlag,
          },
        }),
        Spec.make("login", {
          description: "Se connecter à votre compte mAI (e-mail/nom d’utilisateur + OTP)",
          params: MaiLoginParams,
        }),
        Spec.make("register", {
          description: "Créer un compte mAI (vérification OTP par e-mail)",
          params: MaiRegisterParams,
        }),
        Spec.make("logout", {
          description: "Déconnecter la session mAI active",
        }),
        Spec.make("whoami", {
          description: "Afficher l’identité du compte mAI connecté",
          params: {
            format: OutputFormatFlag,
          },
        }),
        Spec.make("usage", {
          description: "Afficher le forfait mAI et l’utilisation IA, images et audio (%)",
          params: {
            format: OutputFormatFlag,
          },
        }),
      ],
    }),
    Spec.make("login", {
      description: "Se connecter à votre compte mAI (alias de auth login)",
      globalFlags: ServerFlags,
      params: MaiLoginParams,
    }),
    Spec.make("register", {
      description: "Créer un compte mAI (alias de auth register)",
      globalFlags: ServerFlags,
      params: MaiRegisterParams,
    }),
    Spec.make("logout", {
      description: "Déconnecter la session mAI active (alias de auth logout)",
      globalFlags: ServerFlags,
    }),
    Spec.make("whoami", {
      description: "Afficher le compte mAI connecté",
      globalFlags: ServerFlags,
      params: {
        format: OutputFormatFlag,
      },
    }),
    Spec.make("usage", {
      description: "Afficher le forfait mAI et l’utilisation IA, images et audio (%)",
      globalFlags: ServerFlags,
      params: {
        format: OutputFormatFlag,
      },
    }),
    Spec.make("mcp", {
      description: "Gérer les serveurs MCP (Model Context Protocol) et le catalogue mAI Web",
      commands: [
        Spec.make("list", {
          description: "Lister les serveurs MCP configurés et leur statut",
          globalFlags: ServerFlags,
          params: {
            mai: Flag.Boolean("mai").pipe(
              Flag.withDescription("Inclure les serveurs MCP synchronisés sur mAI Web"),
              Flag.withDefault(false),
            ),
          },
        }),
        Spec.make("add", {
          description: "Ajouter un serveur MCP à votre configuration",
          params: {
            name: Argument.String("name").pipe(Argument.withDescription("Nom du serveur MCP")),
            command: Argument.String("command").pipe(
              Argument.withDescription("Commande et arguments d’un serveur local, passés après --"),
              Argument.variadic({ min: 0 }),
            ),
            url: Flag.String("url").pipe(Flag.withDescription("URL d’un serveur MCP distant"), Flag.optional),
            header: Flag.KeyValuePair("header").pipe(
              Flag.withDescription("En-tête HTTP d’un serveur distant au format nom=valeur"),
              Flag.optional,
            ),
            env: Flag.KeyValuePair("env").pipe(
              Flag.withDescription("Variable d’environnement d’un serveur local au format nom=valeur"),
              Flag.optional,
            ),
            global: Flag.Boolean("global").pipe(
              Flag.withDescription("Écrire dans la configuration globale au lieu du projet"),
              Flag.withDefault(false),
            ),
          },
        }),
        Spec.make("templates", {
          description: "Lister les modèles du catalogue MCP mAI Web",
          params: {
            category: Flag.String("category").pipe(
              Flag.withDescription("Filtrer par identifiant ou libellé de catégorie"),
              Flag.optional,
            ),
            format: OutputFormatFlag,
          },
        }),
        Spec.make("install", {
          description: "Installer un modèle MCP depuis le catalogue mAI Web",
          params: {
            template: Argument.String("template").pipe(
              Argument.withDescription("Identifiant ou nom du modèle MCP (ex. context7, stripe)"),
            ),
            env: Flag.KeyValuePair("env").pipe(
              Flag.withDescription("Identifiant requis au format CLE=VALEUR"),
              Flag.optional,
            ),
          },
        }),
        Spec.make("enable", {
          description: "Activer un serveur MCP installé sur votre compte mAI Web",
          params: {
            server: Argument.String("server").pipe(Argument.withDescription("Nom ou identifiant du serveur MCP mAI")),
          },
        }),
        Spec.make("disable", {
          description: "Désactiver un serveur MCP installé sur votre compte mAI Web",
          params: {
            server: Argument.String("server").pipe(Argument.withDescription("Nom ou identifiant du serveur MCP mAI")),
          },
        }),
        Spec.make("remove", {
          description: "Supprimer un serveur MCP de votre compte mAI Web",
          params: {
            server: Argument.String("server").pipe(Argument.withDescription("Nom ou identifiant du serveur MCP mAI")),
          },
        }),
        Spec.make("auth", {
          description: "S’authentifier auprès d’un serveur MCP distant OAuth",
          globalFlags: ServerFlags,
          params: {
            name: Argument.String("name").pipe(Argument.withDescription("Nom du serveur MCP"), Argument.optional),
          },
        }),
        Spec.make("logout", {
          description: "Supprimer les identifiants OAuth stockés d’un serveur MCP",
          globalFlags: ServerFlags,
          params: { name: Argument.String("name").pipe(Argument.withDescription("Nom du serveur MCP")) },
        }),
      ],
    }),
    Spec.make("plugin", {
      description: "Gérer les plugins locaux et du catalogue mAI Web",
      commands: [
        Spec.make("list", {
          description: "Lister les plugins",
          globalFlags: ServerFlags,
          params: {
            builtin: Flag.Boolean("builtin").pipe(
              Flag.withDescription("Inclure les plugins serveur intégrés"),
              Flag.withDefault(false),
            ),
            mai: Flag.Boolean("mai").pipe(
              Flag.withDescription("Afficher aussi le catalogue complet et vos plugins mAI Web"),
              Flag.withDefault(false),
            ),
          },
        }),
        Spec.make("add", {
          description: "Installer un plugin (catalogue mAI Web, paquet npm ou Git)",
          params: {
            package: Argument.String("package").pipe(
              Argument.withDescription("ID du catalogue mAI (ex. github), paquet npm ou URL Git"),
            ),
            mai: Flag.Boolean("mai").pipe(
              Flag.withDescription("Forcer l’installation depuis le catalogue mAI Web"),
              Flag.withDefault(false),
            ),
            token: Flag.String("token").pipe(
              Flag.withDescription("Jeton d’intégration mAI Web (chiffrement AES-256-GCM)"),
              Flag.optional,
            ),
            field: Flag.KeyValuePair("field").pipe(
              Flag.withDescription("Champ d’intégration multi-champs au format CLE=VALEUR"),
              Flag.optional,
            ),
          },
        }),
        Spec.make("enable", {
          description: "Activer un plugin mAI Web",
          params: {
            plugin: Argument.String("plugin").pipe(Argument.withDescription("Identifiant ou nom du plugin mAI Web")),
            custom: Flag.Boolean("custom").pipe(
              Flag.withDescription("Cibler un plugin personnel créé dans mAI Web"),
              Flag.withDefault(false),
            ),
          },
        }),
        Spec.make("disable", {
          description: "Désactiver un plugin mAI Web",
          params: {
            plugin: Argument.String("plugin").pipe(Argument.withDescription("Identifiant ou nom du plugin mAI Web")),
            custom: Flag.Boolean("custom").pipe(
              Flag.withDescription("Cibler un plugin personnel créé dans mAI Web"),
              Flag.withDefault(false),
            ),
          },
        }),
        Spec.make("check", {
          description: "Vérifier les mises à jour des plugins",
          globalFlags: ServerFlags,
          params: {
            target: Argument.String("target").pipe(
              Argument.withDescription("Cible configurée du paquet"),
              Argument.optional,
            ),
          },
        }),
        Spec.make("update", {
          description: "Mettre à jour les plugins",
          globalFlags: ServerFlags,
          params: {
            target: Argument.String("target").pipe(
              Argument.withDescription("Cible configurée ; omettre pour tout mettre à jour"),
              Argument.optional,
            ),
          },
        }),
        Spec.make("remove", {
          description: "Supprimer un plugin (catalogue mAI Web ou configuration globale)",
          params: {
            package: Argument.String("package").pipe(
              Argument.withDescription("Identifiant mAI Web ou spécificateur de paquet configuré"),
            ),
            mai: Flag.Boolean("mai").pipe(
              Flag.withDescription("Supprimer depuis votre compte mAI Web uniquement"),
              Flag.withDefault(false),
            ),
          },
        }),
      ],
    }),
    Spec.make("skill", {
      description: "Gérer les skills et modèles de skills mAI Web",
      commands: [
        Spec.make("list", {
          description: "Lister les skills et templates installés depuis mAI Web",
          params: {
            format: OutputFormatFlag,
          },
        }),
        Spec.make("templates", {
          description: "Lister les templates de skills du catalogue mAI Web",
          params: {
            category: Flag.String("category").pipe(
              Flag.withDescription("Filtrer par identifiant ou libellé de catégorie"),
              Flag.optional,
            ),
            format: OutputFormatFlag,
          },
        }),
        Spec.make("install", {
          description: "Installer un template de skill depuis le catalogue mAI Web",
          params: {
            template: Argument.String("template").pipe(
              Argument.withDescription("Identifiant ou nom du template de skill"),
            ),
          },
        }),
        Spec.make("enable", {
          description: "Activer un skill ou template installé sur votre compte mAI Web",
          params: {
            skill: Argument.String("skill").pipe(Argument.withDescription("Identifiant ou nom du skill")),
            personal: Flag.Boolean("personal").pipe(
              Flag.withDescription("Cibler uniquement un skill personnel (hors template)"),
              Flag.withDefault(false),
            ),
          },
        }),
        Spec.make("disable", {
          description: "Désactiver un skill ou template installé sur votre compte mAI Web",
          params: {
            skill: Argument.String("skill").pipe(Argument.withDescription("Identifiant ou nom du skill")),
            personal: Flag.Boolean("personal").pipe(
              Flag.withDescription("Cibler uniquement un skill personnel (hors template)"),
              Flag.withDefault(false),
            ),
          },
        }),
        Spec.make("remove", {
          description: "Désinstaller un template ou supprimer un skill personnel de mAI Web",
          params: {
            skill: Argument.String("skill").pipe(Argument.withDescription("Identifiant ou nom du skill")),
            personal: Flag.Boolean("personal").pipe(
              Flag.withDescription("Supprimer un skill personnel (hors template)"),
              Flag.withDefault(false),
            ),
          },
        }),
      ],
    }),
    Spec.make("models", {
      description: "Lister les modèles disponibles depuis le fournisseur mAI",
      globalFlags: ServerFlags,
      params: {
        format: OutputFormatFlag,
        verbose: Flag.Boolean("verbose").pipe(
          Flag.withDescription("Afficher les limites et capacités détaillées des modèles"),
          Flag.withDefault(false),
        ),
      },
    }),
    Spec.make("stats", {
      description: "Afficher les statistiques d’utilisation partageables",
      globalFlags: ServerFlags,
      params: {
        days: Flag.Int("days").pipe(
          Flag.withSchema(Schema.Int.check(Schema.isGreaterThanOrEqualTo(0))),
          Flag.withDescription("Afficher les N derniers jours ; 0 pour aujourd’hui"),
          Flag.optional,
        ),
        year: Flag.Int("year").pipe(
          Flag.withSchema(Schema.Int.check(Schema.isBetween({ minimum: 1970, maximum: 9_999 }))),
          Flag.withDescription("Afficher une année civile"),
          Flag.optional,
        ),
        all: Flag.Boolean("all").pipe(Flag.withDescription("Afficher l’historique complet"), Flag.withDefault(false)),
        project: Flag.String("project").pipe(
          Flag.withDescription("Filtrer par ID de projet, ou utiliser « . » pour le projet courant"),
          Flag.optional,
        ),
        models: Flag.Boolean("models").pipe(
          Flag.withDescription("Afficher l’utilisation des modèles"),
          Flag.withDefault(false),
        ),
        tools: Flag.Boolean("tools").pipe(
          Flag.withDescription("Afficher la fiabilité des outils"),
          Flag.withDefault(false),
        ),
        cost: Flag.Boolean("cost").pipe(
          Flag.withDescription("Afficher le coût et le détail des jetons"),
          Flag.withDefault(false),
        ),
        full: Flag.Boolean("full").pipe(
          Flag.withDescription("Afficher toutes les sections détaillées"),
          Flag.withDefault(false),
        ),
        limit: Flag.Int("limit").pipe(
          Flag.withSchema(Schema.Int.check(Schema.isGreaterThanOrEqualTo(1))),
          Flag.withDescription("Nombre de lignes dans les sections détaillées"),
          Flag.withDefault(5),
        ),
        json: Flag.Boolean("json").pipe(
          Flag.withDescription("Sortir les statistiques en JSON"),
          Flag.withDefault(false),
        ),
      },
    }),
    Spec.make("appareils", {
      aliases: ["appareil"],
      description: "Gérer les appareils enregistrés sur votre compte mAI (5 maximum)",
      params: {
        action: Argument.String("action").pipe(
          Argument.withDescription("liste | statut | enregistrer | renommer | disponibilité | révoquer"),
          Argument.withDefault("liste"),
        ),
        target: Argument.String("cible").pipe(
          Argument.withDescription("Identifiant d’appareil, nouveau nom (pour cet appareil) ou mode"),
          Argument.optional,
        ),
        value: Argument.String("valeur").pipe(
          Argument.withDescription("Nouveau nom ou mode (service | cli)"),
          Argument.optional,
        ),
        format: OutputFormatFlag,
      },
    }),
    Spec.make("dossiers", {
      aliases: ["dossier"],
      description: "Gérer les dossiers (racines autorisées) accessibles à distance sur cet appareil",
      params: {
        action: Argument.String("action").pipe(
          Argument.withDescription("liste | ajouter | chercher | valider | retirer"),
          Argument.withDefault("liste"),
        ),
        target: Argument.String("chemin-ou-id").pipe(
          Argument.withDescription("Chemin local à autoriser ou identifiant de racine"),
          Argument.optional,
        ),
        chercher: Flag.Boolean("chercher").pipe(
          Flag.withAlias("c"),
          Flag.withDescription("Parcourir et rechercher les dossiers locaux de manière interactive"),
          Flag.withDefault(false),
        ),
        oui: Flag.Boolean("oui").pipe(
          Flag.withAlias("y"),
          Flag.withDescription("Valider sans invite interactive"),
          Flag.withDefault(false),
        ),
        format: OutputFormatFlag,
      },
    }),
    Spec.make("conversations", {
      description: "Lister, créer, consulter ou supprimer vos conversations synchronisées Web ↔ CLI",
      params: {
        action: Argument.String("action").pipe(
          Argument.withDescription("liste | créer | historique | reprendre | supprimer"),
          Argument.withDefault("liste"),
        ),
        id: Argument.String("id").pipe(Argument.withDescription("Identifiant de conversation"), Argument.optional),
        mode: Flag.Literals("mode", ["chat", "agent", "plan"]).pipe(
          Flag.withDescription("Mode figé à la création (chat, agent ou plan)"),
          Flag.optional,
        ),
        lieu: Flag.Literals("lieu", ["cloud", "appareil"]).pipe(
          Flag.withDescription("Lieu d’exécution figé à la création (cloud ou appareil)"),
          Flag.optional,
        ),
        dossier: Flag.String("dossier").pipe(
          Flag.withDescription("Dossier local cible lorsque --lieu appareil est choisi"),
          Flag.optional,
        ),
        titre: Flag.String("titre").pipe(Flag.withDescription("Titre initial de la conversation"), Flag.optional),
        page: Flag.Int("page").pipe(
          Flag.withSchema(Schema.Int.check(Schema.isGreaterThanOrEqualTo(1))),
          Flag.withDescription("Page d’historique à afficher"),
          Flag.optional,
        ),
        format: OutputFormatFlag,
      },
    }),
    Spec.make("plugins", {
      description: "Gérer les Applications et Plugins OAuth de votre compte mAI (exécutés dans le Cloud)",
      aliases: ["applications"],
      params: {
        action: Argument.String("action").pipe(
          Argument.withDescription("liste | statut | connecter | déconnecter"),
          Argument.withDefault("liste"),
        ),
        id: Argument.String("id").pipe(Argument.withDescription("Identifiant du plugin"), Argument.optional),
        oui: Flag.Boolean("oui").pipe(
          Flag.withAlias("y"),
          Flag.withDescription("Confirmer sans invite interactive"),
          Flag.withDefault(false),
        ),
        format: OutputFormatFlag,
      },
    }),
    Spec.make("run", {
      description: "Exécuter mAICLI avec un message",
      globalFlags: ServerFlags,
      params: {
        message: Argument.String("message").pipe(
          Argument.withDescription("Message à envoyer"),
          Argument.variadic({ min: 0 }),
        ),
        continue: Flag.Boolean("continue").pipe(
          Flag.withAlias("c"),
          Flag.withDescription("Poursuivre la dernière session"),
          Flag.withDefault(false),
        ),
        session: Flag.String("session").pipe(
          Flag.withAlias("s"),
          Flag.withDescription("ID de session à reprendre ou créer si absente"),
          Flag.optional,
        ),
        fork: Flag.Boolean("fork").pipe(
          Flag.withDescription("Bifurquer la session avant de continuer"),
          Flag.withDefault(false),
        ),
        worktree: CliFlag.optionalValue("worktree", "name").pipe(
          Flag.withAlias("w"),
          Flag.withDescription("Démarrer dans un nouvel arbre de travail Git, éventuellement nommé"),
        ),
        model: Flag.String("model").pipe(
          Flag.withAlias("m"),
          Flag.withDescription("Modèle à utiliser au format fournisseur/modèle#variante"),
          Flag.optional,
        ),
        agent: Flag.String("agent").pipe(Flag.withDescription("Agent à utiliser"), Flag.optional),
        format: Flag.Literals("format", ["default", "json"]).pipe(
          Flag.withDescription("Format de sortie"),
          Flag.withDefault("default"),
        ),
        file: Flag.String("file").pipe(
          Flag.withAlias("f"),
          Flag.withDescription("Fichier à joindre au message"),
          Flag.atMost(100),
        ),
        title: Flag.String("title").pipe(Flag.withDescription("Titre de session"), Flag.optional),
        archived: Flag.Boolean("archived").pipe(
          Flag.withDescription("Créer la session archivée (utile en script ou CI)"),
          Flag.withDefault(false),
        ),
        thinking: Flag.Boolean("thinking").pipe(
          Flag.withDescription("Afficher les blocs de réflexion"),
          Flag.withDefault(false),
        ),
        ...PermissionParams,
      },
    }),
    Spec.make("session", {
      description: "Gérer les sessions",
      globalFlags: ServerFlags,
      commands: [
        Spec.make("list", {
          description: "Lister les sessions principales du projet courant, des plus récentes aux plus anciennes",
          params: {
            maxCount: Flag.Int("max-count").pipe(
              Flag.withAlias("n"),
              Flag.withSchema(Schema.Int.check(Schema.isGreaterThanOrEqualTo(1))),
              Flag.withDescription("Limiter aux N sessions les plus récentes (par défaut : 100)"),
              Flag.optional,
            ),
            format: Flag.Literals("format", ["table", "json"]).pipe(
              Flag.withDescription("Format de sortie"),
              Flag.withDefault("table"),
            ),
          },
        }),
        Spec.make("delete", {
          description: "Supprimer une session et ses sous-sessions",
          params: {
            sessionID: Argument.String("sessionID").pipe(Argument.withDescription("ID de la session à supprimer")),
          },
        }),
        Spec.make("export", {
          description: "Exporter les données de session en JSON",
          params: {
            session: Argument.String("session").pipe(
              Argument.withDescription("ID de la session à exporter"),
              Argument.optional,
            ),
            sanitize: Flag.Boolean("sanitize").pipe(
              Flag.withDescription("Masquer les transcriptions et fichiers sensibles"),
              Flag.withDefault(false),
            ),
          },
        }),
        Spec.make("import", {
          description: "Importer une session depuis un fichier JSON ou une URL",
          params: {
            file: Argument.String("file").pipe(Argument.withDescription("Fichier JSON ou URL à importer")),
            directory: Flag.String("directory").pipe(
              Flag.withDescription("Répertoire cible pour importer la session"),
              Flag.optional,
            ),
          },
        }),
      ],
    }),
    Spec.make("service", {
      description: "Gérer le serveur en arrière-plan",
      commands: [
        Spec.make("start", { description: "Démarrer le serveur en arrière-plan" }),
        Spec.make("restart", { description: "Redémarrer le serveur en arrière-plan" }),
        Spec.make("status", { description: "Afficher l’état du serveur en arrière-plan" }),
        Spec.make("stop", { description: "Arrêter le serveur en arrière-plan" }),
        Spec.make("get", {
          description: "Lire un réglage du service",
          params: {
            key: Argument.String("key").pipe(Argument.withDescription("Réglage du service ou env"), Argument.optional),
            name: Argument.String("name").pipe(
              Argument.withDescription("Nom de la variable d’environnement"),
              Argument.optional,
            ),
          },
        }),
        Spec.make("set", {
          description: "Définir un réglage du service",
          params: {
            key: Argument.String("key").pipe(Argument.withDescription("Réglage du service ou env")),
            value: Argument.String("value").pipe(
              Argument.withDescription("Valeur du réglage ou nom de variable d’environnement"),
            ),
            nestedValue: Argument.String("env-value").pipe(
              Argument.withDescription("Valeur de la variable d’environnement"),
              Argument.optional,
            ),
          },
        }),
        Spec.make("unset", {
          description: "Supprimer un réglage du service",
          params: {
            key: Argument.String("key").pipe(Argument.withDescription("Réglage du service ou env")),
            name: Argument.String("name").pipe(
              Argument.withDescription("Nom de la variable d’environnement"),
              Argument.optional,
            ),
          },
        }),
      ],
    }),
    Spec.make("reload", {
      description: "Recharger la configuration",
      globalFlags: ServerFlags,
    }),
    Spec.make("machine", {
      description: "Gérer les machines distantes",
      globalFlags: ServerFlags,
      commands: [
        Spec.make("add", {
          description: "Ajouter une machine et afficher un lien d’association à usage unique",
          params: {
            name: Argument.String("name").pipe(Argument.withDescription("Nom de la machine")),
            url: serverURLFlag("Utiliser une URL serveur HTTP(S) externe"),
            replace: Flag.Boolean("replace").pipe(
              Flag.withDescription("Remplacer la clé d’une machine déjà appairée"),
              Flag.withDefault(false),
            ),
          },
        }),
        Spec.make("list", {
          description: "Lister les machines",
        }),
        Spec.make("remove", {
          description: "Supprimer une machine",
          params: {
            name: Argument.String("name").pipe(Argument.withDescription("Nom de la machine")),
          },
        }),
        Spec.make("update", {
          description: "Mettre à jour le worker d’une machine",
          params: {
            name: Argument.String("name").pipe(Argument.withDescription("Nom de la machine"), Argument.optional),
            all: Flag.Boolean("all").pipe(
              Flag.withDescription("Mettre à jour toutes les machines en ligne"),
              Flag.withDefault(false),
            ),
            to: Flag.String("to").pipe(
              Flag.withDescription(
                "Version cible du worker, par exemple 0.2.0 (par défaut : celle recommandée par le serveur)",
              ),
              Flag.optional,
            ),
            force: Flag.Boolean("force").pipe(
              Flag.withDescription("Arrêter les commandes et redirections de ports en cours"),
              Flag.withDefault(false),
            ),
            wait: Flag.Boolean("wait").pipe(
              Flag.withDescription("Attendre la reconnexion de chaque machine sur la nouvelle version"),
              Flag.withDefault(false),
            ),
          },
        }),
      ],
    }),
    Spec.make("dev", {
      description: "Outils du Mode Dev : pull upstream, conflits et commandes sauvegardées",
      commands: [
        Spec.make("api", {
          hidden: true,
          description: "Afficher ou sélectionner l’URL d’API mAI utilisée en mode dev (bun dev)",
          params: {
            target: Argument.String("target").pipe(
              Argument.withDescription("prod | local | preview | reset | status | <url>"),
              Argument.optional,
            ),
            url: Argument.String("url").pipe(
              Argument.withDescription("URL Preview Vercel optionnelle (utilisée avec « preview <url> »)"),
              Argument.optional,
            ),
            format: OutputFormatFlag,
          },
        }),
        Spec.make("status", {
          description: "Afficher l’état upstream et les conflits Git courants",
          params: {
            dir: Flag.String("dir").pipe(Flag.withDescription("Répertoire du dépôt Git cible"), Flag.optional),
            remote: Flag.String("remote").pipe(Flag.withDescription("Nom du remote upstream"), Flag.optional),
            branch: Flag.String("branch").pipe(Flag.withDescription("Branche upstream cible"), Flag.optional),
            prompt: Flag.Boolean("prompt").pipe(
              Flag.withDescription("Afficher le prompt IA prêt à résoudre les conflits"),
              Flag.withDefault(false),
            ),
            format: OutputFormatFlag,
          },
        }),
        Spec.make("sync", {
          description: "Exécuter git pull/merge depuis le dépôt upstream et inspecter les conflits",
          params: {
            dir: Flag.String("dir").pipe(Flag.withDescription("Répertoire du dépôt Git cible"), Flag.optional),
            remote: Flag.String("remote").pipe(Flag.withDescription("Nom du remote upstream"), Flag.optional),
            url: Flag.String("url").pipe(Flag.withDescription("URL du dépôt upstream cible"), Flag.optional),
            branch: Flag.String("branch").pipe(Flag.withDescription("Branche upstream cible"), Flag.optional),
            dryRun: Flag.Boolean("dry-run").pipe(
              Flag.withDescription("Fetch uniquement et afficher l’aperçu sans fusionner"),
              Flag.withDefault(false),
            ),
            prompt: Flag.Boolean("prompt").pipe(
              Flag.withDescription("Afficher le prompt IA généré en fin de sortie"),
              Flag.withDefault(false),
            ),
            format: OutputFormatFlag,
          },
        }),
        Spec.make("commands", {
          description: "Gérer et exécuter les commandes développeur sauvegardées",
          params: {
            dir: Flag.String("dir").pipe(Flag.withDescription("Répertoire du projet"), Flag.optional),
            add: Flag.String("add").pipe(
              Flag.withDescription("Ajouter une commande shell à sauvegarder"),
              Flag.optional,
            ),
            label: Flag.String("label").pipe(Flag.withDescription("Libellé de la commande ajoutée"), Flag.optional),
            run: Flag.String("run").pipe(Flag.withDescription("ID ou commande à exécuter"), Flag.optional),
            remove: Flag.String("remove").pipe(Flag.withDescription("ID de commande à supprimer"), Flag.optional),
            pin: Flag.Boolean("pin").pipe(Flag.withDescription("Épingler lors de l’ajout"), Flag.withDefault(false)),
            format: OutputFormatFlag,
          },
        }),
      ],
    }),
  ],
})

export const Commands = Root
