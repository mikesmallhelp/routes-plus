"use client";

import useSWR from "swr";
import type { StopDepartureInfo } from "@/lib/types";

export function useStopDepartures(
  stopGtfsId: string | undefined,
  afterTime: string | undefined,
  includeRoutes: string[] = [],
  excludeRoutes: string[] = [],
  headsign?: string
) {
  const key =
    stopGtfsId && afterTime
      ? `stop-departures-${stopGtfsId}-${includeRoutes.join(",")}-${excludeRoutes.join(",")}-${headsign ?? ""}`
      : null;

  const { data } = useSWR(
    key,
    async () => {
      const params = new URLSearchParams({
        stopGtfsId: stopGtfsId!,
        after: afterTime!,
      });
      if (includeRoutes.length > 0) params.set("include", includeRoutes.join(","));
      if (excludeRoutes.length > 0) params.set("exclude", excludeRoutes.join(","));
      if (headsign) params.set("headsign", headsign);

      const res = await fetch(`/api/stop-departures?${params.toString()}`);
      if (!res.ok) return [];
      const json = (await res.json()) as { departures?: StopDepartureInfo[] };
      return json.departures ?? [];
    },
    { refreshInterval: 30_000, revalidateOnFocus: false }
  );

  return data ?? [];
}

export function usePreviousDeparture(
  stopGtfsId: string | undefined,
  routeShortName: string | undefined,
  beforeTime: string | undefined
) {
  const key =
    stopGtfsId && routeShortName && beforeTime
      ? `prev-dep-${stopGtfsId}-${routeShortName}-${beforeTime}`
      : null;

  const { data } = useSWR(
    key,
    async () => {
      const params = new URLSearchParams({
        stopGtfsId: stopGtfsId!,
        route: routeShortName!,
        before: beforeTime!,
      });
      const res = await fetch(`/api/previous-departure?${params.toString()}`);
      if (!res.ok) return { scheduledTime: null };
      return (await res.json()) as {
        scheduledTime: string | null;
        realtimeTime?: string;
      };
    },
    { revalidateOnFocus: false }
  );

  return data ?? { scheduledTime: null };
}
