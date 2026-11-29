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
