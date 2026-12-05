import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { fetchStopDepartures } from "@/lib/digitransit";
import { trackDigitransitCalls } from "@/lib/usage";

export async function GET(request: NextRequest) {
  const session = await auth();
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const sp = request.nextUrl.searchParams;
  const stopGtfsId = sp.get("stopGtfsId");
  const after = sp.get("after") ?? new Date().toISOString();
  const include = sp.get("include")?.split(",").filter(Boolean) ?? [];
  const exclude = sp.get("exclude")?.split(",").filter(Boolean) ?? [];
  const headsign = sp.get("headsign") ?? undefined;
  const limit = Number(sp.get("limit") ?? 5);

  if (!stopGtfsId) {
    return NextResponse.json({ error: "stopGtfsId required" }, { status: 400 });
  }

  try {
    const departures = await trackDigitransitCalls(session.user.id, () =>
      fetchStopDepartures(
        stopGtfsId,
        after,
        include,
        exclude,
        headsign,
        Number.isFinite(limit) ? limit : 5
      )
    );
    return NextResponse.json({ departures });
  } catch (error) {
    console.error("[/api/stop-departures]", error);
    return NextResponse.json({ error: "Failed to fetch departures" }, { status: 500 });
  }
}
