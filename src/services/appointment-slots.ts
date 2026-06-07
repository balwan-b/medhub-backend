import { and, desc, eq, getTableColumns, ilike, or, sql } from "drizzle-orm";
import type { Request } from "express";

import { db } from "../db/index.js";
import {
  appointmentSlots,
  bookings,
  departments,
  medicalServices,
} from "../db/schema/app.js";
import { user } from "../db/schema/auth.js";
import {
  assertCanReadAppointmentSlot,
  buildAppointmentSlotVisibility,
} from "../lib/authorization.js";
import {
  APPOINTMENT_SLOT_STATUSES,
  type AppointmentSlotStatus,
  assertAppointmentSlotStatus,
} from "../lib/appointment-slot-status.js";
import { FIELD_LIMITS, TEXT_PATTERNS } from "../lib/field-policies.js";
import { AppError } from "../lib/http.js";
import { doctorPublicSelection } from "../lib/user-selectors.js";
import {
  createPortalCode,
  parsePositiveInt,
  sanitizeOptionalText,
  sanitizeSearchTerm,
  sanitizeText,
  validateSchedules,
} from "../lib/validation.js";

export const listAppointmentSlots = async (req: Request) => {
  const currentPage = parsePositiveInt(req.query.page, "page", {
    maximum: 10_000,
    fallback: 1,
  });
  const limitPerPage = parsePositiveInt(req.query.limit, "limit", {
    maximum: 100,
    fallback: 10,
  });
  const offset = (currentPage - 1) * limitPerPage;

  const filterConditions = [];

  if (req.query.search) {
    const search = sanitizeSearchTerm(req.query.search);
    filterConditions.push(
      or(
        ilike(appointmentSlots.name, `%${search}%`),
        ilike(appointmentSlots.portalCode, `%${search}%`),
      ),
    );
  }

  if (req.query.service) {
    const service = sanitizeSearchTerm(req.query.service, "service");
    filterConditions.push(ilike(medicalServices.name, `%${service}%`));
  }

  if (req.query.doctor) {
    const doctor = sanitizeSearchTerm(req.query.doctor, "doctor");
    filterConditions.push(ilike(user.name, `%${doctor}%`));
  }

  const visibilityClause = buildAppointmentSlotVisibility(req);
  if (visibilityClause) {
    filterConditions.push(visibilityClause);
  }

  const whereClause =
    filterConditions.length > 0 ? and(...filterConditions) : undefined;

  const countResult = await db
    .select({ count: sql<number>`count(*)` })
    .from(appointmentSlots)
    .leftJoin(medicalServices, eq(appointmentSlots.serviceId, medicalServices.id))
    .leftJoin(user, eq(appointmentSlots.doctorId, user.id))
    .where(whereClause);

  const totalCount = countResult[0]?.count ?? 0;

  const slotsList = await db
    .select({
      ...getTableColumns(appointmentSlots),
      medicalService: { ...getTableColumns(medicalServices) },
      doctor: doctorPublicSelection,
      bookingCount:
        sql<number>`(select count(*)::int from bookings where bookings.slot_id = ${appointmentSlots.id})`,
      remainingCapacity:
        sql<number>`${appointmentSlots.capacity} - (select count(*)::int from bookings where bookings.slot_id = ${appointmentSlots.id})`,
    })
    .from(appointmentSlots)
    .leftJoin(medicalServices, eq(appointmentSlots.serviceId, medicalServices.id))
    .leftJoin(user, eq(appointmentSlots.doctorId, user.id))
    .where(whereClause)
    .orderBy(desc(appointmentSlots.createdAt))
    .limit(limitPerPage)
    .offset(offset);

  return {
    data: slotsList,
    meta: {
      totalCount,
      currentPage,
      limitPerPage,
    },
    pagination: {
      page: currentPage,
      limit: limitPerPage,
      total: totalCount,
      totalPages: Math.ceil(totalCount / limitPerPage),
    },
  };
};

