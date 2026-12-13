export * as TuiKeybind from "./keybind"

import type { KeyEvent, Renderable } from "@opentui/core"
import type { Binding } from "@opentui/keymap"
import type { BindingCommandMap, BindingConfig, BindingDefaults } from "@opentui/keymap/extras"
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
])
export type BindingValueSchema = Schema.Schema.Type<typeof BindingValueSchema>

type Definition = {
  default: BindingValueSchema
  description: string
}

export const LeaderDefault = "ctrl+x"

const keybind = (value: Definition["default"], description: string): Definition => ({ default: value, description })

export const Definitions = {
  leader: keybind(LeaderDefault, "Touche préfixe pour les combinaisons de raccourcis"),

  app_exit: keybind("ctrl+c,ctrl+d,<leader>q", "Quitter l’application"),
  app_debug: keybind("none", "Afficher/masquer le panneau de débogage"),
  app_console: keybind("none", "Afficher/masquer la console"),
  app_heap_snapshot: keybind("none", "Écrire un cliché mémoire"),
  app_toggle_animations: keybind("none", "Activer/désactiver les animations"),
  app_toggle_file_context: keybind("none", "Afficher/masquer le contexte de fichier"),
  app_toggle_diffwrap: keybind("none", "Activer/désactiver le retour à la ligne dans les diffs"),
  app_toggle_paste_summary: keybind("none", "Activer/désactiver le résumé de collage"),
  command_list: keybind("ctrl+p", "Lister les commandes disponibles"),
  help_show: keybind("none", "Ouvrir la boîte d’aide"),
  docs_open: keybind("none", "Ouvrir la documentation"),
  diff_open: keybind("none", "Ouvrir le lecteur de diff"),
  diff_close: keybind("escape,q", "Fermer le lecteur de diff"),
  diff_toggle: keybind("enter,space", "Développer/réduire l’élément du diff"),
  diff_expand: keybind("right", "Développer l’élément du diff"),
  diff_expand_all: keybind("E", "Développer tous les dossiers du diff"),
  diff_collapse: keybind("left", "Réduire l’élément du diff"),
  diff_switch_focus: keybind("tab", "Changer le focus du lecteur de diff"),
  diff_next_hunk: keybind("]", "Aller au hunk suivant"),
  diff_previous_hunk: keybind("[", "Aller au hunk précédent"),
  diff_next_file: keybind("n", "Aller au fichier suivant"),
  diff_previous_file: keybind("p", "Aller au fichier précédent"),
  diff_toggle_file_tree: keybind("b", "Afficher/masquer l’arborescence des fichiers"),
  diff_single_patch: keybind("s", "Basculer la vue par fichier unique"),
  diff_switch_source: keybind("d", "Changer la source du diff"),
  diff_toggle_view: keybind("v", "Basculer la vue scindée ou unifiée"),
  diff_help: keybind("?", "Afficher les raccourcis du lecteur de diff"),

  editor_open: keybind("<leader>e", "Ouvrir l’éditeur externe"),
  theme_list: keybind("<leader>t", "Lister les thèmes disponibles"),
  theme_switch_mode: keybind("none", "Basculer entre les modes clair et sombre"),
  theme_mode_lock: keybind("none", "Verrouiller ou déverrouiller le mode du thème"),
  sidebar_toggle: keybind("<leader>b", "Afficher/masquer la barre latérale"),
  scrollbar_toggle: keybind("none", "Afficher/masquer la barre de défilement"),
  status_view: keybind("<leader>s", "Afficher l’état"),
  debug_view: keybind("none", "Afficher les informations de débogage"),

  session_export: keybind("<leader>x", "Exporter la session vers l’éditeur"),
  session_copy: keybind("none", "Copier la transcription de la session"),
  session_move: keybind("none", "Déplacer la session"),
  session_new: keybind("<leader>n", "Créer une nouvelle session"),
  session_list: keybind("<leader>l", "Lister toutes les sessions"),
  open_menu: keybind("ctrl+o", "Ouvrir les sessions et projets récents"),
  session_tab_next: keybind("ctrl+tab,alt+down", "Passer à l’onglet ouvert suivant"),
  session_tab_previous: keybind("ctrl+shift+tab,alt+up", "Passer à l’onglet ouvert précédent"),
  session_tab_next_unread: keybind("alt+shift+down", "Passer à l’onglet non lu suivant"),
  session_tab_previous_unread: keybind("alt+shift+up", "Passer à l’onglet non lu précédent"),
  session_tab_close: keybind("<leader>w", "Fermer l’onglet actif"),
  session_tab_reopen: keybind("ctrl+shift+t", "Rouvrir le dernier onglet fermé"),
  session_timeline: keybind("<leader>g", "Afficher la chronologie de la session"),
  session_fork: keybind("none", "Dupliquer la session depuis un message"),
  session_rename: keybind("ctrl+r", "Renommer la session"),
  session_delete: keybind("ctrl+d", "Supprimer la session"),
  session_share: keybind("none", "Obsolète : le partage de session a été supprimé"),
  session_unshare: keybind("none", "Obsolète : le partage de session a été supprimé"),
  session_interrupt: keybind("escape", "Interrompre la session active"),
  session_background: keybind("ctrl+b", "Placer les outils bloquants en arrière-plan"),
  session_compact: keybind("<leader>c", "Compacter la session"),
  session_queued_prompts: keybind("<leader>q", "Voir les invites en file"),
  queued_prompt_delete: keybind("ctrl+d", "Supprimer l’invite en file"),
  session_child_first: keybind("down", "Afficher/masquer le sélecteur de sous-agents"),
  session_parent: keybind("up", "Aller à la session parente"),
  session_pin_toggle: keybind("ctrl+f", "Épingler ou désépingler la session"),
  session_quick_switch_1: keybind("<leader>1", "Aller à la session rapide 1"),
  session_quick_switch_2: keybind("<leader>2", "Aller à la session rapide 2"),
  session_quick_switch_3: keybind("<leader>3", "Aller à la session rapide 3"),
  session_quick_switch_4: keybind("<leader>4", "Aller à la session rapide 4"),
  session_quick_switch_5: keybind("<leader>5", "Aller à la session rapide 5"),
  session_quick_switch_6: keybind("<leader>6", "Aller à la session rapide 6"),
  session_quick_switch_7: keybind("<leader>7", "Aller à la session rapide 7"),
  session_quick_switch_8: keybind("<leader>8", "Aller à la session rapide 8"),
  session_quick_switch_9: keybind("<leader>9", "Aller à la session rapide 9"),
  session_tab_select_1: keybind("<leader>1,ctrl+1", "Aller à l’onglet 1"),
  session_tab_select_2: keybind("<leader>2,ctrl+2", "Aller à l’onglet 2"),
  session_tab_select_3: keybind("<leader>3,ctrl+3", "Aller à l’onglet 3"),
  session_tab_select_4: keybind("<leader>4,ctrl+4", "Aller à l’onglet 4"),
  session_tab_select_5: keybind("<leader>5,ctrl+5", "Aller à l’onglet 5"),
  session_tab_select_6: keybind("<leader>6,ctrl+6", "Aller à l’onglet 6"),
  session_tab_select_7: keybind("<leader>7,ctrl+7", "Aller à l’onglet 7"),
  session_tab_select_8: keybind("<leader>8,ctrl+8", "Aller à l’onglet 8"),
  session_tab_select_9: keybind("<leader>9,ctrl+9", "Aller à l’onglet 9"),
  session_tab_select_10: keybind("<leader>0,ctrl+0", "Aller à l’onglet 10"),

  stash_delete: keybind("ctrl+d", "Supprimer l’entrée du brouillon"),
  model_provider_list: keybind("ctrl+a", "Ouvrir le compte mAI depuis le dialogue modèle"),
  model_favorite_toggle: keybind("ctrl+f", "Basculer le statut favori du modèle"),
  model_list: keybind("<leader>m", "Lister les modèles disponibles"),
  model_cycle_recent: keybind("f2", "Modèle utilisé récemment suivant"),
  model_cycle_recent_reverse: keybind("shift+f2", "Modèle utilisé récemment précédent"),
  model_cycle_favorite: keybind("none", "Modèle favori suivant"),
  model_cycle_favorite_reverse: keybind("none", "Modèle favori précédent"),
  mcp_list: keybind("none", "Lister les serveurs MCP"),
  provider_connect: keybind("none", "Connecter une intégration"),
  agent_list: keybind("<leader>a", "Lister les agents"),
  agent_cycle: keybind("shift+tab", "Agent suivant"),
  agent_cycle_reverse: keybind("none", "Agent précédent"),
  variant_cycle: keybind("ctrl+t", "Changer de variante du modèle"),
  variant_list: keybind("none", "Lister les variantes du modèle"),

  messages_page_up: keybind("pageup,ctrl+alt+b", "Faire défiler d’une page vers le haut"),
  messages_page_down: keybind("pagedown,ctrl+alt+f", "Faire défiler d’une page vers le bas"),
  messages_line_up: keybind("ctrl+alt+y", "Faire défiler d’une ligne vers le haut"),
  messages_line_down: keybind("ctrl+alt+e", "Faire défiler d’une ligne vers le bas"),
  messages_half_page_up: keybind("ctrl+alt+u", "Faire défiler d’une demi-page vers le haut"),
  messages_half_page_down: keybind("ctrl+alt+d", "Faire défiler d’une demi-page vers le bas"),
  messages_first: keybind("ctrl+g,home,alt+home", "Aller au premier message"),
  messages_last: keybind("ctrl+alt+g,end", "Aller au dernier message"),
  messages_next: keybind("none", "Aller au message suivant"),
  messages_previous: keybind("none", "Aller au message précédent"),
  messages_next_user: keybind("none", "Aller au message utilisateur suivant"),
  messages_previous_user: keybind("none", "Aller au message utilisateur précédent"),
  messages_last_user: keybind("alt+end", "Aller au dernier message utilisateur"),
  messages_copy: keybind("<leader>y", "Copier le message"),
  messages_undo: keybind("<leader>u", "Annuler le message"),
  messages_redo: keybind("<leader>r", "Rétablir le message"),
  display_thinking: keybind("none", "Afficher/masquer les blocs de réflexion"),

  prompt_submit: keybind("none", "Envoyer l’invite"),
  prompt_queue: keybind("<leader>return", "Mettre l’invite en file"),
  prompt_editor_context_clear: keybind("none", "Effacer le contexte de l’éditeur"),
  prompt_images_view: keybind("<leader>i", "Voir les pièces jointes image"),
  prompt_skills: keybind("none", "Ouvrir le sélecteur de compétences"),
  prompt_stash: keybind("none", "Mettre l’invite en réserve"),
  prompt_stash_pop: keybind("none", "Restaurer l’invite en réserve"),
  prompt_stash_list: keybind("none", "Lister les invites en réserve"),

  input_clear: keybind("ctrl+c", "Effacer le champ de saisie"),
  input_paste: keybind({ key: "ctrl+v", preventDefault: false }, "Coller depuis le presse-papiers"),
  input_submit: keybind("return", "Envoyer la saisie"),
  input_newline: keybind("shift+return,ctrl+return,alt+return,ctrl+j", "Insérer un saut de ligne"),
  input_move_left: keybind("left,ctrl+b", "Déplacer le curseur à gauche"),
  input_move_right: keybind("right,ctrl+f", "Déplacer le curseur à droite"),
  input_move_up: keybind("up", "Déplacer le curseur vers le haut"),
  input_move_down: keybind("down", "Déplacer le curseur vers le bas"),
  input_select_left: keybind("shift+left", "Sélectionner à gauche"),
  input_select_right: keybind("shift+right", "Sélectionner à droite"),
  input_select_up: keybind("shift+up", "Sélectionner vers le haut"),
  input_select_down: keybind("shift+down", "Sélectionner vers le bas"),
  input_line_home: keybind("ctrl+a", "Aller en début de ligne"),
  input_line_end: keybind("ctrl+e", "Aller en fin de ligne"),
  input_select_line_home: keybind("ctrl+shift+a", "Sélectionner jusqu’au début de ligne"),
  input_select_line_end: keybind("ctrl+shift+e", "Sélectionner jusqu’à la fin de ligne"),
  input_visual_line_home: keybind("alt+a", "Aller en début de ligne visuelle"),
  input_visual_line_end: keybind("alt+e", "Aller en fin de ligne visuelle"),
  input_select_visual_line_home: keybind("alt+shift+a", "Sélectionner jusqu’au début de ligne visuelle"),
  input_select_visual_line_end: keybind("alt+shift+e", "Sélectionner jusqu’à la fin de ligne visuelle"),
  input_buffer_home: keybind("none", "Aller au début du tampon"),
  input_buffer_end: keybind("none", "Aller à la fin du tampon"),
  input_select_buffer_home: keybind("shift+home", "Sélectionner jusqu’au début du tampon"),
  input_select_buffer_end: keybind("shift+end", "Sélectionner jusqu’à la fin du tampon"),
  input_delete_line: keybind("ctrl+shift+d", "Supprimer la ligne"),
  input_delete_to_line_end: keybind("ctrl+k", "Supprimer jusqu’à la fin de ligne"),
  input_delete_to_line_start: keybind("ctrl+u", "Supprimer jusqu’au début de ligne"),
  input_backspace: keybind("backspace,shift+backspace", "Retour arrière"),
  input_delete: keybind("ctrl+d,delete,shift+delete", "Supprimer le caractère"),
  input_undo: keybind("ctrl+-,super+z", "Annuler la saisie"),
  input_redo: keybind("ctrl+.,super+shift+z", "Rétablir la saisie"),
  input_word_forward: keybind("alt+f,alt+right,ctrl+right", "Avancer d’un mot"),
  input_word_backward: keybind("alt+b,alt+left,ctrl+left", "Reculer d’un mot"),
  input_select_word_forward: keybind("alt+shift+f,alt+shift+right", "Sélectionner le mot suivant"),
  input_select_word_backward: keybind("alt+shift+b,alt+shift+left", "Sélectionner le mot précédent"),
  input_delete_word_forward: keybind("alt+d,alt+delete,ctrl+delete", "Supprimer le mot suivant"),
  input_delete_word_backward: keybind("ctrl+w,ctrl+backspace,alt+backspace", "Supprimer le mot précédent"),
  input_select_all: keybind("super+a", "Tout sélectionner"),
  history_previous: keybind("up", "Élément d’historique précédent"),
  history_next: keybind("down", "Élément d’historique suivant"),

  "dialog.select.prev": keybind("up,ctrl+p", "Élément précédent dans la boîte de dialogue"),
  "dialog.select.next": keybind("down,ctrl+n", "Élément suivant dans la boîte de dialogue"),
  "dialog.select.page_up": keybind("pageup", "Monter d’une page dans la boîte de dialogue"),
  "dialog.select.page_down": keybind("pagedown", "Descendre d’une page dans la boîte de dialogue"),
  "dialog.select.home": keybind("home", "Premier élément dans la boîte de dialogue"),
  "dialog.select.end": keybind("end", "Dernier élément dans la boîte de dialogue"),
  "dialog.select.submit": keybind("return", "Valider l’élément sélectionné"),
  "dialog.prompt.submit": keybind("return", "Valider la saisie"),
  "dialog.project_copy.generate": keybind("tab", "Générer un nom de copie de projet"),
  "dialog.move_session.new": keybind("ctrl+m", "Nouvelle copie de projet"),
  "dialog.move_session.delete": keybind("ctrl+d", "Supprimer la copie de projet"),
  "dialog.move_session.refresh": keybind("ctrl+r", "Actualiser les copies de projet"),
  "prompt.autocomplete.prev": keybind("up,ctrl+p", "Élément d’autocomplétion précédent"),
  "prompt.autocomplete.next": keybind("down,ctrl+n", "Élément d’autocomplétion suivant"),
  "prompt.autocomplete.hide": keybind("escape", "Masquer l’autocomplétion"),
  "prompt.autocomplete.select": keybind("return", "Sélectionner l’élément d’autocomplétion"),
  "prompt.autocomplete.complete": keybind("tab", "Compléter l’élément d’autocomplétion"),
  "permission.prompt.fullscreen": keybind("ctrl+f", "Basculer la permission en plein écran"),
  "plugins.toggle": keybind("return", "Activer/désactiver le plugin"),
  "dialog.mcp.toggle": keybind("space", "Activer/désactiver le serveur MCP"),

  terminal_suspend: keybind("ctrl+z", "Suspendre le terminal"),
  terminal_title_toggle: keybind("none", "Activer/désactiver le titre du terminal"),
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
export const CommandMap = {
  app_exit: "app.exit",
  app_debug: "app.debug",
  app_console: "app.console",
  app_heap_snapshot: "app.heap_snapshot",
  app_toggle_animations: "app.toggle.animations",
  app_toggle_file_context: "app.toggle.file_context",
  app_toggle_diffwrap: "app.toggle.diffwrap",
  app_toggle_paste_summary: "app.toggle.paste_summary",
  command_list: "command.palette.show",
  help_show: "help.show",
  docs_open: "docs.open",
  diff_open: "diff.open",
  diff_close: "diff.close",
  diff_toggle: "diff.toggle",
  diff_expand: "diff.expand",
  diff_expand_all: "diff.expand_all",
  diff_collapse: "diff.collapse",
  diff_switch_focus: "diff.switch_focus",
  diff_next_hunk: "diff.next_hunk",
  diff_previous_hunk: "diff.previous_hunk",
  diff_next_file: "diff.next_file",
  diff_previous_file: "diff.previous_file",
  diff_toggle_file_tree: "diff.toggle_file_tree",
  diff_single_patch: "diff.single_patch",
  diff_switch_source: "diff.switch_source",
  diff_toggle_view: "diff.toggle_view",
  diff_help: "diff.help",
  editor_open: "prompt.editor",
  theme_list: "theme.switch",
  theme_switch_mode: "theme.switch_mode",
  theme_mode_lock: "theme.mode.lock",
  sidebar_toggle: "session.sidebar.toggle",
  scrollbar_toggle: "session.toggle.scrollbar",
  status_view: "mai.status",
  debug_view: "mai.debug",
  session_export: "session.export",
  session_copy: "session.copy",
  session_move: "session.move",
  session_new: "session.new",
  session_list: "session.list",
  open_menu: "open.menu",
  session_tab_next: "session.tab.next",
  session_tab_previous: "session.tab.previous",
  session_tab_next_unread: "session.tab.next_unread",
  session_tab_previous_unread: "session.tab.previous_unread",
  session_tab_close: "session.tab.close",
  session_tab_reopen: "session.tab.reopen",
  session_timeline: "session.timeline",
  session_fork: "session.fork",
  session_rename: "session.rename",
  session_delete: "session.delete",
  session_share: "session.share",
  session_unshare: "session.unshare",
  session_interrupt: "session.interrupt",
  session_background: "session.background",
  session_compact: "session.compact",
  session_queued_prompts: "session.queued_prompts",
  queued_prompt_delete: "queued_prompt.delete",
  session_child_first: "session.child.first",
  session_parent: "session.parent",
  session_pin_toggle: "session.pin.toggle",
  session_quick_switch_1: "session.quick_switch.1",
  session_quick_switch_2: "session.quick_switch.2",
  session_quick_switch_3: "session.quick_switch.3",
  session_quick_switch_4: "session.quick_switch.4",
  session_quick_switch_5: "session.quick_switch.5",
  session_quick_switch_6: "session.quick_switch.6",
  session_quick_switch_7: "session.quick_switch.7",
  session_quick_switch_8: "session.quick_switch.8",
  session_quick_switch_9: "session.quick_switch.9",
  session_tab_select_1: "session.tab.select.1",
  session_tab_select_2: "session.tab.select.2",
  session_tab_select_3: "session.tab.select.3",
  session_tab_select_4: "session.tab.select.4",
  session_tab_select_5: "session.tab.select.5",
  session_tab_select_6: "session.tab.select.6",
  session_tab_select_7: "session.tab.select.7",
  session_tab_select_8: "session.tab.select.8",
  session_tab_select_9: "session.tab.select.9",
  session_tab_select_10: "session.tab.select.10",
  stash_delete: "stash.delete",
  model_provider_list: "model.dialog.provider",
  model_favorite_toggle: "model.dialog.favorite",
  model_list: "model.list",
  model_cycle_recent: "model.cycle_recent",
  model_cycle_recent_reverse: "model.cycle_recent_reverse",
  model_cycle_favorite: "model.cycle_favorite",
  model_cycle_favorite_reverse: "model.cycle_favorite_reverse",
  mcp_list: "mcp.list",
  provider_connect: "provider.connect",
  agent_list: "agent.list",
  agent_cycle: "agent.cycle",
  agent_cycle_reverse: "agent.cycle.reverse",
  variant_cycle: "variant.cycle",
  variant_list: "variant.list",
  messages_page_up: "session.page.up",
  messages_page_down: "session.page.down",
  messages_line_up: "session.line.up",
  messages_line_down: "session.line.down",
  messages_half_page_up: "session.half.page.up",
  messages_half_page_down: "session.half.page.down",
  messages_first: "session.first",
  messages_last: "session.last",
  messages_next: "session.message.next",
  messages_previous: "session.message.previous",
  messages_next_user: "session.message.user.next",
  messages_previous_user: "session.message.user.previous",
  messages_last_user: "session.messages_last_user",
  messages_copy: "messages.copy",
  messages_undo: "session.undo",
  messages_redo: "session.redo",
  display_thinking: "session.toggle.thinking",
  prompt_submit: "prompt.submit",
  prompt_queue: "prompt.queue",
  prompt_editor_context_clear: "prompt.editor_context.clear",
  prompt_images_view: "prompt.images.view",
  prompt_skills: "prompt.skills",
  prompt_stash: "prompt.stash",
  prompt_stash_pop: "prompt.stash.pop",
  prompt_stash_list: "prompt.stash.list",
  input_clear: "prompt.clear",
  input_paste: "prompt.paste",
  input_submit: "input.submit",
  input_newline: "input.newline",
  input_move_left: "input.move.left",
  input_move_right: "input.move.right",
  input_move_up: "input.move.up",
  input_move_down: "input.move.down",
  input_select_left: "input.select.left",
  input_select_right: "input.select.right",
  input_select_up: "input.select.up",
  input_select_down: "input.select.down",
  input_line_home: "input.line.home",
  input_line_end: "input.line.end",
  input_select_line_home: "input.select.line.home",
  input_select_line_end: "input.select.line.end",
  input_visual_line_home: "input.visual.line.home",
  input_visual_line_end: "input.visual.line.end",
  input_select_visual_line_home: "input.select.visual.line.home",
  input_select_visual_line_end: "input.select.visual.line.end",
  input_buffer_home: "input.buffer.home",
  input_buffer_end: "input.buffer.end",
  input_select_buffer_home: "input.select.buffer.home",
  input_select_buffer_end: "input.select.buffer.end",
  input_delete_line: "input.delete.line",
  input_delete_to_line_end: "input.delete.to.line.end",
  input_delete_to_line_start: "input.delete.to.line.start",
  input_backspace: "input.backspace",
  input_delete: "input.delete",
  input_undo: "input.undo",
  input_redo: "input.redo",
  input_word_forward: "input.word.forward",
  input_word_backward: "input.word.backward",
  input_select_word_forward: "input.select.word.forward",
  input_select_word_backward: "input.select.word.backward",
  input_delete_word_forward: "input.delete.word.forward",
  input_delete_word_backward: "input.delete.word.backward",
  input_select_all: "input.select.all",
  history_previous: "prompt.history.previous",
  history_next: "prompt.history.next",
  terminal_suspend: "terminal.suspend",
  terminal_title_toggle: "terminal.title.toggle",
} satisfies BindingCommandMap
const CommandDescriptions = Object.fromEntries(
  Object.entries(Definitions).map(([name, item]) => [
    CommandMap[name as keyof typeof CommandMap] ?? name,
    item.description,
  ]),
) as Record<string, string>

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
    return { desc: CommandDescriptions[command] }
  }
}
