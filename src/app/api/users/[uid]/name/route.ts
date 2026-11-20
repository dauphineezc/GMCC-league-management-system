// /src/app/api/users/[uid]/name/route.ts
import { NextResponse } from "next/server";
import { clientError } from "@/lib/apiErrors";
import { assertAuthenticated, isAuthFailure } from "@/lib/authGuards";
import { parsePersonName } from "@/lib/profileValidation";
import { getUserDoc, upsertUserProfile } from "@/lib/repositories/usersRepo";

export const dynamic = "force-dynamic";

export async function PUT(
  req: Request,
  { params }: { params: Promise<{ uid: string }> }
) {
  try {
    const auth = await assertAuthenticated();
    if (isAuthFailure(auth)) return auth.response;
    const me = auth.user;

    const { uid } = await params;

    if (me.id !== uid) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const body = await req.json().catch(() => ({}));
    const first = parsePersonName(body.firstName, "First name");
    if (!first.ok) {
      return NextResponse.json({ error: first.error }, { status: 400 });
    }
    const last = parsePersonName(body.lastName, "Last name");
    if (!last.ok) {
      return NextResponse.json({ error: last.error }, { status: 400 });
    }

    const newDisplayName = `${first.value} ${last.value}`;
    const existing = await getUserDoc(uid);
    const email = (existing?.email as string | undefined) ?? me.email;

    if (!email) {
      return NextResponse.json({ error: "Email required" }, { status: 400 });
    }

    await upsertUserProfile({
      id: uid,
      email,
      displayName: newDisplayName,
    });

    return NextResponse.json({
      ok: true,
      displayName: newDisplayName,
    });
  } catch (e: any) {
    console.error("Error updating name:", e);
    const { status, message } = clientError(e, "Failed to update name");
    return NextResponse.json({ error: message }, { status });
  }
}
