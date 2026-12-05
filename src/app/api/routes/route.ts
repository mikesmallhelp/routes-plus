import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { fetchRoutes } from "@/lib/digitransit";
import { trackDigitransitCalls } from "@/lib/usage";
import type { Coordinates } from "@/lib/types";

export async function POST(request: NextRequest) {
  const session = await auth();
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const body = (await request.json()) as {
    origin?: Coordinates;
    destination?: Coordinates;
    numItineraries?: number;
    dateTime?: string;
  };

  if (
    body.origin?.latitude == null ||
    body.origin?.longitude == null ||
    body.destination?.latitude == null ||
    body.destination?.longitude == null
  ) {
    return NextResponse.json(
      { error: "origin and destination coordinates required" },
      { status: 400 }
    );
  }

  try {
    const connections = await trackDigitransitCalls(session.user.id, () =>
      fetchRoutes(
        body.origin!,
        body.destination!,
        body.numItineraries ?? 5,
        body.dateTime
      )
    );
    return NextResponse.json({ connections });
  } catch (error) {
    console.error("[/api/routes]", error);
    return NextResponse.json({ error: "Failed to fetch routes" }, { status: 500 });
  }
}
