"use client";

import { useEffect, useState } from "react";
import type { Coordinates } from "@/lib/types";

export type GeolocationStatus = "loading" | "ready" | "unavailable";

export interface GeolocationState {
  position: Coordinates | null;
  status: GeolocationStatus;
}

const POLL_INTERVAL_MS = 10_000;

export function useGeolocation(): GeolocationState {
  const [state, setState] = useState<GeolocationState>({
    position: null,
    status: "loading",
  });

  useEffect(() => {
    let cancelled = false;
    let watchId: number | null = null;
    let intervalId: ReturnType<typeof setInterval> | null = null;

    async function pollMock(): Promise<boolean> {
      try {
        const res = await fetch("/api/mock-user-position", { cache: "no-store" });
        if (!res.ok) return false;
        const data = (await res.json()) as { position?: Coordinates | null };
        if (
          data.position &&
          Number.isFinite(data.position.latitude) &&
          Number.isFinite(data.position.longitude) &&
          !cancelled
        ) {
          setState({ position: data.position, status: "ready" });
          return true;
        }
      } catch {
        // Ignore network errors on mock probe and fall through to browser GPS
      }
      return false;
    }

    function startBrowserGeolocation() {
      if (typeof navigator === "undefined" || !navigator.geolocation) {
        if (!cancelled) setState({ position: null, status: "unavailable" });
        return;
      }

      const onSuccess = (pos: GeolocationPosition) => {
        if (!cancelled) {
          setState({
            position: {
              latitude: pos.coords.latitude,
              longitude: pos.coords.longitude,
            },
            status: "ready",
          });
        }
      };

      const onError = () => {
        if (!cancelled) {
          setState((prev) =>
            prev.position ? prev : { position: null, status: "unavailable" }
          );
        }
      };

      const opts: PositionOptions = {
        enableHighAccuracy: true,
        maximumAge: 5_000,
        timeout: 10_000,
      };

      navigator.geolocation.getCurrentPosition(onSuccess, onError, opts);
      watchId = navigator.geolocation.watchPosition(onSuccess, onError, opts);
      intervalId = setInterval(() => {
        navigator.geolocation.getCurrentPosition(onSuccess, onError, opts);
      }, POLL_INTERVAL_MS);
    }

    void (async () => {
      const hasMock = await pollMock();
      if (cancelled) return;
      if (hasMock) {
        intervalId = setInterval(() => {
          void pollMock();
        }, POLL_INTERVAL_MS);
      } else {
        startBrowserGeolocation();
      }
    })();

    return () => {
      cancelled = true;
      if (intervalId !== null) clearInterval(intervalId);
      if (watchId !== null && typeof navigator !== "undefined" && navigator.geolocation) {
        navigator.geolocation.clearWatch(watchId);
      }
    };
  }, []);

  return state;
}
