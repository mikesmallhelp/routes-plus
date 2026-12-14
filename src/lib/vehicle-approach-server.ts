import GtfsRealtimeBindings from "gtfs-realtime-bindings";
import { fetchStopDepartures } from "./digitransit";
import {
  evaluateVehicleApproach,
  type StopRealtimeEstimate,
  type TripStopPoint,
} from "./journey/vehicle-approach";
import type { Coordinates, VehicleApproachResult } from "./types";
import { incrementDigitransitCallCount } from "./usage";

const ROUTING_URL = "https://api.digitransit.fi/routing/v2/hsl/gtfs/v1";
const HSL_GTFS_RT_VEHICLE_POSITIONS_URL =
  "https://realtime.hsl.fi/realtime/vehicle-positions/v2/hsl";

const TRIP_CACHE_TTL_MS = 6 * 60 * 60_000;
const TRIP_CACHE_MAX_SIZE = 500;
const GTFS_RT_CACHE_TTL_MS = 5_000;

interface CachedTripData {
  directionId?: string | null;
  stops: TripStopPoint[];
  expiresAt: number;
}

interface GtfsRtEntry {
  routeId: string;
  directionId?: number;
  startTime?: string;
  position: Coordinates;
}

const tripCache = new Map<string, CachedTripData>();
let gtfsRtCache: { entries: GtfsRtEntry[]; expiresAt: number } | null = null;

function getApiKey(): string {
  const key = process.env.DIGITRANSIT_API_KEY;
  if (!key) throw new Error("DIGITRANSIT_API_KEY is not configured");
  return key;
}

function helsinkiMidnightMs(referenceDate: Date): number {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Helsinki",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(referenceDate);
  const y = parts.find((p) => p.type === "year")?.value ?? "1970";
  const m = parts.find((p) => p.type === "month")?.value ?? "01";
  const d = parts.find((p) => p.type === "day")?.value ?? "01";
  // Determine Helsinki UTC offset on that date using Intl
  const utcProbe = new Date(`${y}-${m}-${d}T12:00:00Z`);
  const helsinkiStr = utcProbe.toLocaleString("en-US", { timeZone: "Europe/Helsinki" });
  const helsinkiProbe = new Date(helsinkiStr);
  const offsetMs = helsinkiProbe.getTime() - utcProbe.getTime();
  return new Date(`${y}-${m}-${d}T00:00:00Z`).getTime() - offsetMs;
}

const TRIP_STOPS_QUERY = `
query TripStops($tripId: String!) {
  trip(id: $tripId) {
    gtfsId
    directionId
    stoptimes {
      scheduledDeparture
      serviceDay
      stop { gtfsId code lat lon }
    }
  }
}
`;

async function fetchTripDataCached(
  tripGtfsId: string,
  referenceDate: Date
): Promise<CachedTripData | null> {
  const nowMs = Date.now();
  const cached = tripCache.get(tripGtfsId);
  if (cached && cached.expiresAt > nowMs) {
    return cached;
  }

  incrementDigitransitCallCount();
  const res = await fetch(ROUTING_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "digitransit-subscription-key": getApiKey(),
    },
    body: JSON.stringify({
      query: TRIP_STOPS_QUERY,
      variables: { tripId: tripGtfsId },
    }),
  });
  if (!res.ok) return null;
  const data = (await res.json()) as {
    data?: {
      trip?: {
        directionId?: string | null;
        stoptimes?: Array<{
          scheduledDeparture: number;
          serviceDay: number;
          stop?: { gtfsId?: string; code?: string; lat?: number; lon?: number } | null;
        }>;
      } | null;
    };
  };

  const trip = data.data?.trip;
  if (!trip?.stoptimes?.length) return null;

  const fallbackDaySec = Math.floor(helsinkiMidnightMs(referenceDate) / 1000);
  const stops: TripStopPoint[] = [];
  for (const st of trip.stoptimes) {
    if (st.stop?.lat == null || st.stop?.lon == null) continue;
    const baseSec = st.serviceDay > 0 ? st.serviceDay : fallbackDaySec;
    stops.push({
      gtfsId: st.stop.gtfsId,
      code: st.stop.code,
      lat: st.stop.lat,
      lon: st.stop.lon,
      scheduledMs: (baseSec + st.scheduledDeparture) * 1000,
    });
  }

  if (tripCache.size >= TRIP_CACHE_MAX_SIZE) {
    const oldestKey = tripCache.keys().next().value;
    if (oldestKey) tripCache.delete(oldestKey);
  }

  const entry: CachedTripData = {
    directionId: trip.directionId,
    stops,
    expiresAt: nowMs + TRIP_CACHE_TTL_MS,
  };
  tripCache.set(tripGtfsId, entry);
  return entry;
}

