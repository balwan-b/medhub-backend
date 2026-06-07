import { and, desc, eq, getTableColumns, ilike, or, sql } from "drizzle-orm";
import type { Request } from "express";

import { db } from "../db/index.js";
import {
  appointmentSlots,
  bookings,
  departments,
  medicalServices,
} from "../db/schema/index.js";
import { roleEnum, user } from "../db/schema/auth.js";
import {
  assertCanListUsers,
  assertCanReadUserRecord,
  assertCanReadUserRelatedRecords,
  getAuthenticatedActor,
  requireAuthenticated,
} from "../lib/authorization.js";
import { AppError } from "../lib/http.js";
import {
  resolveUserDirectorySelection,
  selfUserSelection,
} from "../lib/user-selectors.js";
import {
  assertEnumValue,
  parsePositiveInt,
  sanitizeSearchTerm,
  validateIdentifier,
} from "../lib/validation.js";

const paginationFromQuery = (query: Record<string, unknown>) => {
  const page = parsePositiveInt(query.page, "page", {
    fallback: 1,
    maximum: 10_000,
  });
  const limit = parsePositiveInt(query.limit, "limit", {
    fallback: 10,
    maximum: 100,
  });

  return {
    page,
    limit,
    offset: (page - 1) * limit,
  };
};

const buildPagination = (page: number, limit: number, total: number) => ({
  page,
  limit,
  total,
  totalPages: limit > 0 ? Math.ceil(total / limit) : 0,
});

const getUserRole = async (userId: string) => {
  const [record] = await db
    .select({ id: user.id, role: user.role })
    .from(user)
    .where(eq(user.id, userId));

  return record;
};

const getRelatedUserOrThrow = async (req: Request, userId: string) => {
  const record = await getUserRole(userId);

  if (!record) {
    throw new AppError(404, "USER_NOT_FOUND", "User not found.");
  }

  assertCanReadUserRelatedRecords(req, record);
  return record;
};

const buildEmptyRelationshipResponse = () => ({
  data: [],
  pagination: {
    page: 1,
    limit: 0,
    total: 0,
    totalPages: 0,
  },
});

export const listUsers = async (req: Request) => {
  const requestedRole =
    req.query.role != null && req.query.role !== ""
      ? assertEnumValue(req.query.role, roleEnum.enumValues, "role")
      : undefined;
  const actor = assertCanListUsers(req, requestedRole);
  const { page, limit, offset } = paginationFromQuery(req.query);
  const filters = [];

  if (req.query.search != null && req.query.search !== "") {
    const search = sanitizeSearchTerm(req.query.search);
    filters.push(or(ilike(user.name, `%${search}%`), ilike(user.email, `%${search}%`)));
  }

  if (requestedRole) {
    filters.push(eq(user.role, requestedRole));
  }

  const whereClause = filters.length > 0 ? and(...filters) : undefined;

  const [countResult] = await db
    .select({ count: sql<number>`count(*)` })
    .from(user)
    .where(whereClause);

  const usersList = await db
    .select(resolveUserDirectorySelection(actor.role, requestedRole))
    .from(user)
    .where(whereClause)
    .orderBy(desc(user.createdAt))
    .limit(limit)
    .offset(offset);

  return {
    data: usersList,
    pagination: buildPagination(page, limit, countResult?.count ?? 0),
  };
};

export const getUserDetail = async (req: Request, userIdInput: unknown) => {
  const userId = validateIdentifier(userIdInput, "userId");
  const actor = getAuthenticatedActor(req);

  const [record] = await db
    .select(actor.role === "admin" || actor.id === userId ? selfUserSelection : resolveUserDirectorySelection(actor.role, "doctor"))
    .from(user)
    .where(eq(user.id, userId));

  if (!record) {
    throw new AppError(404, "USER_NOT_FOUND", "User not found.");
  }

  assertCanReadUserRecord(req, { id: record.id, role: record.role });
  return record;
};

