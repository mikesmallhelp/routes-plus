import { connection, NextResponse } from "next/server";
import GtfsRealtimeBindings from "gtfs-realtime-bindings";
import { fetchRoutes, fetchStopCoordsByCode } from "@/lib/digitransit";
import { projectPointToSegment } from "@/lib/geo";
import type { Connection, Leg } from "@/lib/types";

const HSL_GTFS_RT_VEHICLE_POSITIONS_URL =
  "https://realtime.hsl.fi/realtime/vehicle-positions/v2/hsl";

const LOCK_TTL_MS = 90 * 60_000;
let lockedMockVehicle: {
  corridorKey: string;
  tripKey: string;
  vehicleId?: string;
  expiresAt: number;
} | null = null;

function env(name: string): string | undefined {
  const v = process.env[name]?.trim();
  return v || undefined;
}

function extractGtfsRouteId(leg: Leg): string | null {
  const gtfsId = leg.trip?.gtfsId;
  if (!gtfsId) return leg.trip?.routeShortName ?? null;
  const withoutPrefix = gtfsId.replace(/^[^:]+:/, "");
  return withoutPrefix.split("_")[0] || leg.trip?.routeShortName || null;
}

function extractStartTimeFromGtfsId(gtfsId?: string): string | null {
  if (!gtfsId) return null;
  const match = gtfsId.match(/_(\d{2})(\d{2})$/);
  return match ? `${match[1]}:${match[2]}:00` : null;
}

function distanceToLegChain(lat: number, lon: number, leg: Leg): number {
  const pts =
    leg.stopCalls.length >= 2
      ? leg.stopCalls
      : [
          { lat: leg.from.lat, lon: leg.from.lon },
          { lat: leg.to.lat, lon: leg.to.lon },
        ];
  let best = Infinity;
  for (let i = 0; i < pts.length - 1; i++) {
    const { distance } = projectPointToSegment(
      lat,
      lon,
      pts[i].lat,
      pts[i].lon,
      pts[i + 1].lat,
      pts[i + 1].lon
    );
    if (distance < best) best = distance;
  }
  return best;
}

function selectActiveLegs(connections: Connection[], nowMs: number): Leg[] {
  const transitLegs = connections.flatMap((c) =>
    c.legs.filter((l) => l.mode !== "WALK" && l.trip !== null)
  );
  const inProgress = transitLegs.filter((l) => {
    const startMs = new Date(l.start.estimated?.time ?? l.start.scheduledTime).getTime();
    const endMs = new Date(l.end.estimated?.time ?? l.end.scheduledTime).getTime();
    return nowMs >= startMs - 5 * 60_000 && nowMs <= endMs + 5 * 60_000;
  });
  return inProgress.length > 0 ? inProgress : transitLegs;
}

