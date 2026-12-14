export function formatTime(iso: string): string {
  return new Date(iso).toLocaleTimeString("fi-FI", {
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function formatTimeWithSeconds(date: Date): string {
  return date.toLocaleTimeString("fi-FI", {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

export function delayMinutes(delaySeconds?: number): number | null {
  if (delaySeconds === undefined) return null;
  const mins = Math.round(delaySeconds / 60);
  return mins === 0 ? null : mins;
}

export function computeMinutesUntil(effectiveIso: string, nowMs: number): number {
  return Math.max(0, Math.round((new Date(effectiveIso).getTime() - nowMs) / 60_000));
}

/**
 * Suppresses a negative ("early") delay badge once the vehicle's predicted
 * arrival time is already in the past relative to `nowMs`.
 */
export function effectiveDelayMinutes(
  scheduledIso: string,
  realtimeIso: string | undefined,
  delaySeconds: number | undefined,
  nowMs: number
): number | null {
  const dMin = delayMinutes(delaySeconds);
  if (dMin === null) return null;
  const effectiveMs = new Date(realtimeIso ?? scheduledIso).getTime();
  if (dMin < 0 && effectiveMs <= nowMs) return null;
  return dMin;
}
