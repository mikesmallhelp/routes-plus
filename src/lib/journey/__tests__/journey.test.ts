import { describe, expect, it } from "vitest";
import { mapStopCalls, parseIsoDurationSeconds } from "@/lib/digitransit";
import { computeMinutesUntil, effectiveDelayMinutes } from "@/lib/format";
import { decodePolyline } from "@/lib/geo";
import {
  evaluateVehicleApproach,
  getApproachLookupKey,
} from "@/lib/journey/vehicle-approach";
import {
  filterConnections,
  filterContinuationConnections,
  getRemainingRequiredVehicles,
  pickWaitingContinuation,
} from "@/lib/journey/filters";
import { summarizeCompletedLegs } from "@/lib/journey/past-legs";
import {
  extractContinuationLegs,
  splitContinuationChain,
} from "@/lib/journey/continuation";
import {
  buildUpcomingStopEntries,
  buildVisibleStopEntries,
} from "@/lib/journey/stop-list";
import {
  createDetectionMemory,
  detectJourneyState,
} from "@/lib/journey/journey-state";
import type { Connection, Leg, StopCall } from "@/lib/types";

function makeStop(
  name: string,
  code: string,
  lat: number,
  lon: number,
  scheduledTime: string,
  realtimeTime?: string,
  delaySeconds?: number
): StopCall {
  return { name, code, lat, lon, scheduledTime, realtimeTime, delaySeconds };
}

function makeTransitLeg(
  line: string,
  headsign: string,
  stops: StopCall[],
  vehiclePosition?: { lat: number; lon: number; lastUpdate: string } | null
): Leg {
  const first = stops[0];
  const last = stops[stops.length - 1];
  return {
    mode: "BUS",
    duration: 1200,
    distance: 4000,
    realtimeState: "UPDATED",
    from: {
      name: first.name,
      lat: first.lat,
      lon: first.lon,
      stop: { code: first.code, name: first.name, gtfsId: `HSL:${first.code}` },
    },
    to: {
      name: last.name,
      lat: last.lat,
      lon: last.lon,
      stop: { code: last.code, name: last.name, gtfsId: `HSL:${last.code}` },
    },
    start: {
      scheduledTime: first.scheduledTime,
      estimated: first.realtimeTime
        ? { time: first.realtimeTime, delaySeconds: first.delaySeconds }
        : null,
    },
    end: {
      scheduledTime: last.scheduledTime,
      estimated: last.realtimeTime
        ? { time: last.realtimeTime, delaySeconds: last.delaySeconds }
        : null,
    },
    stopCalls: stops,
    trip: {
      gtfsId: `HSL:${line}:1`,
      routeShortName: line,
      tripHeadsign: headsign,
      vehiclePosition: vehiclePosition ?? null,
    },
  };
}

function makeWalkLeg(fromName: string, toName: string, start: string, end: string): Leg {
  return {
    mode: "WALK",
    duration: 300,
    distance: 350,
    realtimeState: null,
    from: { name: fromName, lat: 60.2, lon: 24.65, stop: null },
    to: { name: toName, lat: 60.201, lon: 24.651, stop: null },
    start: { scheduledTime: start, estimated: null },
    end: { scheduledTime: end, estimated: null },
    stopCalls: [],
    trip: null,
  };
}

describe("Digitransit helpers", () => {
  it("parses ISO-8601 durations including negative delays", () => {
    expect(parseIsoDurationSeconds("PT0S")).toBe(0);
    expect(parseIsoDurationSeconds("PT7M")).toBe(420);
    expect(parseIsoDurationSeconds("-PT2M30S")).toBe(-150);
    expect(parseIsoDurationSeconds(null)).toBeUndefined();
  });

  it("decodes Google-encoded polyline strings", () => {
    const pts = decodePolyline("_p~iF~ps|U_ulLnnqC_mqNvxq`@");
    expect(pts).toHaveLength(3);
    expect(pts[0].latitude).toBeCloseTo(38.5, 4);
    expect(pts[0].longitude).toBeCloseTo(-120.2, 4);
    expect(pts[2].latitude).toBeCloseTo(43.252, 3);
    expect(pts[2].longitude).toBeCloseTo(-126.453, 3);
  });

  it("maps stopCalls using departure on first stop and arrival on subsequent stops", () => {
    const mapped = mapStopCalls([
      {
        stopLocation: { gtfsId: "HSL:1", code: "E1", name: "Ikea Espoo", lat: 60.21, lon: 24.66 },
        schedule: { time: { arrival: "2026-11-29T12:20:00Z", departure: "2026-11-29T12:25:00Z" } },
        realTime: {
          arrival: { time: "2026-11-29T12:20:00Z", delay: "PT0S" },
          departure: { time: "2026-11-29T12:32:00Z", delay: "PT7M" },
        },
      },
      {
        stopLocation: { gtfsId: "HSL:2", code: "V2", name: "Iskostie", lat: 60.26, lon: 24.85 },
        schedule: { time: { arrival: "2026-11-29T13:02:00Z", departure: "2026-11-29T13:03:00Z" } },
        realTime: {
          arrival: { time: "2026-11-29T13:09:00Z", delay: "PT7M" },
          departure: { time: "2026-11-29T13:10:00Z", delay: "PT7M" },
        },
      },
    ]);

    expect(mapped).toHaveLength(2);
    expect(mapped[0].scheduledTime).toBe("2026-11-29T12:25:00Z");
    expect(mapped[0].delaySeconds).toBe(420);
    expect(mapped[1].scheduledTime).toBe("2026-11-29T13:02:00Z");
    expect(mapped[1].realtimeTime).toBe("2026-11-29T13:09:00Z");
  });
});

