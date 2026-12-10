import { User, UserState } from "@zitadel/proto/zitadel/user/v2/user_pb";
import { AuthenticationMethodType } from "@zitadel/proto/zitadel/user/v2/user_service_pb";

/**
 * EIM: may a registration that hit "user already exists" continue with the existing user?
 *
 * Login V2 creates the user the moment the Register form is submitted, before any password
 * or passkey exists. A person who goes back, refreshes or abandons the page is left with a
 * login that has no credential and an unverified e-mail; registering again used to fail
 * with AlreadyExists and there was no way to finish.
 *
 * Resuming is safe only for a login nobody can use yet: a human whose e-mail is not
 * verified and who has no authentication method of any kind. Whoever resumes still has to
 * prove the e-mail with the verification code before the login works.
 */
export type ResumeDecisionInput = {
  /** The user found by the registration e-mail in the target organization. */
  user: User | undefined;
  /** The e-mail typed on the Register form. */
  email: string;
  /** From ListAuthenticationMethodTypes. */
  authMethodTypes: AuthenticationMethodType[];
  /** Number of IdP links on the user (belt and braces: IdP also shows as a method type). */
  idpLinkCount: number;
  /** Project authorizations (role grants) on the user. A sign-up has none until Core acts after verification. */
  authorizationCount: number;
};

export type ResumeDecision = { resume: true } | { resume: false; reason: string };

// v2 AddHumanUser leaves a password-less user ACTIVE. INITIAL only comes from console/v1
// creation with an init code, which the rest of Login V2 refuses as well.
const RESUMABLE_STATES = new Set<UserState>([UserState.ACTIVE]);

export function decideRegistrationResume({
  user,
  email,
  authMethodTypes,
  idpLinkCount,
  authorizationCount,
}: ResumeDecisionInput): ResumeDecision {
  if (!user) {
    return { resume: false, reason: "user_not_found" };
  }

  if (user.type.case !== "human") {
    return { resume: false, reason: "not_human" };
  }

  if (!RESUMABLE_STATES.has(user.state)) {
    return { resume: false, reason: "state_not_resumable" };
  }

  const human = user.type.value;
  const typed = email.trim().toLowerCase();
  const stored = (human.email?.email ?? "").trim().toLowerCase();

  if (!typed || stored !== typed) {
    return { resume: false, reason: "email_mismatch" };
  }

  if (human.email?.isVerified) {
    return { resume: false, reason: "email_verified" };
  }

  const anyMethod = authMethodTypes.some((m) => m !== AuthenticationMethodType.UNSPECIFIED);
  if (anyMethod) {
    return { resume: false, reason: "has_auth_method" };
  }

  if (idpLinkCount > 0) {
    return { resume: false, reason: "has_idp_link" };
  }

  if (authorizationCount > 0) {
    // Someone gave this login roles (e.g. created it for a person): not an abandoned sign-up.
    return { resume: false, reason: "has_authorization" };
  }

  return { resume: true };
}
