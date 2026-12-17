// /src/app/create-account/page.tsx
"use client";

import { useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense } from "react";
import { createPortal } from "react-dom";
import { auth, googleProvider, appleProvider, microsoftProvider } from "@/lib/firebaseClient";
import {
  createUserWithEmailAndPassword,
  sendEmailVerification,
  signInWithPopup,
  getAdditionalUserInfo,
  type AuthProvider,
  type User,
} from "firebase/auth";
import { finalizeClientSession, isEmbedded, openAppInNewTab } from "@/lib/embedAuth";
import { parseDob, parseEmail, parsePersonName, parsePhone } from "@/lib/profileValidation";
import { safeNextPath } from "@/lib/safeNextPath";

type Gender = "FEMALE" | "MALE" | "NONBINARY" | "PREFER_NOT_TO_SAY" | "OTHER";
type VerificationNotice =
  | { uid: string; email: string; status: "sent" | "verified" }
  | { uid: string; email: string; status: "failed"; error: string };

function verificationError(error: unknown) {
  return (error as { code?: string } | null)?.code === "auth/too-many-requests"
    ? "Too many verification requests. Please wait a bit before trying again."
    : "We couldn’t send your verification email. You can try again below.";
}

async function requestVerification(user: User): Promise<VerificationNotice | null> {
  if (!user.email || user.emailVerified) return null;

  const account = { uid: user.uid, email: user.email };
  try {
    await sendEmailVerification(user);
    return { ...account, status: "sent" };
  } catch (error) {
    return { ...account, status: "failed", error: verificationError(error) };
  }
}

          {/* UNCOMMENT FOR SMS ACCEPTANCE */}

// const SMS_TERMS_TITLE = "Greater Midland SMS Terms and Conditions";

// /** Placeholder policy copy — replace with final legal text soon. */
// const SMS_TERMS_PLACEHOLDER = `PLACEHOLDER — Greater Midland Community Center SMS Terms and Conditions

// This is temporary placeholder text for Greater Midland's SMS terms and conditions. The final policy will be updated here soon.

// By providing a phone number and accepting these terms, you consent to receive SMS messages related to league schedules, team updates, announcements, and account notifications from Greater Midland Community Center.

// Message and data rates may apply. Message frequency varies. You may opt out at any time by following the instructions included in SMS communications.

// For questions about this policy, contact Greater Midland Community Center.`;

function todayYmd(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function escapePdfText(value: string): string {
  return value.replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)");
}

function wrapPdfLine(line: string, maxChars: number): string[] {
  if (!line) return [""];
  const words = line.split(/\s+/);
  const rows: string[] = [];
  let current = "";
  for (const word of words) {
    const next = current ? `${current} ${word}` : word;
    if (next.length > maxChars && current) {
      rows.push(current);
      current = word;
    } else {
      current = next;
    }
  }
  if (current) rows.push(current);
  return rows;
}

          {/* UNCOMMENT FOR SMS ACCEPTANCE */}
// /** Minimal client-side PDF for the placeholder policy (no PDF library). */
// function downloadSmsTermsPdf() {
//   const lines = [
//     SMS_TERMS_TITLE,
//     "",
//     ...SMS_TERMS_PLACEHOLDER.split(/\r?\n/).flatMap((line) => wrapPdfLine(line, 90)),
//   ];

//   const contentLines = ["BT", "/F1 11 Tf", "14 TL", "50 770 Td"];
//   for (const line of lines) {
//     contentLines.push(`(${escapePdfText(line)}) Tj`, "T*");
//   }
//   contentLines.push("ET");
//   const stream = contentLines.join("\n");

//   const objects = [
//     "1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n",
//     "2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n",
//     "3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>\nendobj\n",
//     `4 0 obj\n<< /Length ${stream.length} >>\nstream\n${stream}\nendstream\nendobj\n`,
//     "5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n",
//   ];

//   let pdf = "%PDF-1.4\n";
//   const offsets = [0];
//   for (const obj of objects) {
//     offsets.push(pdf.length);
//     pdf += obj;
//   }
//   const xrefStart = pdf.length;
//   pdf += `xref\n0 ${objects.length + 1}\n`;
//   pdf += "0000000000 65535 f \n";
//   for (let i = 1; i < offsets.length; i++) {
//     pdf += `${String(offsets[i]).padStart(10, "0")} 00000 n \n`;
//   }
//   pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefStart}\n%%EOF`;

