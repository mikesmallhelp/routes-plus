"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useSWRConfig } from "swr";
import { distanceMeters } from "@/lib/geo";
import { formatTimeWithSeconds } from "@/lib/format";
import { useGeolocation } from "@/hooks/use-geolocation";
import { useTrips } from "@/components/providers/trips-provider";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { LiveTripCard } from "./live-trip-card";

const REFRESH_INTERVAL_MS = 30_000;

export function LiveDashboard() {
  const { trips, removeTrip, goBackToSetup } = useTrips();
  const { position: userPos, status: geoStatus } = useGeolocation();
  const { mutate } = useSWRConfig();
  const [lastUpdated, setLastUpdated] = useState(() => new Date());
  const [tripMatches, setTripMatches] = useState<Record<string, number | null>>({});

  useEffect(() => {
    const id = setInterval(() => setLastUpdated(new Date()), REFRESH_INTERVAL_MS);
    return () => clearInterval(id);
  }, []);

  const handleRefresh = useCallback(() => {
    void mutate((key: unknown) => typeof key === "string" && key.startsWith("live-"));
    setLastUpdated(new Date());
  }, [mutate]);

  const sortedTrips = useMemo(() => {
    if (!userPos) return trips;
    return [...trips].sort((a, b) => {
      const da = distanceMeters(
        userPos.latitude,
        userPos.longitude,
        a.originCoords.latitude,
        a.originCoords.longitude
      );
      const db = distanceMeters(
        userPos.latitude,
        userPos.longitude,
        b.originCoords.latitude,
        b.originCoords.longitude
      );
      return da - db;
    });
  }, [trips, userPos]);

  const handleJourneyStateChange = useCallback(
    (tripId: string, matchDistance: number | null) => {
      setTripMatches((prev) =>
        prev[tripId] === matchDistance ? prev : { ...prev, [tripId]: matchDistance }
      );
    },
    []
  );

  const activeTripId = useMemo(() => {
    let bestId: string | null = null;
    let bestDist = Infinity;
    for (const trip of sortedTrips) {
      const dist = tripMatches[trip.id];
      if (dist != null && dist < bestDist) {
        bestDist = dist;
        bestId = trip.id;
      }
    }
    return bestId;
  }, [sortedTrips, tripMatches]);

  const visibleTrips = useMemo(() => {
    if (!activeTripId) return sortedTrips;
    return sortedTrips.filter((t) => t.id === activeTripId);
  }, [activeTripId, sortedTrips]);

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h2 className="text-lg font-semibold">Reitit</h2>
          <p className="text-xs text-muted-foreground">
            Päivitetty {formatTimeWithSeconds(lastUpdated)}
          </p>
        </div>
        <div className="flex gap-2">
          {!activeTripId && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={handleRefresh}
              className="cursor-pointer"
            >
              Päivitä reitit
            </Button>
          )}
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={goBackToSetup}
            className="cursor-pointer"
          >
            Muokkaa
          </Button>
        </div>
      </div>

      {geoStatus === "unavailable" && (
        <Card className="border-destructive border">
          <CardContent className="p-3 text-sm text-destructive">
            Sijaintia ei saatavilla. Salli selaimen sijaintitieto seurantaa varten.
          </CardContent>
        </Card>
      )}

      {visibleTrips.map((trip) => (
        <LiveTripCard
          key={trip.id}
          trip={trip}
          userPos={userPos}
          isExpanded={activeTripId === trip.id}
          onRemove={removeTrip}
          onJourneyStateChange={handleJourneyStateChange}
        />
      ))}
    </div>
  );
}
