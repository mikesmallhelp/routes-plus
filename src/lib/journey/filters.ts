import { distanceMeters } from "../geo";
import type { Connection, Coordinates, FilterMode, SavedTrip } from "../types";

export function connectionKey(connection: Connection): string {
  const legs = connection.legs
    .map((leg) =>
      [
        leg.mode,
        leg.trip?.gtfsId ?? leg.trip?.routeShortName ?? "",
        leg.start.scheduledTime,
        leg.end.scheduledTime,
        leg.from.stop?.code ?? leg.from.name,
        leg.to.stop?.code ?? leg.to.name,
      ].join("|")
    )
    .join("::");
  return `${connection.start}|${connection.end}|${legs}`;
}

export function dedupeConnections(connections: Connection[]): Connection[] {
  const seen = new Set<string>();
  const result: Connection[] = [];
  for (const conn of connections) {
    const key = connectionKey(conn);
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(conn);
  }
  return result;
}

export function filterConnections(
  connections: Connection[],
  includedVehicles: string[],
  excludedVehicles: string[],
  mode: FilterMode
): Connection[] {
  if (includedVehicles.length === 0 && excludedVehicles.length === 0) {
    return connections;
  }

  return connections.filter((conn) => {
    const lines = conn.legs
      .map((leg) => leg.trip?.routeShortName)
      .filter((name): name is string => Boolean(name));

    if (excludedVehicles.some((v) => lines.includes(v))) {
      return false;
    }

    if (includedVehicles.length === 0) return true;
    return mode === "AND"
      ? includedVehicles.every((v) => lines.includes(v))
      : includedVehicles.some((v) => lines.includes(v));
  });
}

export function filterConnectionsForDetection(
  connections: Connection[],
  includedVehicles: string[],
  excludedVehicles: string[]
): Connection[] {
  return filterConnections(connections, includedVehicles, excludedVehicles, "OR");
}

export function getRemainingRequiredVehicles(
  trip: Pick<SavedTrip, "includedVehicles" | "filterMode">,
  completedVehicles: string[]
): string[] {
  if (trip.filterMode !== "AND") return [];
  const done = new Set(completedVehicles);
  return trip.includedVehicles.filter((v) => !done.has(v));
}

export function filterContinuationConnections(
  connections: Connection[],
  trip: Pick<SavedTrip, "includedVehicles" | "excludedVehicles" | "filterMode">,
  completedVehicles: string[]
): Connection[] {
  if (trip.filterMode === "AND") {
    const required = getRemainingRequiredVehicles(trip, completedVehicles);
    return filterConnections(connections, required, trip.excludedVehicles, "AND");
  }

  const done = new Set(completedVehicles);
  const hasCompletedIncluded = trip.includedVehicles.some((v) => done.has(v));
  const included = hasCompletedIncluded ? [] : trip.includedVehicles;
  return filterConnections(connections, included, trip.excludedVehicles, "OR");
}

const WAITING_CONTINUATION_MAX_DISTANCE_M = 150;
const WAITING_DEPARTURE_GRACE_MS = 60_000;

export function pickWaitingContinuation(
  connections: Connection[],
  waitingStopCoords: Coordinates,
  expectedRouteShortName: string | null | undefined,
  nowMs: number
): Connection | null {
  let best: { connection: Connection; startMs: number; endMs: number } | null = null;

  for (const conn of connections) {
    const firstTransit = conn.legs.find((l) => l.mode !== "WALK" && l.trip !== null);
    if (!firstTransit || !firstTransit.trip) continue;

    if (
      expectedRouteShortName &&
      firstTransit.trip.routeShortName !== expectedRouteShortName
    ) {
      continue;
    }

    const dist = distanceMeters(
      waitingStopCoords.latitude,
      waitingStopCoords.longitude,
      firstTransit.from.lat,
      firstTransit.from.lon
    );
    if (dist > WAITING_CONTINUATION_MAX_DISTANCE_M) continue;

    const startMs = new Date(
      firstTransit.start.estimated?.time ?? firstTransit.start.scheduledTime
    ).getTime();
    if (startMs < nowMs - WAITING_DEPARTURE_GRACE_MS) continue;

    const endMs = new Date(conn.end).getTime();
    if (
      !best ||
      startMs < best.startMs ||
      (startMs === best.startMs && endMs < best.endMs)
    ) {
      best = { connection: conn, startMs, endMs };
    }
  }

  return best?.connection ?? null;
}