async function fetchMockVehiclePosition(firstCode: string, lastCode: string) {
  const [firstStop, lastStop] = await Promise.all([
    fetchStopCoordsByCode(firstCode),
    fetchStopCoordsByCode(lastCode),
  ]);
  if (!firstStop || !lastStop) return null;

  const [feedRes, connections] = await Promise.all([
    fetch(HSL_GTFS_RT_VEHICLE_POSITIONS_URL, { cache: "no-store" }),
    fetchRoutes(
      { latitude: firstStop.lat, longitude: firstStop.lon },
      { latitude: lastStop.lat, longitude: lastStop.lon },
      5,
      new Date(Date.now() - 45 * 60_000).toISOString()
    ),
  ]);

  const activeLegs = selectActiveLegs(connections, Date.now());

  // 1. Prefer live vehiclePosition already attached to an active Digitransit leg
  for (const leg of activeLegs) {
    const vp = leg.trip?.vehiclePosition;
    if (vp && Number.isFinite(vp.lat) && Number.isFinite(vp.lon)) {
      return { latitude: vp.lat, longitude: vp.lon };
    }
  }

  // 2. Match against HSL GTFS-RT protobuf feed by GTFS routeId + proximity to leg stops
  if (!feedRes.ok) return null;
  const buffer = await feedRes.arrayBuffer();
  const feed = GtfsRealtimeBindings.transit_realtime.FeedMessage.decode(
    new Uint8Array(buffer)
  );

  const corridorKey = `${firstCode}|${lastCode}`;
  const nowMs = Date.now();
  if (
    lockedMockVehicle &&
    lockedMockVehicle.corridorKey === corridorKey &&
    lockedMockVehicle.expiresAt > nowMs
  ) {
    for (const entity of feed.entity) {
      const pos = entity.vehicle?.position;
      const trip = entity.vehicle?.trip;
      const vid = entity.vehicle?.vehicle?.id ?? undefined;
      if (
        pos?.latitude == null ||
        pos?.longitude == null ||
        !Number.isFinite(pos.latitude) ||
        !Number.isFinite(pos.longitude) ||
        !trip?.routeId
      ) {
        continue;
      }
      const tripKey = `${trip.routeId}|${trip.directionId ?? ""}|${trip.startTime ?? ""}`;
      if (
        tripKey === lockedMockVehicle.tripKey ||
        (lockedMockVehicle.vehicleId && vid === lockedMockVehicle.vehicleId)
      ) {
        return { latitude: pos.latitude, longitude: pos.longitude };
      }
    }
  }

  const routeIds = new Set(
    activeLegs.map(extractGtfsRouteId).filter((r): r is string => Boolean(r))
  );

  let bestMatch: {
    latitude: number;
    longitude: number;
    tripKey: string;
    vehicleId?: string;
    rank: number;
    score: number;
  } | null = null;

  for (const entity of feed.entity) {
    const pos = entity.vehicle?.position;
    const trip = entity.vehicle?.trip;
    const routeId = trip?.routeId;
    if (
      pos?.latitude == null ||
      pos?.longitude == null ||
      !Number.isFinite(pos.latitude) ||
      !Number.isFinite(pos.longitude) ||
      !routeId ||
      !routeIds.has(routeId)
    ) {
      continue;
    }

    for (const leg of activeLegs) {
      if (extractGtfsRouteId(leg) !== routeId) continue;

      if (
        leg.trip?.directionId != null &&
        trip?.directionId != null &&
        Number(leg.trip.directionId) !== trip.directionId
      ) {
        continue;
      }

      const legStartTime = extractStartTimeFromGtfsId(leg.trip?.gtfsId);
      const exactTripMatch =
        legStartTime != null && trip?.startTime === legStartTime;
      const dist = distanceToLegChain(pos.latitude, pos.longitude, leg);
      if (dist > 500) continue;

      const rank = exactTripMatch ? 0 : 1;
      if (
        !bestMatch ||
        rank < bestMatch.rank ||
        (rank === bestMatch.rank && dist < bestMatch.score)
      ) {
        bestMatch = {
          latitude: pos.latitude,
          longitude: pos.longitude,
          tripKey: `${routeId}|${trip?.directionId ?? ""}|${trip?.startTime ?? ""}`,
          vehicleId: entity.vehicle?.vehicle?.id ?? undefined,
          rank,
          score: dist,
        };
      }
    }
  }

  if (bestMatch) {
    lockedMockVehicle = {
      corridorKey,
      tripKey: bestMatch.tripKey,
      vehicleId: bestMatch.vehicleId,
      expiresAt: nowMs + LOCK_TTL_MS,
    };
    return { latitude: bestMatch.latitude, longitude: bestMatch.longitude };
  }

  return null;
}

export async function GET() {
  await connection();
  const firstStop = env("NEXT_PUBLIC_MOCK_VEHICLE_STOP_FIRST");
  const lastStop = env("NEXT_PUBLIC_MOCK_VEHICLE_STOP_LAST");

  if (firstStop && lastStop) {
    try {
      const pos = await fetchMockVehiclePosition(firstStop, lastStop);
      if (pos) return NextResponse.json({ position: pos, mode: "vehicle" });
    } catch (error) {
      console.error("[/api/mock-user-position] vehicle mock error:", error);
    }
  }

  const mockStop = env("NEXT_PUBLIC_MOCK_STOP");
  if (mockStop) {
    try {
      const stop = await fetchStopCoordsByCode(mockStop);
      if (stop) {
        return NextResponse.json({
          position: { latitude: stop.lat, longitude: stop.lon },
          mode: "stop",
        });
      }
    } catch (error) {
      console.error("[/api/mock-user-position] stop mock error:", error);
    }
  }

  return NextResponse.json({ position: null, mode: "browser" });
}
