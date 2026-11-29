"use client";

import { useEffect, useMemo, useState } from "react";
import type { Connection, Coordinates, JourneyState, Leg, SavedTrip } from "@/lib/types";
import {
  createDetectionMemory,
  detectJourneyState,
  type DetectionMemory,
} from "@/lib/journey/journey-state";
import { useLiveContinuation, useLiveRoutes } from "@/hooks/use-live-routes";
import { useNow } from "@/hooks/use-now";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { ConnectionCard } from "@/components/trip-wizard/connection-card";
import { PastLegsCard } from "./past-legs-card";
import { UpcomingArrivals } from "./upcoming-arrivals";
import { StopList } from "./stop-list";
import { UpcomingTripCard } from "./upcoming-trip-card";
import { TransferWaitCard, WalkLegCard } from "./leg-card";

interface LiveTripCardProps {
  trip: SavedTrip;
  userPos: Coordinates | null;
  isExpanded: boolean;
  onRemove: (id: string) => void;
  onJourneyStateChange: (tripId: string, matchDistance: number | null) => void;
}

function ArrivalCard({ hasRemainingWalk }: { hasRemainingWalk: boolean }) {
  return (
    <Card className="w-full border-green-400 border-2">
      <CardContent className="p-4">
        <p className="text-sm font-semibold">Saavuit viimeiselle pysäkille.</p>
        <p className="text-sm text-muted-foreground mt-1">
          {hasRemainingWalk ? "Hyvää kävelyä kohteeseen!" : "Hyvää päivän jatkoa!"}
        </p>
      </CardContent>
    </Card>
  );
}

function ContinuationChain({
  legs,
  startAnchorTime,
}: {
  legs: Leg[];
  startAnchorTime: string;
}) {
  const firstTransit = legs.find((l) => l.mode !== "WALK");
  const waitEndTime =
    firstTransit?.start.estimated?.time ?? firstTransit?.start.scheduledTime;
  const waitMs = waitEndTime
    ? new Date(waitEndTime).getTime() - new Date(startAnchorTime).getTime()
    : 0;

  return (
    <>
      {firstTransit && waitEndTime && waitMs >= 60_000 && (
        <TransferWaitCard
          stopName={firstTransit.from.stop?.name ?? firstTransit.from.name}
          startTime={startAnchorTime}
          endTime={waitEndTime}
        />
      )}
      {legs.map((leg, i) =>
        leg.mode === "WALK" ? (
          <WalkLegCard key={`cont-walk-${i}`} leg={leg} />
        ) : (
          <UpcomingTripCard key={`cont-transit-${i}`} leg={leg} />
        )
      )}
    </>
  );
}

