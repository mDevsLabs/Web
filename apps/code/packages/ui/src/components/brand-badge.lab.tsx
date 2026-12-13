import { BrandBadge } from "./brand-badge"

export default {
  title: "UI/BrandBadge",
  id: "components-brand-badge",
  component: BrandBadge,
}

export const Default = {
  render: () => <BrandBadge version="0.9.8" pulse />,
}

export const BetaChannel = {
  render: () => <BrandBadge version="0.9.8-beta.1" channel="beta" />,
}