export const getUserDepartments = async (req: Request, userIdInput: unknown) => {
  const userId = validateIdentifier(userIdInput, "userId");
  const { page, limit, offset } = paginationFromQuery(req.query);
  const record = await getRelatedUserOrThrow(req, userId);

  if (record.role !== "doctor" && record.role !== "patient") {
    return buildEmptyRelationshipResponse();
  }

  const [countResult] =
    record.role === "doctor"
      ? await db
          .select({ count: sql<number>`count(distinct ${departments.id})` })
          .from(departments)
          .leftJoin(medicalServices, eq(medicalServices.departmentId, departments.id))
          .leftJoin(appointmentSlots, eq(appointmentSlots.serviceId, medicalServices.id))
          .where(eq(appointmentSlots.doctorId, userId))
      : await db
          .select({ count: sql<number>`count(distinct ${departments.id})` })
          .from(departments)
          .leftJoin(medicalServices, eq(medicalServices.departmentId, departments.id))
          .leftJoin(appointmentSlots, eq(appointmentSlots.serviceId, medicalServices.id))
          .leftJoin(bookings, eq(bookings.slotId, appointmentSlots.id))
          .where(eq(bookings.patientId, userId));

  const data =
    record.role === "doctor"
      ? await db
          .select({ ...getTableColumns(departments) })
          .from(departments)
          .leftJoin(medicalServices, eq(medicalServices.departmentId, departments.id))
          .leftJoin(appointmentSlots, eq(appointmentSlots.serviceId, medicalServices.id))
          .where(eq(appointmentSlots.doctorId, userId))
          .groupBy(
            departments.id,
            departments.code,
            departments.name,
            departments.description,
            departments.createdAt,
            departments.updatedAt,
          )
          .orderBy(desc(departments.createdAt))
          .limit(limit)
          .offset(offset)
      : await db
          .select({ ...getTableColumns(departments) })
          .from(departments)
          .leftJoin(medicalServices, eq(medicalServices.departmentId, departments.id))
          .leftJoin(appointmentSlots, eq(appointmentSlots.serviceId, medicalServices.id))
          .leftJoin(bookings, eq(bookings.slotId, appointmentSlots.id))
          .where(eq(bookings.patientId, userId))
          .groupBy(
            departments.id,
            departments.code,
            departments.name,
            departments.description,
            departments.createdAt,
            departments.updatedAt,
          )
          .orderBy(desc(departments.createdAt))
          .limit(limit)
          .offset(offset);

  return {
    data,
    pagination: buildPagination(page, limit, countResult?.count ?? 0),
    role: record.role,
    userId,
  };
};

export const getUserMedicalServices = async (
  req: Request,
  userIdInput: unknown,
) => {
  const userId = validateIdentifier(userIdInput, "userId");
  const { page, limit, offset } = paginationFromQuery(req.query);
  const record = await getRelatedUserOrThrow(req, userId);

  if (record.role !== "doctor" && record.role !== "patient") {
    return buildEmptyRelationshipResponse();
  }

  const [countResult] =
    record.role === "doctor"
      ? await db
          .select({ count: sql<number>`count(distinct ${medicalServices.id})` })
          .from(medicalServices)
          .leftJoin(appointmentSlots, eq(appointmentSlots.serviceId, medicalServices.id))
          .where(eq(appointmentSlots.doctorId, userId))
      : await db
          .select({ count: sql<number>`count(distinct ${medicalServices.id})` })
          .from(medicalServices)
          .leftJoin(appointmentSlots, eq(appointmentSlots.serviceId, medicalServices.id))
          .leftJoin(bookings, eq(bookings.slotId, appointmentSlots.id))
          .where(eq(bookings.patientId, userId));

  const data =
    record.role === "doctor"
      ? await db
          .select({
            ...getTableColumns(medicalServices),
            department: { ...getTableColumns(departments) },
          })
          .from(medicalServices)
          .leftJoin(departments, eq(medicalServices.departmentId, departments.id))
          .leftJoin(appointmentSlots, eq(appointmentSlots.serviceId, medicalServices.id))
          .where(eq(appointmentSlots.doctorId, userId))
          .groupBy(
            medicalServices.id,
            medicalServices.departmentId,
            medicalServices.name,
            medicalServices.code,
            medicalServices.description,
            medicalServices.createdAt,
            medicalServices.updatedAt,
            departments.id,
            departments.code,
            departments.name,
            departments.description,
            departments.createdAt,
            departments.updatedAt,
          )
          .orderBy(desc(medicalServices.createdAt))
          .limit(limit)
          .offset(offset)
      : await db
          .select({
            ...getTableColumns(medicalServices),
            department: { ...getTableColumns(departments) },
          })
          .from(medicalServices)
          .leftJoin(departments, eq(medicalServices.departmentId, departments.id))
          .leftJoin(appointmentSlots, eq(appointmentSlots.serviceId, medicalServices.id))
          .leftJoin(bookings, eq(bookings.slotId, appointmentSlots.id))
          .where(eq(bookings.patientId, userId))
          .groupBy(
            medicalServices.id,
            medicalServices.departmentId,
            medicalServices.name,
            medicalServices.code,
            medicalServices.description,
            medicalServices.createdAt,
            medicalServices.updatedAt,
            departments.id,
            departments.code,
            departments.name,
            departments.description,
            departments.createdAt,
            departments.updatedAt,
          )
          .orderBy(desc(medicalServices.createdAt))
          .limit(limit)
          .offset(offset);

  return {
    data,
    pagination: buildPagination(page, limit, countResult?.count ?? 0),
    role: record.role,
    userId,
  };
};

