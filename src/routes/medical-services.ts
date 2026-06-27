import express from "express";

import { auditInfo } from "../lib/audit.js";
import { asyncHandler } from "../lib/async-handler.js";
import {
  buildPaginatedResponse,
  buildDataResponse,
} from "../lib/api-response.js";
import {
  createMedicalServiceRecord,
  getMedicalServiceDetail,
  listMedicalServices,
} from "../services/medical-services.js";

const router = express.Router();

router.get(
  "/",
  asyncHandler(async (req, res) => {
    const result = await listMedicalServices(req);

    auditInfo(req, "MEDICAL_SERVICES_LIST_READ", "medical_service", {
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
    const createdService = await createMedicalServiceRecord(
      req,
      req.body as Record<string, unknown>,
    );

    auditInfo(req, "MEDICAL_SERVICE_CREATED", "medical_service", {
      medicalServiceId: createdService.id,
      code: createdService.code,
    });

    res.status(201).json(buildDataResponse(createdService));
  }),
);

router.get(
  "/:id",
  asyncHandler(async (req, res) => {
    const result = await getMedicalServiceDetail(req, req.params.id);

    auditInfo(req, "MEDICAL_SERVICE_READ", "medical_service", {
      medicalServiceId: result.data.id,
      code: result.data.code,
    });

    res.status(200).json(result);
  }),
);

export default router;