async function fetchGtfsRtEntriesCached(): Promise<GtfsRtEntry[]> {
  const nowMs = Date.now();
  if (gtfsRtCache && gtfsRtCache.expiresAt > nowMs) {
    return gtfsRtCache.entries;
  }

  const res = await fetch(HSL_GTFS_RT_VEHICLE_POSITIONS_URL, { cache: "no-store" });
  if (!res.ok) return [];
  const buffer = await res.arrayBuffer();
  const feed = GtfsRealtimeBindings.transit_realtime.FeedMessage.decode(
    new Uint8Array(buffer)
  );

  const entries: GtfsRtEntry[] = [];
  for (const entity of feed.entity) {
    const pos = entity.vehicle?.position;
    const trip = entity.vehicle?.trip;
    if (
      pos?.latitude == null ||
      pos?.longitude == null ||
      !Number.isFinite(pos.latitude) ||
      !Number.isFinite(pos.longitude) ||
      !trip?.routeId
    ) {
      continue;
    }
    entries.push({
      routeId: trip.routeId,
      directionId: trip.directionId ?? undefined,
      startTime: trip.startTime ?? undefined,
      position: { latitude: pos.latitude, longitude: pos.longitude },
    });
  }

  gtfsRtCache = { entries, expiresAt: nowMs + GTFS_RT_CACHE_TTL_MS };
  return entries;
}

function extractGtfsRouteId(gtfsId: string): string {
  const withoutPrefix = gtfsId.replace(/^[^:]+:/, "");
  return withoutPrefix.split("_")[0] ?? "";
}

function extractStartTimeFromGtfsId(gtfsId: string): string | null {
  const match = gtfsId.match(/_(\d{2})(\d{2})$/);
  return match ? `${match[1]}:${match[2]}:00` : null;
}

export interface VehicleApproachCandidate {
  key: string;
  gtfsId?: string;
  routeShortName: string;
  directionId?: string | null;
  headsign?: string;
  stopGtfsId?: string;
  stopCode?: string;
  stopLat: number;
  stopLon: number;
  scheduledTime: string;
}

export async function checkVehiclesApproach(
  candidates: VehicleApproachCandidate[],
  nowMs: number = Date.now()
): Promise<Record<string, VehicleApproachResult>> {
  const results: Record<string, VehicleApproachResult> = {};
  if (candidates.length === 0) return results;

  const gtfsRtPromise = fetchGtfsRtEntriesCached().catch(() => []);
  const uniqueStopIds = Array.from(
    new Set(candidates.map((c) => c.stopGtfsId).filter((id): id is string => Boolean(id)))
  );

  const lookbackIso = new Date(nowMs - 15 * 60_000).toISOString();
  const stopDeparturesMap = new Map<
    string,
    Awaited<ReturnType<typeof fetchStopDepartures>>
  >();

  await Promise.all([
    gtfsRtPromise,
    ...uniqueStopIds.map(async (stopId) => {
      try {
        const deps = await fetchStopDepartures(stopId, lookbackIso, [], [], undefined, 25, nowMs);
        stopDeparturesMap.set(stopId, deps);
      } catch {
        stopDeparturesMap.set(stopId, []);
      }
    }),
  ]);

  const rtEntries = await gtfsRtPromise;

  await Promise.all(
    candidates.map(async (candidate) => {
      const scheduledMs = new Date(candidate.scheduledTime).getTime();
      const deps = candidate.stopGtfsId
        ? stopDeparturesMap.get(candidate.stopGtfsId) ?? []
        : [];
      const matchingDep = deps.find(
        (d) =>
          d.routeShortName === candidate.routeShortName &&
          Math.abs(new Date(d.scheduledTime).getTime() - scheduledMs) <= 90_000 &&
          (!candidate.headsign || !d.headsign || d.headsign === candidate.headsign)
      );

      const stopRealtime: StopRealtimeEstimate | undefined = matchingDep
        ? {
            realtime: Boolean(matchingDep.realtimeTime),
            realtimeTime: matchingDep.realtimeTime,
            delaySeconds: matchingDep.delaySeconds,
          }
        : undefined;

      let tripStops: TripStopPoint[] = [];
      let vehiclePos: Coordinates | null = null;

      if (candidate.gtfsId) {
        const tripData = await fetchTripDataCached(
          candidate.gtfsId,
          new Date(scheduledMs)
        ).catch(() => null);
        if (tripData) {
          tripStops = tripData.stops;
        }

        const routeId = extractGtfsRouteId(candidate.gtfsId);
        const startTime = extractStartTimeFromGtfsId(candidate.gtfsId);
        const dirId = candidate.directionId ?? tripData?.directionId;

        if (routeId && startTime) {
          const rtMatch = rtEntries.find(
            (e) =>
              e.routeId === routeId &&
              e.startTime === startTime &&
              (dirId == null || e.directionId == null || Number(dirId) === e.directionId)
          );
          if (rtMatch) {
            vehiclePos = rtMatch.position;
          }
        }
      }

      results[candidate.key] = evaluateVehicleApproach({
        vehiclePos,
        tripStops,
        boardingStop: {
          gtfsId: candidate.stopGtfsId,
          code: candidate.stopCode,
          lat: candidate.stopLat,
          lon: candidate.stopLon,
          scheduledMs,
        },
        stopRealtime,
        nowMs,
      });
    })
  );

  return results;
}
