import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { trackDigitransitCalls } from "@/lib/usage";
import {
  checkVehiclesApproach,
  type VehicleApproachCandidate,
} from "@/lib/vehicle-approach-server";

export async function POST(request: NextRequest) {
  const session = await auth();
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const body = (await request.json()) as {
    candidates?: VehicleApproachCandidate[];
  };

  const candidates = Array.isArray(body.candidates) ? body.candidates.slice(0, 5) : [];
  if (candidates.length === 0) {
    return NextResponse.json({ results: {} });
  }

  try {
    const results = await trackDigitransitCalls(session.user.id, () =>
      checkVehiclesApproach(candidates)
    );
    return NextResponse.json({ results });
  } catch (error) {
    console.error("[/api/vehicle-approach]", error);
    return NextResponse.json(
      { error: "Failed to check vehicle approach" },
      { status: 500 }
    );
  }
}
