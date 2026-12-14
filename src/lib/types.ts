export interface Coordinates {
  latitude: number;
  longitude: number;
}

export interface GeocodedAddress {
  label: string;
  coordinates: Coordinates;
}

export interface StopInfo {
  gtfsId?: string;
  code: string;
  name: string;
}

export interface LegEndpoint {
  name: string;
  lat: number;
  lon: number;
  stop?: StopInfo | null;
}

export interface LegTimePoint {
  scheduledTime: string;
  estimated?: {
    time: string;
    delaySeconds?: number;
  } | null;
}

export interface StopCall {
  name: string;
  code: string;
  gtfsId?: string;
  lat: number;
  lon: number;
  scheduledTime: string;
  realtimeTime?: string;
  delaySeconds?: number;
}

export interface VehiclePosition {
  lat: number;
  lon: number;
  heading?: number | null;
  speed?: number | null;
  lastUpdate?: string | null;
  vehicleId?: string | null;
}

export interface Leg {
  mode: string;
  duration: number;
  distance: number;
  realtimeState: string | null;
  from: LegEndpoint;
  to: LegEndpoint;
  start: LegTimePoint;
  end: LegTimePoint;
  stopCalls: StopCall[];
  geometry?: Coordinates[];
  trip: {
    gtfsId?: string;
    directionId?: string | null;
    routeShortName: string;
    tripHeadsign: string;
    vehiclePosition?: VehiclePosition | null;
  } | null;
}

export interface Connection {
  start: string;
  end: string;
  legs: Leg[];
}

export type FilterMode = "AND" | "OR";

export interface SavedTrip {
  id: string;
  originLabel: string;
  destinationLabel: string;
  originCoords: Coordinates;
  destinationCoords: Coordinates;
  includedVehicles: string[];
  excludedVehicles: string[];
  filterMode: FilterMode;
}

export interface StopDepartureInfo {
  routeShortName: string;
  mode: string;
  headsign: string;
  stopName: string;
  stopCode: string;
  minutesUntil: number;
  scheduledTime: string;
  realtimeTime?: string;
  delaySeconds?: number;
}

export interface UpcomingArrival {
  routeShortName: string;
  headsign: string;
  mode: string;
  stopName: string;
  stopCode: string;
  stopGtfsId?: string;
  minutesUntil: number;
  scheduledTime: string;
  realtimeTime?: string;
  delaySeconds?: number;
}

export type StopStatus = "passed" | "current" | "upcoming";

export interface StopOnRoute extends StopCall {
  status: StopStatus;
}

export interface ActiveLeg {
  leg: Leg;
  stops: StopOnRoute[];
  connectionIndex: number;
  legIndex: number;
  matchDistance: number;
  approaching: boolean;
}

export interface JourneyState {
  mode: "waiting" | "on-vehicle" | "arrived";
  connectionIndex: number;
  legIndex: number;
  matchDistance: number;
  completedLegs: Leg[];
  activeLeg?: ActiveLeg;
  upcomingArrival?: UpcomingArrival;
  remainingWalk?: Leg;
  exitStop?: {
    name: string;
    code?: string;
    coords: Coordinates;
    arrivalTime: string;
  };
}

export type VehicleApproachStatus = "approaching" | "passed" | "unknown";

export interface VehicleApproachResult {
  status: VehicleApproachStatus;
  estimatedTime?: string;
  delaySeconds?: number;
}
