import { decodePolyline } from "./geo";
import { incrementDigitransitCallCount } from "./usage";
import type {
  Connection,
  Coordinates,
  Leg,
  StopCall,
  StopDepartureInfo,
  VehiclePosition,
} from "./types";

const GEOCODE_URL = "https://api.digitransit.fi/geocoding/v1/search";
const AUTOCOMPLETE_URL = "https://api.digitransit.fi/geocoding/v1/autocomplete";
const ROUTING_URL = "https://api.digitransit.fi/routing/v2/hsl/gtfs/v1";
const HSL_BOUNDARY_RECT =
  "boundary.rect.min_lat=60.0&boundary.rect.max_lat=60.6&boundary.rect.min_lon=24.0&boundary.rect.max_lon=25.2";

const DEFAULT_TARGET_RESULTS = 15;
const ROUTE_FALLBACK_OFFSETS_MS = [
  30 * 60 * 1000,
  60 * 60 * 1000,
  2 * 60 * 60 * 1000,
  4 * 60 * 60 * 1000,
  8 * 60 * 60 * 1000,
  12 * 60 * 60 * 1000,
  24 * 60 * 60 * 1000,
];

const HSL_MUNICIPALITIES = new Set([
  "Helsinki",
  "Espoo",
  "Vantaa",
  "Kauniainen",
  "Siuntio",
  "Kirkkonummi",
  "Sipoo",
  "Kerava",
  "Tuusula",
]);

function getApiKey(): string {
  const key = process.env.DIGITRANSIT_API_KEY;
  if (!key) throw new Error("DIGITRANSIT_API_KEY is not configured");
  return key;
}

function log(label: string, data: unknown) {
  if (process.env.DIGITRANSIT_LOG === "true") {
    console.log(`[Digitransit] ${label}:`, JSON.stringify(data, null, 2));
  }
}

async function digitransitFetch(url: string, init: RequestInit): Promise<Response> {
  incrementDigitransitCallCount();
  return fetch(url, init);
}

/** Parse an ISO-8601 duration string (e.g. "PT7M", "-PT2M30S", "PT0S") to seconds. */
export function parseIsoDurationSeconds(duration?: string | null): number | undefined {
  if (!duration) return undefined;
  const match = duration.match(/^(-)?PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+(?:\.\d+)?)S)?$/);
  if (!match) return undefined;
  const sign = match[1] === "-" ? -1 : 1;
  const hours = Number(match[2] ?? 0);
  const minutes = Number(match[3] ?? 0);
  const seconds = Number(match[4] ?? 0);
  return sign * Math.round(hours * 3600 + minutes * 60 + seconds);
}

const PLAN_QUERY = `
query PlanConnection(
  $originLat: CoordinateValue!,
  $originLon: CoordinateValue!,
  $destLat: CoordinateValue!,
  $destLon: CoordinateValue!,
  $numItineraries: Int!,
  $dateTime: OffsetDateTime
) {
  planConnection(
    origin: { location: { coordinate: { latitude: $originLat, longitude: $originLon } } }
    destination: { location: { coordinate: { latitude: $destLat, longitude: $destLon } } }
    first: $numItineraries
    dateTime: { earliestDeparture: $dateTime }
  ) {
    edges {
      node {
        start
        end
        legs {
          mode
          duration
          distance
          realtimeState
          from {
            name
            lat
            lon
            stop { gtfsId code name }
          }
          to {
            name
            lat
            lon
            stop { gtfsId code name }
          }
          start { scheduledTime estimated { time delay } }
          end { scheduledTime estimated { time delay } }
          legGeometry { points }
          stopCalls {
            stopLocation {
              ... on Stop { gtfsId code name lat lon }
            }
            schedule {
              time {
                ... on ArrivalDepartureTime { arrival departure }
              }
            }
            realTime {
              arrival { time delay }
              departure { time delay }
            }
          }
          trip {
            gtfsId
            directionId
            tripHeadsign
            routeShortName
            pattern {
              vehiclePositions {
                lat
                lon
                heading
                speed
                lastUpdate
                vehicleId
                trip { gtfsId }
              }
            }
          }
        }
      }
    }
  }
}
`;

