import type { Request } from "express";

type AuditLevel = "INFO" | "WARN" | "ERROR";

type AuditPayload = {
  requestId?: string | undefined;
  route: string;
  method: string;
  actorRole: string;
  actorId?: string | undefined;
  outcome: string;
  target?: string | undefined;
  details?: Record<string, unknown> | undefined;
};

export const maskUserId = (value?: string | null) => {
  if (!value) return "anonymous";
  if (value.length <= 4) return "****";
  return `${value.slice(0, 2)}***${value.slice(-2)}`;
};

export const maskEmail = (value?: string | null) => {
  if (!value) return "unknown";
  const [local, domain] = value.split("@");
  if (!local || !domain) return "invalid";
  return `${local.slice(0, 2)}***@${domain}`;
};

export const maskPortalCode = (value?: string | null) => {
  if (!value) return "missing";
  if (value.length <= 3) return "***";
  return `${value.slice(0, 1)}***${value.slice(-2)}`;
};

const emitAuditLog = (level: AuditLevel, payload: AuditPayload) => {
  const event = {
    timestamp: new Date().toISOString(),
    level,
    category: "clinical_audit",
    ...payload,
  };

  const message = JSON.stringify(event);

  if (level === "ERROR") {
    console.error(message);
    return;
  }

  if (level === "WARN") {
    console.warn(message);
    return;
  }

  console.info(message);
};

export const getAuditContext = (req: Request) => ({
  requestId: req.requestId,
  route: req.originalUrl ?? req.url,
  method: req.method,
  actorRole: req.user?.role ?? "guest",
  actorId: maskUserId(req.user?.id),
});

export const auditInfo = (
  req: Request,
  outcome: string,
  target?: string,
  details?: Record<string, unknown>,
) => {
  emitAuditLog("INFO", {
    ...getAuditContext(req),
    outcome,
    target,
    details,
  });
};

export const auditWarn = (
  req: Request,
  outcome: string,
  target?: string,
  details?: Record<string, unknown>,
) => {
  emitAuditLog("WARN", {
    ...getAuditContext(req),
    outcome,
    target,
    details,
  });
};

export const auditError = (
  req: Request,
  outcome: string,
  error: unknown,
  target?: string,
  details?: Record<string, unknown>,
) => {
  emitAuditLog("ERROR", {
    ...getAuditContext(req),
    outcome,
    target,
    details: {
      ...details,
      errorName: error instanceof Error ? error.name : "UnknownError",
      errorMessage:
        error instanceof Error
          ? error.message.slice(0, 180)
          : "Unknown error",
    },
  });
};
