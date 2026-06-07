import { and, desc, eq, getTableColumns, sql } from "drizzle-orm";
import type { PoolClient } from "pg";
import type { Request } from "express";

import { db } from "../db/index.js";
import { pgPool } from "../db/pg.js";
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

const performBookingTransaction = async (
  slotId: number,
  patientId: string,
  client: PoolClient,
) => {
  await client.query("begin isolation level serializable");

  try {
    const slotResult = await client.query<{
      id: number;
      capacity: number;
      status: "active" | "inactive" | "archived";
    }>(
      `
        select id, capacity, status
        from appointment_slots
        where id = $1
        for update
      `,
      [slotId],
    );

    const slot = slotResult.rows[0];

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

    const duplicateResult = await client.query<{ id: number }>(
      `
        select id
        from bookings
        where slot_id = $1 and patient_id = $2
        limit 1
      `,
      [slotId, patientId],
    );

    if (duplicateResult.rows[0]) {
      throw new AppError(
        409,
        "BOOKING_ALREADY_EXISTS",
        "The patient is already booked into this appointment slot.",
      );
    }

    const occupancyResult = await client.query<{ count: string }>(
      `
        select count(*)::text as count
        from bookings
        where slot_id = $1
      `,
      [slotId],
    );

    const occupancy = Number(occupancyResult.rows[0]?.count ?? 0);

    if (occupancy >= slot.capacity) {
      throw new AppError(
        409,
        "APPOINTMENT_SLOT_FULL",
        "This appointment slot has reached its clinical booking capacity.",
      );
    }

    const insertResult = await client.query<{ id: number }>(
      `
        insert into bookings (slot_id, patient_id)
        values ($1, $2)
        returning id
      `,
      [slotId, patientId],
    );

    await client.query("commit");
    return insertResult.rows[0]?.id ?? null;
  } catch (error) {
    await client.query("rollback");
    throw error;
  }
};

const isRetryableSerializationFailure = (error: unknown) =>
  typeof error === "object" &&
  error !== null &&
  "code" in error &&
  (error as { code?: string }).code === "40001";

const performBookingTransactionWithRetry = async (
  slotId: number,
  patientId: string,
  client: PoolClient,
  maxAttempts = 3,
) => {
  let attempt = 0;

  while (attempt < maxAttempts) {
    attempt += 1;

    try {
      return await performBookingTransaction(slotId, patientId, client);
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

  const client = await pgPool.connect();

  try {
    const bookingId = await performBookingTransactionWithRetry(
      slotId,
      patientId,
      client,
    );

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
  } finally {
    client.release();
  }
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