interface RawStopCall {
  stopLocation?: {
    gtfsId?: string;
    code?: string;
    name?: string;
    lat?: number;
    lon?: number;
  } | null;
  schedule?: {
    time?: {
      arrival?: string | null;
      departure?: string | null;
    } | null;
  } | null;
  realTime?: {
    arrival?: { time: string; delay: string } | null;
    departure?: { time: string; delay: string } | null;
  } | null;
}

interface RawVehiclePosition extends VehiclePosition {
  trip?: { gtfsId?: string | null } | null;
}

interface RawLeg {
  mode: string;
  duration: number;
  distance: number;
  realtimeState: string | null;
  from: Leg["from"];
  to: Leg["to"];
  start: { scheduledTime: string; estimated?: { time: string; delay?: string | null } | null };
  end: { scheduledTime: string; estimated?: { time: string; delay?: string | null } | null };
  legGeometry?: { points?: string | null } | null;
  stopCalls?: RawStopCall[] | null;
  trip: {
    gtfsId?: string;
    directionId?: string | null;
    tripHeadsign: string;
    routeShortName: string;
    pattern?: { vehiclePositions?: RawVehiclePosition[] | null } | null;
  } | null;
}

interface RawConnection {
  start: string;
  end: string;
  legs: RawLeg[];
}

export function mapStopCalls(rawStopCalls: RawStopCall[] | null | undefined): StopCall[] {
  if (!rawStopCalls?.length) return [];
  const calls: StopCall[] = [];

  for (let i = 0; i < rawStopCalls.length; i++) {
    const sc = rawStopCalls[i];
    const loc = sc.stopLocation;
    if (!loc?.name || loc.lat == null || loc.lon == null) continue;

    const isFirst = i === 0;
    const schedTime = isFirst
      ? sc.schedule?.time?.departure ?? sc.schedule?.time?.arrival
      : sc.schedule?.time?.arrival ?? sc.schedule?.time?.departure;
    if (!schedTime) continue;

    const rt = isFirst
      ? sc.realTime?.departure ?? sc.realTime?.arrival
      : sc.realTime?.arrival ?? sc.realTime?.departure;

    calls.push({
      name: loc.name,
      code: loc.code ?? "",
      gtfsId: loc.gtfsId,
      lat: loc.lat,
      lon: loc.lon,
      scheduledTime: schedTime,
      realtimeTime: rt?.time,
      delaySeconds: parseIsoDurationSeconds(rt?.delay),
    });
  }

  return calls;
}

function pickVehiclePositionForTrip(trip: RawLeg["trip"]): VehiclePosition | null {
  if (!trip?.gtfsId || !trip.pattern?.vehiclePositions?.length) return null;

  const matching = trip.pattern.vehiclePositions.filter(
    (pos) =>
      pos.trip?.gtfsId === trip.gtfsId &&
      typeof pos.lat === "number" &&
      typeof pos.lon === "number" &&
      Number.isFinite(pos.lat) &&
      Number.isFinite(pos.lon)
  );
  if (matching.length === 0) return null;

  const latest = matching.reduce((best, current) => {
    const bestTs = best.lastUpdate ? new Date(best.lastUpdate).getTime() : 0;
    const curTs = current.lastUpdate ? new Date(current.lastUpdate).getTime() : 0;
    return curTs > bestTs ? current : best;
  });

  return {
    lat: latest.lat,
    lon: latest.lon,
    heading: latest.heading,
    speed: latest.speed,
    lastUpdate: latest.lastUpdate,
    vehicleId: latest.vehicleId,
  };
}

