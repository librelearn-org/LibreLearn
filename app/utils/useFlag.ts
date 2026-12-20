import { useQuery } from "@tanstack/react-query";
import { FLAG_DEFAULTS, type FlagId } from "~/utils/flags";
import { useTRPC } from "~/utils/trpc/react";

export function useFlags() {
  const trpc = useTRPC();
  return useQuery(
    trpc.flags.getMyFlags.queryOptions(undefined, {
      staleTime: 5 * 60 * 1000,
    }),
  );
}

export function useFlag(
  flagId: FlagId,
  fallback = FLAG_DEFAULTS[flagId],
): boolean {
  const { data } = useFlags();
  return data?.[flagId] ?? fallback;
}
