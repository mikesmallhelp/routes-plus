import {
  distanceMeters,
  mapStopsToGeometryIndices,
  projectPointToStopSegment,
} from "../geo";
import type {
  ActiveLeg,
  Connection,
  Coordinates,
  JourneyState,
  Leg,
  StopCall,
  StopOnRoute,
  UpcomingArrival,
  VehicleApproachResult,
} from "../types";
import { getLegStops } from "./stop-list";
import { getApproachLookupKey } from "./vehicle-approach";

const MAX_STOP_DISTANCE_M = 500;
const WAITING_STOP_MAX_DISTANCE_M = 150;
const VEHICLE_MATCH_MAX_DISTANCE_M = 250;
const VEHICLE_POSITION_MAX_AGE_MS = 90_000;
const STOP_TIME_TOLERANCE_MS = 6 * 60_000;
const TEMPORAL_SEGMENT_MAX_DISTANCE_M = 400;
const GEOMETRIC_SEGMENT_MAX_DISTANCE_M = 100;
const STOP_PROXIMITY_OVERRIDE_M = 150;
const STOP_SWITCH_MARGIN_M = 40;
const AT_STOP_DISTANCE_M = 80;
const STOP_STATE_MAX_AGE_MS = 30 * 60_000;
const ACTIVE_LEG_GRACE_MS = 90_000;
const ACTIVE_LEG_END_GRACE_MS = 4 * 60_000;
const ACTIVE_LEG_LOCK_MAX_AGE_MS = 120_000;
const ARRIVAL_GRACE_MS = 45 * 60_000;
const WAITING_DEPARTURE_GRACE_MS = 2 * 60_000;
const WAITING_APPROACHING_MAX_AGE_MS = 10 * 60_000;
const BOARDING_DEPARTURE_MIN_DISTANCE_M = 40;

export interface DetectionMemory {
  stopIndexByLeg: Map<string, { index: number; approaching: boolean; updatedAt: number }>;
  activeLegAt: Map<string, number>;
}

export function createDetectionMemory(): DetectionMemory {
  return {
    stopIndexByLeg: new Map(),
    activeLegAt: new Map(),
  };
}

function getLegKey(leg: Leg): string {
  if (leg.trip?.gtfsId) return leg.trip.gtfsId;
  return [
    leg.trip?.routeShortName ?? leg.mode,
    leg.start.scheduledTime,
    leg.from.stop?.code ?? leg.from.name,
    leg.to.stop?.code ?? leg.to.name,
  ].join("|");
}

function getEffectiveTimeMs(iso: string, estimatedIso?: string | null): number {
  return new Date(estimatedIso ?? iso).getTime();
}

function getStopTimeMs(stop: StopCall): number {
  return new Date(stop.realtimeTime ?? stop.scheduledTime).getTime();
}

function computeDelaySeconds(
  scheduled: string,
  estimated?: { time: string; delaySeconds?: number } | null
): number | undefined {
  if (!estimated) return undefined;
  if (estimated.delaySeconds !== undefined) return estimated.delaySeconds;
  return Math.round(
    (new Date(estimated.time).getTime() - new Date(scheduled).getTime()) / 1000
  );
}

function isTransitLeg(leg: Leg): boolean {
  return leg.mode !== "WALK" && leg.trip !== null;
}

function findClosestStop(stops: StopCall[], userLat: number, userLon: number) {
  let minDist = Infinity;
  let minIdx = 0;
  for (let i = 0; i < stops.length; i++) {
    const d = distanceMeters(userLat, userLon, stops[i].lat, stops[i].lon);
    if (d < minDist) {
      minDist = d;
      minIdx = i;
    }
  }
  return { index: minIdx, distance: minDist };
}

function findClosestSegment(
  stops: StopCall[],
  userLat: number,
  userLon: number,
  geometry?: Coordinates[],
  stopGeomIndices?: number[]
) {
  if (stops.length < 2) return null;
  let best: {
    segmentIndex: number;
    distance: number;
    progress: number;
    distanceToEnd: number;
  } | null = null;

  for (let i = 0; i < stops.length - 1; i++) {
    const proj = projectPointToStopSegment(
      userLat,
      userLon,
      stops,
      i,
      geometry,
      stopGeomIndices
    );
    if (!best || proj.distance < best.distance) {
      best = { segmentIndex: i, ...proj };
    }
  }
  return best;
}