export function mapRawConnection(raw: RawConnection): Connection {
  return {
    start: raw.start,
    end: raw.end,
    legs: raw.legs.map((leg) => ({
      mode: leg.mode,
      duration: leg.duration,
      distance: leg.distance,
      realtimeState: leg.realtimeState,
      from: leg.from,
      to: leg.to,
      start: {
        scheduledTime: leg.start.scheduledTime,
        estimated: leg.start.estimated
          ? {
              time: leg.start.estimated.time,
              delaySeconds: parseIsoDurationSeconds(leg.start.estimated.delay),
            }
          : null,
      },
      end: {
        scheduledTime: leg.end.scheduledTime,
        estimated: leg.end.estimated
          ? {
              time: leg.end.estimated.time,
              delaySeconds: parseIsoDurationSeconds(leg.end.estimated.delay),
            }
          : null,
      },
      stopCalls: mapStopCalls(leg.stopCalls),
      geometry: leg.legGeometry?.points
        ? decodePolyline(leg.legGeometry.points)
        : undefined,
      trip: leg.trip
        ? {
            gtfsId: leg.trip.gtfsId,
            directionId: leg.trip.directionId,
            routeShortName: leg.trip.routeShortName,
            tripHeadsign: leg.trip.tripHeadsign,
            vehiclePosition: pickVehiclePositionForTrip(leg.trip),
          }
        : null,
    })),
  };
}

export async function autocompleteAddress(
  text: string
): Promise<{ label: string; lat: number; lon: number }[]> {
  if (!text || text.trim().length < 2) return [];

  const url = `${AUTOCOMPLETE_URL}?text=${encodeURIComponent(text)}&size=20&lang=fi&${HSL_BOUNDARY_RECT}`;
  log("Autocomplete request", { text, url });

  const res = await digitransitFetch(url, {
    headers: { "digitransit-subscription-key": getApiKey() },
  });
  if (!res.ok) throw new Error(`Autocomplete failed (${res.status})`);
  const data = await res.json();
  log("Autocomplete response", data);

  const features = (data.features ?? []) as {
    properties: { label: string; localadmin?: string; locality?: string };
    geometry: { coordinates: [number, number] };
  }[];

  return features
    .filter((f) => {
      const municipality = f.properties.localadmin || f.properties.locality;
      return Boolean(municipality && HSL_MUNICIPALITIES.has(municipality));
    })
    .slice(0, 5)
    .map((f) => ({
      label: f.properties.label,
      lat: f.geometry.coordinates[1],
      lon: f.geometry.coordinates[0],
    }));
}

export async function geocodeAddress(
  text: string
): Promise<{ label: string; lat: number; lon: number } | null> {
  const url = `${GEOCODE_URL}?text=${encodeURIComponent(text)}&size=1&lang=fi&${HSL_BOUNDARY_RECT}`;
  log("Geocode request", { text, url });

  const res = await digitransitFetch(url, {
    headers: { "digitransit-subscription-key": getApiKey() },
  });
  if (!res.ok) throw new Error(`Geocode failed (${res.status})`);
  const data = await res.json();
  log("Geocode response", data);

  const feature = data.features?.[0];
  if (!feature) return null;

  const [lon, lat] = feature.geometry.coordinates;
  return {
    label: feature.properties.label || text,
    lat,
    lon,
  };
}

export async function fetchStopCoordsByCode(
  code: string
): Promise<{ lat: number; lon: number; name: string } | null> {
  const url = `${GEOCODE_URL}?text=${encodeURIComponent(code)}&layers=stop&size=10&${HSL_BOUNDARY_RECT}`;
  const res = await digitransitFetch(url, {
    headers: { "digitransit-subscription-key": getApiKey() },
  });
  if (!res.ok) throw new Error(`Stop geocoding failed (${res.status})`);
  const data = (await res.json()) as {
    features?: {
      geometry: { coordinates: [number, number] };
      properties: { name: string; addendum?: { GTFS?: { code?: string } } };
    }[];
  };
  log("StopByCode response", data);

  const feature = data.features?.find(
    (f) => f.properties.addendum?.GTFS?.code === code
  );
  if (!feature) return null;
  const [lon, lat] = feature.geometry.coordinates;
  return { lat, lon, name: feature.properties.name };
}

