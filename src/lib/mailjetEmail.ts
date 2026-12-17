import "server-only";

function escapeHtml(text: string) {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

export async function sendMailjetEmail({
  to,
  subject,
  text,
  customId,
  actionLink,
  sensitive = false,
}: {
  to: string;
  subject: string;
  text: string;
  customId: string;
  actionLink?: { url: string; label: string };
  sensitive?: boolean;
}): Promise<void> {
  const sender = process.env.MAILJET_SENDER_EMAIL;
  const name = process.env.MAILJET_SENDER_NAME || "Greater Midland Community Center - League Management System";
  const key = process.env.MAILJET_API_KEY;
  const secret = process.env.MAILJET_API_SECRET;
  const base = process.env.MAILJET_BASE_URL?.replace(/\/+$/, "") || "https://api.mailjet.com";

  if (!key || !secret || !sender) {
    throw new Error("Email sending is not configured.");
  }

  const htmlText = escapeHtml(text).replace(/\n/g, "<br/>");
  const htmlLink = actionLink
    ? `<p><a href="${escapeHtml(actionLink.url)}">${escapeHtml(actionLink.label)}</a></p>`
    : "";
  const response = await fetch(`${base}/v3.1/send`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: "Basic " + Buffer.from(`${key}:${secret}`).toString("base64"),
    },
    body: JSON.stringify({
      Messages: [{
        From: { Email: sender, Name: name },
        To: [{ Email: to }],
        Subject: subject,
        TextPart: actionLink ? `${text}\n\n${actionLink.label}:\n${actionLink.url}` : text,
        HTMLPart: `<div style="font-family:'Montserrat','Segoe UI','Helvetica Neue',Arial,Helvetica,sans-serif;line-height:1.5;white-space:pre-wrap"><p>${htmlText}</p>${htmlLink}</div>`,
        CustomID: customId,
        // Verification links are one-time credentials; don't route them through tracking redirects.
        ...(sensitive && { TrackClicks: "disabled", TrackOpens: "disabled" }),
      }],
    }),
    ...(sensitive && { signal: AbortSignal.timeout(10_000) }),
  });

  if (!response.ok) {
    throw new Error(`Mailjet rejected the email (HTTP ${response.status}).`);
  }
  const result = await response.json();
  if (result?.Messages?.[0]?.Status !== "success") {
    throw new Error("Mailjet did not accept the email.");
  }
}
