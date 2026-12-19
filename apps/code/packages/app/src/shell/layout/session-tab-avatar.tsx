import type { LocalProject } from "@/shell/state/layout"
import {
  displayName,
  getProjectAvatarGenerated,
  getProjectAvatarSource,
  getProjectAvatarVariant,
  ProjectAvatar,
} from "@mdevs/mai-ui/project-avatar"

// The project avatar never changes while a session works: callers show `ActivityRing` at the row's trailing edge, as
// session tabs do.
export function SessionTabAvatarView(props: {
  project?: LocalProject
  projectID?: string
  directory: string
  unread: boolean
  label?: string
}) {
  const target = () => props.project ?? { id: props.projectID, worktree: props.directory }

  return (
    <ProjectAvatar
      fallback={displayName(target())}
      src={getProjectAvatarSource(target().id, props.project?.icon)}
      variant={getProjectAvatarVariant(props.project?.icon?.color)}
      generated={getProjectAvatarGenerated(target())}
      label={props.label}
      unread={props.unread}
    />
  )
}
