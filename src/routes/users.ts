import express from "express";

import { auditError, auditInfo } from "../lib/audit.js";
import { asAppError, buildClientErrorResponse } from "../lib/http.js";
import {
  getUserAppointmentSlots,
  getUserDepartments,
  getUserDetail,
  getUserMedicalServices,
  listUsers,
} from "../services/users.js";

const router = express.Router();

router.get("/", async (req, res) => {
  try {
    const result = await listUsers(req);

    auditInfo(req, "USERS_LIST_READ", "user", {
      total: result.pagination.total,
      page: result.pagination.page,
      limit: result.pagination.limit,
    });

    res.status(200).json(result);
  } catch (error) {
    auditError(req, "USERS_LIST_READ_FAILED", error, "user");
    const response = buildClientErrorResponse(asAppError(error));
    res.status(response.statusCode).json(response.body);
  }
});

router.get("/:id", async (req, res) => {
  try {
    const record = await getUserDetail(req, req.params.id);

    auditInfo(req, "USER_DETAIL_READ", "user", {
      userId: record.id,
      role: record.role,
    });

    res.status(200).json({ data: record });
  } catch (error) {
    auditError(req, "USER_DETAIL_READ_FAILED", error, "user");
    const response = buildClientErrorResponse(asAppError(error));
    res.status(response.statusCode).json(response.body);
  }
});

router.get("/:id/departments", async (req, res) => {
  try {
    const result = await getUserDepartments(req, req.params.id);

    auditInfo(req, "USER_DEPARTMENTS_READ", "department", {
      total: result.pagination.total,
      page: result.pagination.page,
      limit: result.pagination.limit,
      userId: "userId" in result ? result.userId : undefined,
      role: "role" in result ? result.role : undefined,
    });

    res.status(200).json(result);
  } catch (error) {
    auditError(req, "USER_DEPARTMENTS_READ_FAILED", error, "department");
    const response = buildClientErrorResponse(asAppError(error));
    res.status(response.statusCode).json(response.body);
  }
});

router.get("/:id/medical-services", async (req, res) => {
  try {
    const result = await getUserMedicalServices(req, req.params.id);

    auditInfo(req, "USER_MEDICAL_SERVICES_READ", "medical_service", {
      total: result.pagination.total,
      page: result.pagination.page,
      limit: result.pagination.limit,
      userId: "userId" in result ? result.userId : undefined,
      role: "role" in result ? result.role : undefined,
    });

    res.status(200).json(result);
  } catch (error) {
    auditError(req, "USER_MEDICAL_SERVICES_READ_FAILED", error, "medical_service");
    const response = buildClientErrorResponse(asAppError(error));
    res.status(response.statusCode).json(response.body);
  }
});

router.get("/:id/appointment-slots", async (req, res) => {
  try {
    const result = await getUserAppointmentSlots(req, req.params.id);

    auditInfo(req, "USER_APPOINTMENT_SLOTS_READ", "appointment_slot", {
      total: result.pagination.total,
      page: result.pagination.page,
      limit: result.pagination.limit,
      userId: "userId" in result ? result.userId : undefined,
      role: "role" in result ? result.role : undefined,
    });

    res.status(200).json(result);
  } catch (error) {
    auditError(req, "USER_APPOINTMENT_SLOTS_READ_FAILED", error, "appointment_slot");
    const response = buildClientErrorResponse(asAppError(error));
    res.status(response.statusCode).json(response.body);
  }
});

export default router;
