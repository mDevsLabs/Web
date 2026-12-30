export * as TuiKeybind from "./keybind"

import type { KeyEvent, Renderable } from "@opentui/core"
import type { Binding } from "@opentui/keymap"
import type { BindingConfig, BindingDefaults } from "@opentui/keymap/extras"
import { Schema } from "effect"

const KeyStroke = Schema.Struct({
  name: Schema.String,
  ctrl: Schema.optional(Schema.Boolean),
  shift: Schema.optional(Schema.Boolean),
  meta: Schema.optional(Schema.Boolean),
  super: Schema.optional(Schema.Boolean),
  hyper: Schema.optional(Schema.Boolean),
})

const BindingObject = Schema.StructWithRest(
  Schema.Struct({
    key: Schema.Union([Schema.String, KeyStroke]),
    event: Schema.optional(Schema.Literals(["press", "release"])),
    preventDefault: Schema.optional(Schema.Boolean),
    fallthrough: Schema.optional(Schema.Boolean),
  }),
  [Schema.Record(Schema.String, Schema.Unknown)],
)

const BindingItem = Schema.Union([Schema.String, KeyStroke, BindingObject])
export const BindingValueSchema = Schema.Union([
  Schema.Literal(false),
  Schema.Literal("none"),
  BindingItem,
  Schema.Array(BindingItem),
]).annotate({ identifier: "TuiKeybind.BindingValue" })
export type BindingValueSchema = Schema.Schema.Type<typeof BindingValueSchema>

type Definition = {
  default: BindingValueSchema
  description: string
}

export const LeaderDefault = "ctrl+x"

const keybind = (value: Definition["default"], description: string): Definition => ({ default: value, description })

