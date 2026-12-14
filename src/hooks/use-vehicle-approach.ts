"use client";

import useSWR from "swr";
import type { VehicleApproachResult } from "@/lib/types";
import type { VehicleApproachCandidate } from "@/lib/vehicle-approach-server";

export function useVehicleApproach(
  candidates: VehicleApproachCandidate[]
): Record<string, VehicleApproachResult> {
  const sortedKeys = candidates
    .map((c) => c.key)
    .sort()
    .join(",");

  const { data } = useSWR(
    sortedKeys ? `vehicle-approach-${sortedKeys}` : null,
    async () => {
      const res = await fetch("/api/vehicle-approach", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ candidates }),
      });
      if (!res.ok) return {};
      const json = (await res.json()) as {
        results?: Record<string, VehicleApproachResult>;
      };
      return json.results ?? {};
    },
    {
      refreshInterval: 15_000,
      revalidateOnFocus: false,
      keepPreviousData: true,
    }
  );

  return data ?? {};
}
