import express from "express";

import { auditError, auditInfo } from "../lib/audit.js";
import { asAppError, buildClientErrorResponse } from "../lib/http.js";
import {
  createDepartmentRecord,
  getDepartmentDetail,
  listDepartmentAppointmentSlots,
  listDepartmentMedicalServices,
  listDepartmentUsers,
  listDepartments,
} from "../services/departments.js";

const router = express.Router();

router.get("/", async (req, res) => {
  try {
    const result = await listDepartments(req);

    auditInfo(req, "DEPARTMENTS_LIST_READ", "department", {
      total: result.pagination.total,
      page: result.pagination.page,
      limit: result.pagination.limit,
    });

    res.status(200).json(result);
  } catch (error) {
    auditError(req, "DEPARTMENTS_LIST_READ_FAILED", error, "department");
    const response = buildClientErrorResponse(asAppError(error));
    res.status(response.statusCode).json(response.body);
  }
});

router.post("/", async (req, res) => {
  try {
    const createdDepartment = await createDepartmentRecord(
      req,
      req.body as Record<string, unknown>,
    );

    auditInfo(req, "DEPARTMENT_CREATED", "department", {
      departmentId: createdDepartment.id,
      code: createdDepartment.code,
    });

    res.status(201).json({ data: createdDepartment });
  } catch (error) {
    auditError(req, "DEPARTMENT_CREATE_FAILED", error, "department");
    const response = buildClientErrorResponse(asAppError(error));
    res.status(response.statusCode).json(response.body);
  }
});

router.get("/:id", async (req, res) => {
  try {
    const result = await getDepartmentDetail(req, req.params.id);

    auditInfo(req, "DEPARTMENT_DETAIL_READ", "department", {
      departmentId: result.data.department.id,
    });

    res.status(200).json(result);
  } catch (error) {
    auditError(req, "DEPARTMENT_DETAIL_READ_FAILED", error, "department");
    const response = buildClientErrorResponse(asAppError(error));
    res.status(response.statusCode).json(response.body);
  }
});

router.get("/:id/medical-services", async (req, res) => {
  try {
    const result = await listDepartmentMedicalServices(req, req.params.id);

    auditInfo(req, "DEPARTMENT_MEDICAL_SERVICES_READ", "medical_service", {
      total: result.pagination.total,
      page: result.pagination.page,
      limit: result.pagination.limit,
    });

    res.status(200).json(result);
  } catch (error) {
    auditError(req, "DEPARTMENT_MEDICAL_SERVICES_READ_FAILED", error, "medical_service");
    const response = buildClientErrorResponse(asAppError(error));
    res.status(response.statusCode).json(response.body);
  }
});

router.get("/:id/appointment-slots", async (req, res) => {
  try {
    const result = await listDepartmentAppointmentSlots(req, req.params.id);

    auditInfo(req, "DEPARTMENT_APPOINTMENT_SLOTS_READ", "appointment_slot", {
      total: result.pagination.total,
      page: result.pagination.page,
      limit: result.pagination.limit,
    });

    res.status(200).json(result);
  } catch (error) {
    auditError(req, "DEPARTMENT_APPOINTMENT_SLOTS_READ_FAILED", error, "appointment_slot");
    const response = buildClientErrorResponse(asAppError(error));
    res.status(response.statusCode).json(response.body);
  }
});

router.get("/:id/users", async (req, res) => {
  try {
    const result = await listDepartmentUsers(req, req.params.id);

    auditInfo(req, "DEPARTMENT_USERS_READ", "user", {
      departmentId: result.departmentId,
      role: result.role,
      total: result.pagination.total,
      page: result.pagination.page,
      limit: result.pagination.limit,
    });

    res.status(200).json({
      data: result.data,
      pagination: result.pagination,
    });
  } catch (error) {
    auditError(req, "DEPARTMENT_USERS_READ_FAILED", error, "user");
    const response = buildClientErrorResponse(asAppError(error));
    res.status(response.statusCode).json(response.body);
  }
});

export default router;
