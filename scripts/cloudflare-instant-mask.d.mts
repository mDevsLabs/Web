export type InstantMaskOptions = {
  label?: string;
  silent?: boolean;
};

export type InstantMaskHandle = {
  maskedCount: number;
  restore: () => void;
};

export declare function isCloudflareBuildTarget(
  env?: Record<string, string | undefined>
): boolean;

export declare function maskInstantExports(
  rootDir: string,
  options?: InstantMaskOptions
): InstantMaskHandle;
