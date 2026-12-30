"use client";

import useSWR from "swr";
import type { ProjectRole } from "@/lib/projects/permissions";
import { fetcher } from "@/lib/utils";

export type ProjectLite = {
  chatCount?: number;
  color: string;
  defaultModel?: string | null;
  icon: string;
  id: string;
  memberCount?: number;
  name: string;
  pageCount?: number;
  role?: ProjectRole;
};

export function useProjects() {
  const { data, error, isLoading, mutate } = useSWR<{
    projects: ProjectLite[];
  }>("/api/projects", fetcher, {
    dedupingInterval: 30_000,
    revalidateOnFocus: false,
  });
  return {
    error,
    isLoading,
    mutate,
    projects: data?.projects ?? [],
  };
}