describe("Filters and summaries", () => {
  it("filters connections in AND/OR modes and excludes forbidden lines", () => {
    const leg530 = makeTransitLeg("530", "Myyrmäki", [
      makeStop("A", "E1", 60.2, 24.6, "2026-11-29T12:00:00Z"),
      makeStop("B", "E2", 60.21, 24.62, "2026-11-29T12:20:00Z"),
    ]);
    const leg560 = makeTransitLeg("560", "Rastila", [
      makeStop("B", "E2", 60.21, 24.62, "2026-11-29T12:25:00Z"),
      makeStop("C", "V3", 60.25, 24.85, "2026-11-29T12:45:00Z"),
    ]);
    const leg247 = makeTransitLeg("247", "Espoo", [
      makeStop("X", "E0", 60.19, 24.58, "2026-11-29T11:40:00Z"),
      makeStop("A", "E1", 60.2, 24.6, "2026-11-29T11:55:00Z"),
    ]);

    const c1: Connection = { start: "2026-11-29T12:00:00Z", end: "2026-11-29T12:45:00Z", legs: [leg530, leg560] };
    const c2: Connection = { start: "2026-11-29T11:40:00Z", end: "2026-11-29T12:45:00Z", legs: [leg247, leg530, leg560] };

    expect(filterConnections([c1, c2], ["530", "560"], ["247"], "AND")).toEqual([c1]);
    expect(filterConnections([c1, c2], ["530", "999"], [], "OR")).toHaveLength(2);
    expect(
      getRemainingRequiredVehicles(
        { includedVehicles: ["530", "560"], filterMode: "AND" },
        ["530"]
      )
    ).toEqual(["560"]);
    expect(
      filterContinuationConnections(
        [c1, c2],
        { includedVehicles: ["530", "560"], excludedVehicles: ["247"], filterMode: "AND" },
        ["530"]
      )
    ).toEqual([c1]);
    expect(
      filterContinuationConnections(
        [c1, c2],
        { includedVehicles: ["530", "999"], excludedVehicles: ["247"], filterMode: "OR" },
        []
      )
    ).toEqual([c1]);
  });

  it("picks the earliest catchable waiting-stop continuation (16:18 over 16:28)", () => {
    const iskostieCoords = { latitude: 60.262, longitude: 24.85 };
    const nowMs = new Date("2026-11-30T16:15:00Z").getTime();

    const earlier560 = makeTransitLeg("560", "Rastila (M)", [
      makeStop("Iskostie", "V1597", 60.262, 24.85, "2026-11-30T16:18:00Z"),
      makeStop("Myyrmäen asema", "V1598", 60.265, 24.86, "2026-11-30T16:19:00Z"),
    ]);
    const later560 = makeTransitLeg("560", "Rastila (M)", [
      makeStop("Iskostie", "V1597", 60.262, 24.85, "2026-11-30T16:28:00Z"),
      makeStop("Myyrmäen asema", "V1598", 60.265, 24.86, "2026-11-30T16:29:00Z"),
    ]);
    const far560 = makeTransitLeg("560", "Rastila (M)", [
      makeStop("Muu pysäkki", "V9999", 60.28, 24.89, "2026-11-30T16:16:00Z"),
      makeStop("Myyrmäen asema", "V1598", 60.265, 24.86, "2026-11-30T16:22:00Z"),
    ]);

    const cEarlier: Connection = {
      start: "2026-11-30T16:18:00Z",
      end: "2026-11-30T16:46:00Z",
      legs: [earlier560],
    };
    const cLater: Connection = {
      start: "2026-11-30T16:28:00Z",
      end: "2026-11-30T16:56:00Z",
      legs: [later560],
    };
    const cFar: Connection = {
      start: "2026-11-30T16:16:00Z",
      end: "2026-11-30T16:40:00Z",
      legs: [far560],
    };

    const picked = pickWaitingContinuation(
      [cLater, cFar, cEarlier],
      iskostieCoords,
      "560",
      nowMs
    );
    expect(picked).toBe(cEarlier);

    // Still selects cEarlier up to 60s around departure (0 min)
    const atDepartureGrace = new Date("2026-11-30T16:18:30Z").getTime();
    expect(
      pickWaitingContinuation([cLater, cEarlier], iskostieCoords, "560", atDepartureGrace)
    ).toBe(cEarlier);
  });

  it("summarizes Matkustettu legs up to 2 with omitted middle indicator", () => {
    const w1 = makeWalkLeg("Koti", "Pysäkki 1", "2026-11-29T11:50:00Z", "2026-11-29T11:55:00Z");
    const b1 = makeTransitLeg("247", "Espoo", [
      makeStop("Pysäkki 1", "E1", 60.2, 24.6, "2026-11-29T11:55:00Z"),
      makeStop("Pysäkki 2", "E2", 60.21, 24.65, "2026-11-29T12:10:00Z"),
    ]);
    const w2 = makeWalkLeg("Pysäkki 2", "Ikea Espoo", "2026-11-29T12:10:00Z", "2026-11-29T12:15:00Z");

    expect(summarizeCompletedLegs([])).toEqual({ visibleLegs: [], hasOmittedMiddle: false });
    expect(summarizeCompletedLegs([w1, w2])).toEqual({ visibleLegs: [w1, w2], hasOmittedMiddle: false });
    expect(summarizeCompletedLegs([w1, b1, w2])).toEqual({ visibleLegs: [w1, w2], hasOmittedMiddle: true });
  });

  it("condenses long stop lists around current stop", () => {
    const stops = Array.from({ length: 12 }, (_, i) => ({
      name: `Stop ${i}`,
      code: `S${i}`,
      lat: 60.2 + i * 0.005,
      lon: 24.6 + i * 0.005,
      scheduledTime: "2026-11-29T12:00:00Z",
      status: (i < 5 ? "passed" : i === 5 ? "current" : "upcoming") as "passed" | "current" | "upcoming",
    }));

    const entries = buildVisibleStopEntries(stops, 5);
    const gaps = entries.filter((e) => e.type === "gap");
    expect(gaps.length).toBe(2);
    expect(gaps[1]).toEqual({ type: "gap", hiddenCount: 3, section: "upcoming" });
  });

  it("condenses upcoming vehicle stops to at most 6 first + gap + last", () => {
    const makeStops = (count: number) =>
      Array.from({ length: count }, (_, i) =>
        makeStop(`Stop ${i}`, `S${i}`, 60.2 + i * 0.005, 24.6 + i * 0.005, "2026-12-06T12:00:00Z")
      );

    const seven = buildUpcomingStopEntries(makeStops(7));
    expect(seven).toHaveLength(7);
    expect(seven.every((e) => e.type === "stop")).toBe(true);

    const ten = buildUpcomingStopEntries(makeStops(10));
    expect(ten).toHaveLength(8); // 6 first + 1 gap + 1 last
    expect(ten.slice(0, 6).map((e) => (e.type === "stop" ? e.index : -1))).toEqual([
      0, 1, 2, 3, 4, 5,
    ]);
    expect(ten[6]).toEqual({ type: "gap", hiddenCount: 3 });
    expect(ten[7]).toMatchObject({ type: "stop", index: 9 });
  });

  it("preserves transfer walk to metro or across the street while keeping same-stop wait", () => {
    // 1. Train to Helsinki -> 330m / 5m walk to Rautatientori metro
    const walkToMetro: Leg = {
      ...makeWalkLeg("Origin", "Rautatientori", "2026-12-07T17:52:00+02:00", "2026-12-07T17:57:00+02:00"),
      distance: 330,
      duration: 300,
      to: {
        name: "Rautatientori",
        lat: 60.1704,
        lon: 24.9398,
        stop: { code: "H0019", name: "Rautatientori" },
      },
    };
    const metroLeg: Leg = {
      ...makeTransitLeg("M1", "Vuosaari", [
        makeStop("Rautatientori", "H0019", 60.1704, 24.9398, "2026-12-07T17:57:00+02:00"),
        makeStop("Itäkeskus", "H0035", 60.21, 25.0778, "2026-12-07T18:12:00+02:00"),
      ]),
      mode: "SUBWAY",
    };
    const metroConn: Connection = {
      start: "2026-12-07T17:52:00+02:00",
      end: "2026-12-07T18:12:00+02:00",
      legs: [walkToMetro, metroLeg],
    };

    const metroLegs = extractContinuationLegs(metroConn, "H0064");
    expect(metroLegs).toHaveLength(2);
    const metroChain = splitContinuationChain(metroLegs, "2026-12-07T17:52:00+02:00");
    expect(metroChain.leadingWalk).toBe(walkToMetro);
    expect(metroChain.wait).toBeNull();
    expect(metroChain.remainingLegs).toEqual([metroLeg]);

    // 2. Street crossing at Ikea Espoo (E6307 -> E6309, even if short distance 25m)
    const walkAcrossStreet: Leg = {
      ...makeWalkLeg("Origin", "Ikea Espoo", "2026-12-07T18:00:00+02:00", "2026-12-07T18:01:00+02:00"),
      distance: 25,
      duration: 25,
      to: {
        name: "Ikea Espoo",
        lat: 60.218,
        lon: 24.6611,
        stop: { code: "E6309", name: "Ikea Espoo" },
      },
    };
    const busAfterCross = makeTransitLeg("530", "Myyrmäki", [
      makeStop("Ikea Espoo", "E6309", 60.218, 24.6611, "2026-12-07T18:04:00+02:00"),
      makeStop("Iskostie", "V1597", 60.259, 24.8527, "2026-12-07T18:28:00+02:00"),
    ]);
    const crossConn: Connection = {
      start: "2026-12-07T18:00:00+02:00",
      end: "2026-12-07T18:28:00+02:00",
      legs: [walkAcrossStreet, busAfterCross],
    };

    const crossLegs = extractContinuationLegs(crossConn, "E6307");
    expect(crossLegs).toHaveLength(2);
    const crossChain = splitContinuationChain(crossLegs, "2026-12-07T18:00:00+02:00");
    expect(crossChain.leadingWalk).toBe(walkAcrossStreet);
    expect(crossChain.wait).toEqual({
      stopName: "Ikea Espoo",
      startTime: "2026-12-07T18:01:00+02:00",
      endTime: "2026-12-07T18:04:00+02:00",
    });

    // 3. Same-stop bus transfer (530 -> 560 at Iskostie V1597 without walk)
    const bus560 = makeTransitLeg("560", "Rastila (M)", [
      makeStop("Iskostie", "V1597", 60.259, 24.8527, "2026-12-07T18:07:00+02:00"),
      makeStop("Malmin sairaala", "H3266", 60.253, 25.0028, "2026-12-07T18:32:00+02:00"),
    ]);
    const sameStopConn: Connection = {
      start: "2026-12-07T18:07:00+02:00",
      end: "2026-12-07T18:32:00+02:00",
      legs: [bus560],
    };

    const sameStopLegs = extractContinuationLegs(sameStopConn, "V1597");
    const sameStopChain = splitContinuationChain(sameStopLegs, "2026-12-07T18:02:00+02:00");
    expect(sameStopChain.leadingWalk).toBeNull();
    expect(sameStopChain.wait).toEqual({
      stopName: "Iskostie",
      startTime: "2026-12-07T18:02:00+02:00",
      endTime: "2026-12-07T18:07:00+02:00",
    });
  });

  it("computes minutesUntil relative to now and suppresses early badge once predicted time is past", () => {
    const nowMs = new Date("2026-12-14T15:54:00+02:00").getTime();
    const sched = "2026-12-14T15:54:00+02:00";
    const rt = "2026-12-14T15:53:20+02:00";

    // Must be 0 min at 15:54:00 when stop time is 15:53:20, not 1 min
    expect(computeMinutesUntil(rt, nowMs)).toBe(0);
    // Must not show "1 min etuajassa" once 15:53:20 is already in the past
    expect(effectiveDelayMinutes(sched, rt, -40, nowMs)).toBeNull();
    // Future early arrival still shows -1
    expect(
      effectiveDelayMinutes(
        sched,
        rt,
        -40,
        new Date("2026-12-14T15:51:00+02:00").getTime()
      )
    ).toBe(-1);
  });

  it("evaluates vehicle approach from GTFS-RT position and keeps delayed bus in waiting mode", () => {
    const tripStops = [
      { gtfsId: "HSL:0", code: "E1", lat: 60.214, lon: 24.653, scheduledMs: new Date("2026-12-14T15:50:00+02:00").getTime() },
      { gtfsId: "HSL:1", code: "E2", lat: 60.218, lon: 24.651, scheduledMs: new Date("2026-12-14T15:52:00+02:00").getTime() },
      { gtfsId: "HSL:2", code: "E6305", lat: 60.2215, lon: 24.6508, scheduledMs: new Date("2026-12-14T15:54:00+02:00").getTime() },
      { gtfsId: "HSL:3", code: "E4", lat: 60.226, lon: 24.645, scheduledMs: new Date("2026-12-14T15:57:00+02:00").getTime() },
    ];
    const boardingStop = tripStops[2];
    const nowMs = new Date("2026-12-14T15:56:00+02:00").getTime();

    // 1. Bus is still upstream between stop 1 and stop 2 (2 min late) -> approaching!
    const upstream = evaluateVehicleApproach({
      vehiclePos: { latitude: 60.2195, longitude: 24.6509 },
      tripStops,
      boardingStop,
      nowMs,
    });
    expect(upstream.status).toBe("approaching");
    expect(upstream.delaySeconds).toBeGreaterThanOrEqual(120);

    // 2. Bus has passed boarding stop toward stop 3 -> passed!
    const downstream = evaluateVehicleApproach({
      vehiclePos: { latitude: 60.224, longitude: 24.648 },
      tripStops,
      boardingStop,
      nowMs,
    });
    expect(downstream.status).toBe("passed");

    // 3. In detectJourneyState & pickWaitingContinuation, delayed bus (247) stays selected
    // over next departure 26 min later when approach === "approaching"
    const leg247 = makeTransitLeg("247", "Kolmperänristi", [
      makeStop("Miilukorventie", "E6305", 60.2215, 24.6508, "2026-12-14T15:54:00+02:00"),
      makeStop("Kolmperänristi", "E6412", 60.2527, 24.5244, "2026-12-14T16:10:00+02:00"),
    ]);
    const legNext = makeTransitLeg("245", "Nuuksionpää", [
      makeStop("Miilukorventie", "E6305", 60.2215, 24.6508, "2026-12-14T16:22:00+02:00"),
      makeStop("Kolmperänristi", "E6412", 60.2527, 24.5244, "2026-12-14T16:38:00+02:00"),
    ]);
    const c247: Connection = {
      start: "2026-12-14T15:54:00+02:00",
      end: "2026-12-14T16:10:00+02:00",
      legs: [leg247],
    };
    const cNext: Connection = {
      start: "2026-12-14T16:22:00+02:00",
      end: "2026-12-14T16:38:00+02:00",
      legs: [legNext],
    };

    const approachMap = { [getApproachLookupKey(leg247)]: upstream };
    const stKeep = detectJourneyState(
      [c247, cNext],
      60.2215,
      24.6508,
      new Date(nowMs),
      createDetectionMemory(),
      approachMap
    );
    expect(stKeep?.mode).toBe("waiting");
    expect(stKeep?.upcomingArrival?.routeShortName).toBe("247");
    expect(
      pickWaitingContinuation(
        [c247, cNext],
        { latitude: 60.2215, longitude: 24.6508 },
        undefined,
        nowMs,
        approachMap
      )
    ).toBe(c247);

    // 4. Once approach === "passed", immediately switches to next departure
    const stPassed = detectJourneyState(
      [c247, cNext],
      60.2215,
      24.6508,
      new Date(nowMs),
      createDetectionMemory(),
      { [getApproachLookupKey(leg247)]: downstream }
    );
    expect(stPassed?.mode).toBe("waiting");
    expect(stPassed?.upcomingArrival?.routeShortName).toBe("245");
  });
});