function getVehicleMatchDistance(
  leg: Leg,
  userLat: number,
  userLon: number,
  nowMs: number
): number | null {
  const pos = leg.trip?.vehiclePosition;
  if (!pos) return null;

  if (pos.lastUpdate) {
    const ageMs = nowMs - new Date(pos.lastUpdate).getTime();
    if (ageMs > VEHICLE_POSITION_MAX_AGE_MS) return null;
  }

  const d = distanceMeters(userLat, userLon, pos.lat, pos.lon);
  return d <= VEHICLE_MATCH_MAX_DISTANCE_M ? d : null;
}

function getTemporalSegmentMatch(
  stops: StopCall[],
  userLat: number,
  userLon: number,
  nowMs: number,
  geometry?: Coordinates[],
  stopGeomIndices?: number[],
  allowFinalSegmentGrace: boolean = false
): { distance: number; stopIndex: number; approaching: boolean } | null {
  if (stops.length < 2) return null;
  for (let i = 0; i < stops.length - 1; i++) {
    const t0 = getStopTimeMs(stops[i]);
    const isFinalSegment = i === stops.length - 2;
    const t1 =
      getStopTimeMs(stops[i + 1]) +
      (allowFinalSegmentGrace && isFinalSegment ? ACTIVE_LEG_END_GRACE_MS : 0);
    if (nowMs < t0 || nowMs > t1) continue;

    const proj = projectPointToStopSegment(
      userLat,
      userLon,
      stops,
      i,
      geometry,
      stopGeomIndices
    );
    if (proj.distance > TEMPORAL_SEGMENT_MAX_DISTANCE_M) return null;

    const midpoint = t0 + (t1 - t0) / 2;
    const targetNext = nowMs > midpoint || proj.progress >= 0.5;
    return {
      distance: proj.distance,
      stopIndex: targetNext ? i + 1 : i,
      approaching: targetNext && proj.distanceToEnd > AT_STOP_DISTANCE_M,
    };
  }
  return null;
}

function getStableStopState(
  leg: Leg,
  stops: StopCall[],
  candidateIdx: number,
  candidateApproaching: boolean,
  userLat: number,
  userLon: number,
  nowMs: number,
  memory: DetectionMemory
): { index: number; approaching: boolean } {
  const key = getLegKey(leg);
  const prev = memory.stopIndexByLeg.get(key);

  if (!prev || nowMs - prev.updatedAt > STOP_STATE_MAX_AGE_MS) {
    memory.stopIndexByLeg.set(key, {
      index: candidateIdx,
      approaching: candidateApproaching,
      updatedAt: nowMs,
    });
    return { index: candidateIdx, approaching: candidateApproaching };
  }

  const prevIdx = Math.min(prev.index, stops.length - 1);
  // Forward-only lock: never step backwards to already passed stops.
  // When candidateIdx < prevIdx (brief bounce back to an earlier stop), preserve
  // prev.approaching instead of overwriting it with the earlier stop's false state.
  if (candidateIdx < prevIdx) {
    memory.stopIndexByLeg.set(key, {
      index: prevIdx,
      approaching: prev.approaching,
      updatedAt: nowMs,
    });
    return { index: prevIdx, approaching: prev.approaching };
  }
  if (candidateIdx === prevIdx) {
    // Once a stop has been reached (static green), it must never revert to blinking
    const approaching = prev.approaching ? candidateApproaching : false;
    memory.stopIndexByLeg.set(key, { index: prevIdx, approaching, updatedAt: nowMs });
    return { index: prevIdx, approaching };
  }

  // Only advance when the new stop is clearly closer and matches the schedule
  const prevDist = distanceMeters(userLat, userLon, stops[prevIdx].lat, stops[prevIdx].lon);
  const candDist = distanceMeters(
    userLat,
    userLon,
    stops[candidateIdx].lat,
    stops[candidateIdx].lon
  );
  const prevTimeDist = Math.abs(nowMs - getStopTimeMs(stops[prevIdx]));
  const candTimeDist = Math.abs(nowMs - getStopTimeMs(stops[candidateIdx]));

  const clearlyBetter =
    candDist + STOP_SWITCH_MARGIN_M < prevDist && candTimeDist <= prevTimeDist + 60_000;
  const prevStillPlausible =
    prevDist <= MAX_STOP_DISTANCE_M && prevTimeDist <= STOP_TIME_TOLERANCE_MS;

  if (clearlyBetter || !prevStillPlausible) {
    memory.stopIndexByLeg.set(key, {
      index: candidateIdx,
      approaching: candidateApproaching,
      updatedAt: nowMs,
    });
    return { index: candidateIdx, approaching: candidateApproaching };
  }

  memory.stopIndexByLeg.set(key, {
    index: prevIdx,
    approaching: prev.approaching,
    updatedAt: nowMs,
  });
  return { index: prevIdx, approaching: prev.approaching };
}

