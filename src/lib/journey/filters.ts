import type { Connection, FilterMode, SavedTrip } from "../types";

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
