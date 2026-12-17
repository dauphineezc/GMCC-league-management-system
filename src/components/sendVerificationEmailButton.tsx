"use client";

import { useState } from "react";

export default function SendVerificationEmailButton({ email, disabled }: { email: string; disabled?: boolean }) {
  const [sending, setSending] = useState(false);
  const [status, setStatus] = useState<"sent" | "already-verified" | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function send() {
    setSending(true);
    setError(null);
    try {
      const response = await fetch("/api/superadmin/email-verification", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email }),
      });
      const result = await response.json();
      if (response.ok && (result.status === "sent" || result.status === "already-verified")) {
        setStatus(result.status);
      } else {
        setError(result.error || "Couldn’t send the verification email. Please try again.");
      }
    } catch {
      setError("Couldn’t send the verification email. Please try again.");
    } finally {
      setSending(false);
    }
  }

  return (
    <div className="mt-2">
      {status ? (
        <p role="status" className="text-green-700">
          {status === "sent"
            ? `Verification email sent to ${email}. Try again after they verify it.`
            : `${email} is already verified. You can try again now.`}
        </p>
      ) : (
        <button type="button" className="btn btn--outline btn--sm" disabled={disabled || sending} onClick={() => void send()}>
          {sending ? "Sending…" : "Send verification email"}
        </button>
      )}
      {error && <p role="alert" className="mt-2 text-red-700">{error}</p>}
    </div>
  );
}
