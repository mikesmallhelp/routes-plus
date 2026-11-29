"use client";

import type { SavedTrip } from "@/lib/types";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";

interface TripSummaryProps {
  trip: SavedTrip;
  onRemove: (id: string) => void;
}

export function TripSummary({ trip, onRemove }: TripSummaryProps) {
  const hasIncluded = trip.includedVehicles.length > 0;
  const hasExcluded = trip.excludedVehicles.length > 0;

  return (
    <Card>
      <CardContent className="p-3 flex items-start justify-between gap-2">
        <div className="space-y-1.5 min-w-0">
          <p className="text-sm font-medium truncate">
            {trip.originLabel} → {trip.destinationLabel}
          </p>
          <div className="flex flex-wrap items-center gap-1">
            {hasIncluded && (
              <>
                <span className="text-xs text-muted-foreground">
                  {trip.filterMode === "AND" ? "Kaikki:" : "Jokin:"}
                </span>
                {trip.includedVehicles.map((v) => (
                  <Badge key={v} className="text-xs bg-green-600 text-white">
                    {v}
                  </Badge>
                ))}
              </>
            )}
            {hasExcluded && (
              <>
                <span className="text-xs text-muted-foreground ml-1">Ei:</span>
                {trip.excludedVehicles.map((v) => (
                  <Badge
                    key={v}
                    className="text-xs bg-red-600 text-white line-through"
                  >
                    {v}
                  </Badge>
                ))}
              </>
            )}
            {!hasIncluded && !hasExcluded && (
              <span className="text-xs text-muted-foreground">
                Kaikki liikennevälineet
              </span>
            )}
          </div>
        </div>
        <button
          type="button"
          onClick={() => onRemove(trip.id)}
          aria-label="Poista matka"
          className="text-muted-foreground hover:text-foreground px-1.5 py-0.5 text-sm cursor-pointer shrink-0"
        >
          ×
        </button>
      </CardContent>
    </Card>
  );
}
