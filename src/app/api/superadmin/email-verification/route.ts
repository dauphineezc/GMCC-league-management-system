import { assertSuperAdmin, isAuthFailure } from "@/lib/authGuards";
import { adminAuth } from "@/lib/firebaseAdmin";
import { sendMailjetEmail } from "@/lib/mailjetEmail";
import { parseEmail } from "@/lib/profileValidation";

export async function POST(request: Request) {
  const auth = await assertSuperAdmin();
  if (isAuthFailure(auth)) return auth.response;

  // Require a JSON request so a cross-site form cannot trigger mail with an embedded session cookie.
  const contentType = request.headers.get("content-type")?.split(";")[0].trim().toLowerCase();
  if (contentType !== "application/json") {
    return Response.json({ error: "Expected a JSON request." }, { status: 415 });
  }

  const body = await request.json().catch(() => null);
  const email = parseEmail(typeof body?.email === "string" ? body.email : null);
  if (!email.ok) {
    return Response.json({ error: "Enter a valid account email address." }, { status: 400 });
  }

  try {
    const user = await adminAuth.getUserByEmail(email.value);
    if (!user.email || user.disabled) {
      return Response.json({ error: "This account cannot receive a verification email." }, { status: 409 });
    }
    if (user.emailVerified) {
      return Response.json({ status: "already-verified" });
    }

    const link = await adminAuth.generateEmailVerificationLink(user.email);
    await sendMailjetEmail({
      to: user.email,
      subject: "Verify your GMCC Leagues email address",
      text: "Confirm the email address for your Greater Midland Community Center Leagues account:\n\n" +
        "Only use this link if you created the account. If you did not create an account, ignore this email.",
      actionLink: { url: link, label: "Verify email address" },
      customId: "verify-email",
      sensitive: true,
    });

    return Response.json({ status: "sent" });
  } catch (error) {
    if ((error as { code?: string } | null)?.code === "auth/user-not-found") {
      return Response.json({ error: "No account found for that email address." }, { status: 404 });
    }
    // Neither Firebase action links nor provider responses should be exposed or logged.
    console.error("Could not send superadmin-requested verification email.");
    return Response.json({ error: "Couldn’t send the verification email. Please try again." }, { status: 502 });
  }
}
