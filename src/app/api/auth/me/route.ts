// /src/app/api/auth/me/route.ts
import { NextResponse } from "next/server";
import { clientError } from "@/lib/apiErrors";
import { assertAuthenticated, isAuthFailure } from "@/lib/authGuards";
import { getUserDisplayName } from "@/lib/repositories/usersRepo";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const auth = await assertAuthenticated();
    if (isAuthFailure(auth)) {
      return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
    }
    const user = auth.user;

    const displayName = (await getUserDisplayName(user.id)) || user.email || "";

    return NextResponse.json({
      id: user.id,
      email: user.email,
      displayName,
      superadmin: user.superadmin,
      leagueAdminOf: user.leagueAdminOf,
    });
  } catch (e: any) {
    console.error("Error fetching user:", e);
    const { status, message } = clientError(e, "Failed to fetch user");
    return NextResponse.json({ error: message }, { status });
  }
}