function getTimeBasedStopIndex(stops: StopCall[], nowMs: number): number {
  let idx = 0;
  for (let i = 0; i < stops.length; i++) {
    if (getStopTimeMs(stops[i]) <= nowMs) idx = i;
    else break;
  }
  return idx;
}

function buildStopsWithStatus(stops: StopCall[], currentIdx: number): StopOnRoute[] {
  return stops.map((s, i) => ({
    ...s,
    status: i < currentIdx ? "passed" : i === currentIdx ? "current" : "upcoming",
  }));
}

interface Candidate {
  isPreviouslyActive: boolean;
  matchRank: number;
  timeDistanceMs: number;
  matchDistance: number;
  activeLeg: ActiveLeg;
}

function isBetterCandidate(a: Candidate, b: Candidate | null): boolean {
  if (!b) return true;
  if (a.isPreviouslyActive !== b.isPreviouslyActive) {
    // Keep the currently locked leg unless the new candidate is a direct live vehiclePosition match
    if (a.isPreviouslyActive && b.matchRank > 0) return true;
    if (b.isPreviouslyActive && a.matchRank > 0) return false;
  }
  if (a.matchRank !== b.matchRank) return a.matchRank < b.matchRank;
  if (a.timeDistanceMs !== b.timeDistanceMs) return a.timeDistanceMs < b.timeDistanceMs;
  return a.matchDistance < b.matchDistance;
}

