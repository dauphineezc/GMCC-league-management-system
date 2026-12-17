import "@testing-library/jest-dom";
import { fireEvent, render, screen } from "@testing-library/react";
import { createLeagueAction } from "@/app/(superadmin)/superadmin/leagues/createLeagueAction";
import CreateLeagueClient from "@/app/(superadmin)/superadmin/leagues/createLeagueClient";
import AdminAssignmentEditor from "@/components/adminAssignmentEditor";

const mockRefresh = jest.fn();
jest.mock("next/navigation", () => ({ useRouter: () => ({ refresh: mockRefresh }) }));
jest.mock("@/app/(superadmin)/superadmin/leagues/createLeagueAction", () => ({
  createLeagueAction: jest.fn(),
}));

const originalFetch = global.fetch;
const blocked = {
  ok: false as const,
  error: "That account hasn't verified its email address yet.",
  verificationEmail: "pat@example.com",
};

function reply(ok: boolean, data: unknown) {
  return { ok, json: async () => data };
}

beforeEach(() => {
  jest.clearAllMocks();
  global.fetch = jest.fn();
});

afterEach(() => {
  global.fetch = originalFetch;
});

it("offers delivery after a blocked assignment and lets the superadmin retry the assignment", async () => {
  jest.mocked(fetch)
    .mockResolvedValueOnce(reply(false, blocked) as Response)
    .mockResolvedValueOnce(reply(true, { status: "sent" }) as Response)
    .mockResolvedValueOnce(reply(true, { ok: true }) as Response);

  render(<AdminAssignmentEditor leagueId="league-a" leagueAdminName={null} />);
  fireEvent.click(screen.getByTitle("Edit admin assignment"));
  const email = screen.getByLabelText("Admin Email:");
  fireEvent.change(email, { target: { value: blocked.verificationEmail } });
  fireEvent.click(screen.getByRole("button", { name: "Assign Admin" }));
  fireEvent.click(await screen.findByRole("button", { name: "Send verification email" }));

  expect(await screen.findByRole("status")).toHaveTextContent("Verification email sent to pat@example.com");
  expect(jest.mocked(fetch).mock.calls.map(([url]) => url)).toEqual([
    "/api/superadmin/leagues/league-a/assign-admin",
    "/api/superadmin/email-verification",
  ]);
  expect(mockRefresh).not.toHaveBeenCalled();
  expect(email).toHaveValue(blocked.verificationEmail);

  fireEvent.click(screen.getByRole("button", { name: "Assign Admin" }));
  await screen.findByTitle("Edit admin assignment");
  expect(mockRefresh).toHaveBeenCalledTimes(1);
});

it("keeps the league form intact while waiting for the new admin to verify", async () => {
  const create = jest.mocked(createLeagueAction);
  create.mockResolvedValueOnce(blocked).mockResolvedValueOnce({
    ok: true, leagueId: "new-league", leagueName: "New League", unassigned: [],
  });
  jest.mocked(fetch).mockResolvedValueOnce(reply(true, { status: "sent" }) as Response);

  render(<CreateLeagueClient divisions={[{ id: "1", slug: "a", sport: "basketball", name: "A" }]} />);
  fireEvent.change(screen.getByLabelText("League name"), { target: { value: "New League" } });
  fireEvent.change(screen.getByLabelText("Admin (email)"), { target: { value: blocked.verificationEmail } });
  fireEvent.click(screen.getByRole("button", { name: "Create League" }));
  fireEvent.click(await screen.findByRole("button", { name: "Send verification email" }));
  expect(await screen.findByRole("status")).toHaveTextContent("Verification email sent");
  expect(screen.getByLabelText("League name")).toHaveValue("New League");
  expect(screen.getByLabelText("Admin (email)")).toHaveValue(blocked.verificationEmail);
  expect(create).toHaveBeenCalledTimes(1);

  fireEvent.click(screen.getByRole("button", { name: "Create League" }));
  await screen.findByRole("heading", { name: /^You successfully created league New League/ });
  expect(create.mock.calls[1][1].get("adminEmail")).toBe(blocked.verificationEmail);
});
