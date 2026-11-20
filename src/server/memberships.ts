import { db } from "@/db/index";
import { userError } from "@/lib/apiErrors";
import { teamMembers, users } from "@/db/schema";
import { getTeamById } from "@/lib/repositories/teamsRepo";
import { getUserDoc } from "@/lib/repositories/usersRepo";
import type { Membership } from "@/lib/types";
import { and, eq } from "drizzle-orm";

/** Memberships are derived from team_members; upsert ensures roster row exists. */
export async function upsertMembership(_userId: string, _m: Membership) {
  /* no-op — roster row is source of truth */
}

export async function updateMembershipNamesForTeam(
  _teamId: string,
  _teamName: string,
  _leagueId: string
) {
  /* no-op — names resolved via joins */
}

export async function addPlayerToTeam(userId: string, teamId: string) {
  const team = await getTeamById(teamId);
  if (!team) throw userError("Team not found", 404);

  const now = new Date();

  await db
    .insert(teamMembers)
    .values({
      teamId,
      userId,
      isManager: false,
      paid: false,
      joinedAt: now,
    })
    .onConflictDoUpdate({
      target: [teamMembers.teamId, teamMembers.userId],
      set: { joinedAt: now },
    });

  return team;
}

export async function removePlayerFromTeam(userId: string, teamId: string) {
  const team = await getTeamById(teamId);
  if (!team) throw userError("Team not found", 404);

  await db
    .delete(teamMembers)
    .where(and(eq(teamMembers.teamId, teamId), eq(teamMembers.userId, userId)));

  return { team, removedUser: userId };
}

/** Inserts a users row when missing. Does not overwrite existing profile fields. */
export async function ensureUserExists(userId: string, email?: string | null) {
  const existing = await getUserDoc(userId);
  if (existing) return;

  if (!email) {
    throw Object.assign(
      new Error("Your account is missing an email. Please update your profile and try again."),
      { status: 400, code: "EMAIL_REQUIRED" }
    );
  }

  await db
    .insert(users)
    .values({
      id: userId,
      email: email.toLowerCase(),
      displayName: null,
      isSuperadmin: false,
    })
    .onConflictDoNothing();

  // Email is unique. A conflict on another login leaves this uid without a row,
  // and team_members.user_id cannot reference a missing user.
  const created = await getUserDoc(userId);
  if (!created) {
    throw Object.assign(
      new Error(
        "An account with this email already exists under a different login. Sign in with that account, or contact a league admin."
      ),
      { status: 409, code: "EMAIL_IN_USE" }
    );
  }
}
