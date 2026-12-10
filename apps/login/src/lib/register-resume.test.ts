import { create } from "@zitadel/client";
import { User, UserSchema, UserState } from "@zitadel/proto/zitadel/user/v2/user_pb";
import { AuthenticationMethodType } from "@zitadel/proto/zitadel/user/v2/user_service_pb";
import { describe, expect, test } from "vitest";
import { decideRegistrationResume } from "./register-resume";

function human({
  email = "driver@example.com",
  isVerified = false,
  state = UserState.ACTIVE,
}: { email?: string; isVerified?: boolean; state?: UserState } = {}): User {
  return create(UserSchema, {
    userId: "u1",
    state,
    username: email,
    type: {
      case: "human",
      value: { email: { email, isVerified }, profile: { givenName: "A", familyName: "B" } },
    },
  });
}

const base = { email: "driver@example.com", authMethodTypes: [], idpLinkCount: 0, authorizationCount: 0 };

describe("decideRegistrationResume", () => {
  test("resumes an unverified human with no authentication method", () => {
    expect(decideRegistrationResume({ ...base, user: human() })).toEqual({ resume: true });
  });

  test("matches the e-mail case-insensitively", () => {
    expect(decideRegistrationResume({ ...base, email: " Driver@Example.com ", user: human() })).toEqual({
      resume: true,
    });
  });

  test("ignores an UNSPECIFIED method entry", () => {
    expect(
      decideRegistrationResume({ ...base, user: human(), authMethodTypes: [AuthenticationMethodType.UNSPECIFIED] }),
    ).toEqual({ resume: true });
  });

  test("refuses when no user was found", () => {
    expect(decideRegistrationResume({ ...base, user: undefined })).toEqual({
      resume: false,
      reason: "user_not_found",
    });
  });

  test("refuses a machine user", () => {
    const machine = create(UserSchema, { userId: "m1", state: UserState.ACTIVE, type: { case: "machine", value: {} } });
    expect(decideRegistrationResume({ ...base, user: machine })).toMatchObject({ resume: false, reason: "not_human" });
  });

  test.each([UserState.INITIAL, UserState.LOCKED, UserState.INACTIVE, UserState.DELETED, UserState.UNSPECIFIED])(
    "refuses state %s",
    (state) => {
      expect(decideRegistrationResume({ ...base, user: human({ state }) })).toMatchObject({
        resume: false,
        reason: "state_not_resumable",
      });
    },
  );

  test("refuses when the stored e-mail differs from the typed one", () => {
    expect(decideRegistrationResume({ ...base, user: human({ email: "other@example.com" }) })).toMatchObject({
      resume: false,
      reason: "email_mismatch",
    });
  });

  test("refuses a verified e-mail", () => {
    expect(decideRegistrationResume({ ...base, user: human({ isVerified: true }) })).toMatchObject({
      resume: false,
      reason: "email_verified",
    });
  });

  test.each([
    AuthenticationMethodType.PASSWORD,
    AuthenticationMethodType.PASSKEY,
    AuthenticationMethodType.IDP,
    AuthenticationMethodType.TOTP,
    AuthenticationMethodType.U2F,
    AuthenticationMethodType.OTP_SMS,
    AuthenticationMethodType.OTP_EMAIL,
    AuthenticationMethodType.RECOVERY_CODE,
  ])("refuses when method %s is set", (method) => {
    expect(decideRegistrationResume({ ...base, user: human(), authMethodTypes: [method] })).toMatchObject({
      resume: false,
      reason: "has_auth_method",
    });
  });

  test("refuses when an IdP is linked", () => {
    expect(decideRegistrationResume({ ...base, user: human(), idpLinkCount: 1 })).toMatchObject({
      resume: false,
      reason: "has_idp_link",
    });
  });

  test("refuses when the login has any project authorization", () => {
    expect(decideRegistrationResume({ ...base, user: human(), authorizationCount: 1 })).toMatchObject({
      resume: false,
      reason: "has_authorization",
    });
  });
});