export function detectActiveLeg(
  connections: Connection[],
  userLat: number,
  userLon: number,
  nowMs: number,
  memory: DetectionMemory
): ActiveLeg | null {
  let best: Candidate | null = null;

  for (let ci = 0; ci < connections.length; ci++) {
    const conn = connections[ci];
    for (let li = 0; li < conn.legs.length; li++) {
      const leg = conn.legs[li];
      if (!isTransitLeg(leg)) continue;

      const legKey = getLegKey(leg);
      const lastActiveAt = memory.activeLegAt.get(legKey);
      const isPreviouslyActive =
        lastActiveAt !== undefined && nowMs - lastActiveAt <= ACTIVE_LEG_LOCK_MAX_AGE_MS;

      const legStartMs = getEffectiveTimeMs(
        leg.start.scheduledTime,
        leg.start.estimated?.time
      );
      const legEndMs = getEffectiveTimeMs(leg.end.scheduledTime, leg.end.estimated?.time);
      const effectiveLegEndMs = isPreviouslyActive
        ? legEndMs + ACTIVE_LEG_END_GRACE_MS
        : legEndMs;
      if (nowMs < legStartMs || nowMs > effectiveLegEndMs) continue;

      const stops = getLegStops(leg);
      if (stops.length === 0) continue;

      const stopGeomIndices =
        leg.geometry && leg.geometry.length >= 2
          ? mapStopsToGeometryIndices(stops, leg.geometry)
          : undefined;

      const vehicleDist = getVehicleMatchDistance(leg, userLat, userLon, nowMs);
      const closestStop = findClosestStop(stops, userLat, userLon);
      const rawTemporal =
        vehicleDist === null
          ? getTemporalSegmentMatch(
              stops,
              userLat,
              userLon,
              nowMs,
              leg.geometry,
              stopGeomIndices,
              isPreviouslyActive
            )
          : null;
      const temporal =
        closestStop.distance > STOP_PROXIMITY_OVERRIDE_M ? rawTemporal : null;
      const closestSeg =
        temporal === null
          ? findClosestSegment(stops, userLat, userLon, leg.geometry, stopGeomIndices)
          : null;
      const geometric =
        vehicleDist === null &&
        closestSeg &&
        closestSeg.distance <= GEOMETRIC_SEGMENT_MAX_DISTANCE_M &&
        nowMs >= getStopTimeMs(stops[closestSeg.segmentIndex]) - STOP_TIME_TOLERANCE_MS &&
        nowMs <= getStopTimeMs(stops[closestSeg.segmentIndex + 1]) + STOP_TIME_TOLERANCE_MS
          ? closestSeg
          : null;

      if (
        vehicleDist === null &&
        temporal === null &&
        geometric === null &&
        closestStop.distance > MAX_STOP_DISTANCE_M
      ) {
        continue;
      }

      if (
        vehicleDist === null &&
        temporal === null &&
        geometric === null &&
        Math.abs(nowMs - getStopTimeMs(stops[closestStop.index])) > STOP_TIME_TOLERANCE_MS
      ) {
        continue;
      }

      // Boarding-stop guard: if user is still standing at stop 0 and has not
      // progressed toward stop 1, they are waiting at the stop rather than on-vehicle.
      // As soon as the user or matching vehicle moves > 40 m along segment 0 -> 1,
      // allow immediate transition to on-vehicle without waiting for segment midpoint.
      if (
        closestStop.index === 0 &&
        closestStop.distance <= WAITING_STOP_MAX_DISTANCE_M
      ) {
        const vp = leg.trip?.vehiclePosition;
        const vehicleMovedFromStop0 =
          vehicleDist !== null &&
          vp != null &&
          distanceMeters(vp.lat, vp.lon, stops[0].lat, stops[0].lon) >
            BOARDING_DEPARTURE_MIN_DISTANCE_M;
        const userMovedAlongSegment0 =
          closestStop.distance > BOARDING_DEPARTURE_MIN_DISTANCE_M &&
          ((temporal !== null && temporal.distance <= TEMPORAL_SEGMENT_MAX_DISTANCE_M) ||
            (geometric !== null && geometric.progress > 0.05));
        const pastMidpoint =
          (temporal !== null && temporal.stopIndex > 0) ||
          (geometric !== null && (geometric.segmentIndex > 0 || geometric.progress >= 0.5));

        if (!vehicleMovedFromStop0 && !userMovedAlongSegment0 && !pastMidpoint) {
          continue;
        }
      }

      let rawIdx = closestStop.index;
      let approaching = false;
      if (temporal) {
        rawIdx = temporal.stopIndex;
        approaching = temporal.approaching;
      } else if (geometric) {
        rawIdx =
          geometric.progress >= 0.5 ? geometric.segmentIndex + 1 : geometric.segmentIndex;
        approaching =
          geometric.progress >= 0.5 && geometric.distanceToEnd > AT_STOP_DISTANCE_M;
      } else if (vehicleDist !== null && closestSeg) {
        rawIdx =
          closestSeg.progress >= 0.5 ? closestSeg.segmentIndex + 1 : closestSeg.segmentIndex;
        approaching =
          closestSeg.progress >= 0.5 && closestSeg.distanceToEnd > AT_STOP_DISTANCE_M;
      }

      const { index: stableIdx, approaching: stableApproaching } = getStableStopState(
        leg,
        stops,
        rawIdx,
        approaching,
        userLat,
        userLon,
        nowMs,
        memory
      );
      const matchDist =
        vehicleDist ?? temporal?.distance ?? geometric?.distance ?? closestStop.distance;
      const timeDistMs = Math.abs(nowMs - getStopTimeMs(stops[stableIdx]));
      const matchRank = vehicleDist !== null ? 0 : temporal ? 1 : geometric ? 2 : 3;

      const candidate: Candidate = {
        isPreviouslyActive,
        matchRank,
        timeDistanceMs: timeDistMs,
        matchDistance: matchDist,
        activeLeg: {
          leg,
          stops: buildStopsWithStatus(stops, stableIdx),
          connectionIndex: ci,
          legIndex: li,
          matchDistance: matchDist,
          approaching: stableApproaching,
        },
      };

      if (isBetterCandidate(candidate, best)) {
        best = candidate;
      }
    }
  }

  if (best) {
    memory.activeLegAt.set(getLegKey(best.activeLeg.leg), nowMs);
    return best.activeLeg;
  }

  // Brief GPS-dropout grace: keep recently active leg locked up to 90 s
  let graceLeg: ActiveLeg | null = null;
  let graceUpdatedAt = 0;

  for (let ci = 0; ci < connections.length; ci++) {
    const conn = connections[ci];
    for (let li = 0; li < conn.legs.length; li++) {
      const leg = conn.legs[li];
      if (!isTransitLeg(leg)) continue;

      const key = getLegKey(leg);
      const lastAt = memory.activeLegAt.get(key);
      if (!lastAt || nowMs - lastAt > ACTIVE_LEG_GRACE_MS) continue;

      const legStartMs = getEffectiveTimeMs(
        leg.start.scheduledTime,
        leg.start.estimated?.time
      );
      const legEndMs = getEffectiveTimeMs(leg.end.scheduledTime, leg.end.estimated?.time);
      if (nowMs < legStartMs || nowMs > legEndMs + ACTIVE_LEG_END_GRACE_MS) continue;

      const stops = getLegStops(leg);
      if (stops.length === 0) continue;

      const prevStop = memory.stopIndexByLeg.get(key);
      const idx = prevStop
        ? Math.min(prevStop.index, stops.length - 1)
        : getTimeBasedStopIndex(stops, nowMs);

      if (lastAt > graceUpdatedAt) {
        graceUpdatedAt = lastAt;
        graceLeg = {
          leg,
          stops: buildStopsWithStatus(stops, idx),
          connectionIndex: ci,
          legIndex: li,
          matchDistance: MAX_STOP_DISTANCE_M,
          approaching: prevStop?.approaching ?? false,
        };
      }
    }
  }

  return graceLeg;
}

