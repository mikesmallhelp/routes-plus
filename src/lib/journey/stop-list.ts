import type { Leg, StopCall, StopOnRoute } from "../types";

export type VisibleStopEntry =
  | { type: "stop"; stop: StopOnRoute; index: number }
  | { type: "gap"; hiddenCount: number; section: "passed" | "upcoming" };

export type UpcomingStopEntry =
  | { type: "stop"; stop: StopCall; index: number }
  | { type: "gap"; hiddenCount: number };

const MAX_UPCOMING_LEADING_STOPS = 6;

/**
 * Condense stop lists for upcoming (not yet boarded) vehicles:
 * show at most the first 6 stops, an ellipsis gap, and the final stop.
 */
export function buildUpcomingStopEntries(stops: StopCall[]): UpcomingStopEntry[] {
  if (stops.length <= MAX_UPCOMING_LEADING_STOPS + 1) {
    return stops.map((stop, index) => ({ type: "stop", stop, index }));
  }

  const entries: UpcomingStopEntry[] = stops
    .slice(0, MAX_UPCOMING_LEADING_STOPS)
    .map((stop, index) => ({ type: "stop", stop, index }));

  entries.push({
    type: "gap",
    hiddenCount: stops.length - (MAX_UPCOMING_LEADING_STOPS + 1),
  });
  entries.push({
    type: "stop",
    stop: stops[stops.length - 1],
    index: stops.length - 1,
  });

  return entries;
}

export function getLegStops(leg: Leg): StopCall[] {
  if (leg.stopCalls.length > 0) return leg.stopCalls;

  const fallback: StopCall[] = [];
  if (leg.from.stop) {
    fallback.push({
      name: leg.from.stop.name,
      code: leg.from.stop.code,
      gtfsId: leg.from.stop.gtfsId,
      lat: leg.from.lat,
      lon: leg.from.lon,
      scheduledTime: leg.start.scheduledTime,
      realtimeTime: leg.start.estimated?.time,
      delaySeconds: leg.start.estimated?.delaySeconds,
    });
  }
  if (leg.to.stop) {
    fallback.push({
      name: leg.to.stop.name,
      code: leg.to.stop.code,
      gtfsId: leg.to.stop.gtfsId,
      lat: leg.to.lat,
      lon: leg.to.lon,
      scheduledTime: leg.end.scheduledTime,
      realtimeTime: leg.end.estimated?.time,
      delaySeconds: leg.end.estimated?.delaySeconds,
    });
  }
  return fallback;
}

/**
 * Condense long stop lists:
 * first passed stop + ... + 2 before current + current + 2 after + ... + final stop.
 */
export function buildVisibleStopEntries(
  stops: StopOnRoute[],
  currentIdx: number
): VisibleStopEntry[] {
  if (stops.length === 0) return [];
  if (currentIdx < 0 || currentIdx >= stops.length) {
    return stops.map((stop, index) => ({ type: "stop", stop, index }));
  }

  const n = stops.length;
  const visible = new Set<number>();

  if (currentIdx > 0) {
    visible.add(0);
    if (currentIdx - 2 >= 0) visible.add(currentIdx - 2);
    if (currentIdx - 1 >= 0) visible.add(currentIdx - 1);
  }
  visible.add(currentIdx);
  if (currentIdx < n - 1) {
    if (currentIdx + 1 < n) visible.add(currentIdx + 1);
    if (currentIdx + 2 < n) visible.add(currentIdx + 2);
    visible.add(n - 1);
  }

  const sorted = [...visible].sort((a, b) => a - b);
  const entries: VisibleStopEntry[] = [];
  for (let i = 0; i < sorted.length; i++) {
    if (i > 0) {
      const hiddenCount = sorted[i] - sorted[i - 1] - 1;
      if (hiddenCount > 0) {
        entries.push({
          type: "gap",
          hiddenCount,
          section: sorted[i] <= currentIdx ? "passed" : "upcoming",
        });
      }
    }
    entries.push({ type: "stop", stop: stops[sorted[i]], index: sorted[i] });
  }
  return entries;
}
