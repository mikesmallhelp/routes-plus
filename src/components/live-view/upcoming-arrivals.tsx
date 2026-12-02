"use client";

import type { UpcomingArrival } from "@/lib/types";
import { delayMinutes } from "@/lib/format";
import { useNow } from "@/hooks/use-now";
import { useStopDepartures } from "@/hooks/use-stop-departures";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { VehicleIcon } from "@/components/vehicle-icon";

interface UpcomingArrivalsProps {
  arrival: UpcomingArrival;
  excludedVehicles: string[];
}

export function UpcomingArrivals({
  arrival,
  excludedVehicles,
}: UpcomingArrivalsProps) {
  const now = useNow();
  const departures = useStopDepartures(
    arrival.stopGtfsId,
    new Date(now - 60_000).toISOString(),
    [arrival.routeShortName],
    excludedVehicles,
    arrival.headsign
  );

  const arrivalScheduledMs = new Date(arrival.scheduledTime).getTime();
  const live = departures.find(
    (d) =>
      Math.abs(new Date(d.scheduledTime).getTime() - arrivalScheduledMs) <= 90_000
  );
  const display = live
    ? {
        routeShortName: live.routeShortName,
        mode: live.mode,
        headsign: live.headsign,
        stopName: live.stopName,
        stopCode: live.stopCode,
        minutesUntil: live.minutesUntil,
        delaySeconds: live.delaySeconds,
      }
    : arrival;

  const delayMin = delayMinutes(display.delaySeconds);

  return (
    <Card className="w-full border-blue-400 border-2">
      <CardContent className="p-4 space-y-2">
        <div className="text-sm font-semibold text-blue-700">
          Saapuu pysäkille
        </div>
        <div className="text-xs text-muted-foreground">
          {display.stopName} ({display.stopCode})
        </div>
        <div className="flex items-center gap-2 text-sm">
          <VehicleIcon mode={display.mode} />
          <Badge variant="secondary" className="text-xs font-bold">
            {display.routeShortName}
          </Badge>
          <span className="text-muted-foreground text-xs truncate flex-1">
            → {display.headsign}
          </span>
          {delayMin !== null && delayMin > 0 && (
            <span className="text-xs text-red-600 font-medium shrink-0">
              {delayMin} min myöhässä
            </span>
          )}
          {delayMin !== null && delayMin < 0 && (
            <span className="text-xs text-green-700 font-medium shrink-0">
              {Math.abs(delayMin)} min etuajassa
            </span>
          )}
          <span className="font-bold tabular-nums shrink-0">
            {display.minutesUntil} min
          </span>
        </div>
      </CardContent>
    </Card>
  );
}