describe("Journey state machine", () => {
  const s0 = makeStop("Ikea Espoo", "E6307", 60.215, 24.655, "2026-11-29T12:25:00Z");
  const s1 = makeStop("Auroran koulu", "E6308", 60.23, 24.69, "2026-11-29T12:35:00Z");
  const s2 = makeStop("Vilniemi", "E6309", 60.245, 24.73, "2026-11-29T12:45:00Z");
  const s3 = makeStop("Iskostie", "V1307", 60.262, 24.85, "2026-11-29T13:02:00Z");

  const sNext0 = makeStop("Iskostie", "V1307", 60.262, 24.85, "2026-11-29T13:07:00Z");
  const sNext1 = makeStop("Myyrmäki", "V1308", 60.265, 24.86, "2026-11-29T13:15:00Z");

  const w0 = makeWalkLeg("Kivilammentie 1", "Ikea Espoo", "2026-11-29T12:15:00Z", "2026-11-29T12:22:00Z");
  const leg530 = makeTransitLeg("530", "Myyrmäki", [s0, s1, s2, s3], {
    lat: 60.245,
    lon: 24.73,
    lastUpdate: "2026-11-29T12:44:45Z",
  });
  const leg560 = makeTransitLeg("560", "Rastila (M)", [sNext0, sNext1]);
  const wEnd = makeWalkLeg("Myyrmäki", "Talvelantie 6", "2026-11-29T13:15:00Z", "2026-11-29T13:20:00Z");

  const conn: Connection = {
    start: "2026-11-29T12:15:00Z",
    end: "2026-11-29T13:20:00Z",
    legs: [w0, leg530, leg560, wEnd],
  };

  it("returns null (overview) when user is at walk origin ~1 km away from boarding stop", () => {
    const farWalk = {
      ...w0,
      from: { name: "Kivilammentie 1", lat: 60.206, lon: 24.655, stop: null },
      to: { name: "Ikea Espoo", lat: 60.215, lon: 24.655, stop: null },
    };
    const farConn: Connection = {
      ...conn,
      legs: [farWalk, leg530, leg560, wEnd],
    };
    const state = detectJourneyState(
      [farConn],
      60.206,
      24.655,
      new Date("2026-11-29T12:20:00Z")
    );
    expect(state).toBeNull();
  });

  it("returns null (overview) when user is far away", () => {
    const state = detectJourneyState(
      [conn],
      60.17,
      24.94,
      new Date("2026-11-29T12:20:00Z")
    );
    expect(state).toBeNull();
  });

  it("detects waiting at boarding stop with completed walk leg", () => {
    const state = detectJourneyState(
      [conn],
      60.215,
      24.655,
      new Date("2026-11-29T12:22:00Z")
    );
    expect(state?.mode).toBe("waiting");
    expect(state?.upcomingArrival?.routeShortName).toBe("530");
    expect(state?.completedLegs).toHaveLength(1);
  });

  it("does not trigger on-vehicle when standing stationary at boarding stop 0 just after departure", () => {
    const state = detectJourneyState(
      [conn],
      60.215,
      24.655,
      new Date("2026-11-29T12:25:25Z")
    );
    expect(state?.mode).toBe("waiting");
    expect(state?.upcomingArrival?.routeShortName).toBe("530");
    expect(state?.upcomingArrival?.minutesUntil).toBe(0);
  });

  it("transitions immediately to on-vehicle once user moves > 40m along segment 0->1 after departure", () => {
    // Move ~100m toward s1 (60.23, 24.69), well before the segment midpoint
    const state = detectJourneyState(
      [conn],
      60.2158,
      24.6568,
      new Date("2026-11-29T12:25:40Z")
    );
    expect(state?.mode).toBe("on-vehicle");
    expect(state?.activeLeg?.leg.trip?.routeShortName).toBe("530");
  });

  it("detects on-vehicle with exitStop and keeps forward stop lock", () => {
    const mem = createDetectionMemory();
    const t1 = new Date("2026-11-29T12:45:00Z");
    const state1 = detectJourneyState([conn], 60.245, 24.73, t1, mem);
    expect(state1?.mode).toBe("on-vehicle");
    expect(state1?.activeLeg?.leg.trip?.routeShortName).toBe("530");
    expect(state1?.exitStop?.name).toBe("Iskostie");

    // GPS noise jumping slightly back toward s1 must not move stop index backwards
    const state2 = detectJourneyState(
      [conn],
      60.23,
      24.69,
      new Date("2026-11-29T12:45:20Z"),
      mem
    );
    expect(state2?.mode).toBe("on-vehicle");
    const currIdx = state2?.activeLeg?.stops.findIndex((s) => s.status === "current");
    expect(currIdx).toBeGreaterThanOrEqual(2);
  });

  it("keeps current stop static green after reaching it until next stop starts blinking", () => {
    const mem = createDetectionMemory();
    const stop0 = makeStop("Auroran koulu", "E1", 60.23, 24.69, "2026-11-29T12:30:00Z");
    const stop1 = makeStop("Kuttulammentie", "E2", 60.24, 24.71, "2026-11-29T12:35:00Z");
    const stop2 = makeStop("Vilniemi", "E3", 60.25, 24.73, "2026-11-29T12:40:00Z");

    // 1. At Kuttulammentie -> static green (approaching = false)
    const legAtStop = makeTransitLeg("530", "Myyrmäki", [stop0, stop1, stop2], {
      lat: 60.24,
      lon: 24.71,
      lastUpdate: "2026-11-29T12:35:00Z",
    });
    const st1 = detectJourneyState(
      [{ start: "2026-11-29T12:30:00Z", end: "2026-11-29T12:40:00Z", legs: [legAtStop] }],
      60.24,
      24.71,
      new Date("2026-11-29T12:35:00Z"),
      mem
    );
    expect(st1?.activeLeg?.stops.findIndex((s) => s.status === "current")).toBe(1);
    expect(st1?.activeLeg?.approaching).toBe(false);

    // 2. Slight drift backward (> 80m before Kuttulammentie) must NOT make Kuttulammentie blink
    const legDrift = makeTransitLeg("530", "Myyrmäki", [stop0, stop1, stop2], {
      lat: 60.238,
      lon: 24.706,
      lastUpdate: "2026-11-29T12:35:15Z",
    });
    const st2 = detectJourneyState(
      [{ start: "2026-11-29T12:30:00Z", end: "2026-11-29T12:40:00Z", legs: [legDrift] }],
      60.238,
      24.706,
      new Date("2026-11-29T12:35:15Z"),
      mem
    );
    expect(st2?.activeLeg?.stops.findIndex((s) => s.status === "current")).toBe(1);
    expect(st2?.activeLeg?.approaching).toBe(false);
  });

  it("does not match on-vehicle at an intermediate stop whose scheduled/realtime passage was > 6 min ago", () => {
    const leg560Past = makeTransitLeg("560", "Rastila (M)", [
      makeStop("Raappavuorentie", "V1577", 60.257, 24.845, "2026-11-29T19:43:00Z"),
      makeStop("Iskostie", "V1597", 60.259, 24.8527, "2026-11-29T19:45:00Z"),
      makeStop("Malmin sairaala", "H3266", 60.253, 24.99, "2026-11-29T20:10:00Z"),
    ]);
    const leg560Next = makeTransitLeg("560", "Rastila (M)", [
      makeStop("Iskostie", "V1597", 60.259, 24.8527, "2026-11-29T19:57:00Z"),
      makeStop("Malmin sairaala", "H3266", 60.253, 24.99, "2026-11-29T20:22:00Z"),
    ]);
    const cPast: Connection = {
      start: "2026-11-29T19:43:00Z",
      end: "2026-11-29T20:10:00Z",
      legs: [leg560Past],
    };
    const cNext: Connection = {
      start: "2026-11-29T19:57:00Z",
      end: "2026-11-29T20:22:00Z",
      legs: [leg560Next],
    };

    const state = detectJourneyState(
      [cPast, cNext],
      60.259,
      24.8527,
      new Date("2026-11-29T19:52:26Z")
    );
    expect(state?.mode).toBe("waiting");
    expect(state?.upcomingArrival?.routeShortName).toBe("560");
  });

  it("keeps approaching=true continuously along a curved legGeometry segment and in graceLeg", () => {
    const mem = createDetectionMemory();
    const stopA = makeStop("Station A", "S1", 60.2186, 24.8968, "2026-12-02T20:00:00Z");
    const stopB = makeStop("Station B", "S2", 60.2194, 24.8131, "2026-12-02T20:05:00Z");

    // Curved polyline bending ~550m north of the straight chord between A and B
    const curvedGeometry = [
      { latitude: 60.2186, longitude: 24.8968 },
      { latitude: 60.2225, longitude: 24.875 },
      { latitude: 60.224, longitude: 24.855 },
      { latitude: 60.223, longitude: 24.835 },
      { latitude: 60.2194, longitude: 24.8131 },
    ];

    const curvedLeg: Leg = {
      ...makeTransitLeg("U", "Kirkkonummi", [stopA, stopB]),
      mode: "RAIL",
      geometry: curvedGeometry,
    };
    const curvedConn: Connection = {
      start: "2026-12-02T20:00:00Z",
      end: "2026-12-02T20:05:00Z",
      legs: [curvedLeg],
    };

    // Past midpoint, at the peak of the ~550m curve -> still approaching=true
    const sCurve = detectJourneyState(
      [curvedConn],
      60.2232,
      24.84,
      new Date("2026-12-02T20:03:00Z"),
      mem
    );
    expect(sCurve?.mode).toBe("on-vehicle");
    expect(sCurve?.activeLeg?.stops[1].status).toBe("current");
    expect(sCurve?.activeLeg?.approaching).toBe(true);

    // Brief GPS dropout (> 400m off track) triggers graceLeg -> must preserve approaching=true
    const sGrace = detectJourneyState(
      [curvedConn],
      60.23,
      24.84,
      new Date("2026-12-02T20:03:20Z"),
      mem
    );
    expect(sGrace?.mode).toBe("on-vehicle");
    expect(sGrace?.activeLeg?.approaching).toBe(true);

    // Arriving within 80m of final Station B -> arrived (approaching=false)
    const sArrived = detectJourneyState(
      [curvedConn],
      60.2194,
      24.8135,
      new Date("2026-12-02T20:04:50Z"),
      mem
    );
    expect(sArrived?.mode).toBe("arrived");
    expect(sArrived?.activeLeg?.approaching).toBe(false);
  });

  it("preserves approaching=true on backward bounce around midpoint and with live vehiclePosition", () => {
    const memBounce = createDetectionMemory();
    const stopA = makeStop("Leppävaara", "E1", 60.2195, 24.8132, "2026-12-07T17:30:00+02:00");
    const stopB = makeStop("Huopalahti", "H1", 60.2184, 24.8934, "2026-12-07T17:34:00+02:00");
    const stopC = makeStop("Pasila", "H2", 60.1988, 24.9336, "2026-12-07T17:39:00+02:00");

    const legNoVp: Leg = {
      ...makeTransitLeg("E", "Helsinki", [stopA, stopB, stopC]),
      mode: "RAIL",
    };
    const connNoVp: Connection = {
      start: "2026-12-07T17:30:00+02:00",
      end: "2026-12-07T17:39:00+02:00",
      legs: [legNoVp],
    };

    // 1. Just past midpoint (progress ~0.55) -> Huopalahti starts blinking
    const b1 = detectJourneyState(
      [connNoVp],
      60.2189,
      24.8573,
      new Date("2026-12-07T17:32:10+02:00"),
      memBounce
    );
    expect(b1?.activeLeg?.stops[1].status).toBe("current");
    expect(b1?.activeLeg?.approaching).toBe(true);

    // 2. GPS/time bounce slightly back before midpoint (candidateIdx=0, approaching=false)
    // must keep Huopalahti blinking rather than locking it static at midpoint
    const b2 = detectJourneyState(
      [connNoVp],
      60.219,
      24.849,
      new Date("2026-12-07T17:31:50+02:00"),
      memBounce
    );
    expect(b2?.activeLeg?.stops[1].status).toBe("current");
    expect(b2?.activeLeg?.approaching).toBe(true);

    // 3. With live vehiclePosition past midpoint (> 80m from Huopalahti) -> still blinks
    const memVp = createDetectionMemory();
    const legWithVp: Leg = {
      ...makeTransitLeg("E", "Helsinki", [stopA, stopB, stopC], {
        lat: 60.2189,
        lon: 24.86,
        lastUpdate: "2026-12-07T17:32:20+02:00",
      }),
      mode: "RAIL",
    };
    const connWithVp: Connection = {
      start: "2026-12-07T17:30:00+02:00",
      end: "2026-12-07T17:39:00+02:00",
      legs: [legWithVp],
    };
    const v1 = detectJourneyState(
      [connWithVp],
      60.2189,
      24.86,
      new Date("2026-12-07T17:32:20+02:00"),
      memVp
    );
    expect(v1?.activeLeg?.stops[1].status).toBe("current");
    expect(v1?.activeLeg?.approaching).toBe(true);

    // 4. Arriving within 80m of Huopalahti with live vehiclePosition -> turns static green
    const legAtStop: Leg = {
      ...makeTransitLeg("E", "Helsinki", [stopA, stopB, stopC], {
        lat: 60.2184,
        lon: 24.893,
        lastUpdate: "2026-12-07T17:34:00+02:00",
      }),
      mode: "RAIL",
    };
    const v2 = detectJourneyState(
      [{ ...connWithVp, legs: [legAtStop] }],
      60.2184,
      24.893,
      new Date("2026-12-07T17:34:00+02:00"),
      memVp
    );
    expect(v2?.activeLeg?.stops[1].status).toBe("current");
    expect(v2?.activeLeg?.approaching).toBe(false);
  });

  it("keeps locked active leg when approaching final stop slightly past estimated arrival despite frequent next departure", () => {
    const mem = createDetectionMemory();
    const leg1: Leg = {
      ...makeTransitLeg("M2", "Mellunmäki", [
        makeStop("Herttoniemi", "H1", 60.1945, 25.0305, "2026-12-07T17:03:00+02:00"),
        makeStop("Siilitie", "H2", 60.2035, 25.0445, "2026-12-07T17:05:00+02:00"),
        makeStop(
          "Itäkeskus",
          "H3",
          60.2096,
          25.0836,
          "2026-12-07T17:08:00+02:00",
          "2026-12-07T17:07:30+02:00",
          -30
        ),
      ]),
      mode: "SUBWAY",
      trip: {
        gtfsId: "HSL:31M2_1655",
        routeShortName: "M2",
        tripHeadsign: "Mellunmäki",
        vehiclePosition: null,
      },
    };
    const leg2: Leg = {
      ...makeTransitLeg("M2", "Mellunmäki", [
        makeStop("Herttoniemi", "H1", 60.1945, 25.0305, "2026-12-07T17:08:00+02:00"),
        makeStop("Siilitie", "H2", 60.2035, 25.0445, "2026-12-07T17:10:00+02:00"),
        makeStop("Itäkeskus", "H3", 60.2096, 25.0836, "2026-12-07T17:13:00+02:00"),
      ]),
      mode: "SUBWAY",
      trip: {
        gtfsId: "HSL:31M2_1700",
        routeShortName: "M2",
        tripHeadsign: "Mellunmäki",
        vehiclePosition: null,
      },
    };
    const c1: Connection = {
      start: "2026-12-07T17:03:00+02:00",
      end: "2026-12-07T17:07:30+02:00",
      legs: [leg1],
    };
    const c2: Connection = {
      start: "2026-12-07T17:08:00+02:00",
      end: "2026-12-07T17:13:00+02:00",
      legs: [leg2],
    };

    // 1. At 17:06:30 between Siilitie and Itäkeskus -> locked onto 17:08 trip
    const st1 = detectJourneyState(
      [c1, c2],
      60.2065,
      25.064,
      new Date("2026-12-07T17:06:30+02:00"),
      mem
    );
    expect(st1?.mode).toBe("on-vehicle");
    expect(st1?.activeLeg?.leg.trip?.gtfsId).toBe("HSL:31M2_1655");

    // 2. At 17:08:00, ~300m before Itäkeskus (30s past optimistic 17:07:30 estimate) ->
    // must stay on first trip and NOT jump to 17:13 trip
    const st2 = detectJourneyState(
      [c1, c2],
      60.2088,
      25.0785,
      new Date("2026-12-07T17:08:00+02:00"),
      mem
    );
    expect(st2?.mode).toBe("on-vehicle");
    expect(st2?.activeLeg?.leg.trip?.gtfsId).toBe("HSL:31M2_1655");
    expect(st2?.activeLeg?.approaching).toBe(true);

    // 3. Arriving at Itäkeskus (within 80m) -> transitions cleanly to arrived
    const st3 = detectJourneyState(
      [c1, c2],
      60.2096,
      25.0836,
      new Date("2026-12-07T17:08:20+02:00"),
      mem
    );
    expect(st3?.mode).toBe("arrived");
    expect(st3?.activeLeg?.leg.trip?.gtfsId).toBe("HSL:31M2_1655");
  });

  it("detects arrived at final transit stop with remaining walk", () => {
    const state = detectJourneyState(
      [conn],
      60.265,
      24.86,
      new Date("2026-11-29T13:16:00Z")
    );
    expect(state?.mode).toBe("arrived");
    expect(state?.remainingWalk?.mode).toBe("WALK");
  });
});