export const getAppointmentSlotDetails = async (req: Request, slotId: number) => {
  const [slotDetails] = await db
    .select({
      ...getTableColumns(appointmentSlots),
      medicalService: { ...getTableColumns(medicalServices) },
      department: { ...getTableColumns(departments) },
      doctor: doctorPublicSelection,
      bookingCount:
        sql<number>`(select count(*)::int from bookings where bookings.slot_id = ${appointmentSlots.id})`,
      remainingCapacity:
        sql<number>`${appointmentSlots.capacity} - (select count(*)::int from bookings where bookings.slot_id = ${appointmentSlots.id})`,
    })
    .from(appointmentSlots)
    .leftJoin(medicalServices, eq(appointmentSlots.serviceId, medicalServices.id))
    .leftJoin(user, eq(appointmentSlots.doctorId, user.id))
    .leftJoin(departments, eq(medicalServices.departmentId, departments.id))
    .where(eq(appointmentSlots.id, slotId));

  if (!slotDetails) {
    throw new AppError(404, "APPOINTMENT_SLOT_NOT_FOUND", "Appointment slot not found.");
  }

  assertCanReadAppointmentSlot(req, {
    status: slotDetails.status,
    doctorId: slotDetails.doctorId,
  });

  return slotDetails;
};

export const createAppointmentSlotRecord = async (input: {
  serviceId: number;
  doctorId: string;
  name: string;
  description: string | null;
  capacity: number;
  status: AppointmentSlotStatus;
  bannerUrl: string | null;
  bannerCldPubId: string | null;
  schedules: ReturnType<typeof validateSchedules>;
}) => {
  await validateAppointmentSlotDependencies(input.serviceId, input.doctorId);

  const portalCode = createPortalCode();

  const [createdSlot] = await db
    .insert(appointmentSlots)
    .values({
      serviceId: input.serviceId,
      doctorId: input.doctorId,
      name: input.name,
      description: input.description,
      capacity: input.capacity,
      status: input.status,
      bannerUrl: input.bannerUrl,
      bannerCldPubId: input.bannerCldPubId,
      portalCode,
      schedules: input.schedules,
    })
    .returning({ id: appointmentSlots.id, portalCode: appointmentSlots.portalCode });

  if (!createdSlot) {
    throw new AppError(
      500,
      "APPOINTMENT_SLOT_CREATE_FAILED",
      "Failed to create appointment slot.",
    );
  }

  return createdSlot;
};

export const validateAppointmentSlotDependencies = async (
  serviceId: number,
  doctorId: string,
) => {
  const [[service], [doctor]] = await Promise.all([
    db
      .select({ id: medicalServices.id })
      .from(medicalServices)
      .where(eq(medicalServices.id, serviceId)),
    db
      .select({ id: user.id, role: user.role })
      .from(user)
      .where(eq(user.id, doctorId)),
  ]);

  if (!service) {
    throw new AppError(404, "MEDICAL_SERVICE_NOT_FOUND", "Medical service not found.");
  }

  if (!doctor || doctor.role !== "doctor") {
    throw new AppError(404, "DOCTOR_NOT_FOUND", "Doctor record not found.");
  }
};

export const parseAppointmentSlotCreateInput = (body: Record<string, unknown>) => ({
  serviceId: parsePositiveInt(body.serviceId, "serviceId", { maximum: 1_000_000 }),
  name: sanitizeText(body.name, {
    field: "name",
    min: FIELD_LIMITS.longName.min,
    max: FIELD_LIMITS.name.max,
    pattern: TEXT_PATTERNS.serviceName,
  }),
  description: sanitizeOptionalText(body.description, {
    field: "description",
    min: FIELD_LIMITS.description.min,
    max: FIELD_LIMITS.description.max,
    pattern: TEXT_PATTERNS.descriptiveText,
  }),
  capacity: parsePositiveInt(body.capacity, "capacity", {
    maximum: FIELD_LIMITS.slotCapacity.max,
    fallback: 20,
  }),
  status: assertAppointmentSlotStatus(body.status ?? APPOINTMENT_SLOT_STATUSES[0]),
  bannerUrl: sanitizeOptionalText(body.bannerUrl, {
    field: "bannerUrl",
    min: FIELD_LIMITS.bannerUrl.min,
    max: FIELD_LIMITS.bannerUrl.max,
    pattern: TEXT_PATTERNS.cloudinaryDeliveryUrl,
  }),
  bannerCldPubId: sanitizeOptionalText(body.bannerCldPubId, {
    field: "bannerCldPubId",
    min: FIELD_LIMITS.cloudinaryPublicId.min,
    max: FIELD_LIMITS.cloudinaryPublicId.max,
    pattern: TEXT_PATTERNS.cloudinaryPublicId,
  }),
  schedules: validateSchedules(body.schedules),
});
