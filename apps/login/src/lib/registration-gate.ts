import { createLogger } from "./logger";
import { getAuthRequest, ServiceConfig } from "./zitadel";

const logger = createLogger("registration-gate");

/**
 * EIM: self-registration is offered only to the apps named in REGISTER_CLIENT_IDS
 * (comma-separated OIDC client ids — today the public-charging customer portal).
 *
 * The organisation's login policy (allowRegister) stays the master switch; this narrows it to
 * sign-ins started by one of those apps. A sign-in from any other app, a /register page opened
 * without a sign-in request, or an empty REGISTER_CLIENT_IDS means no registration (fail closed).
 * "*" restores Zitadel's own behaviour (every app).
 */
function allowedClientIds(): string[] {
  return (process.env.REGISTER_CLIENT_IDS ?? "")
    .split(",")
    .map((id) => id.trim())
    .filter(Boolean);
}

export async function registrationAllowedForRequest({
  serviceConfig,
  requestId,
}: {
  serviceConfig: ServiceConfig;
  requestId?: string;
}): Promise<boolean> {
  const allowed = allowedClientIds();
  if (allowed.includes("*")) {
    return true;
  }
  if (!allowed.length || !requestId?.startsWith("oidc_")) {
    return false;
  }

  try {
    const { authRequest } = await getAuthRequest({ serviceConfig, authRequestId: requestId.slice("oidc_".length) });
    return !!authRequest && allowed.includes(authRequest.clientId);
  } catch (error) {
    logger.warn("Could not read the auth request; registration refused", { error: String(error) });
    return false;
  }
}
