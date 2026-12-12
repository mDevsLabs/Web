import { ProgressBar } from "./progress-bar"

export default {
  title: "UI/ProgressBar",
  id: "components-progress-bar",
  component: ProgressBar,
}

export const Determinate = {
  render: () => (
    <div class="w-80">
      <ProgressBar label="Téléchargement de mAI Code" detail="18,4 / 28,0 Mo" value={66} />
    </div>
  ),
}

export const Indeterminate = {
  render: () => (
    <div class="w-80">
      <ProgressBar label="Vérification SHA-256" indeterminate />
    </div>
  ),
}
