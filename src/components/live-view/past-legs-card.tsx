"use client";

import type { Leg } from "@/lib/types";
import { formatTime } from "@/lib/format";
import { summarizeCompletedLegs } from "@/lib/journey/past-legs";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { VehicleIcon } from "@/components/vehicle-icon";

interface PastLegsCardProps {
  completedLegs: Leg[];
}

function legSummaryLabel(leg: Leg): string {
  if (leg.mode === "WALK") {
    return `Kävely → ${leg.to.stop?.name ?? leg.to.name}`;
  }
  return `${leg.from.stop?.name ?? leg.from.name} → ${leg.to.stop?.name ?? leg.to.name}`;
}

export function PastLegsCard({ completedLegs }: PastLegsCardProps) {
  const { visibleLegs, hasOmittedMiddle } = summarizeCompletedLegs(completedLegs);
  if (visibleLegs.length === 0) return null;

  return (
    <Card className="w-full border bg-muted/50 opacity-75">
      <CardContent className="p-3 space-y-1.5">
        <div className="text-xs font-medium text-muted-foreground">Matkustettu</div>
        {visibleLegs.map((leg, i) => (
          <div key={i}>
            {i === 1 && hasOmittedMiddle && (
              <div className="pl-1.5 py-0.5 text-xs text-muted-foreground leading-none">
                ⋮
              </div>
            )}
            <div className="flex items-center gap-2 text-xs text-muted-foreground">
              <VehicleIcon mode={leg.mode} className="size-3.5 shrink-0" />
              {leg.trip?.routeShortName && (
                <Badge variant="secondary" className="text-[11px] px-1.5 py-0">
                  {leg.trip.routeShortName}
                </Badge>
              )}
              <span className="flex-1 truncate">{legSummaryLabel(leg)}</span>
              <span className="tabular-nums shrink-0">
                {formatTime(leg.end.estimated?.time ?? leg.end.scheduledTime)}
              </span>
            </div>
          </div>
        ))}
      </CardContent>
    </Card>
  );
}
