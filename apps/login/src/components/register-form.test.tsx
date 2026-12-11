import { cleanup, render } from "@testing-library/react";
import { create } from "@zitadel/client";
import { LegalAndSupportSettingsSchema } from "@zitadel/proto/zitadel/settings/v2/legal_settings_pb";
import { LoginSettingsSchema, PasskeysType } from "@zitadel/proto/zitadel/settings/v2/login_settings_pb";
import { afterEach, describe, expect, test, vi } from "vitest";
import { RegisterForm, registerWithPassword } from "./register-form";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn() }),
}));

vi.mock("next-intl", () => ({
  useTranslations: () => (key: string) => key,
}));

vi.mock("@/lib/server/register", () => ({
  registerUser: vi.fn(),
}));

vi.mock("@/lib/client", () => ({
  handleServerActionResponse: vi.fn(),
}));

const defaultLegal = create(LegalAndSupportSettingsSchema, {});

describe("RegisterForm", () => {
  afterEach(cleanup);

  test("should autofocus the firstname input on mount", () => {
    const { getByTestId } = render(<RegisterForm legal={defaultLegal} organization="org-1" idpCount={0} />);
    expect(getByTestId("firstname-text-input")).toHaveFocus();
  });

  test("offers no passkey / password chooser even when passkeys are allowed (EIM, 2026-12-11)", () => {
    const loginSettings = create(LoginSettingsSchema, { allowLocalAuthentication: true, passkeysType: PasskeysType.ALLOWED });
    const { queryByText, queryByRole } = render(
      <RegisterForm legal={defaultLegal} organization="org-1" idpCount={0} loginSettings={loginSettings} />,
    );
    expect(queryByText("selectMethod")).toBeNull();
    expect(queryByRole("radio")).toBeNull();
  });
});

describe("registerWithPassword", () => {
  test("password whenever passwords are allowed, passkeys allowed or not", () => {
    expect(registerWithPassword({ allowLocalAuthentication: true })).toBe(true);
  });
  test("falls back to a passkey only when passwords are not allowed", () => {
    expect(registerWithPassword({ allowLocalAuthentication: false })).toBe(false);
    expect(registerWithPassword(undefined)).toBe(false);
  });
});
