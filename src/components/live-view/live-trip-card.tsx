"use client";

import { useEffect, useMemo, useState } from "react";
import type {
  Connection,
  Coordinates,
  JourneyState,
  Leg,
  SavedTrip,
  UpcomingArrival,
} from "@/lib/types";
import { distanceMeters } from "@/lib/geo";
import { dedupeConnections, pickWaitingContinuation } from "@/lib/journey/filters";
import {
  extractContinuationLegs,
  splitContinuationChain,
} from "@/lib/journey/continuation";
import { getApproachLookupKey } from "@/lib/journey/vehicle-approach";
import {
  createDetectionMemory,
  detectJourneyState,
  type DetectionMemory,
} from "@/lib/journey/journey-state";
import { useLiveContinuation, useLiveRoutes } from "@/hooks/use-live-routes";
import { useNow } from "@/hooks/use-now";
import { useVehicleApproach } from "@/hooks/use-vehicle-approach";
import type { VehicleApproachCandidate } from "@/lib/vehicle-approach-server";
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
  startAnchorName,
  startAnchorCode,
  destinationLabel,
}: {
  legs: Leg[];
  startAnchorTime: string;
  startAnchorName?: string;
  startAnchorCode?: string;
  destinationLabel?: string;
}) {
  const { leadingWalk, wait, remainingLegs } = splitContinuationChain(
    legs,
    startAnchorTime
  );

  return (
    <>
      {leadingWalk && (
        <WalkLegCard
          leg={leadingWalk}
          fallbackFromName={startAnchorName}
          fallbackFromCode={startAnchorCode}
          fallbackToName={destinationLabel}
        />
      )}
      {wait && (
        <TransferWaitCard
          stopName={wait.stopName}
          startTime={wait.startTime}
          endTime={wait.endTime}
        />
      )}
      {remainingLegs.map((leg, i) => {
        if (leg.mode === "WALK") {
          const prev = i > 0 ? remainingLegs[i - 1] : null;
          const prevStopName =
            prev?.to.stop?.name ?? prev?.to.name ?? startAnchorName;
          const prevStopCode = prev?.to.stop?.code ?? startAnchorCode;
          return (
            <WalkLegCard
              key={`cont-walk-${i}`}
              leg={leg}
              fallbackFromName={prevStopName}
              fallbackFromCode={prevStopCode}
              fallbackToName={destinationLabel}
            />
          );
        }
        return <UpcomingTripCard key={`cont-transit-${i}`} leg={leg} />;
      })}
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
    activeConnection: Connection | null;
  }>(() => ({
    key: "",
    memory: createDetectionMemory(),
    journeyState: null,
    activeConnection: null,
  }));

  const journeyState = detection.journeyState;
  const activeConnection = detection.activeConnection;
  const currentLeg =
    journeyState && activeConnection
      ? activeConnection.legs[journeyState.legIndex] ?? null
      : null;

  // Phase 2:
  // - on-vehicle: query from alighting/exit stop at its estimated arrival time
  // - waiting: query from the waiting stop at "now" so earlier catchable departures appear as primary
  const continuationAnchor = useMemo(() => {
    if (!journeyState || !currentLeg) return null;
    const completedVehicles = journeyState.completedLegs
      .map((l) => l.trip?.routeShortName)
      .filter((v): v is string => Boolean(v));

    if (journeyState.mode === "on-vehicle" && journeyState.exitStop) {
      return {
        origin: journeyState.exitStop.coords,
        dateTime: journeyState.exitStop.arrivalTime,
        completedVehicles: [
          ...completedVehicles,
          ...(currentLeg.trip?.routeShortName ? [currentLeg.trip.routeShortName] : []),
        ],
      };
    }
    if (journeyState.mode === "waiting") {
      return {
        origin: { latitude: currentLeg.from.lat, longitude: currentLeg.from.lon },
        dateTime: "now",
        completedVehicles,
      };
    }
    return null;
  }, [journeyState, currentLeg]);

  const {
    connections: continuationConnections,
    waitingDetectionConnections,
    isLoading: isContinuationLoading,
    error: continuationError,
  } = useLiveContinuation(
    trip,
    continuationAnchor?.origin ?? null,
    continuationAnchor?.completedVehicles ?? [],
    continuationAnchor?.dateTime ?? null
  );

  const allDetectionConnections = useMemo(
    () => dedupeConnections([...detectionConnections, ...waitingDetectionConnections]),
    [detectionConnections, waitingDetectionConnections]
  );

  const approachCandidates = useMemo(() => {
    if (!userPos || allDetectionConnections.length === 0) return [];
    const byKey = new Map<string, VehicleApproachCandidate>();
    for (const conn of allDetectionConnections) {
      for (const leg of conn.legs) {
        if (leg.mode === "WALK" || !leg.trip || !leg.from.stop) continue;
        const dist = distanceMeters(
          userPos.latitude,
          userPos.longitude,
          leg.from.lat,
          leg.from.lon
        );
        if (dist > 150) continue;
        const startMs = new Date(
          leg.start.estimated?.time ?? leg.start.scheduledTime
        ).getTime();
        if (startMs < now - 10 * 60_000 || startMs > now + 3 * 60_000) continue;

        const key = getApproachLookupKey(leg);
        if (!byKey.has(key)) {
          byKey.set(key, {
            key,
            gtfsId: leg.trip.gtfsId,
            routeShortName: leg.trip.routeShortName,
            directionId: leg.trip.directionId,
            headsign: leg.trip.tripHeadsign,
            stopGtfsId: leg.from.stop.gtfsId,
            stopCode: leg.from.stop.code,
            stopLat: leg.from.lat,
            stopLon: leg.from.lon,
            scheduledTime: leg.start.scheduledTime,
          });
        }
      }
    }
    return Array.from(byKey.values()).slice(0, 5);
  }, [userPos, allDetectionConnections, now]);

  const approachByKey = useVehicleApproach(approachCandidates);

  const detectionSignature = useMemo(
    () =>
      allDetectionConnections
        .map((c) => {
          const legsSig = c.legs
            .filter((l) => l.mode !== "WALK")
            .map((l) => {
              const vp = l.trip?.vehiclePosition;
              const vpSig = vp ? `${vp.lat.toFixed(4)},${vp.lon.toFixed(4)}` : "";
              return `${l.trip?.gtfsId ?? l.trip?.routeShortName ?? ""}@${
                l.start.estimated?.time ?? l.start.scheduledTime
              }@${vpSig}`;
            })
            .join(",");
          return `${c.start}|${legsSig}`;
        })
        .join(";"),
    [allDetectionConnections]
  );

  const approachSignature = useMemo(
    () =>
      Object.entries(approachByKey)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([k, v]) => `${k}:${v.status}:${v.estimatedTime ?? ""}`)
        .join(";"),
    [approachByKey]
  );

  const detectionKey = userPos
    ? `${userPos.latitude.toFixed(5)},${userPos.longitude.toFixed(5)},${now},${detectionSignature}|${approachSignature}`
    : "no-pos";

  if (detection.key !== detectionKey) {
    const nextMemory: DetectionMemory = {
      stopIndexByLeg: new Map(detection.memory.stopIndexByLeg),
      activeLegAt: new Map(detection.memory.activeLegAt),
    };
    const nextState =
      userPos && allDetectionConnections.length > 0
        ? detectJourneyState(
            allDetectionConnections,
            userPos.latitude,
            userPos.longitude,
            new Date(now),
            nextMemory,
            approachByKey
          )
        : null;
    setDetection({
      key: detectionKey,
      memory: nextMemory,
      journeyState: nextState,
      activeConnection: nextState
        ? allDetectionConnections[nextState.connectionIndex] ?? null
        : null,
    });
  }

  useEffect(() => {
    onJourneyStateChange(trip.id, journeyState?.matchDistance ?? null);
  }, [onJourneyStateChange, trip.id, journeyState]);

  const bestContinuation: Connection | null = useMemo(() => {
    if (journeyState?.mode !== "on-vehicle" || continuationConnections.length === 0) {
      return null;
    }
    return continuationConnections.reduce((earliest, c) =>
      new Date(c.end).getTime() < new Date(earliest.end).getTime() ? c : earliest
    );
  }, [journeyState?.mode, continuationConnections]);

  const continuationLegs = useMemo(
    () => extractContinuationLegs(bestContinuation, journeyState?.exitStop?.code),
    [bestContinuation, journeyState?.exitStop?.code]
  );

  const bestWaitingConnection = useMemo(() => {
    if (journeyState?.mode !== "waiting" || !currentLeg) return null;
    return pickWaitingContinuation(
      continuationConnections,
      { latitude: currentLeg.from.lat, longitude: currentLeg.from.lon },
      currentLeg.trip?.routeShortName,
      now,
      approachByKey
    );
  }, [journeyState?.mode, currentLeg, continuationConnections, now, approachByKey]);

  const waitingFirstTransitIdx = bestWaitingConnection
    ? bestWaitingConnection.legs.findIndex((l) => l.mode !== "WALK" && l.trip !== null)
    : -1;
  const rawWaitingLeg =
    waitingFirstTransitIdx >= 0
      ? bestWaitingConnection!.legs[waitingFirstTransitIdx]
      : currentLeg;

  const effectiveWaitingLeg = useMemo(() => {
    if (!rawWaitingLeg) return null;
    const approach = approachByKey[getApproachLookupKey(rawWaitingLeg)];
    if (!approach?.estimatedTime) return rawWaitingLeg;

    const updatedStopCalls = rawWaitingLeg.stopCalls.map((sc, idx) =>
      idx === 0
        ? {
            ...sc,
            realtimeTime: approach.estimatedTime,
            delaySeconds: approach.delaySeconds ?? sc.delaySeconds,
          }
        : sc
    );

    return {
      ...rawWaitingLeg,
      start: {
        ...rawWaitingLeg.start,
        estimated: {
          time: approach.estimatedTime,
          delaySeconds: approach.delaySeconds,
        },
      },
      stopCalls: updatedStopCalls,
    };
  }, [rawWaitingLeg, approachByKey]);

  const effectiveWaitingArrival: UpcomingArrival | undefined = useMemo(() => {
    if (journeyState?.mode !== "waiting") return undefined;
    if (!effectiveWaitingLeg?.trip) return journeyState.upcomingArrival;
    const approach = approachByKey[getApproachLookupKey(effectiveWaitingLeg)];
    const startIso =
      approach?.estimatedTime ??
      effectiveWaitingLeg.start.estimated?.time ??
      effectiveWaitingLeg.start.scheduledTime;
    return {
      routeShortName: effectiveWaitingLeg.trip.routeShortName,
      headsign: effectiveWaitingLeg.trip.tripHeadsign,
      mode: effectiveWaitingLeg.mode,
      stopName: effectiveWaitingLeg.from.stop?.name ?? effectiveWaitingLeg.from.name,
      stopCode: effectiveWaitingLeg.from.stop?.code ?? "",
      stopGtfsId: effectiveWaitingLeg.from.stop?.gtfsId,
      minutesUntil: Math.max(
        0,
        Math.round((new Date(startIso).getTime() - now) / 60_000)
      ),
      scheduledTime: effectiveWaitingLeg.start.scheduledTime,
      realtimeTime: approach?.estimatedTime ?? effectiveWaitingLeg.start.estimated?.time,
      delaySeconds:
        approach?.delaySeconds ?? effectiveWaitingLeg.start.estimated?.delaySeconds,
    };
  }, [journeyState, effectiveWaitingLeg, approachByKey, now]);

  const waitingTailLegs = useMemo(() => {
    if (journeyState?.mode !== "waiting") return [];
    if (waitingFirstTransitIdx >= 0 && bestWaitingConnection) {
      return bestWaitingConnection.legs.slice(waitingFirstTransitIdx + 1);
    }
    return activeConnection ? activeConnection.legs.slice(journeyState.legIndex + 1) : [];
  }, [journeyState, waitingFirstTransitIdx, bestWaitingConnection, activeConnection]);

  const waitingTailAnchorTime = effectiveWaitingLeg
    ? effectiveWaitingLeg.end.estimated?.time ?? effectiveWaitingLeg.end.scheduledTime
    : null;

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

          {journeyState.mode === "waiting" &&
            effectiveWaitingArrival &&
            effectiveWaitingLeg && (
            <>
              <UpcomingArrivals
                arrival={effectiveWaitingArrival}
                excludedVehicles={trip.excludedVehicles}
              />
              <UpcomingTripCard leg={effectiveWaitingLeg} showPreviousDeparture />
              {waitingTailLegs.length > 0 && waitingTailAnchorTime && (
                <ContinuationChain
                  legs={waitingTailLegs}
                  startAnchorTime={waitingTailAnchorTime}
                  startAnchorName={
                    effectiveWaitingLeg.to.stop?.name ?? effectiveWaitingLeg.to.name
                  }
                  startAnchorCode={effectiveWaitingLeg.to.stop?.code}
                  destinationLabel={trip.destinationLabel}
                />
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
                  startAnchorName={journeyState.exitStop?.name}
                  startAnchorCode={journeyState.exitStop?.code}
                  destinationLabel={trip.destinationLabel}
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
