import type { Coordinates } from "./types";

const EARTH_RADIUS_M = 6_371_000;
const METERS_PER_DEG_LAT = 111_320;

export function distanceMeters(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number
): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return EARTH_RADIUS_M * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function projectToMeters(lat: number, lon: number, refLat: number) {
  const metersPerDegLon = Math.cos((refLat * Math.PI) / 180) * METERS_PER_DEG_LAT;
  return {
    x: lon * metersPerDegLon,
    y: lat * METERS_PER_DEG_LAT,
  };
}

export function projectPointToSegment(
  pointLat: number,
  pointLon: number,
  startLat: number,
  startLon: number,
  endLat: number,
  endLon: number
): { distance: number; progress: number; distanceToEnd: number } {
  const refLat = (pointLat + startLat + endLat) / 3;
  const p = projectToMeters(pointLat, pointLon, refLat);
  const a = projectToMeters(startLat, startLon, refLat);
  const b = projectToMeters(endLat, endLon, refLat);

  const abx = b.x - a.x;
  const aby = b.y - a.y;
  const abLenSq = abx * abx + aby * aby;
  if (abLenSq === 0) {
    const d = Math.hypot(p.x - a.x, p.y - a.y);
    return { distance: d, progress: 0, distanceToEnd: d };
  }

  const apx = p.x - a.x;
  const apy = p.y - a.y;
  const progress = Math.max(0, Math.min(1, (apx * abx + apy * aby) / abLenSq));
  const closestX = a.x + progress * abx;
  const closestY = a.y + progress * aby;
  return {
    distance: Math.hypot(p.x - closestX, p.y - closestY),
    progress,
    distanceToEnd: Math.hypot(p.x - b.x, p.y - b.y),
  };
}

/** Decode a Google-encoded polyline string (1e5 precision) into Coordinates. */
export function decodePolyline(encoded: string): Coordinates[] {
  const coords: Coordinates[] = [];
  let index = 0;
  let lat = 0;
  let lon = 0;

  while (index < encoded.length) {
    let byte: number;
    let shift = 0;
    let result = 0;
    do {
      byte = encoded.charCodeAt(index++) - 63;
      result |= (byte & 0x1f) << shift;
      shift += 5;
    } while (byte >= 0x20);
    lat += result & 1 ? ~(result >> 1) : result >> 1;

    shift = 0;
    result = 0;
    do {
      byte = encoded.charCodeAt(index++) - 63;
      result |= (byte & 0x1f) << shift;
      shift += 5;
    } while (byte >= 0x20);
    lon += result & 1 ? ~(result >> 1) : result >> 1;

    coords.push({ latitude: lat / 1e5, longitude: lon / 1e5 });
  }

  return coords;
}

/**
 * Map each stop monotonically to its closest vertex index along a leg's polyline.
 */
export function mapStopsToGeometryIndices(
  stops: { lat: number; lon: number }[],
  geometry: Coordinates[]
): number[] {
  const indices: number[] = [];
  let minIdx = 0;

  for (const stop of stops) {
    let bestIdx = minIdx;
    let bestDist = Infinity;
    for (let g = minIdx; g < geometry.length; g++) {
      const d = distanceMeters(
        stop.lat,
        stop.lon,
        geometry[g].latitude,
        geometry[g].longitude
      );
      if (d < bestDist) {
        bestDist = d;
        bestIdx = g;
      }
    }
    indices.push(bestIdx);
    minIdx = bestIdx;
  }

  return indices;
}

/**
 * Project a point onto the route polyline between `stops[segmentIndex]` and
 * `stops[segmentIndex + 1]`. Falls back to the straight chord when `geometry`
 * is unavailable.
 */
export function projectPointToStopSegment(
  pointLat: number,
  pointLon: number,
  stops: { lat: number; lon: number }[],
  segmentIndex: number,
  geometry?: Coordinates[],
  stopGeomIndices?: number[]
): { distance: number; progress: number; distanceToEnd: number } {
  const startStop = stops[segmentIndex];
  const endStop = stops[segmentIndex + 1];

  if (!geometry || geometry.length < 2) {
    return projectPointToSegment(
      pointLat,
      pointLon,
      startStop.lat,
      startStop.lon,
      endStop.lat,
      endStop.lon
    );
  }

  const indices = stopGeomIndices ?? mapStopsToGeometryIndices(stops, geometry);
  const gStart = indices[segmentIndex];
  const gEnd = indices[segmentIndex + 1];

  const chain: { lat: number; lon: number }[] = [
    { lat: startStop.lat, lon: startStop.lon },
    ...geometry.slice(gStart, gEnd + 1).map((p) => ({ lat: p.latitude, lon: p.longitude })),
    { lat: endStop.lat, lon: endStop.lon },
  ];

  const segLengths: number[] = [];
  let totalLength = 0;
  for (let i = 0; i < chain.length - 1; i++) {
    const len = distanceMeters(
      chain[i].lat,
      chain[i].lon,
      chain[i + 1].lat,
      chain[i + 1].lon
    );
    segLengths.push(len);
    totalLength += len;
  }

  let bestDistance = Infinity;
  let bestArcLength = 0;
  let cumulative = 0;

  for (let i = 0; i < chain.length - 1; i++) {
    const proj = projectPointToSegment(
      pointLat,
      pointLon,
      chain[i].lat,
      chain[i].lon,
      chain[i + 1].lat,
      chain[i + 1].lon
    );
    if (proj.distance < bestDistance) {
      bestDistance = proj.distance;
      bestArcLength = cumulative + proj.progress * segLengths[i];
    }
    cumulative += segLengths[i];
  }

  const progress = totalLength > 0 ? bestArcLength / totalLength : 0;
  const distanceToEnd = distanceMeters(pointLat, pointLon, endStop.lat, endStop.lon);

  return { distance: bestDistance, progress, distanceToEnd };
}
