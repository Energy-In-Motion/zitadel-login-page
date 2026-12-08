import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { registrationAllowedForRequest } from "./registration-gate";
import { getAuthRequest } from "./zitadel";

vi.mock("./zitadel", () => ({
  getAuthRequest: vi.fn(),
}));

const serviceConfig = { baseUrl: "https://api.example.com" } as any;

describe("registrationAllowedForRequest (EIM)", () => {
  const original = process.env.REGISTER_CLIENT_IDS;

  beforeEach(() => {
    vi.mocked(getAuthRequest).mockReset();
    vi.mocked(getAuthRequest).mockResolvedValue({ authRequest: { clientId: "portal-client" } } as any);
  });

  afterEach(() => {
    if (original === undefined) {
      delete process.env.REGISTER_CLIENT_IDS;
    } else {
      process.env.REGISTER_CLIENT_IDS = original;
    }
  });

  test("allows a sign-in started by a listed app", async () => {
    process.env.REGISTER_CLIENT_IDS = "other, portal-client";
    expect(await registrationAllowedForRequest({ serviceConfig, requestId: "oidc_abc" })).toBe(true);
    expect(getAuthRequest).toHaveBeenCalledWith({ serviceConfig, authRequestId: "abc" });
  });

  test("refuses a sign-in started by any other app", async () => {
    process.env.REGISTER_CLIENT_IDS = "someone-else";
    expect(await registrationAllowedForRequest({ serviceConfig, requestId: "oidc_abc" })).toBe(false);
  });

  test("refuses when nothing is listed", async () => {
    delete process.env.REGISTER_CLIENT_IDS;
    expect(await registrationAllowedForRequest({ serviceConfig, requestId: "oidc_abc" })).toBe(false);
    expect(getAuthRequest).not.toHaveBeenCalled();
  });

  test("refuses without a sign-in request, or with a SAML one", async () => {
    process.env.REGISTER_CLIENT_IDS = "portal-client";
    expect(await registrationAllowedForRequest({ serviceConfig })).toBe(false);
    expect(await registrationAllowedForRequest({ serviceConfig, requestId: "saml_abc" })).toBe(false);
  });

  test("refuses when the sign-in request cannot be read", async () => {
    process.env.REGISTER_CLIENT_IDS = "portal-client";
    vi.mocked(getAuthRequest).mockRejectedValue(new Error("not found"));
    expect(await registrationAllowedForRequest({ serviceConfig, requestId: "oidc_abc" })).toBe(false);
  });

  test('"*" allows every app', async () => {
    process.env.REGISTER_CLIENT_IDS = "*";
    expect(await registrationAllowedForRequest({ serviceConfig, requestId: "saml_abc" })).toBe(true);
  });
});
