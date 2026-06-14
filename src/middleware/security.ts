import type { Request, Response, NextFunction } from "express";
import aj, { isArcjetEnabled } from "../config/arcjet";
import { ArcjetNodeRequest, slidingWindow } from "@arcjet/node";
import { auditError, auditInfo, auditWarn, maskUserId } from "../lib/audit.js";

type RateLimitRole = "admin" | "doctor" | "patient" | "guest";
type RouteClass =
  | "auth-session"
  | "high-risk-booking"
  | "moderate-risk-mutation"
  | "medium-risk-read"
  | "low-risk-stats"
  | "general";
type ResourceSensitivity =
  | "clinical-identity"
  | "clinical-scheduling"
  | "clinical-analytics"
  | "general";
type ActorIntent =
  | "self-service"
  | "assigned-clinical-work"
  | "administrative-override"
  | "anonymous-access";

export type SecurityContext = {
  role: RateLimitRole;
  routeClass: RouteClass;
  sensitivity: ResourceSensitivity;
  intent: ActorIntent;
  targetScope: "own" | "assigned" | "organization" | "unknown";
};

export const classifyRoute = (req: Request): RouteClass => {
  const path = (req.baseUrl || req.path || req.originalUrl || "").toLowerCase();
  const method = req.method.toUpperCase();

  if (method === "GET" && path.startsWith("/api/auth/get-session")) {
    return "auth-session";
  }

  if (method === "POST" && (path.startsWith("/api/bookings") || path === "/bookings")) {
    return "high-risk-booking";
  }

  if (
    method === "POST" &&
    (path.startsWith("/api/appointment-slots") ||
      path.startsWith("/api/medical-services") ||
      path.startsWith("/api/departments"))
  ) {
    return "moderate-risk-mutation";
  }

  if (
    method === "GET" &&
    (path.startsWith("/api/users") ||
      path.startsWith("/api/departments") ||
      path.startsWith("/api/appointment-slots"))
  ) {
    return "medium-risk-read";
  }

  if (method === "GET" && path.startsWith("/api/stats")) {
    return "low-risk-stats";
  }

  return "general";
};

export const resolveSecurityContext = (req: Request): SecurityContext => {
  const role = (req.user?.role ?? "guest") as RateLimitRole;
  const routeClass = classifyRoute(req);
  const path = (req.baseUrl || req.path || req.originalUrl || "").toLowerCase();

  const sensitivity: ResourceSensitivity = path.includes("/users")
    ? "clinical-identity"
    : path.includes("/bookings") || path.includes("/appointment-slots")
      ? "clinical-scheduling"
      : path.includes("/stats")
        ? "clinical-analytics"
        : "general";

  const intent: ActorIntent =
    role === "admin"
      ? "administrative-override"
      : role === "doctor"
        ? "assigned-clinical-work"
        : role === "patient"
          ? "self-service"
          : "anonymous-access";

  const targetScope =
    routeClass === "high-risk-booking"
      ? role === "patient"
        ? "own"
        : role === "admin"
          ? "organization"
          : "unknown"
      : routeClass === "moderate-risk-mutation" && role === "doctor"
        ? "assigned"
        : routeClass === "medium-risk-read" && role !== "guest"
          ? role === "admin"
            ? "organization"
            : "assigned"
          : "unknown";

  return {
    role,
    routeClass,
    sensitivity,
    intent,
    targetScope,
  };
};

const getMaskedIp = (req: Request) => {
  const ip = req.ip || req.socket.remoteAddress || "0.0.0.0";

  if (ip.includes(":")) {
    const pieces = ip.split(":");
    return `${pieces.slice(0, 3).join(":")}:****`;
  }

  const pieces = ip.split(".");
  return `${pieces.slice(0, 3).join(".")}.***`;
};

