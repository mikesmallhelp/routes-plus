import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { autocompleteAddress } from "@/lib/digitransit";
import { trackDigitransitCalls } from "@/lib/usage";

export async function GET(request: NextRequest) {
  const session = await auth();
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const q = request.nextUrl.searchParams.get("q") ?? "";
  if (q.trim().length < 2) {
    return NextResponse.json({ suggestions: [] });
  }

  try {
    const suggestions = await trackDigitransitCalls(session.user.id, () =>
      autocompleteAddress(q)
    );
    return NextResponse.json({ suggestions });
  } catch (error) {
    console.error("[/api/autocomplete]", error);
    return NextResponse.json({ error: "Autocomplete failed" }, { status: 500 });
  }
}
