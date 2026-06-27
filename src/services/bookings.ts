import { and, desc, eq, getTableColumns, sql } from "drizzle-orm";
import type { Request } from "express";

import { db } from "../db/index.js";
import { pgDb } from "../db/pg.js";
import {
  appointmentSlots,
  bookings,
  departments,
  medicalServices,
} from "../db/schema/index.js";
import { user } from "../db/schema/auth.js";
import { getAuthenticatedActor } from "../lib/authorization.js";
import {
  buildBillingStub,
  buildEncounterLifecycle,
  buildPatientTimeline,
  buildTreatmentSummary,
} from "../lib/clinical-artifacts.js";
import { isBookableAppointmentSlot } from "../lib/appointment-slot-status.js";
import { AppError } from "../lib/http.js";
import { doctorPublicSelection } from "../lib/user-selectors.js";
import { parsePositiveInt } from "../lib/validation.js";

const bookingSelection = {
  ...getTableColumns(bookings),
  appointmentSlot: { ...getTableColumns(appointmentSlots) },
  medicalService: { ...getTableColumns(medicalServices) },
  department: { ...getTableColumns(departments) },
  doctor: doctorPublicSelection,
  bookingCount: sql<number>`count(${bookings.id}) over (partition by ${bookings.slotId})`,
} as const;

const enrichBooking = <
  T extends {
    id: number;
    createdAt: Date;
    appointmentSlot?: {
      name?: string | null;
      status?: "active" | "inactive" | "archived" | null;
      capacity?: number | null;
    } | null;
    medicalService?: { name?: string | null; code?: string | null } | null;
    department?: { name?: string | null } | null;
    doctor?: { name?: string | null } | null;
    bookingCount?: number | null;
  },
>(
  booking: T,
) => {
  const artifactInput = {
    bookingId: booking.id,
    createdAt: booking.createdAt,
    slotName: booking.appointmentSlot?.name ?? null,
    slotStatus: booking.appointmentSlot?.status ?? null,
    capacity: booking.appointmentSlot?.capacity ?? null,
    bookingCount: booking.bookingCount ?? 0,
    serviceName: booking.medicalService?.name ?? null,
    serviceCode: booking.medicalService?.code ?? null,
    departmentName: booking.department?.name ?? null,
    doctorName: booking.doctor?.name ?? null,
  };

  return {
    ...booking,
    encounter: buildEncounterLifecycle(artifactInput),
    treatmentSummary: buildTreatmentSummary(artifactInput),
    billing: buildBillingStub(artifactInput),
    timeline: buildPatientTimeline(artifactInput),
  };
};

const getBookingDetails = async (bookingId: number) => {
  const [booking] = await db
    .select(bookingSelection)
    .from(bookings)
    .leftJoin(appointmentSlots, eq(bookings.slotId, appointmentSlots.id))
    .leftJoin(medicalServices, eq(appointmentSlots.serviceId, medicalServices.id))
    .leftJoin(departments, eq(medicalServices.departmentId, departments.id))
    .leftJoin(user, eq(appointmentSlots.doctorId, user.id))
    .where(eq(bookings.id, bookingId));

  return booking ? enrichBooking(booking) : null;
};

const assertPatientExists = async (patientId: string) => {
  const [patient] = await db.select().from(user).where(eq(user.id, patientId));

  if (!patient || patient.role !== "patient") {
    throw new AppError(404, "PATIENT_NOT_FOUND", "Patient record not found.");
  }

  return patient;
};

const findSlotById = async (slotId: number) => {
  const [slot] = await db
    .select()
    .from(appointmentSlots)
    .where(eq(appointmentSlots.id, slotId));

  if (!slot) {
    throw new AppError(404, "APPOINTMENT_SLOT_NOT_FOUND", "Appointment slot not found.");
  }

  if (!isBookableAppointmentSlot(slot.status)) {
    throw new AppError(
      409,
      "APPOINTMENT_SLOT_UNAVAILABLE",
      "This appointment slot is not currently available for booking.",
    );
  }

  return slot;
};

const findSlotByPortalCode = async (portalCode: string) => {
  const [slot] = await db
    .select()
    .from(appointmentSlots)
    .where(eq(appointmentSlots.portalCode, portalCode));

  if (!slot) {
    throw new AppError(404, "APPOINTMENT_SLOT_NOT_FOUND", "Appointment slot not found.");
  }

  if (!isBookableAppointmentSlot(slot.status)) {
    throw new AppError(
      409,
      "APPOINTMENT_SLOT_UNAVAILABLE",
      "This appointment slot is not currently available for booking.",
    );
  }

  return slot;
};

const getExistingBookingId = async (slotId: number, patientId: string) => {
  const [existingBooking] = await db
    .select({ id: bookings.id })
    .from(bookings)
    .where(and(eq(bookings.slotId, slotId), eq(bookings.patientId, patientId)));

  return existingBooking?.id ?? null;
};

const isRetryableSerializationFailure = (error: unknown) =>
  typeof error === "object" &&
  error !== null &&
  "code" in error &&
  (error as { code?: string }).code === "40001";

/**
 * Performs the booking within a SERIALIZABLE Drizzle transaction.
 *
 * `db` uses the neon-http adapter for regular queries, but that adapter does
 * not support transactions. `pgDb` is still a Drizzle client, just backed by
 * node-postgres so we can preserve typed transactional writes here.
 *
 * The slot row is locked with FOR UPDATE to prevent concurrent over-booking.
 */
