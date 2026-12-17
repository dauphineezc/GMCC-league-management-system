import "@testing-library/jest-dom";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import {
  createUserWithEmailAndPassword,
  getAdditionalUserInfo,
  sendEmailVerification,
  signInWithPopup,
  type User,
} from "firebase/auth";
import { auth } from "@/lib/firebaseClient";
import CreateAccountPage from "./page";

const mockReplace = jest.fn();
jest.mock("next/navigation", () => ({
  useRouter: () => ({ replace: mockReplace }),
  useSearchParams: () => new URLSearchParams("next=%2Fjoin%3Fcode%3D1234"),
}));
jest.mock("@/lib/firebaseClient", () => ({ auth: { currentUser: null }, googleProvider: {} }));
jest.mock("@/lib/embedAuth", () => ({
  finalizeClientSession: jest.fn().mockResolvedValue(undefined),
  isEmbedded: () => false,
}));
jest.mock("firebase/auth", () => ({
  createUserWithEmailAndPassword: jest.fn(),
  getAdditionalUserInfo: jest.fn(),
  sendEmailVerification: jest.fn(),
  signInWithPopup: jest.fn(),
}));

const user = { uid: "u1", email: "pat@example.com", emailVerified: false, reload: jest.fn() };
const createUser = jest.mocked(createUserWithEmailAndPassword);
const sendVerification = jest.mocked(sendEmailVerification);
const originalFetch = global.fetch;

beforeEach(() => {
  jest.clearAllMocks();
  Object.assign(auth, { currentUser: user });
  createUser.mockResolvedValue({ user: user as unknown as User, providerId: null, operationType: "signIn" });
  sendVerification.mockResolvedValue(undefined);
  global.fetch = jest.fn().mockResolvedValue({ ok: true });
});

afterEach(() => {
  global.fetch = originalFetch;
});

function fillProfile() {
  render(<CreateAccountPage />);
  fireEvent.change(screen.getByLabelText("First name"), { target: { value: "Pat" } });
  fireEvent.change(screen.getByLabelText("Last name"), { target: { value: "Player" } });
}

function createAccount() {
  fillProfile();
  fireEvent.change(screen.getByLabelText("Email"), { target: { value: user.email } });
  fireEvent.change(screen.getByLabelText("Password"), { target: { value: "example-password" } });
  fireEvent.click(screen.getByRole("button", { name: "Create account" }));
}

it("sends a verification email at signup and preserves the original destination", async () => {
  createAccount();
  expect(await screen.findByRole("status")).toHaveTextContent("Check your inbox at pat@example.com");
  expect(sendVerification).toHaveBeenCalledTimes(1);
  expect(sendVerification).toHaveBeenCalledWith(user);
  expect(mockReplace).not.toHaveBeenCalled();

  fireEvent.click(screen.getByRole("button", { name: "Continue to the app" }));
  expect(mockReplace).toHaveBeenCalledWith("/join?code=1234");
});

it("shows a sending failure and can resend without creating another account", async () => {
  sendVerification.mockRejectedValueOnce(new Error("delivery unavailable"));
  createAccount();
  expect(await screen.findByRole("alert")).toHaveTextContent("We couldn’t send your verification email");
  expect(screen.getByRole("button", { name: "Continue to the app" })).toBeEnabled();

  fireEvent.click(screen.getByRole("button", { name: "Resend verification email" }));
  expect(await screen.findByRole("status")).toHaveTextContent("Check your inbox at pat@example.com");
  expect(createUser).toHaveBeenCalledTimes(1);
  expect(sendVerification).toHaveBeenCalledTimes(2);
});

it("doesn't request another verification when the sign-up provider has verified the email", async () => {
  const verifiedUser = { ...user, emailVerified: true } as unknown as User;
  jest.mocked(signInWithPopup).mockResolvedValue({
    user: verifiedUser, providerId: "google.com", operationType: "signIn",
  });
  jest.mocked(getAdditionalUserInfo).mockReturnValue({ isNewUser: true, providerId: "google.com", profile: null });

  fillProfile();
  fireEvent.click(screen.getByRole("button", { name: "Sign in with Google" }));
  await waitFor(() => expect(mockReplace).toHaveBeenCalledWith("/join?code=1234"));
  expect(sendVerification).not.toHaveBeenCalled();
});