export const Definitions = {
  leader: keybind(LeaderDefault, "Touche préfixe pour les combinaisons de raccourcis"),

  "app.exit": keybind("ctrl+c,ctrl+d,<leader>q", "Quitter l’application"),
  "app.clear": keybind("ctrl+l", "Effacer l’écran en mode Mini"),
  "app.debug": keybind("none", "Afficher/masquer le panneau de débogage"),
  "app.console": keybind("none", "Afficher/masquer la console"),
  "app.scrap": keybind("none", "Ouvrir l’écran temporaire"),
  "app.toggle.animations": keybind("none", "Activer/désactiver les animations"),
  "app.toggle.file_context": keybind("none", "Afficher/masquer le contexte de fichier"),
  "app.toggle.diffwrap": keybind("none", "Activer/désactiver le retour à la ligne dans les diffs"),
  "app.toggle.paste_summary": keybind("none", "Activer/désactiver le résumé de collage"),
  "command.palette.show": keybind("ctrl+p,ctrl+shift+p,super+k", "Lister les commandes disponibles"),
  "help.show": keybind("none", "Ouvrir la boîte d’aide"),
  "docs.open": keybind("none", "Ouvrir la documentation"),
  "mai.settings": keybind("none", "Ouvrir les paramètres"),
  "service.restart": keybind("none", "Redémarrer le service"),
  "location.reload": keybind("none", "Recharger la configuration"),
  "diff.open": keybind("none", "Ouvrir le lecteur de diff"),
  "diff.close": keybind("escape,q", "Fermer le lecteur de diff"),
  "diff.down": keybind("j,down", "Descendre dans le diff"),
  "diff.up": keybind("k,up", "Monter dans le diff"),
  "diff.page.down": keybind("pagedown,ctrl+f", "Page suivante dans le diff"),
  "diff.page.up": keybind("pageup,ctrl+b", "Page précédente dans le diff"),
  "diff.half_page.down": keybind("ctrl+d", "Demi-page vers le bas dans le diff"),
  "diff.half_page.up": keybind("ctrl+u", "Demi-page vers le haut dans le diff"),
  "diff.first": keybind("gg,home", "Aller au début du diff"),
  "diff.last": keybind("shift+g,end", "Aller à la fin du diff"),
  // Retain shipped configuration names without registering the removed tree navigation commands.
  "diff.toggle": keybind("none", "Obsolète : l’arborescence se contrôle à la souris"),
  "diff.expand": keybind("none", "Obsolète : l’arborescence se contrôle à la souris"),
  "diff.expand_all": keybind("none", "Obsolète : l’arborescence se contrôle à la souris"),
  "diff.collapse": keybind("none", "Obsolète : l’arborescence se contrôle à la souris"),
  "diff.switch_focus": keybind("none", "Obsolète : le clavier contrôle toujours le diff"),
  "diff.next_hunk": keybind("]", "Aller au hunk suivant"),
  "diff.previous_hunk": keybind("[", "Aller au hunk précédent"),
  "diff.next_file": keybind("n,alt+down", "Aller au fichier suivant"),
  "diff.previous_file": keybind("p,alt+up", "Aller au fichier précédent"),
  "diff.toggle_file_tree": keybind("b", "Afficher/masquer l’arborescence des fichiers"),
  "diff.single_patch": keybind("s", "Basculer la vue par fichier unique"),
  "diff.switch_source": keybind("d", "Changer la source du diff"),
  "diff.toggle_view": keybind("v", "Basculer la vue scindée ou unifiée"),
  "diff.toggle_fullscreen": keybind("f", "Basculer le lecteur de diff en plein écran"),
  "diff.mark_reviewed": keybind("m", "Marquer le fichier sélectionné comme relu"),
  "diff.help": keybind("?,shift+?,shift+/", "Afficher les raccourcis du lecteur de diff"),

  "prompt.editor": keybind("<leader>e", "Ouvrir l’éditeur externe"),
  "theme.switch": keybind("none", "Lister les thèmes disponibles"),
  "theme.switch_mode": keybind("none", "Basculer entre les modes clair et sombre"),
  "theme.mode.lock": keybind("none", "Verrouiller ou déverrouiller le mode du thème"),
  "session.sidebar.toggle": keybind("<leader>b", "Afficher/masquer la barre latérale"),
  "pane.focus.left": keybind("<leader>left", "Focaliser le panneau de session"),
  "pane.focus.right": keybind("<leader>right", "Focaliser le panneau de droite"),
  "terminal.select": keybind("<leader>down", "Sélectionner le terminal"),
  "terminal.toggle": keybind("<leader>t", "Afficher/masquer le panneau du terminal"),
  "terminal.close": keybind("<leader>up", "Fermer le panneau du terminal"),
  "session.toggle.scrollbar": keybind("none", "Afficher/masquer la barre de défilement"),
  "mai.status": keybind("<leader>s", "Afficher l’état"),
  "mai.debug": keybind("none", "Afficher les informations de débogage"),

  "session.export": keybind("<leader>x", "Exporter la session vers l’éditeur"),
  "session.copy": keybind("none", "Copier la transcription de la session"),
  "session.copy.id": keybind("none", "Copier l’ID de la session"),
  "session.move": keybind("none", "Gérer les espaces de travail"),
  "session.new": keybind("<leader>n", "Créer une nouvelle session"),
  "session.list": keybind("<leader>l", "Lister toutes les sessions"),
  "open.menu": keybind("ctrl+o", "Ouvrir les sessions et projets récents"),
  "session.tab.next": keybind("ctrl+tab,alt+down", "Passer à l’onglet ouvert suivant"),
  "session.tab.previous": keybind("ctrl+shift+tab,alt+up", "Passer à l’onglet ouvert précédent"),
  "session.tab.history.back": keybind("none", "Revenir en arrière dans l’historique des onglets"),
  "session.tab.history.forward": keybind("ctrl+i", "Avancer dans l’historique des onglets"),
  "session.tab.next_unread": keybind("alt+shift+down", "Passer à l’onglet non lu suivant"),
  "session.tab.previous_unread": keybind("alt+shift+up", "Passer à l’onglet non lu précédent"),
  "session.tab.close": keybind("<leader>w", "Fermer l’onglet actif"),
  "session.tab.reopen": keybind("ctrl+shift+t", "Rouvrir le dernier onglet fermé"),
  "session.timeline": keybind("<leader>g", "Afficher la chronologie de la session"),
  "session.find": keybind("<leader>f,super+f", "Rechercher dans la session"),
  "session.media.view": keybind("<leader>i", "Voir les médias de la session"),
  "session.fork": keybind("none", "Dupliquer la session depuis un message"),
  "session.rename": keybind("ctrl+r", "Renommer la session"),
  "session.delete": keybind("ctrl+d", "Supprimer la session"),
  // Retain shipped configuration names; session sharing was removed.
  "session.share": keybind("none", "Obsolète : le partage de session a été supprimé"),
  "session.unshare": keybind("none", "Obsolète : le partage de session a été supprimé"),
  "session.interrupt": keybind("escape", "Interrompre la session active"),
  "session.background": keybind("ctrl+b", "Placer les outils bloquants en arrière-plan"),
  "session.compact": keybind("<leader>c", "Compacter la session"),
  "session.aside": keybind("none", "Poser une question annexe"),
  "session.cd": keybind("none", "Changer de répertoire de travail"),
  "session.queued_prompts": keybind("<leader>q", "Gérer les invites en file"),
  "queued_prompt.undo": keybind("ctrl+u", "Annuler l’invite en file"),
  "queued_prompt.delete": keybind("ctrl+d", "Supprimer l’invite en file"),
  "session.toggle.exploration_grouping": keybind("none", "Activer/désactiver le regroupement d’outils liés"),
  "session.verbosity.cycle": keybind("none", "Changer la verbosité de la transcription"),
  "session.child.first": keybind("down", "Afficher/masquer le sélecteur de sous-agents"),
  "session.child.next": keybind("right", "Aller à la session enfant suivante"),
  "session.child.previous": keybind("left", "Aller à la session enfant précédente"),
  "session.parent": keybind("up", "Aller à la session parente"),
  "session.side.back": keybind("escape", "Revenir à la session principale depuis un fil /btw"),
  "session.pin.toggle": keybind("ctrl+f", "Épingler ou désépingler la session"),
  "session.quick_switch.1": keybind("<leader>1", "Aller à la session rapide 1"),
  "session.quick_switch.2": keybind("<leader>2", "Aller à la session rapide 2"),
  "session.quick_switch.3": keybind("<leader>3", "Aller à la session rapide 3"),
  "session.quick_switch.4": keybind("<leader>4", "Aller à la session rapide 4"),
  "session.quick_switch.5": keybind("<leader>5", "Aller à la session rapide 5"),
  "session.quick_switch.6": keybind("<leader>6", "Aller à la session rapide 6"),
  "session.quick_switch.7": keybind("<leader>7", "Aller à la session rapide 7"),
  "session.quick_switch.8": keybind("<leader>8", "Aller à la session rapide 8"),
  "session.quick_switch.9": keybind("<leader>9", "Aller à la session rapide 9"),
  "session.tab.select.1": keybind("<leader>1,ctrl+1", "Aller à l’onglet 1"),
  "session.tab.select.2": keybind("<leader>2,ctrl+2", "Aller à l’onglet 2"),
  "session.tab.select.3": keybind("<leader>3,ctrl+3", "Aller à l’onglet 3"),
  "session.tab.select.4": keybind("<leader>4,ctrl+4", "Aller à l’onglet 4"),
  "session.tab.select.5": keybind("<leader>5,ctrl+5", "Aller à l’onglet 5"),
  "session.tab.select.6": keybind("<leader>6,ctrl+6", "Aller à l’onglet 6"),
  "session.tab.select.7": keybind("<leader>7,ctrl+7", "Aller à l’onglet 7"),
  "session.tab.select.8": keybind("<leader>8,ctrl+8", "Aller à l’onglet 8"),
  "session.tab.select.9": keybind("<leader>9,ctrl+9", "Aller à l’onglet 9"),
  "session.tab.select.10": keybind("<leader>0,ctrl+0", "Aller à l’onglet 10"),

  "stash.delete": keybind("ctrl+d", "Supprimer l’entrée du brouillon"),
  "model.dialog.provider": keybind("ctrl+a", "Ouvrir le compte mAI depuis le dialogue modèle"),
  "model.dialog.favorite": keybind("ctrl+f", "Basculer le statut favori du modèle"),
  // Conservation du nom de configuration existant ; la consommation est déplacée vers /usage.
  "model.dialog.usage": keybind("none", "Obsolète : la consommation a été déplacée vers /usage"),
  "model.list": keybind("<leader>m", "Lister les modèles disponibles"),
  "model.cycle_recent": keybind("f2", "Modèle utilisé récemment suivant"),
  "model.cycle_recent_reverse": keybind("shift+f2", "Modèle utilisé récemment précédent"),
  "model.cycle_favorite": keybind("none", "Modèle favori suivant"),
  "model.cycle_favorite_reverse": keybind("none", "Modèle favori précédent"),
  "mcp.list": keybind("none", "Lister les serveurs MCP"),
  "usage.show": keybind("none", "Voir les limites d’utilisation"),
  "provider.connect": keybind("none", "Connecter une intégration"),
  "agent.list": keybind("<leader>a", "Lister les agents"),
  "agent.cycle": keybind("shift+tab", "Agent suivant"),
  "agent.cycle.reverse": keybind("none", "Agent précédent"),
  "variant.cycle": keybind("ctrl+t", "Changer de variante du modèle"),
  "variant.list": keybind("none", "Lister les variantes du modèle"),

  "session.page.up": keybind("pageup,ctrl+alt+b,kppageup", "Faire défiler d’une page vers le haut"),
  "session.page.down": keybind("pagedown,ctrl+alt+f,kppagedown", "Faire défiler d’une page vers le bas"),
  "session.line.up": keybind("ctrl+alt+y", "Faire défiler d’une ligne vers le haut"),
  "session.line.down": keybind("ctrl+alt+e", "Faire défiler d’une ligne vers le bas"),
  "session.half.page.up": keybind("ctrl+alt+u", "Faire défiler d’une demi-page vers le haut"),
  "session.half.page.down": keybind("ctrl+alt+d", "Faire défiler d’une demi-page vers le bas"),
  "session.first": keybind("ctrl+g,home,alt+home,kphome", "Aller au premier message"),
  "session.last": keybind("ctrl+alt+g,end,kpend", "Aller au dernier message"),
  "session.message.next": keybind("none", "Aller au message suivant"),
  "session.message.previous": keybind("none", "Aller au message précédent"),
  "session.message.user.next": keybind("super+alt+]", "Aller au message utilisateur suivant"),
  "session.message.user.previous": keybind("super+alt+[", "Aller au message utilisateur précédent"),
  "session.messages_last_user": keybind("alt+end", "Aller au dernier message utilisateur"),
  "messages.copy": keybind("<leader>y", "Copier le message"),
  "session.undo": keybind("<leader>u", "Annuler le message"),
  "session.redo": keybind("<leader>r", "Rétablir le message"),
  "session.toggle.thinking": keybind("none", "Afficher/masquer les blocs de réflexion"),

  "prompt.submit": keybind("none", "Envoyer l’invite"),
  "prompt.queue": keybind("<leader>return", "Mettre l’invite en file"),
  "prompt.editor_context.clear": keybind("none", "Effacer le contexte de l’éditeur"),
  "prompt.images.view": keybind("<leader>i", "Voir les pièces jointes image"),
  "prompt.skills": keybind("none", "Ouvrir le sélecteur de compétences"),
  "prompt.stash": keybind("none", "Mettre l’invite en réserve"),
  "prompt.stash.pop": keybind("none", "Restaurer l’invite en réserve"),
  "prompt.stash.list": keybind("none", "Lister les invites en réserve"),

  "prompt.clear": keybind("ctrl+c", "Effacer le champ de saisie"),
  "prompt.paste": keybind({ key: "ctrl+v", preventDefault: false }, "Coller depuis le presse-papiers"),
  "input.submit": keybind("return", "Envoyer la saisie"),
  "input.newline": keybind("shift+return,ctrl+return,alt+return,ctrl+j", "Insérer un saut de ligne"),
  "input.move.left": keybind("left,ctrl+b", "Déplacer le curseur à gauche"),
  "input.move.right": keybind("right,ctrl+f", "Déplacer le curseur à droite"),
  "input.move.up": keybind("up", "Déplacer le curseur vers le haut"),
  "input.move.down": keybind("down", "Déplacer le curseur vers le bas"),
  "input.select.left": keybind("shift+left", "Sélectionner à gauche"),
  "input.select.right": keybind("shift+right", "Sélectionner à droite"),
  "input.select.up": keybind("shift+up", "Sélectionner vers le haut"),
  "input.select.down": keybind("shift+down", "Sélectionner vers le bas"),
  "input.line.home": keybind("ctrl+a", "Aller en début de ligne"),
  "input.line.end": keybind("ctrl+e", "Aller en fin de ligne"),
  "input.select.line.home": keybind("ctrl+shift+a", "Sélectionner jusqu’au début de ligne"),
  "input.select.line.end": keybind("ctrl+shift+e", "Sélectionner jusqu’à la fin de ligne"),
  "input.visual.line.home": keybind("alt+a", "Aller en début de ligne visuelle"),
  "input.visual.line.end": keybind("alt+e", "Aller en fin de ligne visuelle"),
  "input.select.visual.line.home": keybind("alt+shift+a", "Sélectionner jusqu’au début de ligne visuelle"),
  "input.select.visual.line.end": keybind("alt+shift+e", "Sélectionner jusqu’à la fin de ligne visuelle"),
  "input.buffer.home": keybind("none", "Aller au début du tampon"),
  "input.buffer.end": keybind("none", "Aller à la fin du tampon"),
  "input.select.buffer.home": keybind("shift+home", "Sélectionner jusqu’au début du tampon"),
  "input.select.buffer.end": keybind("shift+end", "Sélectionner jusqu’à la fin du tampon"),
  "input.delete.line": keybind("ctrl+shift+d", "Supprimer la ligne"),
  "input.delete.to.line.end": keybind("ctrl+k", "Supprimer jusqu’à la fin de ligne"),
  "input.delete.to.line.start": keybind("ctrl+u", "Supprimer jusqu’au début de ligne"),
  "input.backspace": keybind("backspace,shift+backspace", "Retour arrière"),
  "input.delete": keybind("ctrl+d,delete,shift+delete", "Supprimer le caractère"),
  "input.undo": keybind("ctrl+-,super+z", "Annuler la saisie"),
  "input.redo": keybind("ctrl+.,super+shift+z", "Rétablir la saisie"),
  "input.word.forward": keybind("alt+f,alt+right,ctrl+right", "Avancer d’un mot"),
  "input.word.backward": keybind("alt+b,alt+left,ctrl+left", "Reculer d’un mot"),
  "input.select.word.forward": keybind("alt+shift+f,alt+shift+right", "Sélectionner le mot suivant"),
  "input.select.word.backward": keybind("alt+shift+b,alt+shift+left", "Sélectionner le mot précédent"),
  "input.delete.word.forward": keybind("alt+d,alt+delete,ctrl+delete", "Supprimer le mot suivant"),
  "input.delete.word.backward": keybind("ctrl+w,ctrl+backspace,alt+backspace", "Supprimer le mot précédent"),
  "input.select.all": keybind("super+a", "Tout sélectionner"),
  "prompt.history.previous": keybind("up", "Élément d’historique précédent"),
  "prompt.history.next": keybind("down", "Élément d’historique suivant"),

  "composer.subagent.up": keybind("up", "Sous-agent précédent"),
  "composer.subagent.down": keybind("down", "Sous-agent suivant"),
  "composer.subagent.select": keybind("return", "Aller au sous-agent"),
  "composer.subagent.interrupt": keybind("ctrl+d", "Interrompre le sous-agent"),
  "composer.shell.up": keybind("up", "Shell précédent"),
  "composer.shell.down": keybind("down", "Shell suivant"),
  "composer.shell.select": keybind("return", "Voir la sortie shell"),
  "composer.shell.kill": keybind("ctrl+d", "Arrêter la commande shell"),
  "composer.script.up": keybind("up", "Script précédent"),
  "composer.script.down": keybind("down", "Script suivant"),
  "composer.script.cancel": keybind("ctrl+d", "Annuler le script"),
  "composer.terminal.up": keybind("up,k", "Terminal précédent"),
  "composer.terminal.down": keybind("down,j", "Terminal suivant"),
  "composer.terminal.select": keybind("return", "Sélectionner le terminal"),

  "dialog.select.prev": keybind("up,ctrl+p", "Élément précédent dans la boîte de dialogue"),
  "dialog.select.next": keybind("down,ctrl+n", "Élément suivant dans la boîte de dialogue"),
  "dialog.select.page_up": keybind("pageup", "Monter d’une page dans la boîte de dialogue"),
  "dialog.select.page_down": keybind("pagedown", "Descendre d’une page dans la boîte de dialogue"),
  "dialog.select.home": keybind("home", "Premier élément dans la boîte de dialogue"),
  "dialog.select.end": keybind("end", "Dernier élément dans la boîte de dialogue"),
  "dialog.select.submit": keybind("return", "Valider l’élément sélectionné"),
  "dialog.prompt.submit": keybind("return", "Valider la saisie"),
  "dialog.integration.rename": keybind("ctrl+r", "Renommer le compte d’intégration"),
  "dialog.integration.delete": keybind("ctrl+d", "Supprimer le compte d’intégration"),
  "dialog.integration.copy": keybind("tab", "Copier le lien d’autorisation"),
  "dialog.worktree.generate": keybind("tab", "Générer un nom d’arbre de travail"),
  "dialog.move_session.new": keybind("ctrl+a", "Nouvel arbre de travail"),
  "dialog.move_session.move": keybind("ctrl+m", "Déplacer la session vers l’arbre de travail"),
  "dialog.move_session.delete": keybind("ctrl+d", "Supprimer l’arbre de travail"),
  "dialog.move_session.refresh": keybind("ctrl+r", "Actualiser les arbres de travail"),
  "prompt.autocomplete.prev": keybind("up,ctrl+p", "Élément d’autocomplétion précédent"),
  "prompt.autocomplete.next": keybind("down,ctrl+n", "Élément d’autocomplétion suivant"),
  "prompt.autocomplete.hide": keybind("escape", "Masquer l’autocomplétion"),
  "prompt.autocomplete.select": keybind("return", "Sélectionner l’élément d’autocomplétion"),
  "prompt.autocomplete.complete": keybind("tab", "Compléter l’élément d’autocomplétion"),
  "permission.prompt.fullscreen": keybind("ctrl+f", "Basculer la permission en plein écran"),
  "plugins.toggle": keybind("return", "Activer/désactiver le plugin"),
  "dialog.mcp.toggle": keybind("space", "Activer/désactiver le serveur MCP"),
  "dialog.plugins.error": keybind("space", "Voir l’erreur du plugin"),
  "dialog.plugins.update": keybind("ctrl+u", "Mettre à jour le plugin"),
  "dialog.plugins.check": keybind("ctrl+r", "Vérifier les mises à jour du plugin"),

  "terminal.suspend": keybind("ctrl+z", "Suspendre le terminal"),
  "terminal.title.toggle": keybind("none", "Activer/désactiver le titre du terminal"),
  "plugins.list": keybind("none", "Ouvrir le gestionnaire de plugins"),

  "which-key.toggle": keybind("ctrl+alt+k", "Afficher/masquer le panneau des raccourcis"),
  "which-key.layout.toggle": keybind("ctrl+alt+shift+k", "Changer la disposition du panneau des raccourcis"),
  "which-key.pending.toggle": keybind("ctrl+alt+shift+p", "Afficher/masquer les raccourcis en attente"),
  "which-key.group.previous": keybind("ctrl+alt+left,ctrl+alt+[", "Groupe de raccourcis précédent"),
  "which-key.group.next": keybind("ctrl+alt+right,ctrl+alt+]", "Groupe de raccourcis suivant"),
  "which-key.scroll.up": keybind("ctrl+alt+up,ctrl+alt+p", "Faire défiler les raccourcis vers le haut"),
  "which-key.scroll.down": keybind("ctrl+alt+down,ctrl+alt+n", "Faire défiler les raccourcis vers le bas"),
  "which-key.page.up": keybind("ctrl+alt+pageup", "Page précédente des raccourcis"),
  "which-key.page.down": keybind("ctrl+alt+pagedown", "Page suivante des raccourcis"),
  "which-key.home": keybind("ctrl+alt+home", "Premier raccourci"),
  "which-key.end": keybind("ctrl+alt+end", "Dernier raccourci"),

  "media.pip.toggle": keybind("<leader>p", "Lire ou mettre en pause la vidéo en incrustation"),
  "media.pip.expand": keybind("<leader>o", "Ouvrir la vidéo en incrustation dans le lecteur média"),
  "media.pip.close": keybind("none", "Fermer la vidéo en incrustation"),
} satisfies Record<string, Definition>

