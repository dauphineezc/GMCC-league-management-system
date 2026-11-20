// API endpoint to update team name (league admin or superadmin only)
import { NextRequest, NextResponse } from "next/server";
import { clientError } from "@/lib/apiErrors";
import {
  assertAuthenticated,
  assertLeagueAdminForUser,
  isAuthFailure,
} from "@/lib/authGuards";
import { revalidatePath } from "next/cache";
import {
  getTeamById,
  updateTeamName,
} from "@/lib/repositories/teamsRepo";

export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ teamId: string }> }
) {
  const auth = await assertAuthenticated();
  if (isAuthFailure(auth)) return auth.response;
  const user = auth.user;

  const { teamId } = await params;

  try {
    const team = await getTeamById(teamId);
    if (!team) {
      return NextResponse.json({ error: "Team not found" }, { status: 404 });
    }

    const leagueId = typeof team.leagueId === "string" ? team.leagueId : "";

    // League admins (and superadmins) can rename league teams.
    // Unassigned teams (no leagueId) require superadmin.
    // Use the already-loaded `user` to avoid a second cookies() call inside the try block.
    let isAuthorized = false;
    if (leagueId) {
      const authCheck = await assertLeagueAdminForUser(user, leagueId);
      isAuthorized = !isAuthFailure(authCheck);
    } else {
      isAuthorized = user.superadmin === true;
    }

    if (!isAuthorized) {
      return NextResponse.json(
        { error: "Only admins can update the team name" },
        { status: 403 }
      );
    }

    const body = await req.json();
    const { name } = body;

    if (typeof name !== "string" || !name.trim()) {
      return NextResponse.json({ error: "Name must be a non-empty string" }, { status: 400 });
    }

    await updateTeamName(teamId, name);

    revalidatePath(`/team/${teamId}`);
    if (leagueId) {
      revalidatePath(`/leagues/${leagueId}`);
    }

    return NextResponse.json({
      success: true,
      name: name.trim(),
    });
  } catch (error: any) {
    console.error("Error updating team name:", error);
    const { status, message } = clientError(error, "Failed to update team name");
    // In development, include the real error so it's easier to diagnose
    const detail =
      process.env.NODE_ENV !== "production" && error?.message
        ? ` (${error.message})`
        : "";
    return NextResponse.json({ error: message + detail }, { status });
  }
}
