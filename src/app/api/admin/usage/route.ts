import { NextResponse } from "next/server";
import { isAdminEmail } from "@/lib/admin";
import { auth } from "@/lib/auth";
import { getTopDigitransitUsers } from "@/lib/usage";

export async function GET() {
  const session = await auth();
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!isAdminEmail(session.user.email)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  try {
    const leaderboard = await getTopDigitransitUsers();
    return NextResponse.json(leaderboard);
  } catch (error) {
    console.error("[/api/admin/usage]", error);
    return NextResponse.json({ error: "Failed to load usage" }, { status: 500 });
  }
}
