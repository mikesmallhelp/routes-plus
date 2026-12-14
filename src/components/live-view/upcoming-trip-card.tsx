"use client";

import type { Leg } from "@/lib/types";
import { delayMinutes, effectiveDelayMinutes, formatTime } from "@/lib/format";
import { buildUpcomingStopEntries, getLegStops } from "@/lib/journey/stop-list";
import { useNow } from "@/hooks/use-now";
import { usePreviousDeparture } from "@/hooks/use-stop-departures";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { VehicleIcon } from "@/components/vehicle-icon";

interface UpcomingTripCardProps {
  leg: Leg;
  showPreviousDeparture?: boolean;
  earliestCatchTime?: string;
}

export function UpcomingTripCard({
  leg,
  showPreviousDeparture = false,
  earliestCatchTime,
}: UpcomingTripCardProps) {
  const stops = getLegStops(leg);
  const stopEntries = buildUpcomingStopEntries(stops);
  const now = useNow();

  const prevDep = usePreviousDeparture(
    showPreviousDeparture ? leg.from.stop?.gtfsId : undefined,
    showPreviousDeparture ? leg.trip?.routeShortName : undefined,
    showPreviousDeparture ? leg.start.scheduledTime : undefined
  );
  const prevTime = prevDep.realtimeTime ?? prevDep.scheduledTime;
  const canCatchPrevious =
    showPreviousDeparture &&
    Boolean(prevTime) &&
    new Date(prevTime!).getTime() >= now &&
    (!earliestCatchTime ||
      new Date(prevTime!).getTime() >= new Date(earliestCatchTime).getTime());

  const rawHeaderDelay =
    delayMinutes(leg.start.estimated?.delaySeconds) ??
    stops.map((s) => delayMinutes(s.delaySeconds)).find((d) => d !== null) ??
    null;
  const headerDelayMin =
    rawHeaderDelay !== null && rawHeaderDelay < 0
      ? effectiveDelayMinutes(
          leg.start.scheduledTime,
          leg.start.estimated?.time,
          rawHeaderDelay * 60,
          now
        )
      : rawHeaderDelay;

  return (
    <Card className="w-full border-blue-400 border-2">
      <CardContent className="p-4">
        {canCatchPrevious && prevTime && (
          <div className="mb-3 w-fit rounded-md border border-green-300 bg-green-50 px-2.5 py-1 text-xs font-medium text-green-800">
            Edellinen lähtö: {formatTime(prevTime)}
          </div>
        )}

        <div className="flex items-center gap-2 mb-2">
          <VehicleIcon mode={leg.mode} />
          {leg.trip?.routeShortName && (
            <Badge variant="secondary" className="text-sm font-bold">
              {leg.trip.routeShortName}
            </Badge>
          )}
          {leg.trip?.tripHeadsign && (
            <span className="text-sm text-muted-foreground truncate">
              → {leg.trip.tripHeadsign}
            </span>
          )}
          <span className="ml-auto text-xs tabular-nums text-muted-foreground shrink-0">
            {formatTime(leg.start.estimated?.time ?? leg.start.scheduledTime)}–
            {formatTime(leg.end.estimated?.time ?? leg.end.scheduledTime)}
          </span>
        </div>

        {headerDelayMin !== null && headerDelayMin > 0 && (
          <div className="mb-2 text-right text-xs text-red-600 font-medium">
            {headerDelayMin} min myöhässä
          </div>
        )}
        {headerDelayMin !== null && headerDelayMin < 0 && (
          <div className="mb-2 text-right text-xs text-green-700 font-medium">
            {Math.abs(headerDelayMin)} min etuajassa
          </div>
        )}

        <div className="relative ml-3">
          <div className="absolute left-[5px] top-2 bottom-2 w-0.5 bg-muted-foreground/30" />
          <div className="space-y-0">
            {stopEntries.map((entry, i) => {
              if (entry.type === "gap") {
                return (
                  <div
                    key={`gap-${i}`}
                    className="flex items-center gap-3 py-1.5 relative opacity-55"
                  >
                    <div className="w-3 flex flex-col items-center gap-0.5 z-10 bg-card">
                      <div className="w-1 h-1 rounded-full bg-muted-foreground" />
                      <div className="w-1 h-1 rounded-full bg-muted-foreground" />
                      <div className="w-1 h-1 rounded-full bg-muted-foreground" />
                    </div>
                    <span className="text-xs text-muted-foreground italic">
                      {entry.hiddenCount === 1
                        ? "1 välipysäkki"
                        : `${entry.hiddenCount} välipysäkkiä`}
                    </span>
                  </div>
                );
              }

              const { stop, index } = entry;
              const dMin = delayMinutes(stop.delaySeconds);
              return (
                <div
                  key={`${stop.code}-${index}`}
                  className="flex items-center gap-3 py-1.5 relative"
                >
                  <div className="w-3 h-3 rounded-full border-2 bg-background border-muted-foreground shrink-0 z-10" />
                  <div className="flex-1 min-w-0">
                    <span className="text-sm truncate block">{stop.name}</span>
                  </div>
                  <div
                    className={`text-xs shrink-0 tabular-nums ${
                      dMin !== null && dMin > 0
                        ? "text-red-600 font-medium"
                        : dMin !== null && dMin < 0
                          ? "text-green-700 font-medium"
                          : "text-muted-foreground"
                    }`}
                  >
                    {formatTime(stop.realtimeTime ?? stop.scheduledTime)}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
