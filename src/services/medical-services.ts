import { and, desc, eq, getTableColumns, ilike, or, sql } from "drizzle-orm";
import type { Request } from "express";

import { db } from "../db/index.js";
import { departments, medicalServices } from "../db/schema/index.js";
import {
  requireClinicalCatalogAccess,
  requireClinicalServiceManager,
} from "../lib/authorization.js";
import { buildDataResponse, buildPaginatedResponse } from "../lib/api-response.js";
import { FIELD_LIMITS, TEXT_PATTERNS } from "../lib/field-policies.js";
import { AppError } from "../lib/http.js";
import {
  parsePositiveInt,
  sanitizeOptionalText,
  sanitizeSearchTerm,
  sanitizeText,
} from "../lib/validation.js";

const medicalServiceSelection = {
  ...getTableColumns(medicalServices),
  department: { ...getTableColumns(departments) },
} as const;

export const listMedicalServices = async (req: Request) => {
  requireClinicalCatalogAccess(req, "view medical services");
  const page = parsePositiveInt(req.query.page, "page", {
    fallback: 1,
    maximum: 10_000,
  });
  const limit = parsePositiveInt(req.query.limit, "limit", {
    fallback: 10,
    maximum: 100,
  });
  const offset = (page - 1) * limit;

  const filters = [];

  if (req.query.search) {
    const search = sanitizeSearchTerm(req.query.search);
    filters.push(
      or(
        ilike(medicalServices.name, `%${search}%`),
        ilike(medicalServices.code, `%${search}%`),
      ),
    );
  }

  if (req.query.department) {
    const department = sanitizeSearchTerm(req.query.department, "department");
    filters.push(
      or(
        ilike(departments.name, `%${department}%`),
        ilike(departments.code, `%${department}%`),
      ),
    );
  }

  const whereClause = filters.length > 0 ? and(...filters) : undefined;

  const [countResult, data] = await Promise.all([
    db
      .select({ count: sql<number>`count(*)` })
      .from(medicalServices)
      .leftJoin(departments, eq(medicalServices.departmentId, departments.id))
      .where(whereClause),
    db
      .select(medicalServiceSelection)
      .from(medicalServices)
      .leftJoin(departments, eq(medicalServices.departmentId, departments.id))
      .where(whereClause)
      .orderBy(desc(medicalServices.createdAt))
      .limit(limit)
      .offset(offset),
  ]);

  return buildPaginatedResponse(data, page, limit, countResult[0]?.count ?? 0);
};

export const createMedicalServiceRecord = async (
  req: Request,
  body: Record<string, unknown>,
) => {
  requireClinicalServiceManager(req, "create medical services");
  const departmentId = parsePositiveInt(body.departmentId, "departmentId", {
    maximum: 1_000_000,
  });
  const code = sanitizeText(body.code, {
    field: "code",
    min: FIELD_LIMITS.code.min,
    max: FIELD_LIMITS.code.max,
    uppercase: true,
    pattern: TEXT_PATTERNS.uppercaseCode,
  });
  const name = sanitizeText(body.name, {
    field: "name",
    min: FIELD_LIMITS.longName.min,
    max: FIELD_LIMITS.longName.max,
    pattern: TEXT_PATTERNS.serviceName,
  });
  const description = sanitizeOptionalText(body.description, {
    field: "description",
    min: FIELD_LIMITS.description.min,
    max: FIELD_LIMITS.description.max,
    pattern: TEXT_PATTERNS.descriptiveText,
  });

  const [department] = await db
    .select({ id: departments.id })
    .from(departments)
    .where(eq(departments.id, departmentId));

  if (!department) {
    throw new AppError(404, "DEPARTMENT_NOT_FOUND", "Department not found.");
  }

  const [createdService] = await db
    .insert(medicalServices)
    .values({ departmentId, code, name, description })
    .returning({ id: medicalServices.id, code: medicalServices.code });

  if (!createdService) {
    throw new AppError(
      500,
      "MEDICAL_SERVICE_CREATE_FAILED",
      "Failed to create medical service.",
    );
  }

  return createdService;
};

export const getMedicalServiceDetail = async (req: Request, serviceIdInput: unknown) => {
  requireClinicalCatalogAccess(req, "view medical services");
  const serviceId = parsePositiveInt(serviceIdInput, "medical service id", {
    maximum: 1_000_000,
  });

  const [service] = await db
    .select(medicalServiceSelection)
    .from(medicalServices)
    .leftJoin(departments, eq(medicalServices.departmentId, departments.id))
    .where(eq(medicalServices.id, serviceId));

  if (!service) {
    throw new AppError(404, "MEDICAL_SERVICE_NOT_FOUND", "Medical service not found.");
  }

  return buildDataResponse(service);
};
