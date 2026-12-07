import type { Connection, Leg } from "../types";

const NEGLIGIBLE_WALK_DISTANCE_M = 15;
const NEGLIGIBLE_WALK_DURATION_S = 20;

/**
 * Extract legs for Phase 2 continuation display.
 * Drops a leading WALK only when it lands on the exact same stop (`exitStopCode`)
 * or is a negligible 0-second in-place hop without a target stop code.
 * Real transfer walks (e.g. train platform -> metro, or crossing the street to
 * another stop like E6307 -> E6309) are preserved.
 */
export function extractContinuationLegs(
  connection: Connection | null,
  exitStopCode?: string
): Leg[] {
  if (!connection) return [];
  const legs = connection.legs;
  if (legs[0]?.mode !== "WALK" || legs.length <= 1) return legs;

  const walk = legs[0];
  const toCode = walk.to.stop?.code;
  const sameStop = Boolean(exitStopCode && toCode && exitStopCode === toCode);
  const negligibleInPlace =
    !toCode &&
    walk.distance < NEGLIGIBLE_WALK_DISTANCE_M &&
    walk.duration < NEGLIGIBLE_WALK_DURATION_S;

  return sameStop || negligibleInPlace ? legs.slice(1) : legs;
}

export interface ContinuationChainPlan {
  leadingWalk: Leg | null;
  wait: {
    stopName: string;
    startTime: string;
    endTime: string;
  } | null;
  remainingLegs: Leg[];
}

/**
 * Split continuation legs into optional leading transfer walk, optional wait
 * card (>= 60 s), and remaining legs.
 * When a transfer walk is present, wait time is measured AFTER the walk finishes.
 */
export function splitContinuationChain(
  legs: Leg[],
  startAnchorTime: string
): ContinuationChainPlan {
  const startsWithWalk = legs[0]?.mode === "WALK";
  const leadingWalk = startsWithWalk ? legs[0] : null;
  const remainingLegs = startsWithWalk ? legs.slice(1) : legs;

  const waitStartTime = leadingWalk
    ? leadingWalk.end.estimated?.time ?? leadingWalk.end.scheduledTime
    : startAnchorTime;

  const firstTransit = remainingLegs.find((l) => l.mode !== "WALK");
  const waitEndTime =
    firstTransit?.start.estimated?.time ?? firstTransit?.start.scheduledTime;
  const waitMs = waitEndTime
    ? new Date(waitEndTime).getTime() - new Date(waitStartTime).getTime()
    : 0;

  const wait =
    firstTransit && waitEndTime && waitMs >= 60_000
      ? {
          stopName: firstTransit.from.stop?.name ?? firstTransit.from.name,
          startTime: waitStartTime,
          endTime: waitEndTime,
        }
      : null;

  return { leadingWalk, wait, remainingLegs };
}
