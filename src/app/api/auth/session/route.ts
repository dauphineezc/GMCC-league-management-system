import { NextResponse } from "next/server";
import { adminAuth } from "@/lib/firebaseAdmin";
import { applyClearedSessionCookies, createSessionCookieOptions } from "@/lib/sessionCookie";
import { isSameOriginRequest } from "@/lib/sameOrigin";

/** Firebase recommends only minting session cookies from a fresh sign-in. */
const MAX_SIGN_IN_AGE_SECONDS = 5 * 60;

export async function POST(req: Request) {
  // A cross-site form can't send JSON, and fetch() with JSON from another site is blocked by CORS.
  const contentType = req.headers.get("content-type") ?? "";
  if (!contentType.toLowerCase().startsWith("application/json") || !isSameOriginRequest(req)) {
    return NextResponse.json({ error: "Invalid request" }, { status: 403 });
  }

  const body = await req.json().catch(() => null);
  const idToken = typeof body?.idToken === "string" ? body.idToken : "";
  if (!idToken) return NextResponse.json({ error: "missing token" }, { status: 400 });

  let decoded;
  try {
    decoded = await adminAuth.verifyIdToken(idToken, true);
  } catch {
    return NextResponse.json({ error: "Invalid or expired sign-in. Please sign in again." }, { status: 401 });
  }

  const nowSeconds = Math.floor(Date.now() / 1000);
  if (nowSeconds - decoded.auth_time > MAX_SIGN_IN_AGE_SECONDS) {
    return NextResponse.json({ error: "Please sign in again." }, { status: 401 });
  }

  const expiresInMs = 1000 * 60 * 60 * 24 * 7;
  const sessionCookie = await adminAuth.createSessionCookie(idToken, { expiresIn: expiresInMs });

  const res = NextResponse.json({ ok: true, uid: decoded.uid });
  const cookie = createSessionCookieOptions(expiresInMs / 1000);
  res.cookies.set({ ...cookie, value: sessionCookie });
  return res;
}

export async function DELETE(req: Request) {
  if (!isSameOriginRequest(req)) {
    return NextResponse.json({ error: "Invalid request" }, { status: 403 });
  }
  const res = NextResponse.json({ ok: true });
  applyClearedSessionCookies(res);
  return res;
}