//   const blob = new Blob([pdf], { type: "application/pdf" });
//   const url = URL.createObjectURL(blob);
//   const a = document.createElement("a");
//   a.href = url;
//   a.download = "greater-midland-sms-terms.pdf";
//   document.body.appendChild(a);
//   a.click();
//   a.remove();
//   URL.revokeObjectURL(url);
// }

function CreateAccountContent() {
  const [firstName, setFirst] = useState("");
  const [lastName, setLast] = useState("");
  const [gender, setGender] = useState<Gender>("PREFER_NOT_TO_SAY");
  const [dob, setDob] = useState(""); // yyyy-mm-dd
  const [phone, setPhone] = useState("");
  const [smsAccepted, setSmsAccepted] = useState(false);
  const [smsTermsOpen, setSmsTermsOpen] = useState(false);
  const [email, setEmail] = useState("");
  const [pw, setPw] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [embedded, setEmbedded] = useState(false);
  const [verification, setVerification] = useState<VerificationNotice | null>(null);
  const [sendingVerification, setSendingVerification] = useState(false);

  const router = useRouter();
  const params = useSearchParams();
  const prefillEmail = params.get("email");
  const next = params.get("next");
  useEffect(() => { if (prefillEmail) setEmail(prefillEmail); }, [prefillEmail]);
  useEffect(() => { setEmbedded(isEmbedded()); }, []);

  useEffect(() => {
    if (!smsTermsOpen) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setSmsTermsOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = prev;
      window.removeEventListener("keydown", onKey);
    };
  }, [smsTermsOpen]);

  function withNext(path: string) {
    const dest = safeNextPath(next);
    if (!dest) return path;
    const sep = path.includes("?") ? "&" : "?";
    return `${path}${sep}next=${encodeURIComponent(dest)}`;
  }

  /** Shared profile fields for email and OAuth signup. */
  function validateProfile(): string | null {
    const first = parsePersonName(firstName, "First name");
    if (!first.ok) return first.error;
    const last = parsePersonName(lastName, "Last name");
    if (!last.ok) return last.error;
    const dobParsed = parseDob(dob);
    if (!dobParsed.ok) return dobParsed.error;
    const phoneParsed = parsePhone(phone);
    if (!phoneParsed.ok) return phoneParsed.error;
    if (phoneParsed.value && !smsAccepted) {
      return "Please accept Greater Midland's SMS terms and conditions to provide a phone number.";
    }
    return null;
  }

  /** Extra checks only needed for email/password signup. */
  function validateEmailSignup(): string | null {
    const profileErr = validateProfile();
    if (profileErr) return profileErr;
    const emailParsed = parseEmail(email);
    if (!emailParsed.ok) return emailParsed.error;
    if (!pw) return "Please enter a password.";
    if (pw.length < 6) return "Password must be at least 6 characters.";
    return null;
  }

  function buildProfilePayload() {
    const first = parsePersonName(firstName, "First name");
    const last = parsePersonName(lastName, "Last name");
    const dobParsed = parseDob(dob);
    const phoneParsed = parsePhone(phone);
    return {
      firstName: first.ok ? first.value : firstName.trim(),
      lastName: last.ok ? last.value : lastName.trim(),
      gender,
      ...(dobParsed.ok && dobParsed.value ? { dob: dobParsed.value } : {}),
      ...(phoneParsed.ok && phoneParsed.value ? { phone: phoneParsed.value } : {}),
    };
  }

  async function postProfile() {
    const r = await fetch("/api/users/profile", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify(buildProfilePayload()),
    });
    if (!r.ok) {
      const data = await r.json().catch(() => null);
      throw new Error(data?.error || "Failed to save profile");
    }
  }

  function continueToApp() {
    router.replace(safeNextPath(next) ?? "/player");
  }

  async function complete(user: User) {
    const notice = await requestVerification(user);
    await finalizeClientSession();
    await postProfile();
    if (notice) setVerification(notice);
    else continueToApp();
  }

  async function resendVerification(notice: VerificationNotice) {
    const user = auth.currentUser;
    if (!user || user.uid !== notice.uid) {
      setVerification({ ...notice, status: "failed", error: "Sign in again to request another verification email." });
      return;
    }

    setSendingVerification(true);
    try {
      await user.reload();
      if (user.emailVerified) {
        setVerification({ ...notice, status: "verified" });
      } else {
        const updated = await requestVerification(user);
        setVerification(updated ?? { ...notice, status: "failed", error: "Your account no longer has an email address." });
      }
    } catch (error) {
      setVerification({ ...notice, status: "failed", error: verificationError(error) });
    } finally {
      setSendingVerification(false);
    }
  }

  async function createWithEmail() {
    const v = validateEmailSignup();
    if (v) { setErr(v); return; }
    const emailParsed = parseEmail(email);
    if (!emailParsed.ok) { setErr(emailParsed.error); return; }

    setErr(null); setBusy(true);
    try {
      const cred = await createUserWithEmailAndPassword(auth, emailParsed.value, pw);
      await complete(cred.user);
    } catch (e: any) {
      setErr(e?.message ?? "Account creation failed");
    } finally {
      setBusy(false);
    }
  }

  async function createWithProvider(provider: AuthProvider) {
    const v = validateProfile();
    if (v) { setErr(v); return; }
    setErr(null); setBusy(true);
    try {
      const cred = await signInWithPopup(auth, provider);
      const info = getAdditionalUserInfo(cred);
      if (!info?.isNewUser) {
        await auth.signOut();
        setErr("This sign-in already exists. Please sign in instead.");
        return;
      }
      await complete(cred.user);
    } catch (e: any) {
      setErr(e?.message ?? "Account creation failed");
    } finally {
      setBusy(false);
    }
  }

  if (embedded) {
    const createPath = withNext(
      prefillEmail
        ? `/create-account?email=${encodeURIComponent(prefillEmail)}`
        : "/create-account"
    );

    return (
      <main style={{ display: "grid", gap: 10 }}>
        <section
          className="auth-card w-full"
          style={{
            justifySelf: "center",
            justifyItems: "center",
            minHeight: "320px",
            padding: "32px",
            maxWidth: "640px",
            width: "100%",
            textAlign: "center",
          }}
        >
          <h2 className="content-title" style={{ marginBottom: 16 }}>
            Create your account
          </h2>
          <p style={{ margin: "0 0 24px", lineHeight: 1.5, color: "var(--muted)" }}>
            Account creation opens the full app in a new tab so you can sign up without browser
            restrictions.
          </p>
          <button
            type="button"
            className="brand-btn auth-primary"
            onClick={() => openAppInNewTab(createPath)}
          >
            Open account creation
          </button>
        </section>
      </main>
    );
  }

  if (verification) {
    return (
      <main>
        <section className="auth-card w-full" style={{ maxWidth: 640, margin: "0 auto", padding: 32 }}>
          <h2 className="content-title">Account created</h2>
          {verification.status === "failed" ? (
            <p role="alert" className="mt-4 text-red-700">{verification.error}</p>
          ) : (
            <p role="status" className="mt-4">
              {verification.status === "sent"
                ? `Check your inbox at ${verification.email} for a verification link. If you don’t see it, check your spam folder.`
                : "Your email address is verified."}
            </p>
          )}
          {verification.status !== "verified" && (
            <p className="mt-4">You can continue now. You’ll need to verify your email before you can be assigned a league admin role.</p>
          )}
          <div className="mt-6 flex flex-wrap gap-3">
            <button type="button" className="brand-btn auth-primary" onClick={continueToApp}>Continue to the app</button>
            {verification.status !== "verified" && (
              <button
                type="button"
                className="btn btn--outline"
                disabled={sendingVerification}
                onClick={() => void resendVerification(verification)}
              >
                {sendingVerification ? "Sending…" : "Resend verification email"}
              </button>
            )}
          </div>
        </section>
      </main>
    );
  }

  return (
    <main style={{ display: "grid", gap: 12 }}>
      <section className="auth-card w-full" style={{ justifySelf: "center", justifyItems: "center", minHeight: "500px", padding: "32px", maxWidth: "640px", width: "100%" }}>
        <h2 className="content-title" style={{ marginBottom: 30 }}>Create your account</h2>

        <div className="auth-fields">
          <label className="auth-label" htmlFor="signup-first-name">First name</label>
          <input
            id="signup-first-name"
            className="auth-input"
            value={firstName}
            onChange={e => setFirst(e.target.value)}
            required
            maxLength={40}
            autoComplete="given-name"
          />
          <label className="auth-label" htmlFor="signup-last-name">Last name</label>
          <input
            id="signup-last-name"
            className="auth-input"
            value={lastName}
            onChange={e => setLast(e.target.value)}
            required
            maxLength={40}
            autoComplete="family-name"
          />
          <label className="auth-label">Gender</label>
          <select className="auth-input" value={gender} onChange={e => setGender(e.target.value as Gender)}>
            <option value="PREFER_NOT_TO_SAY">Prefer not to say</option>
            <option value="FEMALE">Female</option>
            <option value="MALE">Male</option>
            <option value="NONBINARY">Non-binary</option>
            <option value="OTHER">Other</option>
          </select>
          <label className="auth-label">Date of birth <span style={{ fontWeight: 400, color: "var(--muted)", fontSize: "10px" }}>(optional)</span></label>
          <input
            className="auth-input"
            type="date"
            value={dob}
            onChange={e => setDob(e.target.value)}
            min="1900-01-01"
            max={todayYmd()}
          />
          <label className="auth-label">Phone number <span style={{ fontWeight: 400, color: "var(--muted)", fontSize: "10px" }}>(optional)</span></label>
          <input
            className="auth-input"
            type="tel"
            value={phone}
            onChange={e => setPhone(e.target.value)}
            placeholder="e.g. (555) 123-4567"
            autoComplete="tel"
            maxLength={30}
          />
          {/* UNCOMMENT FOR SMS ACCEPTANCE */}
          {/* <div className="auth-sms-consent">
            <input
              id="sms-terms"
              type="checkbox"
              checked={smsAccepted}
              onChange={(e) => setSmsAccepted(e.target.checked)}
              aria-required={Boolean(phone.trim())}
            />
            <span>
              <label htmlFor="sms-terms">I accept Greater Midland&apos;s </label>
              <button type="button" onClick={() => setSmsTermsOpen(true)}>
                SMS terms and conditions
              </button>
              <label htmlFor="sms-terms">*</label>
            </span>
          </div> */}
        </div>


        {/* UNCOMMENT FOR SMS ACCEPTANCE */}
        {/* {smsTermsOpen &&
          createPortal(
            <div
              className="popup-backdrop"
              role="dialog"
              aria-modal="true"
              aria-labelledby="sms-terms-title"
              onClick={() => setSmsTermsOpen(false)}
            >
              <div className="sms-terms-popup" onClick={(e) => e.stopPropagation()}>
                <div className="sms-terms-popup__header">
                  <h3 id="sms-terms-title" className="sms-terms-popup__title">
                    {SMS_TERMS_TITLE}
                  </h3>
                  <button
                    type="button"
                    className="player-popup__close"
                    onClick={() => setSmsTermsOpen(false)}
                    aria-label="Close"
                    title="Close"
                  >
                    ×
                  </button>
                </div>
                <div className="sms-terms-popup__body">{SMS_TERMS_PLACEHOLDER}</div>
                <div className="sms-terms-popup__footer">
                  <button type="button" className="brand-btn" onClick={downloadSmsTermsPdf}>
                    Download as PDF
                  </button>
                </div>
              </div>
            </div>,
            document.body
          )} */}

        <hr className="my-6" />

        <div style={{ width: "100%" }}>
          <h3 className="text-sm text-slate-600" style={{ fontSize: "20px", fontWeight: 600, marginBottom: "15px" }}>Create with email</h3>
          <div className="auth-fields">
            <label className="auth-label" htmlFor="signup-email">Email</label>
            <input
              id="signup-email"
              className="auth-input"
              value={email}
              onChange={e => setEmail(e.target.value)}
              type="email"
              inputMode="email"
              autoComplete="email"
              required
              maxLength={254}
            />
            <label className="auth-label" htmlFor="signup-password">Password</label>
            <input
              id="signup-password"
              className="auth-input"
              value={pw}
              onChange={e => setPw(e.target.value)}
              type="password"
              autoComplete="new-password"
              required
              minLength={6}
            />
          </div>
          <button className="brand-btn auth-primary" disabled={busy} onClick={() => void createWithEmail()} style={{ marginTop: "20px", marginBottom: "30px" }}>
            {busy ? "Creating…" : "Create account"}
          </button>
        </div>

        {/* <div className="mt-6 mb-4">
          <p className="text-center text-slate-600" style={{ marginTop: "50px", marginBottom: "15px" }}>or continue with</p>
        </div> */}

        <div style={{ display: "flex", justifyContent: "center" }}>
          <button
            type="button"
            disabled={busy}
            onClick={() => void createWithProvider(googleProvider)}
            aria-label="Sign in with Google"
            onMouseEnter={(e) => {
              if (busy) return;
              e.currentTarget.style.transform = "translateY(-1px)";
              e.currentTarget.style.filter = "brightness(1.05)";
            }}
            onMouseLeave={(e) => {
              e.currentTarget.style.transform = "translateY(0)";
              e.currentTarget.style.filter = "none";
            }}
            style={{
              display: "inline-flex",
              alignItems: "center",
              justifyContent: "center",
              gap: 12,
              height: 44,
              width: "100%",
              maxWidth: 280,
              padding: "0 16px",
              border: "1px solid rgb(205, 208, 214)",
              borderRadius: 6,
              background: "#fff",
              color: "var(--navy)",
              fontWeight: 500,
              boxShadow: "0 1px 1px rgba(0,0,0,.05)",
              cursor: "pointer",
              // transition: "transform 150ms ease-out, filter 150ms ease-out"
            }}
          >
            <svg
              viewBox="0 0 24 24"
              width="20"
              height="20"
              aria-hidden="true"
              focusable="false"
              style={{ display: "block", flexShrink: 0 }}
            >
              <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"/>
              <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"/>
              <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"/>
              <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"/>
            </svg>
            <span style={{ whiteSpace: "nowrap" }}>Sign up with Google</span>
          </button>
        </div>

        {/* <div className="oauth-buttons-container" style={{ display: 'flex', flexDirection: 'row', gap: '12px', justifyContent: 'center' }}>
          <button type="button" className="oauth-btn" disabled={busy} onClick={() => void createWithProvider(googleProvider)} aria-label="Google">
            <span className="oauth-icon" aria-hidden="true">
              <svg viewBox="0 0 24 24" width="24" height="24">
                <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"/>
                <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"/>
                <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"/>
                <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"/>
              </svg>
            </span>
          </button>
          <button type="button" className="oauth-btn" disabled={busy} onClick={() => void createWithProvider(microsoftProvider)} aria-label="Microsoft">
            <span className="oauth-icon" aria-hidden="true">
              <svg viewBox="0 0 24 24" width="24" height="24">
                <path fill="#F25022" d="M1 1h10v10H1z"/>
                <path fill="#00A4EF" d="M13 1h10v10H13z"/>
                <path fill="#7FBA00" d="M1 13h10v10H1z"/>
                <path fill="#FFB900" d="M13 13h10v10H13z"/>
              </svg>
            </span>
          </button>
          <button type="button" className="oauth-btn" disabled={busy} onClick={() => void createWithProvider(appleProvider)} aria-label="Apple">
            <span className="oauth-icon" aria-hidden="true">
              <svg viewBox="0 0 24 24" width="24" height="24">
                <path fill="#000000" d="M18.71 19.5c-.83 1.24-1.71 2.45-3.05 2.47-1.34.03-1.77-.79-3.29-.79-1.53 0-2 .77-3.27.82-1.31.05-2.3-1.32-3.14-2.53C4.25 17 2.94 12.45 4.7 9.39c.87-1.52 2.43-2.48 4.12-2.51 1.28-.02 2.5.87 3.29.87.78 0 2.26-1.07 3.81-.91.65.03 2.47.26 3.64 1.98-.09.06-2.17 1.28-2.15 3.81.03 3.02 2.65 4.03 2.68 4.04-.03.07-.42 1.44-1.38 2.83M13 3.5c.73-.83 1.94-1.46 2.94-1.5.13 1.17-.34 2.35-1.04 3.19-.69.85-1.83 1.51-2.95 1.42-.15-1.15.41-2.35 1.05-3.11z"/>
              </svg>
            </span>
          </button>
        </div> */}

        {err && <p role="alert" className="mt-4 text-sm text-red-600">{err}</p>}

        <p className="mt-6 text-center text-sm text-slate-600" style={{ marginTop: "50px" }}>
          Already have an account?{" "}
          <a href={withNext("/login")} className="text-blue-700 hover:underline">Sign in</a>
        </p>
      </section>
    </main>
  );
}

export default function CreateAccountPage() {
  return (
    <Suspense fallback={null}>
      <CreateAccountContent />
    </Suspense>
  );
}