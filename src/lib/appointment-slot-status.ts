import { AppError } from "./http.js";

export const APPOINTMENT_SLOT_STATUSES = [
  "active",
  "inactive",
  "archived",
] as const;

export type AppointmentSlotStatus = (typeof APPOINTMENT_SLOT_STATUSES)[number];

const SLOT_TRANSITIONS: Record<AppointmentSlotStatus, AppointmentSlotStatus[]> = {
  active: ["inactive", "archived"],
  inactive: ["active", "archived"],
  archived: [],
};

export const isBookableAppointmentSlot = (status: AppointmentSlotStatus) =>
  status === "active";

export const assertAppointmentSlotStatus = (
  value: unknown,
  field = "status",
): AppointmentSlotStatus => {
  if (
    typeof value !== "string" ||
    !APPOINTMENT_SLOT_STATUSES.includes(value as AppointmentSlotStatus)
  ) {
    throw new AppError(400, "VALIDATION_ERROR", `${field} is invalid.`);
  }

  return value as AppointmentSlotStatus;
};

export const assertAppointmentSlotTransition = (
  currentStatus: AppointmentSlotStatus,
  nextStatus: AppointmentSlotStatus,
) => {
  if (currentStatus === nextStatus) return nextStatus;

  if (!SLOT_TRANSITIONS[currentStatus].includes(nextStatus)) {
    throw new AppError(
      409,
      "INVALID_APPOINTMENT_SLOT_TRANSITION",
      `Appointment slot status cannot move from ${currentStatus} to ${nextStatus}.`,
    );
  }

  return nextStatus;
};

export const getAppointmentSlotLifecycleNote = (
  status: AppointmentSlotStatus,
) => {
  switch (status) {
    case "active":
      return "Slot is available for patient scheduling.";
    case "inactive":
      return "Slot is temporarily unavailable for new bookings.";
    case "archived":
      return "Slot is closed and should only be retained for audit/history.";
  }
};
