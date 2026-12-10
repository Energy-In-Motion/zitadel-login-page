import { Code, ConnectError, create } from "@zitadel/client";
import { UserSchema, UserState } from "@zitadel/proto/zitadel/user/v2/user_pb";
import { AuthenticationMethodType } from "@zitadel/proto/zitadel/user/v2/user_service_pb";
import { beforeEach, describe, expect, test, vi } from "vitest";
import { registerUser } from "./register";

vi.mock("next/headers", () => ({
  headers: vi.fn(async () => ({})),
  cookies: vi.fn(async () => ({ set: vi.fn() })),
}));

vi.mock("next-intl/server", () => ({
  getTranslations: vi.fn(async () => (key: string) => key),
}));

vi.mock("../service-url", () => ({
  getServiceConfig: vi.fn(() => ({ serviceConfig: { baseUrl: "https://zitadel.example.com" } })),
}));

vi.mock("../registration-gate", () => ({
  registrationAllowedForRequest: vi.fn(async () => true),
}));

vi.mock("../fingerprint", () => ({
  getOrSetFingerprintId: vi.fn(async () => "agent-1"),
}));

vi.mock("../verify-helper", () => ({
  checkEmailVerification: vi.fn(async () => ({ redirect: "/verify?send=true" })),
  checkMFAFactors: vi.fn(),
}));

vi.mock("../client", () => ({
  completeFlowOrGetUrl: vi.fn(async () => ({ redirect: "/done" })),
}));

vi.mock("@/lib/server/cookie", () => ({
  createSessionAndUpdateCookie: vi.fn(),
  createSessionForIdpAndUpdateCookie: vi.fn(),
}));

vi.mock("@/lib/zitadel", () => ({
  addHumanUser: vi.fn(),
  addIDPLink: vi.fn(),
  countUserAuthorizations: vi.fn(),
  findUserByRegistrationEmail: vi.fn(),
  getDefaultOrg: vi.fn(),
  getLoginSettings: vi.fn(),
  getUserByID: vi.fn(),
  listAuthenticationMethodTypes: vi.fn(),
  listIDPLinks: vi.fn(),
  setUserPassword: vi.fn(),
  updateHuman: vi.fn(),
}));

const EMAIL = "driver@example.com";

function existingUser({ isVerified = false } = {}) {
  return create(UserSchema, {
    userId: "existing-1",
    state: UserState.ACTIVE,
    username: EMAIL,
    type: {
      case: "human",
      value: { email: { email: EMAIL, isVerified }, profile: { givenName: "Old", familyName: "Name" } },
    },
  });
}

const command = {
  email: EMAIL,
  firstName: "New",
  lastName: "Name",
  organization: "org-1",
  requestId: "oidc_req",
};

