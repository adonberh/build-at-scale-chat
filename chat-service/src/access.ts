import { createHmac, timingSafeEqual } from "node:crypto";
import type { Request, Response, NextFunction } from "express";
import type { IncomingMessage } from "node:http";

const COOKIE_NAME = "workshop_access";
const SESSION_SECONDS = 8 * 60 * 60;

export function createWorkshopAccess(password: string) {
  if (!password) throw new Error("WORKSHOP_PASSWORD must be configured");

  function signature(expiresAt: string) {
    return createHmac("sha256", password).update(`workshop:${expiresAt}`).digest("base64url");
  }

  function isValidToken(token: string | undefined) {
    if (!token) return false;
    const [expiresAt, suppliedSignature] = token.split(".");
    if (!expiresAt || !suppliedSignature || Number(expiresAt) <= Date.now()) return false;
    const expected = Buffer.from(signature(expiresAt));
    const supplied = Buffer.from(suppliedSignature);
    return expected.length === supplied.length && timingSafeEqual(expected, supplied);
  }

  function tokenFrom(request: IncomingMessage) {
    const cookie = request.headers.cookie?.split(";").map((part) => part.trim())
      .find((part) => part.startsWith(`${COOKIE_NAME}=`));
    return cookie ? decodeURIComponent(cookie.slice(COOKIE_NAME.length + 1)) : undefined;
  }

  return {
    authenticate(request: Request, response: Response) {
      const supplied = typeof request.body?.password === "string" ? request.body.password : "";
      const expected = Buffer.from(password);
      const candidate = Buffer.from(supplied);
      if (expected.length !== candidate.length || !timingSafeEqual(expected, candidate)) return false;
      const expiresAt = String(Date.now() + SESSION_SECONDS * 1000);
      const secure = request.secure || request.headers["x-forwarded-proto"] === "https";
      response.cookie(COOKIE_NAME, `${expiresAt}.${signature(expiresAt)}`, {
        httpOnly: true, sameSite: "lax", secure, maxAge: SESSION_SECONDS * 1000, path: "/"
      });
      return true;
    },
    isAuthorized: (request: IncomingMessage) => isValidToken(tokenFrom(request)),
    requireHttp(request: Request, response: Response, next: NextFunction) {
      if (isValidToken(tokenFrom(request))) return next();
      response.status(401).json({ error: "workshop access required" });
    }
  };
}
