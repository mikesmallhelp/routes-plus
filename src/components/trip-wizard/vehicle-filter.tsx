"use client";

import type { FilterMode } from "@/lib/types";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";

type VehicleState = "none" | "include" | "exclude";

interface VehicleFilterProps {
  allVehicles: string[];
  includedVehicles: string[];
  excludedVehicles: string[];
  filterMode: FilterMode;
  onCycleVehicle: (vehicle: string) => void;
  onSetFilterMode: (mode: FilterMode) => void;
  onFinish: () => void;
  onCancel: () => void;
}

function getState(
  vehicle: string,
  included: string[],
  excluded: string[]
): VehicleState {
  if (included.includes(vehicle)) return "include";
  if (excluded.includes(vehicle)) return "exclude";
  return "none";
}

export function VehicleFilter({
  allVehicles,
  includedVehicles,
  excludedVehicles,
  filterMode,
  onCycleVehicle,
  onSetFilterMode,
  onFinish,
  onCancel,
}: VehicleFilterProps) {
  const hasIncluded = includedVehicles.length > 0;
  const hasExcluded = excludedVehicles.length > 0;

  return (
    <div className="space-y-4">
      <div>
        <p className="text-sm font-medium mb-1">
          Valitse liikennevälineet napauttamalla:
        </p>
        <p className="text-xs text-muted-foreground mb-3">
          1× sisällytä &middot; 2× poista &middot; 3× tyhjennä
        </p>
        <div className="flex flex-wrap gap-2">
          {allVehicles.map((v) => {
            const state = getState(v, includedVehicles, excludedVehicles);
            return (
              <button
                key={v}
                type="button"
                onClick={() => onCycleVehicle(v)}
                className="focus:outline-none"
              >
                <Badge
                  variant={state === "none" ? "outline" : "default"}
                  className={`text-sm px-3.5 py-1.5 cursor-pointer transition-colors ${
                    state === "include"
                      ? "bg-green-600 hover:bg-green-700 text-white"
                      : state === "exclude"
                        ? "bg-red-600 hover:bg-red-700 text-white line-through"
                        : "bg-card"
                  }`}
                >
                  {state === "include" ? `✓ ${v}` : state === "exclude" ? `✕ ${v}` : v}
                </Badge>
              </button>
            );
          })}
        </div>
      </div>

      {hasIncluded && (
        <div className="space-y-2">
          <p className="text-sm font-medium">Näytä reitit joissa on:</p>
          <div className="flex gap-4">
            <label className="flex items-center gap-2 cursor-pointer text-sm">
              <input
                type="radio"
                name="filterMode"
                checked={filterMode === "AND"}
                onChange={() => onSetFilterMode("AND")}
                className="w-4 h-4 accent-green-700"
              />
              Kaikki valitut
            </label>
            <label className="flex items-center gap-2 cursor-pointer text-sm">
              <input
                type="radio"
                name="filterMode"
                checked={filterMode === "OR"}
                onChange={() => onSetFilterMode("OR")}
                className="w-4 h-4 accent-green-700"
              />
              Jokin valituista
            </label>
          </div>
        </div>
      )}

      {(hasIncluded || hasExcluded) && (
        <div className="text-xs text-muted-foreground bg-muted/60 rounded-md p-3 space-y-1">
          {hasIncluded && (
            <p>
              Reitissä on{" "}
              {includedVehicles.map((v, i) => (
                <span key={v}>
                  {i > 0 && (
                    <span className="font-medium">
                      {filterMode === "AND" ? " ja " : " tai "}
                    </span>
                  )}
                  <span className="font-semibold text-green-700">{v}</span>
                </span>
              ))}
            </p>
          )}
          {hasExcluded && (
            <p>
              Ei sisällä:{" "}
              {excludedVehicles.map((v, i) => (
                <span key={v}>
                  {i > 0 && ", "}
                  <span className="font-semibold text-red-700">{v}</span>
                </span>
              ))}
            </p>
          )}
        </div>
      )}

      <div className="flex gap-2">
        <Button type="button" onClick={onCancel} variant="outline" className="flex-1 cursor-pointer">
          Keskeytä
        </Button>
        <Button type="button" onClick={onFinish} className="flex-1 cursor-pointer">
          Matka valmis
        </Button>
      </div>
    </div>
  );
}
