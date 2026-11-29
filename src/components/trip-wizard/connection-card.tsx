"use client";

import type { Connection } from "@/lib/types";
import { formatTime } from "@/lib/format";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { VehicleIcon } from "@/components/vehicle-icon";

interface ConnectionCardProps {
  connection: Connection;
  index: number;
  originLabel?: string;
  destinationLabel?: string;
}

export function ConnectionCard({
  connection,
  index,
  originLabel,
  destinationLabel,
}: ConnectionCardProps) {
  return (
    <Card className="w-full">
      <CardContent className="p-4">
        <div className="text-sm font-semibold text-primary mb-3">
          {index}. Yhteys
        </div>
        <div className="space-y-1">
          {connection.legs.map((leg, i) => {
            const isFirst = i === 0;
            const isLast = i === connection.legs.length - 1;

            if (leg.mode === "WALK") {
              const fromText = isFirst ? `${originLabel || leg.from.name} → ` : "";
              const toText = isLast ? ` → ${destinationLabel || leg.to.name}` : "";
              return (
                <div
                  key={i}
                  className="flex items-center gap-2 text-muted-foreground text-sm py-1"
                >
                  <VehicleIcon mode="WALK" />
                  <span className="flex-1 truncate">
                    {fromText}Kävely{toText}
                  </span>
                  <span className="tabular-nums shrink-0">
                    {isFirst && formatTime(leg.start.scheduledTime)}
                    {isLast && !isFirst && formatTime(leg.end.scheduledTime)}
                  </span>
                </div>
              );
            }

            const shortName = leg.trip?.routeShortName;
            const fromStop = `${leg.from.stop?.code || ""} ${leg.from.stop?.name || leg.from.name}`.trim();
            const toStop = `${leg.to.stop?.code || ""} ${leg.to.stop?.name || leg.to.name}`.trim();

            return (
              <div key={i} className="space-y-0.5 py-0.5">
                <div className="flex items-center gap-2 text-sm">
                  <VehicleIcon mode={leg.mode} />
                  <span className="font-medium truncate">{fromStop}</span>
                  {shortName && (
                    <Badge variant="secondary" className="text-xs shrink-0">
                      {shortName}
                    </Badge>
                  )}
                  <span className="ml-auto tabular-nums shrink-0">
                    {formatTime(leg.start.estimated?.time ?? leg.start.scheduledTime)}
                  </span>
                </div>
                <div className="flex items-center gap-2 text-sm text-muted-foreground">
                  <span className="w-4 shrink-0" />
                  <span className="truncate">{toStop}</span>
                  <span className="ml-auto tabular-nums shrink-0">
                    {formatTime(leg.end.estimated?.time ?? leg.end.scheduledTime)}
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      </CardContent>
    </Card>
  );
}