export async function fetchRoutes(
  origin: Coordinates,
  destination: Coordinates,
  numItineraries: number = 5,
  dateTime?: string
): Promise<Connection[]> {
  const startTime = new Date(dateTime || Date.now());

  const fetchAt = async (queryTime: Date): Promise<Connection[]> => {
    const variables = {
      originLat: origin.latitude,
      originLon: origin.longitude,
      destLat: destination.latitude,
      destLon: destination.longitude,
      numItineraries,
      dateTime: queryTime.toISOString(),
    };
    log("Routes request", variables);

    const res = await digitransitFetch(ROUTING_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "digitransit-subscription-key": getApiKey(),
      },
      body: JSON.stringify({ query: PLAN_QUERY, variables }),
    });
    if (!res.ok) throw new Error(`Routing failed (${res.status})`);
    const data = await res.json();
    log("Routes response", data);

    if (data.errors) {
      throw new Error(data.errors[0]?.message || "Digitransit GraphQL error");
    }

    const edges = (data.data?.planConnection?.edges ?? []) as { node: RawConnection }[];
    return edges.map((e) => mapRawConnection(e.node));
  };

  const connectionKey = (connection: Connection) =>
    [
      connection.start,
      connection.end,
      ...connection.legs.map((leg) =>
        [
          leg.mode,
          leg.trip?.gtfsId ?? leg.trip?.routeShortName ?? "",
          leg.start.scheduledTime,
          leg.end.scheduledTime,
        ].join("|")
      ),
    ].join("::");

  const connections = await fetchAt(startTime);
  const seen = new Set(connections.map(connectionKey));
  const targetResults = Math.min(numItineraries, DEFAULT_TARGET_RESULTS);

  for (const offsetMs of ROUTE_FALLBACK_OFFSETS_MS) {
    if (connections.length >= targetResults) break;
    const more = await fetchAt(new Date(startTime.getTime() + offsetMs));
    for (const conn of more) {
      const key = connectionKey(conn);
      if (!seen.has(key)) {
        seen.add(key);
        connections.push(conn);
      }
    }
  }

  return connections
    .sort((a, b) => new Date(a.start).getTime() - new Date(b.start).getTime())
    .slice(0, numItineraries);
}

const STOP_DEPARTURES_QUERY = `
query StopDepartures($stopId: String!, $date: String!) {
  stop(id: $stopId) {
    name
    code
    stoptimesForServiceDate(date: $date, omitNonPickups: true) {
      pattern {
        route { shortName mode }
        headsign
      }
      stoptimes {
        scheduledDeparture
        realtimeDeparture
        serviceDay
        realtime
      }
    }
  }
}
`;

function helsinkiServiceDate(date: Date): string {
  const h = new Date(date.toLocaleString("en-US", { timeZone: "Europe/Helsinki" }));
  return `${h.getFullYear()}${String(h.getMonth() + 1).padStart(2, "0")}${String(
    h.getDate()
  ).padStart(2, "0")}`;
}