function getWaitingAnchorDistance(
  leg: Leg,
  userLat: number,
  userLon: number
): number {
  return distanceMeters(userLat, userLon, leg.from.lat, leg.from.lon);
}

function makeUpcomingArrival(
  leg: Leg,
  nowMs: number,
  approach?: VehicleApproachResult
): UpcomingArrival {
  const realtimeTime = approach?.estimatedTime ?? leg.start.estimated?.time;
  const startMs = getEffectiveTimeMs(leg.start.scheduledTime, realtimeTime);
  const delaySeconds =
    approach?.delaySeconds ?? computeDelaySeconds(leg.start.scheduledTime, leg.start.estimated);
  return {
    routeShortName: leg.trip!.routeShortName,
    headsign: leg.trip!.tripHeadsign,
    mode: leg.mode,
    stopName: leg.from.stop?.name ?? leg.from.name,
    stopCode: leg.from.stop?.code ?? "",
    stopGtfsId: leg.from.stop?.gtfsId,
    minutesUntil: Math.max(0, Math.round((startMs - nowMs) / 60_000)),
    scheduledTime: leg.start.scheduledTime,
    realtimeTime,
    delaySeconds,
  };
}

export function detectJourneyState(
  connections: Connection[],
  userLat: number,
  userLon: number,
  now: Date = new Date(),
  memory: DetectionMemory = createDetectionMemory(),
  approachByKey: Record<string, VehicleApproachResult> = {}
): JourneyState | null {
  if (!Number.isFinite(userLat) || !Number.isFinite(userLon) || connections.length === 0) {
    return null;
  }

  const nowMs = now.getTime();
  const active = detectActiveLeg(connections, userLat, userLon, nowMs, memory);

  if (active) {
    const conn = connections[active.connectionIndex];
    const currentIdx = active.stops.findIndex((s) => s.status === "current");
    const isAtFinalStop =
      !active.approaching &&
      currentIdx === active.stops.length - 1 &&
      currentIdx >= 0;
    const nextTransitIdx = conn.legs.findIndex(
      (l, idx) => idx > active.legIndex && isTransitLeg(l)
    );

    if (isAtFinalStop && nextTransitIdx >= 0) {
      const nextLeg = conn.legs[nextTransitIdx];
      const nextStartMs = getEffectiveTimeMs(
        nextLeg.start.scheduledTime,
        nextLeg.start.estimated?.time
      );
      const waitDist = getWaitingAnchorDistance(nextLeg, userLat, userLon);
      if (nextStartMs > nowMs && waitDist <= WAITING_STOP_MAX_DISTANCE_M) {
        return {
          mode: "waiting",
          connectionIndex: active.connectionIndex,
          legIndex: nextTransitIdx,
          matchDistance: waitDist,
          completedLegs: conn.legs.slice(0, nextTransitIdx),
          upcomingArrival: makeUpcomingArrival(nextLeg, nowMs),
        };
      }
    }

    if (isAtFinalStop && nextTransitIdx === -1) {
      const remainingWalk = conn.legs
        .slice(active.legIndex + 1)
        .find((l) => l.mode === "WALK");
      return {
        mode: "arrived",
        connectionIndex: active.connectionIndex,
        legIndex: active.legIndex,
        matchDistance: active.matchDistance,
        completedLegs: conn.legs.slice(0, active.legIndex + 1),
        activeLeg: active,
        remainingWalk,
      };
    }

    const lastStop = active.stops[active.stops.length - 1];
    return {
      mode: "on-vehicle",
      connectionIndex: active.connectionIndex,
      legIndex: active.legIndex,
      matchDistance: active.matchDistance,
      completedLegs: conn.legs.slice(0, active.legIndex),
      activeLeg: active,
      exitStop: {
        name: active.leg.to.stop?.name ?? active.leg.to.name,
        code: active.leg.to.stop?.code,
        coords: { latitude: active.leg.to.lat, longitude: active.leg.to.lon },
        arrivalTime:
          lastStop?.realtimeTime ??
          lastStop?.scheduledTime ??
          active.leg.end.estimated?.time ??
          active.leg.end.scheduledTime,
      },
    };
  }

  // Recently arrived at final transit stop
  for (let ci = 0; ci < connections.length; ci++) {
    const conn = connections[ci];
    for (let li = 0; li < conn.legs.length; li++) {
      const leg = conn.legs[li];
      const hasLater = conn.legs.slice(li + 1).some(isTransitLeg);
      if (!isTransitLeg(leg) || !leg.to.stop || hasLater) continue;

      const endMs = getEffectiveTimeMs(leg.end.scheduledTime, leg.end.estimated?.time);
      const ageMs = nowMs - endMs;
      if (ageMs < 0 || ageMs > ARRIVAL_GRACE_MS) continue;

      const dist = distanceMeters(userLat, userLon, leg.to.lat, leg.to.lon);
      if (dist > MAX_STOP_DISTANCE_M) continue;

      const stops = getLegStops(leg);
      const remainingWalk = conn.legs.slice(li + 1).find((l) => l.mode === "WALK");
      return {
        mode: "arrived",
        connectionIndex: ci,
        legIndex: li,
        matchDistance: dist,
        completedLegs: conn.legs.slice(0, li + 1),
        activeLeg: {
          leg,
          stops: buildStopsWithStatus(stops, Math.max(0, stops.length - 1)),
          connectionIndex: ci,
          legIndex: li,
          matchDistance: dist,
          approaching: false,
        },
        remainingWalk,
      };
    }
  }

  // Waiting at boarding/transfer stop for an upcoming transit leg
  let bestWait: {
    connectionIndex: number;
    legIndex: number;
    distance: number;
    startMs: number;
    arrival: UpcomingArrival;
  } | null = null;

  for (let ci = 0; ci < connections.length; ci++) {
    const conn = connections[ci];
    if (nowMs > new Date(conn.end).getTime()) continue;

    for (let li = 0; li < conn.legs.length; li++) {
      const leg = conn.legs[li];
      if (!isTransitLeg(leg) || !leg.from.stop) continue;

      const approach = approachByKey[getApproachLookupKey(leg)];
      if (approach?.status === "passed") continue;

      const startMs = getEffectiveTimeMs(
        leg.start.scheduledTime,
        approach?.estimatedTime ?? leg.start.estimated?.time
      );
      const allowedGraceMs =
        approach?.status === "approaching"
          ? WAITING_APPROACHING_MAX_AGE_MS
          : WAITING_DEPARTURE_GRACE_MS;
      if (startMs < nowMs - allowedGraceMs) continue;

      const dist = getWaitingAnchorDistance(leg, userLat, userLon);
      if (dist > WAITING_STOP_MAX_DISTANCE_M) continue;

      if (
        !bestWait ||
        startMs < bestWait.startMs ||
        (startMs === bestWait.startMs && dist < bestWait.distance)
      ) {
        bestWait = {
          connectionIndex: ci,
          legIndex: li,
          distance: dist,
          startMs,
          arrival: makeUpcomingArrival(leg, nowMs, approach),
        };
      }
    }
  }

  if (bestWait) {
    return {
      mode: "waiting",
      connectionIndex: bestWait.connectionIndex,
      legIndex: bestWait.legIndex,
      matchDistance: bestWait.distance,
      completedLegs: connections[bestWait.connectionIndex].legs.slice(
        0,
        bestWait.legIndex
      ),
      upcomingArrival: bestWait.arrival,
    };
  }

  return null;
}
