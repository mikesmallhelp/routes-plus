import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { getPrisma } from "@/lib/prisma";
import { recordUserLogin } from "@/lib/usage";
import type { FilterMode, SavedTrip } from "@/lib/types";

function mapTrip(t: {
  id: string;
  originLabel: string;
  destinationLabel: string;
  originLat: number;
  originLon: number;
  destLat: number;
  destLon: number;
  includedVehicles: string[];
  excludedVehicles: string[];
  filterMode: "AND" | "OR";
}): SavedTrip {
  return {
    id: t.id,
    originLabel: t.originLabel,
    destinationLabel: t.destinationLabel,
    originCoords: { latitude: t.originLat, longitude: t.originLon },
    destinationCoords: { latitude: t.destLat, longitude: t.destLon },
    includedVehicles: t.includedVehicles,
    excludedVehicles: t.excludedVehicles,
    filterMode: t.filterMode,
  };
}

export async function GET() {
  const session = await auth();
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  await recordUserLogin(session.user.id);

  const trips = await getPrisma().trip.findMany({
    where: { userId: session.user.id },
    orderBy: { createdAt: "asc" },
  });

  return NextResponse.json(trips.map(mapTrip));
}

export async function POST(request: NextRequest) {
  const session = await auth();
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const body = (await request.json()) as Partial<SavedTrip>;
  if (
    !body.originLabel ||
    !body.destinationLabel ||
    body.originCoords?.latitude == null ||
    body.originCoords?.longitude == null ||
    body.destinationCoords?.latitude == null ||
    body.destinationCoords?.longitude == null
  ) {
    return NextResponse.json({ error: "Invalid trip payload" }, { status: 400 });
  }

  const filterMode: FilterMode = body.filterMode === "OR" ? "OR" : "AND";

  const trip = await getPrisma().trip.create({
    data: {
      userId: session.user.id,
      originLabel: body.originLabel,
      destinationLabel: body.destinationLabel,
      originLat: body.originCoords.latitude,
      originLon: body.originCoords.longitude,
      destLat: body.destinationCoords.latitude,
      destLon: body.destinationCoords.longitude,
      includedVehicles: Array.isArray(body.includedVehicles) ? body.includedVehicles : [],
      excludedVehicles: Array.isArray(body.excludedVehicles) ? body.excludedVehicles : [],
      filterMode,
    },
  });

  return NextResponse.json(mapTrip(trip), { status: 201 });
}
