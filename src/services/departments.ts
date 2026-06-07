import { and, desc, eq, getTableColumns, ilike, or, sql } from "drizzle-orm";
import type { Request } from "express";

import { db } from "../db/index.js";
import {
  appointmentSlots,
  bookings,
  departments,
  medicalServices,
} from "../db/schema/index.js";
import { user } from "../db/schema/auth.js";
import {
  assertCanReadDepartmentUsers,
  requireAuthenticated,
  requireDepartmentManager,
} from "../lib/authorization.js";
import { buildDataResponse, buildPaginatedResponse } from "../lib/api-response.js";
import { AppError } from "../lib/http.js";
import {
  doctorDirectorySelection,
  doctorPublicSelection,
  patientReferenceSelection,
} from "../lib/user-selectors.js";
import {
  assertEnumValue,
  parsePositiveInt,
  sanitizeOptionalText,
  sanitizeSearchTerm,
  sanitizeText,
} from "../lib/validation.js";

const departmentCodePattern = /^[A-Z0-9-]+$/;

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

const parseDepartmentId = (value: unknown) =>
  parsePositiveInt(value, "departmentId", { maximum: 1_000_000 });

export const listDepartments = async (req: Request) => {
  requireAuthenticated(req, "view departments");
  const { page, limit, offset } = paginationFromQuery(req.query);
  const filters = [];

  if (req.query.search != null && req.query.search !== "") {
    const search = sanitizeSearchTerm(req.query.search);
    filters.push(
      or(
        ilike(departments.name, `%${search}%`),
        ilike(departments.code, `%${search}%`),
      ),
    );
  }

  const whereClause = filters.length ? and(...filters) : undefined;

  const [countResult, data] = await Promise.all([
    db.select({ count: sql<number>`count(*)` }).from(departments).where(whereClause),
    db
      .select({
        ...getTableColumns(departments),
        totalMedicalServices: sql<number>`count(${medicalServices.id})`,
      })
      .from(departments)
      .leftJoin(medicalServices, eq(medicalServices.departmentId, departments.id))
      .where(whereClause)
      .groupBy(departments.id)
      .orderBy(desc(departments.createdAt))
      .limit(limit)
      .offset(offset),
  ]);

  return buildPaginatedResponse(data, page, limit, countResult[0]?.count ?? 0);
};