export async function fetchStopDepartures(
  stopGtfsId: string,
  afterTime: string,
  includeRoutes: string[] = [],
  excludeRoutes: string[] = [],
  headsign?: string,
  limit: number = 5,
  referenceNowMs: number = Date.now()
): Promise<StopDepartureInfo[]> {
  const after = new Date(afterTime);
  const date = helsinkiServiceDate(after);

  const res = await digitransitFetch(ROUTING_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "digitransit-subscription-key": getApiKey(),
    },
    body: JSON.stringify({
      query: STOP_DEPARTURES_QUERY,
      variables: { stopId: stopGtfsId, date },
    }),
  });
  if (!res.ok) throw new Error(`StopDepartures failed (${res.status})`);
  const data = await res.json();
  if (data.errors) return [];

  const stop = data.data?.stop;
  if (!stop) return [];

  const includeSet = new Set(includeRoutes);
  const excludeSet = new Set(excludeRoutes);
  const afterMs = after.getTime();
  const departures: StopDepartureInfo[] = [];

  for (const patternEntry of stop.stoptimesForServiceDate ?? []) {
    const routeShortName: string | undefined = patternEntry.pattern?.route?.shortName;
    const mode: string = patternEntry.pattern?.route?.mode ?? "BUS";
    const routeHeadsign: string = patternEntry.pattern?.headsign ?? "";
    if (!routeShortName) continue;
    if (excludeSet.has(routeShortName)) continue;
    if (includeSet.size > 0 && !includeSet.has(routeShortName)) continue;
    if (headsign && routeHeadsign && routeHeadsign !== headsign) continue;

    for (const st of patternEntry.stoptimes ?? []) {
      const schedMs = (st.serviceDay + st.scheduledDeparture) * 1000;
      const realMs =
        st.realtime && st.realtimeDeparture != null
          ? (st.serviceDay + st.realtimeDeparture) * 1000
          : null;
      const effectiveMs = realMs ?? schedMs;
      if (effectiveMs < afterMs) continue;

      departures.push({
        routeShortName,
        mode,
        headsign: routeHeadsign,
        stopName: stop.name,
        stopCode: stop.code,
        minutesUntil: Math.max(0, Math.round((effectiveMs - referenceNowMs) / 60_000)),
        scheduledTime: new Date(schedMs).toISOString(),
        realtimeTime: realMs != null ? new Date(realMs).toISOString() : undefined,
        delaySeconds: realMs != null ? Math.round((realMs - schedMs) / 1000) : undefined,
      });
    }
  }

  departures.sort(
    (a, b) =>
      new Date(a.realtimeTime ?? a.scheduledTime).getTime() -
      new Date(b.realtimeTime ?? b.scheduledTime).getTime()
  );

  const seen = new Set<string>();
  return departures
    .filter((d) => {
      const key = `${d.routeShortName}-${d.headsign}-${d.scheduledTime}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .slice(0, limit);
}

export async function fetchPreviousDeparture(
  stopGtfsId: string,
  routeShortName: string,
  beforeTime: string
): Promise<{ scheduledTime: string; realtimeTime?: string } | null> {
  const before = new Date(beforeTime);
  const date = helsinkiServiceDate(before);

  const res = await digitransitFetch(ROUTING_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "digitransit-subscription-key": getApiKey(),
    },
    body: JSON.stringify({
      query: STOP_DEPARTURES_QUERY,
      variables: { stopId: stopGtfsId, date },
    }),
  });
  if (!res.ok) return null;
  const data = await res.json();
  if (data.errors) return null;

  const stop = data.data?.stop;
  if (!stop) return null;

  const beforeMs = before.getTime();
  let best: { schedMs: number; realMs: number | null } | null = null;

  for (const patternEntry of stop.stoptimesForServiceDate ?? []) {
    if (patternEntry.pattern?.route?.shortName !== routeShortName) continue;
    for (const st of patternEntry.stoptimes ?? []) {
      const schedMs = (st.serviceDay + st.scheduledDeparture) * 1000;
      if (schedMs >= beforeMs) continue;
      if (!best || schedMs > best.schedMs) {
        const realMs =
          st.realtime && st.realtimeDeparture != null
            ? (st.serviceDay + st.realtimeDeparture) * 1000
            : null;
        best = { schedMs, realMs };
      }
    }
  }

  if (!best) return null;
  return {
    scheduledTime: new Date(best.schedMs).toISOString(),
    realtimeTime: best.realMs != null ? new Date(best.realMs).toISOString() : undefined,
  };
}
