import { connection, NextResponse } from "next/server";
import GtfsRealtimeBindings from "gtfs-realtime-bindings";
import { fetchRoutes, fetchStopCoordsByCode } from "@/lib/digitransit";

const HSL_GTFS_RT_VEHICLE_POSITIONS_URL =
  "https://realtime.hsl.fi/realtime/vehicle-positions/v2/hsl";

function env(name: string): string | undefined {
  const v = process.env[name]?.trim();
  return v || undefined;
}

async function fetchMockVehiclePosition(firstCode: string, lastCode: string) {
  const [firstStop, lastStop] = await Promise.all([
    fetchStopCoordsByCode(firstCode),
    fetchStopCoordsByCode(lastCode),
  ]);
  if (!firstStop || !lastStop) return null;

  // Query GTFS-RT vehicle positions and Digitransit trips passing through firstStop -> lastStop
  const [feedRes, connections] = await Promise.all([
    fetch(HSL_GTFS_RT_VEHICLE_POSITIONS_URL),
    fetchRoutes(
      { latitude: firstStop.lat, longitude: firstStop.lon },
      { latitude: lastStop.lat, longitude: lastStop.lon },
      5,
      new Date(Date.now() - 45 * 60_000).toISOString()
    ),
  ]);

  // First try live vehiclePosition already attached to matching Digitransit legs
  for (const conn of connections) {
    for (const leg of conn.legs) {
      if (leg.mode === "WALK" || !leg.trip?.vehiclePosition) continue;
      return {
        latitude: leg.trip.vehiclePosition.lat,
        longitude: leg.trip.vehiclePosition.lon,
      };
    }
  }

  // Fallback to raw GTFS-RT protobuf feed matching a trip routeId/gtfsId
  if (!feedRes.ok) return null;
  const buffer = await feedRes.arrayBuffer();
  const feed = GtfsRealtimeBindings.transit_realtime.FeedMessage.decode(
    new Uint8Array(buffer)
  );
  const candidateRoutes = new Set(
    connections
      .flatMap((c) => c.legs)
      .map((l) => l.trip?.routeShortName)
      .filter((r): r is string => Boolean(r))
  );

  for (const entity of feed.entity) {
    const pos = entity.vehicle?.position;
    const routeId = entity.vehicle?.trip?.routeId;
    if (
      pos?.latitude != null &&
      pos?.longitude != null &&
      routeId &&
      candidateRoutes.has(routeId)
    ) {
      return { latitude: pos.latitude, longitude: pos.longitude };
    }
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
