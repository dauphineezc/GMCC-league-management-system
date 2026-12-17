/** @jest-environment node */

import { POST } from "@/app/api/superadmin/email-verification/route";
import { assertSuperAdmin } from "@/lib/authGuards";
import { adminAuth } from "@/lib/firebaseAdmin";

jest.mock("@/lib/authGuards", () => ({
  assertSuperAdmin: jest.fn(),
  isAuthFailure: (result: { ok: boolean }) => !result.ok,
}));
jest.mock("@/lib/firebaseAdmin", () => ({
  adminAuth: { getUserByEmail: jest.fn(), generateEmailVerificationLink: jest.fn() },
}));

const lookup = jest.mocked(adminAuth.getUserByEmail);
const generateLink = jest.mocked(adminAuth.generateEmailVerificationLink);
function user(overrides: { disabled?: boolean; emailVerified?: boolean } = {}) {
  return { uid: "u1", email: "Player@example.com", ...overrides } as Awaited<ReturnType<typeof lookup>>;
}
const firebaseUser = user();
const verificationLink = "https://app.firebaseapp.com/__/auth/action?mode=verifyEmail&oobCode=private";

function request(body: unknown = { email: " Player@example.com " }) {
  return new Request("http://localhost/api/superadmin/email-verification", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

beforeEach(() => {
  jest.clearAllMocks();
  (assertSuperAdmin as jest.Mock).mockResolvedValue({ ok: true, user: { superadmin: true } });
  lookup.mockResolvedValue(firebaseUser);
  generateLink.mockResolvedValue(verificationLink);
  jest.replaceProperty(process, "env", {
    ...process.env,
    MAILJET_API_KEY: "test-key",
    MAILJET_API_SECRET: "test-secret",
    MAILJET_SENDER_EMAIL: "leagues@example.com",
    MAILJET_BASE_URL: "https://api.mailjet.com",
  });
  jest.spyOn(global, "fetch").mockResolvedValue(Response.json({ Messages: [{ Status: "success" }] }));
});

afterEach(() => jest.restoreAllMocks());

it.each([401, 403])("rejects unauthorized callers (%i) before looking up the user", async (status) => {
  (assertSuperAdmin as jest.Mock).mockResolvedValue({ ok: false, response: new Response(null, { status }) });
  expect((await POST(request())).status).toBe(status);
  expect(lookup).not.toHaveBeenCalled();
  expect(fetch).not.toHaveBeenCalled();
});

it("sends a Firebase verification link only to the account email", async () => {
  const response = await POST(request({ email: " Player@example.com ", to: "other@example.com" }));
  expect(await response.json()).toEqual({ status: "sent" });
  expect(lookup).toHaveBeenCalledWith("player@example.com");
  expect(generateLink).toHaveBeenCalledWith(firebaseUser.email);
  const [url, options] = jest.mocked(fetch).mock.calls[0];
  expect(url).toBe("https://api.mailjet.com/v3.1/send");
  expect(JSON.parse(options?.body as string).Messages).toEqual([
    expect.objectContaining({
      To: [{ Email: firebaseUser.email }],
      TextPart: expect.stringContaining(verificationLink),
      HTMLPart: expect.stringContaining(`href="${verificationLink.replace("&", "&amp;")}"`),
      TrackClicks: "disabled",
    }),
  ]);
});

it("rejects requests without a JSON content type", async () => {
  const response = await POST(new Request("http://localhost/api/superadmin/email-verification", {
    method: "POST",
    body: "not JSON",
  }));
  expect(response.status).toBe(415);
  expect(lookup).not.toHaveBeenCalled();
});

it("doesn't send a second link when the email is already verified", async () => {
  lookup.mockResolvedValue(user({ emailVerified: true }));
  const response = await POST(request());
  expect(await response.json()).toEqual({ status: "already-verified" });
  expect(generateLink).not.toHaveBeenCalled();
  expect(fetch).not.toHaveBeenCalled();
});

it("doesn't send a link to a disabled or missing account", async () => {
  lookup.mockResolvedValueOnce(user({ disabled: true }));
  lookup.mockRejectedValueOnce({ code: "auth/user-not-found" });
  expect((await POST(request())).status).toBe(409);
  expect((await POST(request())).status).toBe(404);
  expect(generateLink).not.toHaveBeenCalled();
  expect(fetch).not.toHaveBeenCalled();
});

it("reports a delivery rejection without exposing the verification link", async () => {
  jest.spyOn(console, "error").mockImplementation(() => {});
  jest.mocked(fetch).mockResolvedValue(Response.json({
    Messages: [{ Status: "error", detail: verificationLink }],
  }));
  const response = await POST(request());
  expect(response.status).toBe(502);
  expect(await response.text()).not.toContain("oobCode");
  expect(console.error).toHaveBeenCalledWith("Could not send superadmin-requested verification email.");
});
