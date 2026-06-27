import express from "express";

import { auditInfo } from "../lib/audit.js";
import { asyncHandler } from "../lib/async-handler.js";
import {
  buildPaginatedResponse,
  buildDataResponse,
} from "../lib/api-response.js";
import {
  createDepartmentRecord,
  getDepartmentDetail,
  listDepartmentAppointmentSlots,
  listDepartmentMedicalServices,
  listDepartmentUsers,
  listDepartments,
} from "../services/departments.js";

const router = express.Router();

router.get(
  "/",
  asyncHandler(async (req, res) => {
    const result = await listDepartments(req);

    auditInfo(req, "DEPARTMENTS_LIST_READ", "department", {
      total: result.pagination.total,
      page: result.pagination.page,
      limit: result.pagination.limit,
    });

    res
      .status(200)
      .json(
        buildPaginatedResponse(
          result.data,
          result.pagination.page,
          result.pagination.limit,
          result.pagination.total,
        ),
      );
  }),
);

router.post(
  "/",
  asyncHandler(async (req, res) => {
    const createdDepartment = await createDepartmentRecord(
      req,
      req.body as Record<string, unknown>,
    );

    auditInfo(req, "DEPARTMENT_CREATED", "department", {
      departmentId: createdDepartment.id,
      code: createdDepartment.code,
    });

    res.status(201).json(buildDataResponse(createdDepartment));
  }),
);

router.get(
  "/:id",
  asyncHandler(async (req, res) => {
    const result = await getDepartmentDetail(req, req.params.id);

    auditInfo(req, "DEPARTMENT_DETAIL_READ", "department", {
      departmentId: result.data.department.id,
    });

    res.status(200).json(result);
  }),
);

router.get(
  "/:id/medical-services",
  asyncHandler(async (req, res) => {
    const result = await listDepartmentMedicalServices(req, req.params.id);

    auditInfo(req, "DEPARTMENT_MEDICAL_SERVICES_READ", "medical_service", {
      total: result.pagination.total,
      page: result.pagination.page,
      limit: result.pagination.limit,
    });

    res
      .status(200)
      .json(
        buildPaginatedResponse(
          result.data,
          result.pagination.page,
          result.pagination.limit,
          result.pagination.total,
        ),
      );
  }),
);

router.get(
  "/:id/appointment-slots",
  asyncHandler(async (req, res) => {
    const result = await listDepartmentAppointmentSlots(req, req.params.id);

    auditInfo(req, "DEPARTMENT_APPOINTMENT_SLOTS_READ", "appointment_slot", {
      total: result.pagination.total,
      page: result.pagination.page,
      limit: result.pagination.limit,
    });

    res
      .status(200)
      .json(
        buildPaginatedResponse(
          result.data,
          result.pagination.page,
          result.pagination.limit,
          result.pagination.total,
        ),
      );
  }),
);

router.get(
  "/:id/users",
  asyncHandler(async (req, res) => {
    const result = await listDepartmentUsers(req, req.params.id);

    auditInfo(req, "DEPARTMENT_USERS_READ", "user", {
      departmentId: result.departmentId,
      role: result.role,
      total: result.pagination.total,
      page: result.pagination.page,
      limit: result.pagination.limit,
    });

    res
      .status(200)
      .json(
        buildPaginatedResponse(
          result.data,
          result.pagination.page,
          result.pagination.limit,
          result.pagination.total,
        ),
      );
  }),
);

export default router;
