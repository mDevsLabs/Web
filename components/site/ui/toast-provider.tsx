"use client";

import {
  ToastProvider as MdevsToastProvider,
  type ToastInput,
  useToast,
} from "@mdevs/ui/primitives/toast-provider";
import { type ReactNode, useEffect } from "react";

type ToastOptions = {
  duration?: number;
  description?: string;
  id?: string;
};

type ToastApi = ((message: string, options?: ToastOptions) => string) & {
  dismiss: (id?: string) => void;
  error: (message: string, options?: ToastOptions) => string;
  loading: (message: string, options?: ToastOptions) => string;
  success: (message: string, options?: ToastOptions) => string;
  warning: (message: string, options?: ToastOptions) => string;
};

let activeNotify: ((input: ToastInput) => string) | null = null;
let activeDismiss: ((id: string) => void) | null = null;

function dispatchToast(
  message: string,
  tone: ToastInput["tone"],
  options?: ToastOptions
): string {
  if (!activeNotify) {
    return "";
  }
  return activeNotify({
    description: options?.description,
    duration: options?.duration,
    title: message,
    tone,
  });
}

export const toast: ToastApi = Object.assign(
  (message: string, options?: ToastOptions) =>
    dispatchToast(message, "info", options),
  {
    dismiss: (id?: string) => {
      if (id && activeDismiss) {
        activeDismiss(id);
      }
    },
    error: (message: string, options?: ToastOptions) =>
      dispatchToast(message, "danger", options),
    loading: (message: string, options?: ToastOptions) =>
      dispatchToast(message, "info", {
        duration: options?.duration ?? 4000,
        ...options,
      }),
    success: (message: string, options?: ToastOptions) =>
      dispatchToast(message, "success", options),
    warning: (message: string, options?: ToastOptions) =>
      dispatchToast(message, "warning", options),
  }
);

function ToastBridge() {
  const { dismiss, notify } = useToast();

  useEffect(() => {
    activeNotify = notify;
    activeDismiss = dismiss;
    return () => {
      if (activeNotify === notify) activeNotify = null;
      if (activeDismiss === dismiss) activeDismiss = null;
    };
  }, [dismiss, notify]);

  return null;
}

export function ToastProvider({ children }: { children: ReactNode }) {
  return (
    <MdevsToastProvider>
      <ToastBridge />
      {children}
    </MdevsToastProvider>
  );
}

export { useToast };
