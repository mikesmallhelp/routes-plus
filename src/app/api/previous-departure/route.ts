import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { fetchPreviousDeparture } from "@/lib/digitransit";
import { trackDigitransitCalls } from "@/lib/usage";

export async function GET(request: NextRequest) {
  const session = await auth();
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const sp = request.nextUrl.searchParams;
  const stopGtfsId = sp.get("stopGtfsId");
  const route = sp.get("route");
  const before = sp.get("before");

  if (!stopGtfsId || !route || !before) {
    return NextResponse.json(
      { error: "stopGtfsId, route, and before required" },
      { status: 400 }
    );
  }

  try {
    const result = await trackDigitransitCalls(session.user.id, () =>
      fetchPreviousDeparture(stopGtfsId, route, before)
    );
    return NextResponse.json(result ?? { scheduledTime: null });
  } catch (error) {
    console.error("[/api/previous-departure]", error);
    return NextResponse.json({ error: "Failed to fetch previous departure" }, { status: 500 });
  }
}
