"use client";

import type { ActiveLeg } from "@/lib/types";
import { delayMinutes, formatTime } from "@/lib/format";
import { buildVisibleStopEntries } from "@/lib/journey/stop-list";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { VehicleIcon } from "@/components/vehicle-icon";

interface StopListProps {
  activeLeg: ActiveLeg;
}

export function StopList({ activeLeg }: StopListProps) {
  const { leg, stops, approaching } = activeLeg;
  const currentIdx = Math.max(
    0,
    stops.findIndex((s) => s.status === "current")
  );
  const entries = buildVisibleStopEntries(stops, currentIdx);
  const currentStop = stops[currentIdx];

  const headerDelayMin =
    delayMinutes(currentStop?.delaySeconds) ??
    stops
      .slice(currentIdx + 1)
      .map((s) => delayMinutes(s.delaySeconds))
      .find((d) => d !== null) ??
    null;

  return (
    <Card className="w-full border-green-400 border-2">
      <CardContent className="p-4">
        <div className="mb-3 flex items-start justify-between gap-3">
          <div className="flex min-w-0 items-center gap-2">
            <VehicleIcon mode={leg.mode} />
            {leg.trip?.routeShortName && (
              <Badge variant="secondary" className="shrink-0 text-sm font-bold">
                {leg.trip.routeShortName}
              </Badge>
            )}
            {leg.trip?.tripHeadsign && (
              <span className="min-w-0 truncate text-sm text-muted-foreground">
                → {leg.trip.tripHeadsign}
              </span>
            )}
          </div>
          <div className="shrink-0 text-right text-xs font-medium text-green-700">
            <div>Matkalla</div>
            {headerDelayMin !== null && headerDelayMin > 0 && (
              <div className="text-red-600">{headerDelayMin} min myöhässä</div>
            )}
            {headerDelayMin !== null && headerDelayMin < 0 && (
              <div className="text-green-700">
                {Math.abs(headerDelayMin)} min etuajassa
              </div>
            )}
          </div>
        </div>

        <div className="relative ml-3">
          <div className="absolute left-[5px] top-2 bottom-2 w-0.5 bg-muted-foreground/30" />
          <div className="space-y-0">
            {entries.map((entry, i) => {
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
                    {entry.section === "upcoming" && (
                      <span className="text-xs text-muted-foreground italic">
                        {entry.hiddenCount} välipysäkkiä
                      </span>
                    )}
                  </div>
                );
              }

              const { stop, index } = entry;
              const isCurrent = stop.status === "current";
              const isPassed = stop.status === "passed";
              const isApproaching = isCurrent && approaching;
              const stopDelayMin = delayMinutes(stop.delaySeconds);

              return (
                <div
                  key={`stop-${index}`}
                  className={`flex items-center gap-3 py-1.5 relative ${
                    isPassed ? "opacity-40" : ""
                  }`}
                >
                  <div
                    className={`w-3 h-3 rounded-full border-2 shrink-0 z-10 ${
                      isApproaching
                        ? "stop-approaching-dot"
                        : isCurrent
                          ? "bg-green-500 border-green-600 ring-2 ring-green-300"
                          : isPassed
                            ? "bg-muted-foreground border-muted-foreground"
                            : "bg-background border-muted-foreground"
                    }`}
                  />
                  <div className="flex-1 min-w-0">
                    <span
                      className={`text-sm truncate block ${
                        isCurrent ? "font-bold text-green-700" : ""
                      }`}
                    >
                      {stop.name}
                    </span>
                  </div>
                  <div
                    className={`text-xs shrink-0 tabular-nums ${
                      stopDelayMin !== null && stopDelayMin > 0
                        ? "text-red-600 font-medium"
                        : stopDelayMin !== null && stopDelayMin < 0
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