const performBookingTransaction = async (
  slotId: number,
  patientId: string,
): Promise<number | null> => {
  return pgDb.transaction(
    async (tx) => {
      // Lock the slot row to prevent concurrent booking races
      const [slot] = await tx
        .select({
          id: appointmentSlots.id,
          capacity: appointmentSlots.capacity,
          status: appointmentSlots.status,
        })
        .from(appointmentSlots)
        .where(eq(appointmentSlots.id, slotId))
        .for("update");

      if (!slot) {
        throw new AppError(404, "APPOINTMENT_SLOT_NOT_FOUND", "Appointment slot not found.");
      }

      if (!isBookableAppointmentSlot(slot.status)) {
        throw new AppError(
          409,
          "APPOINTMENT_SLOT_UNAVAILABLE",
          "This appointment slot is not currently available for booking.",
        );
      }

      const [existingBooking] = await tx
        .select({ id: bookings.id })
        .from(bookings)
        .where(and(eq(bookings.slotId, slotId), eq(bookings.patientId, patientId)))
        .limit(1);

      if (existingBooking) {
        throw new AppError(
          409,
          "BOOKING_ALREADY_EXISTS",
          "The patient is already booked into this appointment slot.",
        );
      }

      const [occupancyResult] = await tx
        .select({ count: sql<number>`count(*)` })
        .from(bookings)
        .where(eq(bookings.slotId, slotId));

      const occupancy = Number(occupancyResult?.count ?? 0);

      if (occupancy >= slot.capacity) {
        throw new AppError(
          409,
          "APPOINTMENT_SLOT_FULL",
          "This appointment slot has reached its clinical booking capacity.",
        );
      }

      const [inserted] = await tx
        .insert(bookings)
        .values({ slotId, patientId })
        .returning({ id: bookings.id });

      return inserted?.id ?? null;
    },
    { isolationLevel: "serializable" },
  );
};

const performBookingTransactionWithRetry = async (
  slotId: number,
  patientId: string,
  maxAttempts = 3,
) => {
  let attempt = 0;

  while (attempt < maxAttempts) {
    attempt += 1;

    try {
      return await performBookingTransaction(slotId, patientId);
    } catch (error) {
      if (!isRetryableSerializationFailure(error) || attempt >= maxAttempts) {
        throw error;
      }
    }
  }

  throw new AppError(
    409,
    "BOOKING_TRANSACTION_CONFLICT",
    "The appointment booking changed during confirmation. Please retry.",
  );
};

export const createBookingForSlot = async (slotId: number, patientId: string) => {
  await findSlotById(slotId);
  await assertPatientExists(patientId);

  const duplicateId = await getExistingBookingId(slotId, patientId);
  if (duplicateId) {
    throw new AppError(
      409,
      "BOOKING_ALREADY_EXISTS",
      "The patient is already booked into this appointment slot.",
    );
  }

  const bookingId = await performBookingTransactionWithRetry(slotId, patientId);

  if (!bookingId) {
    throw new AppError(500, "BOOKING_CREATE_FAILED", "Failed to create booking.");
  }

  const booking = await getBookingDetails(bookingId);

  if (!booking) {
    throw new AppError(500, "BOOKING_LOOKUP_FAILED", "Created booking could not be loaded.");
  }

  return {
    booking,
    bookingId,
  };
};

export const createBookingForPortalCode = async (
  portalCode: string,
  patientId: string,
) => {
  const slot = await findSlotByPortalCode(portalCode);
  return createBookingForSlot(slot.id, patientId);
};

export const listBookingsForActor = async (req: Request) => {
  const actor = getAuthenticatedActor(req);
  const page = parsePositiveInt(req.query.page, "page", {
    fallback: 1,
    maximum: 10_000,
  });
  const limit = parsePositiveInt(req.query.limit, "limit", {
    fallback: 10,
    maximum: 50,
  });
  const offset = (page - 1) * limit;
  const whereClause =
    actor.role === "patient"
      ? eq(bookings.patientId, actor.id)
      : actor.role === "doctor"
        ? eq(appointmentSlots.doctorId, actor.id)
        : undefined;

  const query = db
    .select(bookingSelection)
    .from(bookings)
    .leftJoin(appointmentSlots, eq(bookings.slotId, appointmentSlots.id))
    .leftJoin(medicalServices, eq(appointmentSlots.serviceId, medicalServices.id))
    .leftJoin(departments, eq(medicalServices.departmentId, departments.id))
    .leftJoin(user, eq(appointmentSlots.doctorId, user.id))
    .where(whereClause)
    .orderBy(desc(bookings.createdAt))
    .limit(limit)
    .offset(offset);

  const countQuery = db
    .select({ count: sql<number>`count(*)` })
    .from(bookings)
    .leftJoin(appointmentSlots, eq(bookings.slotId, appointmentSlots.id))
    .where(whereClause);

  const [rows, countResult] = await Promise.all([query, countQuery]);
  const total = countResult[0]?.count ?? 0;

  return {
    data: rows.map((booking) => enrichBooking(booking)),
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.ceil(total / limit),
    },
  };
};
