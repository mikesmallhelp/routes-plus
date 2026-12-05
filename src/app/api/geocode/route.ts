import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { geocodeAddress } from "@/lib/digitransit";
import { trackDigitransitCalls } from "@/lib/usage";

export async function GET(request: NextRequest) {
  const session = await auth();
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const q = request.nextUrl.searchParams.get("q") ?? "";
  if (!q.trim()) {
    return NextResponse.json({ error: "q parameter required" }, { status: 400 });
  }

  try {
    const result = await trackDigitransitCalls(session.user.id, () =>
      geocodeAddress(q)
    );
    if (!result) {
      return NextResponse.json({ error: "Address not found" }, { status: 404 });
    }
    return NextResponse.json(result);
  } catch (error) {
    console.error("[/api/geocode]", error);
    return NextResponse.json({ error: "Geocode failed" }, { status: 500 });
  }
}