export function LiveTripCard({
  trip,
  userPos,
  isExpanded,
  onRemove,
  onJourneyStateChange,
}: LiveTripCardProps) {
  const { connections, detectionConnections, isLoading, isValidating, error } =
    useLiveRoutes(trip);
  const now = useNow(30_000);
  const [detection, setDetection] = useState<{
    key: string;
    memory: DetectionMemory;
    journeyState: JourneyState | null;
  }>(() => ({
    key: "",
    memory: createDetectionMemory(),
    journeyState: null,
  }));

  const detectionKey = userPos
    ? `${userPos.latitude.toFixed(5)},${userPos.longitude.toFixed(5)},${now},${detectionConnections.length}`
    : "no-pos";

  if (detection.key !== detectionKey) {
    const nextMemory: DetectionMemory = {
      stopIndexByLeg: new Map(detection.memory.stopIndexByLeg),
      activeLegAt: new Map(detection.memory.activeLegAt),
    };
    const nextState =
      userPos && detectionConnections.length > 0
        ? detectJourneyState(
            detectionConnections,
            userPos.latitude,
            userPos.longitude,
            new Date(now),
            nextMemory
          )
        : null;
    setDetection({
      key: detectionKey,
      memory: nextMemory,
      journeyState: nextState,
    });
  }

  const journeyState = detection.journeyState;

  useEffect(() => {
    onJourneyStateChange(trip.id, journeyState?.matchDistance ?? null);
  }, [onJourneyStateChange, trip.id, journeyState]);

  const activeConnection = journeyState
    ? detectionConnections[journeyState.connectionIndex] ?? null
    : null;
  const currentLeg =
    journeyState && activeConnection
      ? activeConnection.legs[journeyState.legIndex] ?? null
      : null;

  // Phase 2: When on-vehicle or waiting for a leg that continues onward,
  // re-query from that leg's alighting/transfer stop at its estimated arrival time.
  const continuationAnchor = useMemo(() => {
    if (!journeyState || !currentLeg) return null;
    if (journeyState.mode === "on-vehicle" && journeyState.exitStop) {
      return {
        origin: journeyState.exitStop.coords,
        dateTime: journeyState.exitStop.arrivalTime,
        completedVehicles: [
          ...journeyState.completedLegs
            .map((l) => l.trip?.routeShortName)
            .filter((v): v is string => Boolean(v)),
          ...(currentLeg.trip?.routeShortName ? [currentLeg.trip.routeShortName] : []),
        ],
      };
    }
    if (journeyState.mode === "waiting" && activeConnection) {
      const hasLaterTransit = activeConnection.legs
        .slice(journeyState.legIndex + 1)
        .some((l) => l.mode !== "WALK" && l.trip !== null);
      if (!hasLaterTransit) return null;
      return {
        origin: { latitude: currentLeg.to.lat, longitude: currentLeg.to.lon },
        dateTime: currentLeg.end.estimated?.time ?? currentLeg.end.scheduledTime,
        completedVehicles: [
          ...journeyState.completedLegs
            .map((l) => l.trip?.routeShortName)
            .filter((v): v is string => Boolean(v)),
          ...(currentLeg.trip?.routeShortName ? [currentLeg.trip.routeShortName] : []),
        ],
      };
    }
    return null;
  }, [journeyState, currentLeg, activeConnection]);

  const {
    connections: continuationConnections,
    isLoading: isContinuationLoading,
    error: continuationError,
  } = useLiveContinuation(
    trip,
    continuationAnchor?.origin ?? null,
    continuationAnchor?.completedVehicles ?? [],
    continuationAnchor?.dateTime ?? null
  );

  const bestContinuation: Connection | null = useMemo(() => {
    if (continuationConnections.length === 0) return null;
    return continuationConnections.reduce((earliest, c) =>
      new Date(c.end).getTime() < new Date(earliest.end).getTime() ? c : earliest
    );
  }, [continuationConnections]);

  const continuationLegs = useMemo(() => {
    if (!bestContinuation) return [];
    const legs = bestContinuation.legs;
    return legs[0]?.mode === "WALK" && legs.length > 1 ? legs.slice(1) : legs;
  }, [bestContinuation]);

  return (
    <div className="space-y-3">
      <div className="flex items-start justify-between gap-2">
        <div className="space-y-1 min-w-0">
          <h3 className="font-semibold text-sm">
            {trip.originLabel} → {trip.destinationLabel}
          </h3>
          <div className="flex flex-wrap items-center gap-1">
            {trip.includedVehicles.length > 0 && (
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
            {trip.excludedVehicles.length > 0 && (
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
            {trip.includedVehicles.length === 0 &&
              trip.excludedVehicles.length === 0 && (
                <span className="text-xs text-muted-foreground">
                  Kaikki liikennevälineet
                </span>
              )}
          </div>
        </div>
        {!isExpanded && (
          <button
            type="button"
            onClick={() => onRemove(trip.id)}
            aria-label="Poista matka"
            className="text-muted-foreground hover:text-foreground px-1.5 py-0.5 text-sm cursor-pointer shrink-0"
          >
            ×
          </button>
        )}
      </div>

      {isLoading && (
        <p className="text-sm text-muted-foreground">Ladataan reittejä...</p>
      )}
      {!isLoading && isValidating && (
        <p className="text-xs text-muted-foreground">Päivitetään...</p>
      )}
      {error && (
        <p className="text-sm text-destructive">Virhe ladattaessa reittejä.</p>
      )}

      {isExpanded && journeyState && activeConnection ? (
        <div className="space-y-2">
          <PastLegsCard completedLegs={journeyState.completedLegs} />

          {journeyState.mode === "waiting" && journeyState.upcomingArrival && currentLeg && (
            <>
              <UpcomingArrivals
                arrival={journeyState.upcomingArrival}
                excludedVehicles={trip.excludedVehicles}
              />
              <UpcomingTripCard leg={currentLeg} showPreviousDeparture />
              {continuationLegs.length > 0 && continuationAnchor ? (
                <ContinuationChain
                  legs={continuationLegs}
                  startAnchorTime={continuationAnchor.dateTime}
                />
              ) : (
                activeConnection.legs
                  .slice(journeyState.legIndex + 1)
                  .map((leg, i) =>
                    leg.mode === "WALK" ? (
                      <WalkLegCard key={`wait-rem-walk-${i}`} leg={leg} />
                    ) : (
                      <UpcomingTripCard key={`wait-rem-transit-${i}`} leg={leg} />
                    )
                  )
              )}
            </>
          )}

          {journeyState.mode === "on-vehicle" && journeyState.activeLeg && (
            <>
              <StopList activeLeg={journeyState.activeLeg} />
              {isContinuationLoading && continuationLegs.length === 0 && (
                <p className="text-sm text-muted-foreground">
                  Päivitetään jatkoyhteyksiä...
                </p>
              )}
              {continuationError && continuationLegs.length === 0 && (
                <p className="text-sm text-destructive">
                  Jatkoyhteyksien haku epäonnistui.
                </p>
              )}
              {continuationLegs.length > 0 && continuationAnchor && (
                <ContinuationChain
                  legs={continuationLegs}
                  startAnchorTime={continuationAnchor.dateTime}
                />
              )}
            </>
          )}

          {journeyState.mode === "arrived" && (
            <ArrivalCard hasRemainingWalk={Boolean(journeyState.remainingWalk)} />
          )}
        </div>
      ) : (
        !isLoading &&
        !error &&
        (connections.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            Ei valintoihin sopivia reittejä juuri nyt.
          </p>
        ) : (
          <div className="space-y-3">
            {connections.slice(0, 5).map((conn, i) => (
              <ConnectionCard
                key={i}
                connection={conn}
                index={i + 1}
                originLabel={trip.originLabel}
                destinationLabel={trip.destinationLabel}
              />
            ))}
          </div>
        ))
      )}
    </div>
  );
}