describe("registerUser — resuming an abandoned registration", () => {
  let z: any;
  let cookie: any;

  beforeEach(async () => {
    vi.clearAllMocks();
    z = vi.mocked(await import("@/lib/zitadel"));
    cookie = vi.mocked(await import("@/lib/server/cookie"));

    z.getLoginSettings.mockResolvedValue({ allowRegister: true, allowLocalAuthentication: true });
    z.addHumanUser.mockRejectedValue(new ConnectError("User already exists (V3-DKcYh)", Code.AlreadyExists));
    z.findUserByRegistrationEmail.mockResolvedValue({ result: [existingUser()] });
    z.listAuthenticationMethodTypes.mockResolvedValue({ authMethodTypes: [] });
    z.listIDPLinks.mockResolvedValue({ result: [] });
    z.countUserAuthorizations.mockResolvedValue(0);
    z.setUserPassword.mockResolvedValue({});
    z.updateHuman.mockResolvedValue({});
    z.getUserByID.mockResolvedValue({ user: existingUser() });
    cookie.createSessionAndUpdateCookie.mockResolvedValue({
      session: {
        id: "s1",
        factors: { user: { id: "existing-1", loginName: EMAIL, organizationId: "org-1" } },
      },
    });
  });

  test("password: sets the password on the existing user and continues to e-mail verification", async () => {
    const result = await registerUser({ ...command, password: "Secret-123" });

    expect(z.setUserPassword).toHaveBeenCalledWith(
      expect.objectContaining({ userId: "existing-1", password: "Secret-123" }),
    );
    expect(z.updateHuman).toHaveBeenCalled();
    expect(cookie.createSessionAndUpdateCookie).toHaveBeenCalledTimes(1);
    const checks = cookie.createSessionAndUpdateCookie.mock.calls[0][0].checks;
    expect(checks.user.search).toEqual({ case: "userId", value: "existing-1" });
    expect(checks.password.password).toBe("Secret-123");
    expect(result).toEqual({ redirect: "/verify?send=true" });
  });

  test("passkey (also after going back from the passkey step): resumes and goes to passkey set-up", async () => {
    const result = await registerUser(command);

    expect(z.setUserPassword).not.toHaveBeenCalled();
    expect(result).toHaveProperty("redirect");
    expect((result as { redirect: string }).redirect).toMatch(/^\/passkey\/set\?/);
  });

  test("verified e-mail: refuses with the clear message", async () => {
    z.findUserByRegistrationEmail.mockResolvedValue({ result: [existingUser({ isVerified: true })] });

    const result = await registerUser({ ...command, password: "Secret-123" });

    expect(result).toEqual({ error: "errors.userAlreadyExists" });
    expect(z.setUserPassword).not.toHaveBeenCalled();
    expect(cookie.createSessionAndUpdateCookie).not.toHaveBeenCalled();
  });

  test("any authentication method set: refuses with the clear message", async () => {
    z.listAuthenticationMethodTypes.mockResolvedValue({ authMethodTypes: [AuthenticationMethodType.PASSKEY] });

    const result = await registerUser({ ...command, password: "Secret-123" });

    expect(result).toEqual({ error: "errors.userAlreadyExists" });
    expect(z.setUserPassword).not.toHaveBeenCalled();
  });

  test("an IdP link: refuses with the clear message", async () => {
    z.listIDPLinks.mockResolvedValue({ result: [{ idpId: "google" }] });

    const result = await registerUser(command);

    expect(result).toEqual({ error: "errors.userAlreadyExists" });
  });

  test("a role grant on the login: refuses with the clear message", async () => {
    z.countUserAuthorizations.mockResolvedValue(2);

    const result = await registerUser({ ...command, password: "Secret-123" });

    expect(result).toEqual({ error: "errors.userAlreadyExists" });
    expect(z.setUserPassword).not.toHaveBeenCalled();
  });

  test("a failed lookup fails closed with the generic message", async () => {
    z.countUserAuthorizations.mockRejectedValue(new Error("ListAuthorizations answered 503"));

    const result = await registerUser({ ...command, password: "Secret-123" });

    expect(result).toEqual({ error: "errors.couldNotCreateUser" });
    expect(z.setUserPassword).not.toHaveBeenCalled();
  });

  test("user not found in the organization: refuses with the clear message", async () => {
    z.findUserByRegistrationEmail.mockResolvedValue({ result: [] });

    const result = await registerUser(command);

    expect(result).toEqual({ error: "errors.userAlreadyExists" });
  });

  test("no organization given: looks in the default organization", async () => {
    z.getDefaultOrg.mockResolvedValue({ id: "default-org" });

    await registerUser({ ...command, organization: "" });

    expect(z.findUserByRegistrationEmail).toHaveBeenCalledWith(
      expect.objectContaining({ email: EMAIL, organizationId: "default-org" }),
    );
  });

  test("other creation errors keep the generic message and do not look anyone up", async () => {
    z.addHumanUser.mockRejectedValue(new ConnectError("boom", Code.Internal));

    const result = await registerUser(command);

    expect(result).toEqual({ error: "errors.couldNotCreateUser" });
    expect(z.findUserByRegistrationEmail).not.toHaveBeenCalled();
  });

  test("a fresh registration does not look anyone up", async () => {
    z.addHumanUser.mockResolvedValue({ userId: "new-1" });

    await registerUser({ ...command, password: "Secret-123" });

    expect(z.findUserByRegistrationEmail).not.toHaveBeenCalled();
    const checks = cookie.createSessionAndUpdateCookie.mock.calls[0][0].checks;
    expect(checks.user.search).toEqual({ case: "userId", value: "new-1" });
  });
});