export const getUserAppointmentSlots = async (
  req: Request,
  userIdInput: unknown,
) => {
  const userId = validateIdentifier(userIdInput, "userId");
  const { page, limit, offset } = paginationFromQuery(req.query);
  const record = await getRelatedUserOrThrow(req, userId);

  if (record.role !== "doctor" && record.role !== "patient") {
    return buildEmptyRelationshipResponse();
  }

  const [countResult] =
    record.role === "doctor"
      ? await db
          .select({ count: sql<number>`count(distinct ${appointmentSlots.id})` })
          .from(appointmentSlots)
          .where(eq(appointmentSlots.doctorId, userId))
      : await db
          .select({ count: sql<number>`count(distinct ${appointmentSlots.id})` })
          .from(appointmentSlots)
          .leftJoin(bookings, eq(bookings.slotId, appointmentSlots.id))
          .where(eq(bookings.patientId, userId));

  const slotSelection = {
    id: appointmentSlots.id,
    createdAt: appointmentSlots.createdAt,
    updatedAt: appointmentSlots.updatedAt,
    name: appointmentSlots.name,
    description: appointmentSlots.description,
    status: appointmentSlots.status,
    capacity: appointmentSlots.capacity,
    bannerUrl: appointmentSlots.bannerUrl,
    schedules: appointmentSlots.schedules,
    medicalService: { ...getTableColumns(medicalServices) },
  };

  const data =
    record.role === "doctor"
      ? await db
          .select(slotSelection)
          .from(appointmentSlots)
          .leftJoin(medicalServices, eq(appointmentSlots.serviceId, medicalServices.id))
          .where(eq(appointmentSlots.doctorId, userId))
          .orderBy(desc(appointmentSlots.createdAt))
          .limit(limit)
          .offset(offset)
      : await db
          .select(slotSelection)
          .from(appointmentSlots)
          .leftJoin(medicalServices, eq(appointmentSlots.serviceId, medicalServices.id))
          .leftJoin(bookings, eq(bookings.slotId, appointmentSlots.id))
          .where(eq(bookings.patientId, userId))
          .groupBy(
            appointmentSlots.id,
            appointmentSlots.serviceId,
            appointmentSlots.doctorId,
            appointmentSlots.name,
            appointmentSlots.bannerUrl,
            appointmentSlots.capacity,
            appointmentSlots.description,
            appointmentSlots.status,
            appointmentSlots.schedules,
            appointmentSlots.createdAt,
            appointmentSlots.updatedAt,
            medicalServices.id,
            medicalServices.departmentId,
            medicalServices.name,
            medicalServices.code,
            medicalServices.description,
            medicalServices.createdAt,
            medicalServices.updatedAt,
          )
          .orderBy(desc(appointmentSlots.createdAt))
          .limit(limit)
          .offset(offset);

  return {
    data,
    pagination: buildPagination(page, limit, countResult?.count ?? 0),
    role: record.role,
    userId,
  };
};
