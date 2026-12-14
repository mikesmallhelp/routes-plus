import { distanceMeters, projectPointToSegment } from "../geo";
import type { Coordinates, Leg, VehicleApproachResult } from "../types";

export interface TripStopPoint {
  gtfsId?: string;
  code?: string;
  lat: number;
  lon: number;
  scheduledMs: number;
}

export interface BoardingStopTarget {
  gtfsId?: string;
  code?: string;
  lat: number;
  lon: number;
  scheduledMs: number;
}

export interface StopRealtimeEstimate {
  realtime: boolean;
  realtimeTime?: string;
  delaySeconds?: number;
}

export function getApproachLookupKey(leg: Leg): string {
  if (leg.trip?.gtfsId) return leg.trip.gtfsId;
  return [
    leg.trip?.routeShortName ?? leg.mode,
    leg.start.scheduledTime,
    leg.from.stop?.code ?? leg.from.name,
  ].join("|");
}

function findBoardingStopIndex(
  tripStops: TripStopPoint[],
  target: BoardingStopTarget
): number {
  if (target.gtfsId) {
    const byId = tripStops.findIndex((s) => s.gtfsId === target.gtfsId);
    if (byId >= 0) return byId;
  }
  if (target.code) {
    const byCode = tripStops.findIndex((s) => s.code === target.code);
    if (byCode >= 0) return byCode;
  }
  let bestIdx = -1;
  let bestDist = 60;
  for (let i = 0; i < tripStops.length; i++) {
    const d = distanceMeters(target.lat, target.lon, tripStops[i].lat, tripStops[i].lon);
    if (d < bestDist) {
      bestDist = d;
      bestIdx = i;
    }
  }
  return bestIdx;
}

/**
 * Pure evaluation of whether a vehicle is still approaching the user's boarding
 * stop (`approaching`) or has already passed it (`passed`).
 */
export function evaluateVehicleApproach(params: {
  vehiclePos: Coordinates | null;
  tripStops: TripStopPoint[];
  boardingStop: BoardingStopTarget;
  stopRealtime?: StopRealtimeEstimate;
  nowMs: number;
}): VehicleApproachResult {
  const { vehiclePos, tripStops, boardingStop, stopRealtime, nowMs } = params;

  if (vehiclePos && tripStops.length >= 2) {
    const boardIdx = findBoardingStopIndex(tripStops, boardingStop);
    if (boardIdx >= 0) {
      let bestSeg: { i: number; distance: number; progress: number } | null = null;
      for (let i = 0; i < tripStops.length - 1; i++) {
        const proj = projectPointToSegment(
          vehiclePos.latitude,
          vehiclePos.longitude,
          tripStops[i].lat,
          tripStops[i].lon,
          tripStops[i + 1].lat,
          tripStops[i + 1].lon
        );
        if (!bestSeg || proj.distance < bestSeg.distance) {
          bestSeg = { i, distance: proj.distance, progress: proj.progress };
        }
      }

      if (bestSeg && bestSeg.distance <= 500) {
        const vehicleProgress = bestSeg.i + bestSeg.progress;
        const boardStop = tripStops[boardIdx];
        const distToBoard = distanceMeters(
          vehiclePos.latitude,
          vehiclePos.longitude,
          boardStop.lat,
          boardStop.lon
        );

        if (vehicleProgress > boardIdx + 0.15 && distToBoard > 120) {
          return { status: "passed" };
        }

        if (vehicleProgress <= boardIdx + 0.05 || distToBoard <= 100) {
          if (stopRealtime?.realtime && stopRealtime.realtimeTime) {
            const rtMs = new Date(stopRealtime.realtimeTime).getTime();
            if (rtMs > nowMs) {
              return {
                status: "approaching",
                estimatedTime: stopRealtime.realtimeTime,
                delaySeconds: stopRealtime.delaySeconds,
              };
            }
          }

          const s0 = tripStops[bestSeg.i];
          const s1 = tripStops[bestSeg.i + 1];
          const schedAtVehicle =
            s0.scheduledMs + bestSeg.progress * (s1.scheduledMs - s0.scheduledMs);
          const remainingSchedMs = Math.max(0, boardStop.scheduledMs - schedAtVehicle);
          const estMs =
            distToBoard > 80 ? Math.max(nowMs + 30_000, nowMs + remainingSchedMs) : nowMs;
          return {
            status: "approaching",
            estimatedTime: new Date(estMs).toISOString(),
            delaySeconds: Math.round((estMs - boardingStop.scheduledMs) / 1000),
          };
        }
      }
    }
  }

  if (stopRealtime?.realtime && stopRealtime.realtimeTime) {
    const rtMs = new Date(stopRealtime.realtimeTime).getTime();
    if (rtMs > nowMs - 60_000) {
      return {
        status: "approaching",
        estimatedTime: stopRealtime.realtimeTime,
        delaySeconds: stopRealtime.delaySeconds,
      };
    }
    if (rtMs < nowMs - 120_000) {
      return { status: "passed" };
    }
  }

  return { status: "unknown" };
}
