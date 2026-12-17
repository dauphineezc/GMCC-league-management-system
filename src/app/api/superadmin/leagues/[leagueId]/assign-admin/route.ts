// src/app/api/superadmin/leagues/[leagueId]/assign-admin/route.ts
import { NextRequest } from "next/server";
import { adminAuth } from "@/lib/firebaseAdmin";
import { assertSuperAdmin, isAuthFailure } from "@/lib/authGuards";
import { getAdminDisplayName } from "@/lib/adminUserLookup";
import { addLeagueToAdmin, removeLeagueFromAdmin, migrateAdminLeaguesToSet } from "@/lib/adminIndex";
import { readLeagueDocJSON, writeLeagueAdminJSON } from "@/lib/leagueDoc";
import { listLeagueAdminUserIds } from "@/lib/repositories/leaguesRepo";
import { revokeLeagueAdminAccess } from "@/lib/roleRevocation";
import { UNVERIFIED_EMAIL_MESSAGE } from "@/lib/verifiedEmail";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: NextRequest, { params }: { params: Promise<{ leagueId: string }> }) {
  const auth = await assertSuperAdmin();
  if (isAuthFailure(auth)) return auth.response;

  const { leagueId } = await params;

  let body: any;
  try { body = await req.json(); } catch { return new Response("Invalid JSON", { status: 400 }); }

  const rawEmail = (body?.email ?? "").toString().trim().toLowerCase();
  const rawUid = (body?.adminUserId ?? "").toString().trim();
  const unassign = body?.email === null || body?.adminUserId === null;

  let adminUid: string | null = null;

  if (!unassign) {
    if (!rawUid && !rawEmail) {
      return Response.json({ error: "missing-identifier" }, { status: 400 });
    }

    try {
      const fbUser = rawUid ? await adminAuth.getUser(rawUid) : await adminAuth.getUserByEmail(rawEmail);
      if (fbUser.emailVerified !== true) {
        return Response.json({
          error: UNVERIFIED_EMAIL_MESSAGE,
          verificationEmail: fbUser.disabled ? null : fbUser.email ?? null,
        }, { status: 400 });
      }
      adminUid = fbUser.uid;
    } catch (error) {
      if ((error as { code?: string } | null)?.code === "auth/user-not-found") {
        return Response.json({ error: rawUid ? "unknown-user" : "unknown-email" }, { status: 400 });
      }
      console.warn("Admin account lookup failed:", error);
      return Response.json({ error: "Couldn’t look up the admin account. Please try again." }, { status: 500 });
    }
  }

  // optional: figure out previous admin to maintain reverse index
  const before = await readLeagueDocJSON(leagueId);
  const prevUid = before?.adminUserId ?? null;
  // writeLeagueAdminJSON replaces every admin of the league, not just the primary
  const prevAdminUids = await listLeagueAdminUserIds(leagueId);

  const updated = await writeLeagueAdminJSON(leagueId, adminUid);

  for (const uid of prevAdminUids) {
    if (uid === adminUid) continue;
    await revokeLeagueAdminAccess(uid, leagueId, { keepSessions: uid === auth.user.id });
  }

  // normalize old admin’s storage if needed
  if (prevUid) await migrateAdminLeaguesToSet(prevUid);
  if (adminUid) await migrateAdminLeaguesToSet(adminUid);

  // keep reverse index in sync
  if (prevUid && prevUid !== adminUid) await removeLeagueFromAdmin(prevUid, leagueId);
  if (adminUid) await addLeagueToAdmin(adminUid, leagueId);

  const adminDisplayName = adminUid ? await getAdminDisplayName(adminUid) : null;

  return new Response(
    JSON.stringify({
      ok: true,
      leagueId,
      adminUserId: adminUid,
      adminEmail: rawEmail || null,
      adminDisplayName,
      leagueDoc: updated,
    }),
    { status: 200, headers: { "content-type": "application/json" } }
  );
}