export const resolveWindowPolicy = ({ routeClass, role, intent, sensitivity, targetScope }: SecurityContext) => {
  switch (routeClass) {
    case "auth-session":
      return {
        interval: "1m" as const,
        max: role === "guest" ? 45 : role === "admin" ? 120 : 90,
        message: "Session checks are temporarily rate limited. Please retry shortly.",
      };
    case "high-risk-booking":
      return {
        interval: "1m" as const,
        max:
          role === "admin"
            ? 15
            : role === "patient" && targetScope === "own"
              ? 6
              : role === "doctor"
                ? 4
                : 3,
        message:
          "Booking requests are temporarily limited to protect appointment availability.",
      };
    case "moderate-risk-mutation":
      return {
        interval: "1m" as const,
        max:
          intent === "administrative-override"
            ? 18
            : intent === "assigned-clinical-work"
              ? 12
              : 6,
        message:
          "Clinical record updates are temporarily rate limited. Please retry shortly.",
      };
    case "medium-risk-read":
      return {
        interval: "1m" as const,
        max:
          sensitivity === "clinical-identity"
            ? role === "admin"
              ? 90
              : role === "doctor"
                ? 70
                : role === "patient"
                  ? 45
                  : 15
            : role === "admin"
              ? 120
              : role === "doctor"
                ? 95
                : role === "patient"
                  ? 65
                  : 25,
        message: "Clinical lookup limit reached. Please wait before retrying.",
      };
    case "low-risk-stats":
      return {
        interval: "1m" as const,
        max: role === "admin" ? 180 : role === "doctor" ? 120 : 80,
        message: "Operational analytics are temporarily rate limited. Please retry shortly.",
      };
    default:
      return {
        interval: "1m" as const,
        max: role === "admin" ? 60 : role === "doctor" ? 40 : role === "patient" ? 30 : 12,
        message: "Request limit reached. Please wait before retrying.",
      };
  }
};

const securityMiddleware = async (
  req: Request,
  res: Response,
  next: NextFunction,
) => {
  if (!isArcjetEnabled) {
    return next();
  }

  try {
    const context = resolveSecurityContext(req);
    const policy = resolveWindowPolicy(context);

    const client = aj.withRule(
      slidingWindow({
        mode: "LIVE",
        interval: policy.interval,
        max: policy.max,
      }),
    );

    const arcjetRequest: ArcjetNodeRequest = {
      headers: req.headers,
      method: req.method,
      url: req.originalUrl ?? req.url,
      socket: {
        remoteAddress: req.socket.remoteAddress ?? req.ip ?? "0.0.0.0",
      },
    };

    const decision = await client.protect(arcjetRequest);

    if (decision.isDenied() && decision.reason.isBot()) {
      auditWarn(req, "SECURITY_BOT_DENIED", "arcjet", {
        routeClass: context.routeClass,
        actorRole: context.role,
        intent: context.intent,
        sensitivity: context.sensitivity,
        targetScope: context.targetScope,
        actorId: maskUserId(req.user?.id),
        ip: getMaskedIp(req),
      });
      return res.status(403).json({
        code: "BOT_TRAFFIC_BLOCKED",
        message: "Automated requests are not allowed.",
      });
    }

    if (decision.isDenied() && decision.reason.isShield()) {
      auditWarn(req, "SECURITY_SHIELD_DENIED", "arcjet", {
        routeClass: context.routeClass,
        actorRole: context.role,
        intent: context.intent,
        sensitivity: context.sensitivity,
        targetScope: context.targetScope,
        actorId: maskUserId(req.user?.id),
        ip: getMaskedIp(req),
      });
      return res.status(403).json({
        code: "SECURITY_POLICY_BLOCKED",
        message: "The request was blocked by clinical security policy.",
      });
    }

    if (decision.isDenied() && decision.reason.isRateLimit()) {
      auditWarn(req, "SECURITY_RATE_LIMITED", "arcjet", {
        routeClass: context.routeClass,
        actorRole: context.role,
        intent: context.intent,
        sensitivity: context.sensitivity,
        targetScope: context.targetScope,
        actorId: maskUserId(req.user?.id),
        ip: getMaskedIp(req),
        policyMax: policy.max,
        policyInterval: policy.interval,
      });
      return res.status(429).json({
        code: "RATE_LIMITED",
        message: policy.message,
      });
    }

    auditInfo(req, "SECURITY_ALLOWED", "arcjet", {
      routeClass: context.routeClass,
      actorRole: context.role,
      intent: context.intent,
      sensitivity: context.sensitivity,
      targetScope: context.targetScope,
      actorId: maskUserId(req.user?.id),
      ip: getMaskedIp(req),
      policyMax: policy.max,
      policyInterval: policy.interval,
    });

    next();
  } catch (e) {
    auditError(req, "SECURITY_MIDDLEWARE_ERROR", e, "arcjet");
    res.status(500).json({
      code: "SECURITY_MIDDLEWARE_ERROR",
      message: "A clinical security validation error occurred.",
    });
  }
};

export default securityMiddleware;
