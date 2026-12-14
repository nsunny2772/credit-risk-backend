import { createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey } from "jose";

import type { Config } from "@config";
import type { Identity } from "@models/underwriting.model";
import { AppError } from "@utils/app-error";

export type VerifyIdentity = (authorization?: string) => Promise<Identity>;
const createIdentityService = (
  config: Config,
  keys?: JWTVerifyGetKey,
): VerifyIdentity => {
  let keySet = keys;
  const verify: VerifyIdentity = async (authorization) => {
    if (
      !authorization?.match(/^Bearer [^ ]+$/i) ||
      authorization.length > 16000
    )
      throw new AppError(
        401,
        "UNAUTHENTICATED",
        "Sign in to access your organization",
      );
    if (!config.authIssuer || (!keySet && !config.authJwksUrl))
      throw new AppError(
        503,
        "AUTH_NOT_CONFIGURED",
        "Authentication is not configured",
      );
    try {
      if (!keySet) {
        const url = new URL(config.authJwksUrl);
        if (url.protocol !== "https:") throw new Error("Use HTTPS JWKS");
        keySet = createRemoteJWKSet(url, { timeoutDuration: 5000 });
      }
      const { payload } = await jwtVerify(authorization.slice(7), keySet, {
        issuer: config.authIssuer,
        ...(config.authAudience ? { audience: config.authAudience } : {}),
        algorithms: ["EdDSA"],
        requiredClaims: ["sub", "exp", "iat"],
        maxTokenAge: "15m",
      });
      if (
        !payload.sub ||
        payload.sub.length > 200 ||
        payload.isAnonymous === true ||
        payload.role === "anon"
      )
        throw new Error("Invalid identity");
      return { subject: payload.sub };
    } catch {
      throw new AppError(
        401,
        "UNAUTHENTICATED",
        "Your session is invalid or expired",
      );
    }
  };
  return verify;
};

export default createIdentityService;
