// Catalogue de fournisseurs réduit exclusivement au fournisseur unique mAI.

export const iconNames = ["mai", "synthetic"] as const

export type IconName = (typeof iconNames)[number]