export const createDepartmentRecord = async (
  req: Request,
  body: Record<string, unknown>,
) => {
  requireDepartmentManager(req, "create departments");
  const code = sanitizeText(body.code, {
    field: "code",
    min: 2,
    max: 32,
    uppercase: true,
    pattern: departmentCodePattern,
  });
  const name = sanitizeText(body.name, {
    field: "name",
    min: 2,
    max: 120,
    pattern: /^[A-Za-z0-9\s&(),./-]+$/,
  });
  const description = sanitizeOptionalText(body.description, {
    field: "description",
    max: 600,
    pattern: /^[A-Za-z0-9\s&(),./:'"-]+$/,
  });

  const [createdDepartment] = await db
    .insert(departments)
    .values({ code, name, description })
    .returning({ id: departments.id, code: departments.code });

  if (!createdDepartment) {
    throw new AppError(500, "DEPARTMENT_CREATE_FAILED", "Failed to create department.");
  }

  return createdDepartment;
};

export const getDepartmentDetail = async (req: Request, departmentIdInput: unknown) => {
  requireAuthenticated(req, "view departments");
  const departmentId = parseDepartmentId(departmentIdInput);

  const [department] = await db
    .select()
    .from(departments)
    .where(eq(departments.id, departmentId));

  if (!department) {
    throw new AppError(404, "DEPARTMENT_NOT_FOUND", "Department not found.");
  }

  const [servicesCount, slotsCount, doctorsCount, patientsCount] = await Promise.all([
    db
      .select({ count: sql<number>`count(*)` })
      .from(medicalServices)
      .where(eq(medicalServices.departmentId, departmentId)),
    db
      .select({ count: sql<number>`count(${appointmentSlots.id})` })
      .from(appointmentSlots)
      .leftJoin(medicalServices, eq(appointmentSlots.serviceId, medicalServices.id))
      .where(eq(medicalServices.departmentId, departmentId)),
    db
      .select({ count: sql<number>`count(distinct ${user.id})` })
      .from(user)
      .leftJoin(appointmentSlots, eq(user.id, appointmentSlots.doctorId))
      .leftJoin(medicalServices, eq(appointmentSlots.serviceId, medicalServices.id))
      .where(and(eq(user.role, "doctor"), eq(medicalServices.departmentId, departmentId))),
    db
      .select({ count: sql<number>`count(distinct ${user.id})` })
      .from(user)
      .leftJoin(bookings, eq(user.id, bookings.patientId))
      .leftJoin(appointmentSlots, eq(bookings.slotId, appointmentSlots.id))
      .leftJoin(medicalServices, eq(appointmentSlots.serviceId, medicalServices.id))
      .where(and(eq(user.role, "patient"), eq(medicalServices.departmentId, departmentId))),
  ]);

  return buildDataResponse({
    department,
    totals: {
      medicalServices: servicesCount[0]?.count ?? 0,
      appointmentSlots: slotsCount[0]?.count ?? 0,
      doctors: doctorsCount[0]?.count ?? 0,
      patients: patientsCount[0]?.count ?? 0,
    },
  });
};

export const listDepartmentMedicalServices = async (
  req: Request,
  departmentIdInput: unknown,
) => {
  requireAuthenticated(req, "view department services");
  const departmentId = parseDepartmentId(departmentIdInput);
  const { page, limit, offset } = paginationFromQuery(req.query);

  const [countResult, data] = await Promise.all([
    db
      .select({ count: sql<number>`count(*)` })
      .from(medicalServices)
      .where(eq(medicalServices.departmentId, departmentId)),
    db
      .select({ ...getTableColumns(medicalServices) })
      .from(medicalServices)
      .where(eq(medicalServices.departmentId, departmentId))
      .orderBy(desc(medicalServices.createdAt))
      .limit(limit)
      .offset(offset),
  ]);

  return buildPaginatedResponse(data, page, limit, countResult[0]?.count ?? 0);
};

export const listDepartmentAppointmentSlots = async (
  req: Request,
  departmentIdInput: unknown,
) => {
  requireAuthenticated(req, "view department appointment slots");
  const departmentId = parseDepartmentId(departmentIdInput);
  const { page, limit, offset } = paginationFromQuery(req.query);

  const [countResult, data] = await Promise.all([
    db
      .select({ count: sql<number>`count(${appointmentSlots.id})` })
      .from(appointmentSlots)
      .leftJoin(medicalServices, eq(appointmentSlots.serviceId, medicalServices.id))
      .where(eq(medicalServices.departmentId, departmentId)),
    db
      .select({
        ...getTableColumns(appointmentSlots),
        medicalService: { ...getTableColumns(medicalServices) },
        doctor: doctorPublicSelection,
      })
      .from(appointmentSlots)
      .leftJoin(medicalServices, eq(appointmentSlots.serviceId, medicalServices.id))
      .leftJoin(user, eq(appointmentSlots.doctorId, user.id))
      .where(eq(medicalServices.departmentId, departmentId))
      .orderBy(desc(appointmentSlots.createdAt))
      .limit(limit)
      .offset(offset),
  ]);

  return buildPaginatedResponse(data, page, limit, countResult[0]?.count ?? 0);
};

export const listDepartmentUsers = async (req: Request, departmentIdInput: unknown) => {
  const departmentId = parseDepartmentId(departmentIdInput);
  const role = assertEnumValue(req.query.role, ["doctor", "patient"] as const, "role");
  assertCanReadDepartmentUsers(req, role);
  const { page, limit, offset } = paginationFromQuery(req.query);

  const [countResult, data] =
    role === "doctor"
      ? await Promise.all([
          db
            .select({ count: sql<number>`count(distinct ${user.id})` })
            .from(user)
            .leftJoin(appointmentSlots, eq(user.id, appointmentSlots.doctorId))
            .leftJoin(medicalServices, eq(appointmentSlots.serviceId, medicalServices.id))
            .where(and(eq(user.role, role), eq(medicalServices.departmentId, departmentId))),
          db
            .select({ ...doctorDirectorySelection })
            .from(user)
            .leftJoin(appointmentSlots, eq(user.id, appointmentSlots.doctorId))
            .leftJoin(medicalServices, eq(appointmentSlots.serviceId, medicalServices.id))
            .where(and(eq(user.role, role), eq(medicalServices.departmentId, departmentId)))
            .groupBy(user.id, user.name, user.image, user.role, user.createdAt)
            .orderBy(desc(user.createdAt))
            .limit(limit)
            .offset(offset),
        ])
      : await Promise.all([
          db
            .select({ count: sql<number>`count(distinct ${user.id})` })
            .from(user)
            .leftJoin(bookings, eq(user.id, bookings.patientId))
            .leftJoin(appointmentSlots, eq(bookings.slotId, appointmentSlots.id))
            .leftJoin(medicalServices, eq(appointmentSlots.serviceId, medicalServices.id))
            .where(and(eq(user.role, role), eq(medicalServices.departmentId, departmentId))),
          db
            .select({ ...patientReferenceSelection })
            .from(user)
            .leftJoin(bookings, eq(user.id, bookings.patientId))
            .leftJoin(appointmentSlots, eq(bookings.slotId, appointmentSlots.id))
            .leftJoin(medicalServices, eq(appointmentSlots.serviceId, medicalServices.id))
            .where(and(eq(user.role, role), eq(medicalServices.departmentId, departmentId)))
            .groupBy(user.id, user.name, user.role)
            .orderBy(desc(user.createdAt))
            .limit(limit)
            .offset(offset),
        ]);

  return {
    ...buildPaginatedResponse(data, page, limit, countResult[0]?.count ?? 0),
    role,
    departmentId,
  };
};
