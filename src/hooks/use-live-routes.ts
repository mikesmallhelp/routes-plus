"use client";

import useSWR from "swr";
import type { Connection, Coordinates, SavedTrip } from "@/lib/types";
import {
  dedupeConnections,
  filterConnections,
  filterConnectionsForDetection,
  filterContinuationConnections,
  getRemainingRequiredVehicles,
} from "@/lib/journey/filters";

const REFRESH_INTERVAL_MS = 30_000;
const CURRENT_ITINERARIES = 20;
const CONTINUATION_ITINERARIES = 40;
const PAST_OFFSETS_MINUTES = [120, 90, 60, 30, 15];
const PAST_ITINERARIES = 25;
const WAITING_QUERY_LOOKBACK_MS = 10 * 60_000;

// Keep waiting-stop Phase 2 connections available for Phase 1 detection even after
// the user boards that earlier departure and Phase 2 switches to the exit stop.
const waitingContinuationCache = new Map<string, Connection[]>();

async function fetchRoutesAt(
  origin: Coordinates,
  destination: Coordinates,
  numItineraries: number,
  dateTime?: string
): Promise<Connection[]> {
  const res = await fetch("/api/routes", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      origin,
      destination,
      numItineraries,
      ...(dateTime ? { dateTime } : {}),
    }),
  });
  if (!res.ok) throw new Error("Failed to fetch routes");
  const data = (await res.json()) as { connections: Connection[] };
  return data.connections;
}

async function fetchTripRoutes(trip: SavedTrip) {
  const pastTimes = PAST_OFFSETS_MINUTES.map((min) =>
    new Date(Date.now() - min * 60_000).toISOString()
  );

  const [current, ...pastBatches] = await Promise.all([
    fetchRoutesAt(trip.originCoords, trip.destinationCoords, CURRENT_ITINERARIES),
    ...pastTimes.map((t) =>
      fetchRoutesAt(trip.originCoords, trip.destinationCoords, PAST_ITINERARIES, t)
    ),
  ]);

  return {
    current,
    past: dedupeConnections(pastBatches.flat()),
  };
}

export function useLiveRoutes(trip: SavedTrip) {
  const { data, error, isLoading, isValidating, mutate } = useSWR(
    `live-routes-${trip.id}`,
    () => fetchTripRoutes(trip),
    {
      refreshInterval: REFRESH_INTERVAL_MS,
      revalidateOnFocus: false,
      revalidateOnReconnect: false,
    }
  );

  const connections = data
    ? filterConnections(
        data.current,
        trip.includedVehicles,
        trip.excludedVehicles,
        trip.filterMode
      )
    : [];

  const detectionConnections = data
    ? dedupeConnections(
        filterConnectionsForDetection(
          [...data.past, ...data.current],
          trip.includedVehicles,
          trip.excludedVehicles
        )
      )
    : [];

  return {
    connections,
    detectionConnections,
    error,
    isLoading,
    isValidating,
    mutate,
  };
}

export function useLiveContinuation(
  trip: SavedTrip,
  origin: Coordinates | null,
  completedVehicles: string[],
  dateTime: string | null
) {
  const required = getRemainingRequiredVehicles(trip, completedVehicles);
  const completedKey =
    trip.filterMode === "AND"
      ? required.join(",")
      : completedVehicles.join(",");
  const originKey = origin
    ? `${origin.latitude.toFixed(4)},${origin.longitude.toFixed(4)}`
    : null;
  const key =
    originKey && dateTime
      ? `live-continuation-${trip.id}-${originKey}-${dateTime}-${trip.filterMode}-${completedKey}`
      : null;

  const { data, error, isLoading, isValidating } = useSWR(
    key,
    async () => {
      const resolvedDateTime =
        dateTime === "now"
          ? new Date(Date.now() - WAITING_QUERY_LOOKBACK_MS).toISOString()
          : dateTime!;
      const conns = await fetchRoutesAt(
        origin!,
        trip.destinationCoords,
        CONTINUATION_ITINERARIES,
        resolvedDateTime
      );
      const filtered = filterContinuationConnections(conns, trip, completedVehicles);
      if (dateTime === "now") {
        waitingContinuationCache.set(trip.id, filtered);
      }
      return filtered;
    },
    {
      refreshInterval: REFRESH_INTERVAL_MS,
      revalidateOnFocus: false,
      revalidateOnReconnect: false,
    }
  );

  const waitingDetectionConnections =
    dateTime === "now"
      ? data ?? waitingContinuationCache.get(trip.id) ?? []
      : waitingContinuationCache.get(trip.id) ?? [];

  return {
    connections: data ?? [],
    waitingDetectionConnections,
    error,
    isLoading,
    isValidating,
    hasLoaded: data !== undefined,
  };
}
