"use client";

import { Clock3 } from "lucide-react";
import type { Leg } from "@/lib/types";
import { formatTime } from "@/lib/format";
import { Card, CardContent } from "@/components/ui/card";
import { VehicleIcon } from "@/components/vehicle-icon";

export function WalkLegCard({
  leg,
  fallbackFromName,
  fallbackFromCode,
  fallbackToName,
}: {
  leg: Leg;
  fallbackFromName?: string;
  fallbackFromCode?: string;
  fallbackToName?: string;
}) {
  const rawFrom = leg.from.stop?.name ?? leg.from.name;
  const rawTo = leg.to.stop?.name ?? leg.to.name;
  const fromBase =
    rawFrom === "Origin" ? (fallbackFromName ?? "Lähtöpaikka") : rawFrom;
  const toBase =
    rawTo === "Destination" ? (fallbackToName ?? "Määränpää") : rawTo;

  const fromCode = leg.from.stop?.code || fallbackFromCode;
  const toCode = leg.to.stop?.code;
  const showCodes =
    fromBase === toBase && Boolean(fromCode) && Boolean(toCode) && fromCode !== toCode;

  const from = showCodes ? `${fromBase} (${fromCode})` : fromBase;
  const to = showCodes ? `${toBase} (${toCode})` : toBase;
  const label = `Kävely: ${from} → ${to}`;

  return (
    <Card className="w-full border-2 border-slate-300">
      <CardContent className="p-3 flex items-center gap-2 text-sm">
        <VehicleIcon mode="WALK" />
        <span className="flex-1 truncate">{label}</span>
        <span className="text-xs tabular-nums text-muted-foreground shrink-0">
          {formatTime(leg.start.scheduledTime)}–{formatTime(leg.end.scheduledTime)}
        </span>
      </CardContent>
    </Card>
  );
}

export function TransferWaitCard({
  stopName,
  startTime,
  endTime,
}: {
  stopName: string;
  startTime: string;
  endTime: string;
}) {
  const minutes = Math.max(
    1,
    Math.round((new Date(endTime).getTime() - new Date(startTime).getTime()) / 60_000)
  );

  return (
    <Card className="w-full border-2 border-slate-300">
      <CardContent className="p-3 flex items-center gap-2 text-sm text-muted-foreground">
        <Clock3 className="size-4 shrink-0" aria-hidden="true" />
        <span className="flex-1 truncate">Odotus: {stopName}</span>
        <span className="tabular-nums shrink-0">{minutes} min</span>
        <span className="tabular-nums text-xs shrink-0">
          {formatTime(startTime)}–{formatTime(endTime)}
        </span>
      </CardContent>
    </Card>
  );
}
