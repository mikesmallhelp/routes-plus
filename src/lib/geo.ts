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
