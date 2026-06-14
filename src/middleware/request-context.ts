import crypto from "node:crypto";
import type { NextFunction, Request, Response } from "express";

import { auth } from "../lib/auth.js";
import { auditWarn } from "../lib/audit.js";

export const attachRequestId = (req: Request, _res: Response, next: NextFunction) => {
  req.requestId = crypto.randomUUID();
  next();
};

export const attachAuthenticatedUser = async (
  req: Request,
  _res: Response,
  next: NextFunction,
) => {
  try {
    const headers = new Headers();

    for (const [key, value] of Object.entries(req.headers)) {
      if (value == null) continue;
      headers.set(key, Array.isArray(value) ? value.join(", ") : value);
    }

    const session = await auth.api.getSession({ headers });

    if (session?.user) {
      req.user = {
        id: session.user.id,
        role: session.user.role as "patient" | "doctor" | "admin",
      };
    }

    next();
  } catch (error) {
    next(error);
  }
};

export const blockPrivilegedSelfSignup = (
  req: Request,
  res: Response,
  next: NextFunction,
) => {
  try {
    const role = typeof req.body?.role === "string" ? req.body.role : "patient";

    if (role === "admin" || role === "doctor") {
      auditWarn(req, "PRIVILEGED_SIGNUP_BLOCKED", "auth_registration", {
        requestedRole: role,
      });
      return res.status(403).json({
        code: "PRIVILEGED_SELF_SIGNUP_DISABLED",
        message:
          "Staff and administrator accounts are provisioned internally and are not available through public signup.",
      });
    }

    next();
  } catch (error) {
    next(error);
  }
};
