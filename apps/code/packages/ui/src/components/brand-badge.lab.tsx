import { BrandBadge } from "./brand-badge"

export default {
  title: "UI/BrandBadge",
  id: "components-brand-badge",
  component: BrandBadge,
}

export const Default = {
  render: () => <BrandBadge version="1.0.0" pulse />,
}

export const BetaChannel = {
  render: () => <BrandBadge version="1.0.0-beta.1" channel="beta" />,
}