type KeybindName = keyof typeof Definitions
const KeybindNames = new Set<string>(Object.keys(Definitions))

export const KeybindOverrides = Schema.Struct(
  Object.fromEntries(
    Object.entries(Definitions).map(([name, item]) => [
      name,
      Schema.optional(BindingValueSchema).annotate({ description: item.description }),
    ]),
  ),
).annotate({ description: "TUI keybinding overrides" })
export const Descriptions = Object.fromEntries(
  Object.entries(Definitions).map(([name, item]) => [name, item.description]),
) as Record<KeybindName, string>

export type Keybinds = { [K in KeybindName]: BindingValueSchema }
export type KeybindOverrides = Partial<Keybinds>
export type BindingLookupView = {
  readonly bindings: readonly Binding<Renderable, KeyEvent>[]
  get(command: string): readonly Binding<Renderable, KeyEvent>[]
  has(command: string): boolean
  gather(name: string, commands: readonly string[]): readonly Binding<Renderable, KeyEvent>[]
  pick(name: string, commands: readonly string[]): Binding<Renderable, KeyEvent>[]
  omit(name: string, commands: readonly string[]): Binding<Renderable, KeyEvent>[]
}

export function toBindingConfig(keybinds: Keybinds): BindingConfig<Renderable, KeyEvent> {
  return Object.fromEntries(Object.entries(keybinds)) as BindingConfig<Renderable, KeyEvent>
}

const decodeBindingValue = Schema.decodeUnknownSync(BindingValueSchema)

export function defaultValue(name: KeybindName) {
  return Definitions[name].default
}

export function parse(keybinds: KeybindOverrides): Keybinds {
  const invalid = unknownKeys(keybinds)
  if (invalid.length) throw new Error(`Unrecognized keybind${invalid.length === 1 ? "" : "s"}: ${invalid.join(", ")}`)
  return Object.fromEntries(
    Object.entries(Definitions).map(([name, item]) => {
      const value = decodeBindingValue(keybinds[name as KeybindName] ?? item.default)
      // "none" inside an array disables that entry instead of becoming the key sequence n-o-n-e.
      return [name, Array.isArray(value) ? value.filter((entry) => entry !== "none") : value]
    }),
  ) as Keybinds
}

export function unknownKeys(input: object) {
  return Object.keys(input).filter((key) => !KeybindNames.has(key))
}

export function bindingDefaults(): BindingDefaults<Renderable, KeyEvent> {
  return ({ command, binding }) => {
    if (binding.desc !== undefined) return
    return { desc: Descriptions[command as KeybindName] }
  }
}
