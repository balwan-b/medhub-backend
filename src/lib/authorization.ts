import type { Request } from "express";
import { eq, or } from "drizzle-orm";

import { appointmentSlots } from "../db/schema/app.js";
import { AppError } from "./http.js";

export type ActorRole = "admin" | "doctor" | "patient";

export type AuthenticatedActor = {
  id: string;
  role: ActorRole;
};

export const getAuthenticatedActor = (req: Request): AuthenticatedActor => {
  if (!req.user?.id || !req.user?.role) {
    throw new AppError(
      401,
      "AUTHENTICATION_REQUIRED",
      "You must be signed in to access this clinical resource.",
    );
  }

  return {
    id: req.user.id,
    role: req.user.role,
  };
};

export const requireAnyRole = (
  req: Request,
  allowedRoles: readonly ActorRole[],
  action: string,
) => {
  const actor = getAuthenticatedActor(req);

  if (!allowedRoles.includes(actor.role)) {
    throw new AppError(403, "ACCESS_DENIED", `You are not allowed to ${action}.`);
  }

  return actor;
};

export const requireAuthenticated = (req: Request, action: string) =>
  requireAnyRole(req, ["admin", "doctor", "patient"] as const, action);

export const requireClinicalCatalogAccess = (req: Request, action: string) =>
  requireAuthenticated(req, action);

export const assertCanListUsers = (
  req: Request,
  requestedRole?: ActorRole,
) => {
  const actor = requireAuthenticated(req, "view user directories");

  if (actor.role === "admin") return actor;
  if (requestedRole === "doctor") return actor;

  throw new AppError(
    403,
    "ACCESS_DENIED",
    "You are not allowed to access this user directory scope.",
  );
};

export const resolveAuthorizedPatientId = (
  req: Request,
  requestedPatientId?: string | null,
) => {
  const actor = requireAuthenticated(req, "create or join a booking");

  if (actor.role === "patient") {
    if (requestedPatientId && requestedPatientId !== actor.id) {
      throw new AppError(
        403,
        "PATIENT_SCOPE_VIOLATION",
        "Patients may only create bookings for their own identity.",
      );
    }

    return actor.id;
  }

  if (actor.role === "admin") {
    if (!requestedPatientId) {
      throw new AppError(
        400,
        "PATIENT_ID_REQUIRED",
        "Patient identity is required for staff-created bookings.",
      );
    }

    return requestedPatientId;
  }

  throw new AppError(
    403,
    "ACCESS_DENIED",
    "Only patients or administrators may create bookings.",
  );
};

export const resolveAuthorizedDoctorId = (
  req: Request,
  requestedDoctorId: string,
) => {
  const actor = requireAnyRole(
    req,
    ["admin", "doctor"] as const,
    "create appointment slots",
  );

  if (actor.role === "doctor" && actor.id !== requestedDoctorId) {
    throw new AppError(
      403,
      "DOCTOR_SCOPE_VIOLATION",
      "Doctors may only create slots for their own clinical schedule.",
    );
  }

  return requestedDoctorId;
};

export const assertCanReadUserRecord = (
  req: Request,
  target: { id: string; role: ActorRole },
) => {
  const actor = requireAuthenticated(req, "view user records");

  if (actor.role === "admin" || actor.id === target.id || target.role === "doctor") {
    return actor;
  }

  throw new AppError(
    403,
    "ACCESS_DENIED",
    "You are not allowed to view this user record.",
  );
};

export const assertCanReadDepartmentUsers = (
  req: Request,
  requestedRole: Extract<ActorRole, "doctor" | "patient">,
) => {
  const actor = requireAuthenticated(req, "view department users");

  if (actor.role === "admin") return actor;
  if (actor.role === "doctor" && requestedRole === "doctor") return actor;

  throw new AppError(
    403,
    "ACCESS_DENIED",
    "You are not allowed to view this department user directory.",
  );
};

export const assertCanReadUserRelatedRecords = (
  req: Request,
  target: { id: string; role: ActorRole },
) => {
  const actor = requireAuthenticated(req, "view related clinical records");

  if (actor.role === "admin" || actor.id === target.id || target.role === "doctor") {
    return actor;
  }

  throw new AppError(
    403,
    "ACCESS_DENIED",
    "You are not allowed to view this clinical relationship.",
  );
};

export const buildAppointmentSlotVisibility = (req: Request) => {
  const actor = requireAuthenticated(req, "view appointment slots");

  if (actor.role === "admin") return undefined;

  if (actor.role === "doctor") {
    return or(
      eq(appointmentSlots.status, "active"),
      eq(appointmentSlots.doctorId, actor.id),
    );
  }

  return eq(appointmentSlots.status, "active");
};

export const assertCanReadAppointmentSlot = (
  req: Request,
  slot: { status: "active" | "inactive" | "archived"; doctorId: string },
) => {
  const actor = requireAuthenticated(req, "view appointment slot details");

  if (actor.role === "admin") return actor;
  if (slot.status === "active") return actor;
  if (actor.role === "doctor" && actor.id === slot.doctorId) return actor;

  throw new AppError(
    403,
    "ACCESS_DENIED",
    "You are not allowed to view this appointment slot.",
  );
};

export const requireClinicalServiceManager = (req: Request, action: string) =>
  requireAnyRole(req, ["admin", "doctor"] as const, action);

export const requireDepartmentManager = (req: Request, action: string) =>
  requireAnyRole(req, ["admin"] as const, action);

export const requireOperationalAnalyticsAccess = (req: Request) =>
  requireAnyRole(req, ["admin", "doctor"] as const, "view operational analytics");

export const assertCanReadStatsReport = (
  req: Request,
  report: "overview" | "latest" | "charts",
) => {
  const actor = requireOperationalAnalyticsAccess(req);

  if (actor.role === "admin") {
    return actor;
  }

  if (actor.role === "doctor" && report !== "overview") {
    return actor;
  }

  throw new AppError(
    403,
    "ACCESS_DENIED",
    "You are not allowed to access this analytics report.",
  );
};
