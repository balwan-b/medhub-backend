import express from "express";

import { auditInfo } from "../lib/audit.js";
import { asyncHandler } from "../lib/async-handler.js";
import {
  buildPaginatedResponse,
  buildDataResponse,
} from "../lib/api-response.js";
import {
  getUserAppointmentSlots,
  getUserDepartments,
  getUserDetail,
  getUserMedicalServices,
  listUsers,
} from "../services/users.js";

const router = express.Router();

router.get(
  "/",
  asyncHandler(async (req, res) => {
    const result = await listUsers(req);

    auditInfo(req, "USERS_LIST_READ", "user", {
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
  "/:id",
  asyncHandler(async (req, res) => {
    const record = await getUserDetail(req, req.params.id);

    auditInfo(req, "USER_DETAIL_READ", "user", {
      userId: record.id,
      role: record.role,
    });

    res.status(200).json(buildDataResponse(record));
  }),
);

router.get(
  "/:id/departments",
  asyncHandler(async (req, res) => {
    const result = await getUserDepartments(req, req.params.id);

    auditInfo(req, "USER_DEPARTMENTS_READ", "department", {
      total: result.pagination.total,
      page: result.pagination.page,
      limit: result.pagination.limit,
      userId: "userId" in result ? result.userId : undefined,
      role: "role" in result ? result.role : undefined,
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
  "/:id/medical-services",
  asyncHandler(async (req, res) => {
    const result = await getUserMedicalServices(req, req.params.id);

    auditInfo(req, "USER_MEDICAL_SERVICES_READ", "medical_service", {
      total: result.pagination.total,
      page: result.pagination.page,
      limit: result.pagination.limit,
      userId: "userId" in result ? result.userId : undefined,
      role: "role" in result ? result.role : undefined,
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
    const result = await getUserAppointmentSlots(req, req.params.id);

    auditInfo(req, "USER_APPOINTMENT_SLOTS_READ", "appointment_slot", {
      total: result.pagination.total,
      page: result.pagination.page,
      limit: result.pagination.limit,
      userId: "userId" in result ? result.userId : undefined,
      role: "role" in result ? result.role : undefined,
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
